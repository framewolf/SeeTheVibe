"""Local previews of the exact saved excerpts used by the assistant."""

from collections import defaultdict
import json

from workspace import MAX_ATTACHMENTS, MAX_SNIPPET_CHARS, digest


def context_version(annotations):
    return digest(json.dumps(annotations, sort_keys=True, ensure_ascii=False).encode())


def preview(workspace, attachments):
    with workspace.lock:
        annotations, _ = workspace.context(attachments)
        used = sum(len(e["text"]) for a in annotations for e in a["excerpts"])
        remaining = MAX_SNIPPET_CHARS - used
        suggestions = []
        if annotations and len(annotations) < MAX_ATTACHMENTS and remaining:
            for symbol, caller, related in neighbors(workspace.analysis, annotations):
                # Preview each choice independently, as the next attachment. Never send it implicitly.
                extra, _ = workspace.context([{"id": symbol["id"]}], budget=remaining)
                if extra[0]["excerpts"]:
                    suggestions.append(dict(item=symbol, annotation=extra[0], caller=caller, related=related))
                if len(suggestions) == 4:
                    break
        return dict(annotations=annotations, suggestions=suggestions, used=used,
                    limit=MAX_SNIPPET_CHARS, maxAttachments=MAX_ATTACHMENTS, version=context_version(annotations))


def neighbors(analysis, annotations):
    """Rank direct neighbors of the first attachment. Adding a suggestion must not expand the search."""
    ranges = defaultdict(list)
    for annotation in annotations:
        for excerpt in annotation["excerpts"]:
            ranges[excerpt["path"]].append((excerpt["start"], excerpt["end"]))

    first = annotations[0]
    seeds = set()
    for excerpt in first["excerpts"]:
        for key in analysis.files.get(excerpt["path"], []):
            node = analysis.symbols[key]
            ref = node["refs"][0]
            if node["qualifiedName"] == excerpt["name"] or excerpt["start"] <= ref["start"] <= excerpt["end"]:
                seeds.add(key)
    if first["kind"] == "symbol":
        seeds = {first["id"].removeprefix("symbol:")}

    seed_paths = {e["path"] for e in first["excerpts"]}
    crosses_files = False
    linked = defaultdict(list)
    for a, b in analysis.calls:
        if (a in seeds) == (b in seeds):
            continue
        source, target = (a, b) if a in seeds else (b, a)
        if target not in analysis.symbols:
            continue
        node = analysis.symbols[target]
        crosses_files |= node["file"] not in seed_paths
        ref = node["refs"][0]
        if any(start <= ref["start"] and end >= ref["end"] for start, end in ranges[node["file"]]):
            continue
        linked[node["file"]].append((node, b in seeds, analysis.symbols[source]))

    # Prefer another file. For a single-file project also surface nearby functions in that file.
    paths = sorted(linked, key=lambda path: (-len(linked[path]), path))
    if crosses_files:
        paths = [path for path in paths if path not in seed_paths]
    for path in paths[:12]:
        candidates = linked[path]
        node, caller, related = candidates[0]
        # A small enclosing class covers e.g. both __init__ and step in a single attachment.
        if len(candidates) > 1:
            for key in analysis.files[path]:
                parent = analysis.symbols[key]
                ref = parent["refs"][0]
                if (parent["symbolType"] == "Class" and ref["end"] - ref["start"] < 64
                        and all(n["qualifiedName"].startswith(parent["qualifiedName"] + ".") for n, _, _ in candidates)):
                    node = parent
                    break
        if not any(a["id"] == node["id"] for a in annotations):
            yield node, caller, related["title"]
