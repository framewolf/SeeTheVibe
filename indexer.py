"""Build a CodeBoarding-compatible index of a Python workspace from its syntax trees."""

import argparse
import ast
from collections import defaultdict
from datetime import datetime, timezone
from fnmatch import fnmatch
from hashlib import sha256
import json
from pathlib import Path

SKIPPED_PARTS = {"site-packages", "dist-packages", "node_modules", "__pycache__", "venv", "env", "build", "dist"}
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)


class Module:
    def __init__(self, path, name, text):
        self.path, self.name = path, name
        self.tree = ast.parse(text, filename=path)
        self.hash = sha256("\n".join(text.splitlines()).encode("utf-8")).hexdigest()[:16]
        self.symbols = {}
        self.nodes = {}
        self.bindings = {}
        for node in self.tree.body:
            if isinstance(node, FUNCTIONS):
                self.declare(node.name, node, "function")
            elif isinstance(node, ast.ClassDef):
                self.declare(node.name, node, "class")
                for member in node.body:
                    if isinstance(member, FUNCTIONS):
                        self.declare(f"{node.name}.{member.name}", member, "method")

    def declare(self, local, node, kind):
        identity = f"{self.name}.{local}"
        self.symbols[local] = dict(file_path=self.path, qualified_name=identity, start_line=node.lineno,
                                   end_line=node.end_lineno, type=kind)
        self.nodes[local] = node
        if "." not in local:
            self.bindings[local] = ("symbol", identity)


