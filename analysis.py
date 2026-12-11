"""Read CodeBoarding analysis artifacts and project their hierarchy into interactive graphs."""

from collections import Counter, defaultdict
from pathlib import PurePosixPath
import json


class Analysis:
    def __init__(self, path):
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict) or not raw.get("components"):
            raise ValueError("Expected a CodeBoarding analysis.json with components.")
        self.description = raw.get("description", "")
        self.generated_at = raw.get("metadata", {}).get("generated_at", "")
        self.files = {path: [] for path in raw.get("files", {})}
        self.file_hashes = {path: entry.get("content_hash") for path, entry in raw.get("files", {}).items()}
        self.symbols = {}
        self.elements = {}
        self.components = {}
        self.parents = {}
        self.members = {}
        self.scopes = {"root": raw}
        self.graphs = {}

        for file, entry in raw.get("files", {}).items():
            for name, (start, end, kind, _, symbol_id) in entry.get("methods", {}).items():
                self.add_symbol(symbol_id, file, name, start, end, kind)
        for symbol_id, row in raw.get("methods_index", {}).items():
            self.add_symbol(symbol_id, row["file_path"], row["qualified_name"],
                            row["start_line"], row["end_line"], row["type"])
        self.calls = {}
        for row in raw.get("edges", []):
            self.record_call(*row)
        names = {(node["file"], node["qualifiedName"]): key for key, node in self.symbols.items()}
        self.index_scope("root", raw, names)

        unique = {}
        for scope in self.scopes.values():
            for relation in scope.get("components_relations", []):
                key = (relation["src_id"], relation["dst_id"], relation["relation"])
                if key not in unique:
                    unique[key] = dict(relation, key_edges=[])
                unique[key]["key_edges"].extend(relation.get("key_edges", []))
                for edge in relation.get("all_edges", []) + relation.get("key_edges", []):
                    if isinstance(edge, dict):
                        sites = [(site["line"], site.get("column", 0)) for site in edge.get("call_sites", [])]
                        self.record_call(edge["source"], edge["target"], sites, edge.get("description", ""))
        self.relations = list(unique.values())
        self.initial = next((self.symbols[key]["refs"][0] for key in self.symbols
                             if self.symbols[key]["qualifiedName"] == "codeboarding_cli.main._dispatch"), None)
        if not self.initial:
            first = next((ref for node in raw["components"]
                          for ref in self.components[node["component_id"]]["refs"]), None)
            self.initial = first or (reference(next(iter(self.files))) if self.files else None)
        for path, keys in self.files.items():
            identity = f"source:{path}"
            refs = [self.symbols[key]["refs"][0] for key in sorted(keys, key=self.symbol_sort)[:4]]
            if self.initial and self.initial["path"] == path:
                refs = [self.initial, *(ref for ref in refs if ref != self.initial)]
            self.elements[identity] = dict(id=identity, kind="file", title=PurePosixPath(path).name,
                                           detail=path, file=path, refs=refs or [reference(path)])

    def add_symbol(self, key, path, name, start, end, kind):
        self.files.setdefault(path, []).append(key)
        self.symbols[key] = dict(id=f"symbol:{key}", kind="symbol", title=name.rsplit(".", 1)[-1],
                                 qualifiedName=name, symbolType=kind.title(), file=path,
                                 detail=name, refs=[reference(path, start, end, name)])
        self.elements[f"symbol:{key}"] = self.symbols[key]

    def record_call(self, source, target, sites, description=""):
        if source not in self.symbols or target not in self.symbols:
            return
        key = (source, target)
        sites = [tuple(site) for site in sites]
        if key in self.calls:
            old_sites, old_description = self.calls[key]
            sites = list(dict.fromkeys([*old_sites, *sites]))
            description = description or old_description
        self.calls[key] = (sites, description)

    def index_scope(self, parent, scope, names):
        members = set()
        for child in scope.get("components", []):
            cid = child["component_id"]
            self.parents[cid] = parent
            self.scopes[cid] = child
            direct = set()
            for row in child.get("file_methods") or []:
                if isinstance(row, dict):
                    for method in row["methods"]:
                        direct.add(names.get((row["file_path"], method), method))
                else:
                    direct.add(row)
            refs = []
            for row in child.get("key_entities", []):
                path = row.get("reference_file")
                if path not in self.files:
                    continue
                name = row["qualified_name"]
                refs.append(reference(path, row.get("reference_start_line"), row.get("reference_end_line"), name))
                key = names.get((path, name))
                if key:
                    direct.add(key)
            direct.update(self.index_scope(cid, child, names))
            direct.intersection_update(self.symbols)
            self.members[cid] = direct
            members.update(direct)
            paths = {self.symbols[key]["file"] for key in direct} | {ref["path"] for ref in refs}
            if not refs:
                refs = [self.symbols[key]["refs"][0] for key in sorted(direct, key=self.symbol_sort)[:5]]
            self.components[cid] = self.elements[f"component:{cid}"] = dict(
                id=f"component:{cid}", scope=cid, title=child["name"], detail=child.get("description", ""),
                kind="component", refs=refs, childCount=len(child.get("components", [])),
                fileCount=len(paths), symbolCount=len(direct),
            )
        return members

    def symbol_sort(self, key):
        node = self.symbols[key]
        return node["file"], node["refs"][0]["start"], key

    def ancestors(self, cid):
        chain = []
        while cid != "root":
            chain.append({"id": cid, "title": self.components[cid]["title"]})
            cid = self.parents[cid]
        return [{"id": "root", "title": "Overview"}, *reversed(chain)]

    def child_in_scope(self, endpoint, scope):
        while endpoint in self.parents and self.parents[endpoint] != scope:
            endpoint = self.parents[endpoint]
        return endpoint if self.parents.get(endpoint) == scope else None

    def graph(self, scope, level, file=""):
        key = (scope, level, file)
        if key in self.graphs:
            return self.graphs[key]
        source = self.scopes[scope]
        if level == "components":
            ids = [child["component_id"] for child in source.get("components", [])]
            nodes = [self.components[cid] for cid in ids]
            edges = self.component_edges(scope)
        elif level == "files":
            members = self.members.get(scope, set(self.symbols))
            by_file = defaultdict(list)
            for symbol in sorted(members, key=self.symbol_sort):
                by_file[self.symbols[symbol]["file"]].append(symbol)
            extra = self.components.get(scope, {}).get("refs", [])
            for ref in extra:
                by_file.setdefault(ref["path"], [])
            if scope == "root":
                for path in self.files:
                    by_file.setdefault(path, [])
            nodes = []
            key_paths = list(dict.fromkeys(ref["path"] for ref in extra))
            for path in [*key_paths, *sorted(set(by_file) - set(key_paths))]:
                keys = by_file[path]
                node = dict(id=f"file:{scope}:{path}", title=PurePosixPath(path).name, file=path,
                            kind="file", detail=path, refs=[self.symbols[key]["refs"][0] for key in keys[:4]]
                            or [reference(path)], symbolCount=len(keys))
                self.elements[node["id"]] = node
                nodes.append(node)
            edges = self.structure_edges(scope, level, {key: f"file:{scope}:{path}"
                                         for path, keys in by_file.items() for key in keys})
        else:
            # Show this file's declarations and their direct call partners within the selected scope.
            own = set(self.files[file])
            allowed = self.members.get(scope, set(self.symbols)) | own
            nearby = {partner for (a, b) in self.calls for focus, partner in ((a, b), (b, a))
                      if focus in own and partner in allowed}
            keys = sorted(own, key=self.symbol_sort) + sorted(nearby - own, key=self.symbol_sort)
            nodes = [self.symbols[key] for key in keys]
            edges = self.structure_edges(scope, level, {key: f"symbol:{key}" for key in keys}, own, file)
        graph = dict(nodes=nodes, edges=edges, level=level, file=file, scope=scope,
                     breadcrumbs=self.ancestors(scope), detail=source.get("description", ""),
                     childCount=len(source.get("components", [])))
        self.graphs[key] = graph
        return graph

    def component_edges(self, scope):
        groups = defaultdict(list)
        for relation in self.relations:
            a = self.child_in_scope(relation["src_id"], scope)
            b = self.child_in_scope(relation["dst_id"], scope)
            if a and b and a != b:
                groups[a, b].append(relation)
        result = []
        for (a, b), rows in groups.items():
            labels = Counter(row["relation"] for row in rows)
            direct = next((row["relation"] for row in rows if row["src_id"] == a and row["dst_id"] == b), None)
            title = direct or labels.most_common(1)[0][0]
            pairs = {}
            details = []
            for row in rows:
                for edge in row.get("key_edges", []):
                    seq = [edge["source"], edge["target"], edge.get("description", "")] if isinstance(edge, dict) else edge
                    pairs.setdefault(tuple(seq[:2]), seq[2] if len(seq) > 2 else "")
                details.append(f'{row["src_name"]} → {row["dst_name"]} · {row["relation"]}')
                if row.get("evidence"):
                    details.append(row["evidence"])
            refs = [ref for pair in pairs for ref in self.call_references(pair)]
            if not refs:
                refs = self.components[a]["refs"][:2] + self.components[b]["refs"][:2]
            detail = "\n".join(dict.fromkeys([*details, *(note for note in pairs.values() if note)]))
            result.append(self.add_edge(f"component:{scope}", f"component:{a}", f"component:{b}",
                                        title, detail, refs, len(rows)))
        return result

    def structure_edges(self, scope, level, endpoints, own=None, file=""):
        groups = defaultdict(list)
        for a, b in self.calls:
            if a in endpoints and b in endpoints and (endpoints[a] != endpoints[b] or level == "symbols"):
                if own is None or a in own or b in own:
                    groups[endpoints[a], endpoints[b]].append((a, b))
        result = []
        for (a, b), pairs in groups.items():
            refs = [ref for pair in pairs for ref in self.call_references(pair)]
            detail = "\n".join(self.calls[pair][1] or
                               f'{self.symbols[pair[0]]["title"]} → {self.symbols[pair[1]]["title"]}' for pair in pairs)
            count = sum(len(self.calls[pair][0]) for pair in pairs)
            title = f"{count} {'call site' if count == 1 else 'call sites'}" if count else "references"
            result.append(self.add_edge(f"{level}:{scope}:{file}", a, b, title, detail, refs, count or len(pairs)))
        return result

    def call_references(self, pair):
        a, b = pair
        if a not in self.symbols or b not in self.symbols:
            return []
        source, target = self.symbols[a], self.symbols[b]
        sites, _ = self.calls.get(pair, ([], ""))
        locs = [reference(source["file"], line, line, f'Call site · {source["title"]}') for line, _ in sites]
        return [*locs[:3], source["refs"][0], target["refs"][0]]

    def add_edge(self, scope, source, target, title, detail, refs, count):
        key = json.dumps([scope, source, target], ensure_ascii=False, separators=(",", ":"))
        eid = f"edge:{key}"
        label = f'{self.elements[source]["title"]} → {self.elements[target]["title"]}'
        edge = dict(id=eid, kind="edge", source=source, target=target, title=title, label=label,
                    detail=detail, refs=list({(ref["path"], ref["start"], ref["end"]): ref for ref in refs}.values())[:16],
                    count=count)
        self.elements[eid] = edge
        return edge


def reference(path, start=1, end=None, name=""):
    start = max(1, start or 1)
    return dict(path=path, start=start, end=max(start, end or start), name=name)