class Index:
    def __init__(self, root):
        self.root = root
        self.modules = {}
        for file in sorted(root.rglob("*.py")):
            parts = file.relative_to(root).parts
            if any(part in SKIPPED_PARTS or part.startswith(".") for part in parts):
                continue
            name = ".".join(parts[:-1] if parts[-1] == "__init__.py" else (*parts[:-1], parts[-1][:-3]))
            try:
                self.modules[name] = Module("/".join(parts), name, file.read_text(encoding="utf-8"))
            except (SyntaxError, UnicodeError):
                continue
        self.symbols = {row["qualified_name"]: row for module in self.modules.values() for row in module.symbols.values()}
        self.calls = defaultdict(set)
        for module in self.modules.values():
            self.bind_imports(module)
        for module in self.modules.values():
            for local, node in module.nodes.items():
                self.collect_calls(module, local, node)

    def bind_imports(self, module):
        package = module.name.split(".")[:-1] if not module.path.endswith("__init__.py") else module.name.split(".")
        for node in ast.walk(module.tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    if alias.asname and alias.name in self.modules:
                        module.bindings[alias.asname] = ("module", alias.name)
                    elif not alias.asname:
                        module.bindings.setdefault(alias.name.split(".")[0], ("module", alias.name.split(".")[0]))
            elif isinstance(node, ast.ImportFrom):
                base = ".".join([*package[:len(package) - node.level + 1], *filter(None, [node.module])]) if node.level else node.module or ""
                for alias in node.names:
                    target = f"{base}.{alias.name}" if base else alias.name
                    if target in self.modules:
                        module.bindings[alias.asname or alias.name] = ("module", target)
                    elif target in self.symbols:
                        module.bindings[alias.asname or alias.name] = ("symbol", target)

    def collect_calls(self, module, local, node):
        owner = local.split(".")[0] if "." in local else None
        source = module.symbols[local]["qualified_name"]
        if isinstance(node, ast.ClassDef):
            scope = [child for statement in node.body if not isinstance(statement, FUNCTIONS) for child in ast.walk(statement)]
        else:
            scope = list(ast.walk(node))
        instances = {}
        for child in scope:
            if isinstance(child, ast.Assign) and len(child.targets) == 1 and isinstance(child.targets[0], ast.Name) and isinstance(child.value, ast.Call):
                created = self.resolve(module, owner, {}, child.value.func)
                if created in self.symbols and self.symbols[created]["type"] == "class":
                    instances[child.targets[0].id] = created
        for child in scope:
            if isinstance(child, ast.Call):
                target = self.resolve(module, owner, instances, child.func)
                if target in self.symbols and self.symbols[target]["type"] == "class" and f"{target}.__init__" in self.symbols:
                    target = f"{target}.__init__"
                if target in self.symbols:
                    self.calls[source, target].add((child.lineno, child.col_offset))

    def resolve(self, module, owner, instances, expression):
        """Return the qualified name a call expression refers to, or None when syntax alone cannot tell."""
        chain = []
        while isinstance(expression, ast.Attribute):
            chain.append(expression.attr)
            expression = expression.value
        if not isinstance(expression, ast.Name):
            return None
        head, rest = expression.id, chain[::-1]
        if head in ("self", "cls") and owner and len(rest) == 1:
            return f"{module.name}.{owner}.{rest[0]}"
        if head in instances and len(rest) == 1:
            return f"{instances[head]}.{rest[0]}"
        kind, target = module.bindings.get(head, (None, None))
        while kind == "module" and rest and f"{target}.{rest[0]}" in self.modules:
            target = f"{target}.{rest.pop(0)}"
        return ".".join([target, *rest]) if kind and len(rest) <= 1 + (kind == "module") else None

    def build(self, spec):
        """Return the analysis document for the given component layout."""
        paths = [module.path for module in self.modules.values()]
        layout = [dict(group, files=[path for path in paths if any(fnmatch(path, pattern) for pattern in group["files"])])
                  for group in spec.get("components", [])]
        assigned = {path for group in layout for path in group["files"]}
        by_folder = defaultdict(list)
        for path in paths:
            if path not in assigned:
                by_folder[path.rpartition("/")[0]].append(path)
        layout += [dict(name=folder or self.root.name, description=f"Python files in {folder or 'the workspace root'}.", files=files)
                   for folder, files in by_folder.items()]
        owner, components = {}, []
        for number, group in enumerate((group for group in layout if group["files"]), 1):
            members = [name for name, row in self.symbols.items() if row["file_path"] in group["files"]]
            owner.update({name: str(number) for name in members})
            entities = [name for name in members if self.symbols[name]["type"] != "method"][:3] or members[:3]
            components.append(dict(
                component_id=str(number), name=group["name"], description=group.get("description", ""), file_methods=members, components=[],
                key_entities=[dict(qualified_name=name, reference_file=self.symbols[name]["file_path"],
                                   reference_start_line=self.symbols[name]["start_line"],
                                   reference_end_line=self.symbols[name]["end_line"]) for name in entities]))
        names = {component["component_id"]: component["name"] for component in components}
        between = defaultdict(list)
        for (source, target), sites in sorted(self.calls.items()):
            if owner[source] != owner[target]:
                between[owner[source], owner[target]].append((source, target, sorted(sites)))
        relations = []
        for (a, b), rows in between.items():
            called = list(dict.fromkeys(short_name(target) for _, target, _ in rows))
            relations.append(dict(
                src_id=a, dst_id=b, src_name=names[a], dst_name=names[b],
                relation="calls " + ", ".join(called[:3]) + (", …" if len(called) > 3 else ""),
                evidence=f"{sum(len(sites) for _, _, sites in rows)} call sites",
                key_edges=[dict(source=source, target=target, description="",
                                call_sites=[dict(line=line, column=column) for line, column in sites])
                           for source, target, sites in rows]))
        return dict(
            description=spec.get("description", f"Python workspace {self.root.name}."),
            metadata=dict(generated_at=datetime.now(timezone.utc).isoformat(timespec="seconds"), generator="SeeTheVibe indexer"),
            components=components, components_relations=relations,
            files={module.path: dict(content_hash=module.hash, methods={}) for module in self.modules.values()},
            methods_index=self.symbols,
            edges=[[source, target, sorted(sites), ""] for (source, target), sites in sorted(self.calls.items())])


def short_name(qualified):
    """Name a call target the way a reader would: the class for a constructor, otherwise the function."""
    *_, owner, name = ["", *qualified.split(".")]
    return owner if name == "__init__" else name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, required=True)
    parser.add_argument("--components", type=Path, help="JSON file that names components and the file patterns they own.")
    parser.add_argument("--output", type=Path, help="Defaults to .codeboarding/analysis.json in the workspace.")
    args = parser.parse_args()
    root = args.workspace.resolve(strict=True)
    spec = json.loads(args.components.read_text(encoding="utf-8")) if args.components else {}
    analysis = Index(root).build(spec)
    if not analysis["components"]:
        parser.error(f"{args.workspace} has no Python files to index.")
    output = args.output or root / ".codeboarding" / "analysis.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(analysis, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Indexed {len(analysis['files'])} files and {len(analysis['methods_index'])} symbols in {output}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
