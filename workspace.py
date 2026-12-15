"""Constrain code access to indexed files and apply versioned writes."""

from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path, PurePosixPath
from threading import RLock
import difflib
import os
import secrets
import stat
import tempfile
import time

from analysis import Analysis

MAX_SOURCE_BYTES = 512_000
MAX_ATTACHMENTS = 8
MAX_SNIPPET_CHARS = 24_000
PRIVATE = {".git", ".aws", ".ssh", ".env", ".netrc", ".npmrc", ".pypirc"}


class RequestError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def digest(data):
    return sha256(data).hexdigest()


@dataclass
class Source:
    path: Path
    content: str
    version: str
    stale: bool
    bom: bool
    newline: str

    def response(self, path):
        return dict(path=path, content=self.content, version=self.version, stale=self.stale)


class Workspace:
    def __init__(self, root, analysis_path):
        self.root = root.resolve(strict=True)
        self.analysis_path = analysis_path
        self.lock = RLock()
        self.proposals = {}
        self.reload()

    def reload(self):
        analysis = Analysis(self.analysis_path)
        with self.lock:
            self.analysis = analysis
            self.proposals.clear()

    def source_path(self, path):
        if not isinstance(path, str) or path not in self.analysis.files:
            raise RequestError("This file is outside the CodeBoarding index.", 404)
        parts = PurePosixPath(path).parts
        if (not parts or Path(path).is_absolute() or "\\" in path or "\0" in path or ".." in parts
                or any(p in PRIVATE or p.startswith(".env.") for p in parts)
                or path.lower().endswith((".pem", ".key", ".p12", ".pfx"))):
            raise RequestError("This path is unavailable in the editor.", 403)
        try:
            resolved = (self.root / path).resolve(strict=True)
        except (OSError, RuntimeError) as exc:
            raise RequestError("The indexed file is missing from this workspace.", 404) from exc
        if not resolved.is_relative_to(self.root) or resolved != self.root / path or resolved == self.analysis_path:
            raise RequestError("Linked and analysis files are unavailable in the editor.", 403)
        if not resolved.is_file():
            raise RequestError("This indexed path is not a regular file.", 404)
        return resolved

    def read(self, path):
        resolved = self.source_path(path)
        with resolved.open("rb") as file:
            data = file.read(MAX_SOURCE_BYTES + 1)
        if len(data) > MAX_SOURCE_BYTES or b"\x00" in data:
            raise RequestError("The editor supports UTF-8 text files up to 512 KB.", 413)
        try:
            content = data.decode("utf-8-sig")
        except UnicodeError as exc:
            raise RequestError("This file is not UTF-8 text.", 422) from exc
        baseline = self.analysis.file_hashes.get(path)
        # CodeBoarding uses SHA-256 over source lines joined with LF, truncated to 16 digits.
        analyzed_content = data.decode("utf-8")
        current = digest("\n".join(analyzed_content.splitlines()).encode("utf-8"))[:16]
        stale = bool(baseline and current != baseline)
        crlf = content.count("\r\n")
        lf = content.count("\n") - crlf
        cr = content.count("\r") - crlf
        newline = "\r\n" if crlf > lf and crlf >= cr else "\r" if cr > lf else "\n"
        return Source(resolved, content.replace("\r\n", "\n").replace("\r", "\n"), digest(data), stale,
                      data.startswith(b"\xef\xbb\xbf"), newline)

    def save(self, path, version, content):
        if not isinstance(content, str) or not isinstance(version, str):
            raise RequestError("Expected text and a file version.")
        with self.lock:
            source = self.read(path)
            if source.version != version:
                raise RequestError("The file changed on disk. Compare or reload it before saving.", 409)
            if content == source.content:
                return source.response(path)
            data = content.replace("\r\n", "\n").replace("\r", "\n").replace("\n", source.newline)
            try:
                encoded = data.encode("utf-8-sig" if source.bom else "utf-8")
            except UnicodeError as exc:
                raise RequestError("The edit contains invalid UTF-8 text.") from exc
            if len(encoded) > MAX_SOURCE_BYTES or b"\x00" in encoded:
                raise RequestError("The editor supports UTF-8 text files up to 512 KB.", 413)
            mode = stat.S_IMODE(source.path.stat().st_mode)
            handle = tempfile.NamedTemporaryFile(dir=source.path.parent, prefix=".threadline-", delete=False)
            temporary = Path(handle.name)
            try:
                with handle:
                    handle.write(encoded)
                    os.fsync(handle.fileno())
                temporary.chmod(mode)
                if self.read(path).version != version:
                    raise RequestError("The file changed on disk while saving.", 409)
                os.replace(temporary, source.path)
            finally:
                temporary.unlink(missing_ok=True)
            return self.read(path).response(path)

    def context(self, attachments, *, budget=MAX_SNIPPET_CHARS):
        if not isinstance(attachments, list) or len(attachments) > MAX_ATTACHMENTS:
            raise RequestError(f"Attach up to {MAX_ATTACHMENTS} graph items per message.")
        annotations, snapshots = [], {}
        remaining = budget
        with self.lock:
            for attachment in attachments:
                if not isinstance(attachment, dict) or not isinstance(attachment.get("id"), str):
                    raise RequestError("Invalid annotation.")
                element = self.analysis.elements.get(attachment["id"])
                if not element:
                    raise RequestError("An annotation belongs to an older map. Reattach it from the current graph.", 409)
                note = attachment.get("note", "")
                if not isinstance(note, str) or len(note) > 1_000:
                    raise RequestError("Annotation notes must be at most 1,000 characters.")
                annotation = dict(id=element["id"], title=element.get("label", element["title"]),
                                  kind=element["kind"], detail=element["detail"][:3_000], note=note, excerpts=[])
                annotations.append(annotation)
                references = pick_references(element["refs"])
                for ref in references[:4]:
                    path = ref["path"]
                    try:
                        if path not in snapshots:
                            snapshots[path] = self.read(path)
                    except (OSError, RequestError):
                        continue
                    source = snapshots[path]
                    lines = source.content.removesuffix("\n").split("\n")
                    start = min(len(lines), max(1, ref["start"] - 2))
                    end = min(start + 65, max(start, ref["end"] + 2), len(lines))
                    excerpt = "\n".join(lines[start - 1:end])
                    if not excerpt or len(excerpt) > min(remaining, 6_000):
                        # Omit very long source lines and record only complete lines within the budget.
                        excerpt = excerpt[:min(remaining, 6_000)].rsplit("\n", 1)[0] if "\n" in excerpt[:min(remaining, 6_000)] else ""
                    if excerpt:
                        remaining -= len(excerpt)
                        last = start + excerpt.count("\n")
                        annotation["excerpts"].append(dict(path=path, start=start,
                            end=last, text=excerpt, stale=source.stale, name=ref["name"],
                            truncated=last < ref["end"]))
                if len(references) > len(annotation["excerpts"]):
                    annotation["omitted"] = len(references) - len(annotation["excerpts"])
        return annotations, snapshots

    def propose(self, edits, snapshots, annotations):
        if not isinstance(edits, list):
            return [], 0
        proposals = []
        rejected = 0
        exposed = {path: [e for a in annotations for e in a["excerpts"] if e["path"] == path] for path in snapshots}
        seen = set()
        with self.lock:
            now = time.monotonic()
            self.proposals = {key: value for key, value in self.proposals.items() if now - value[0] < 1800}
            for edit in edits[:5]:
                if not isinstance(edit, dict):
                    rejected += 1
                    continue
                path, before, after = (edit.get(k) for k in ("path", "before", "after"))
                if (not all(isinstance(value, str) for value in (path, before, after)) or not before.strip()
                        or len(after) > 24_000 or "\r" in after or "\x00" in after or before == after
                        or path not in snapshots or path in seen
                        or not any(before in e["text"] for e in exposed[path])):
                    rejected += 1
                    continue
                base = snapshots[path]
                first = base.content.find(before)
                if first < 0 or base.content.find(before, first + 1) >= 0:
                    rejected += 1
                    continue
                content = base.content[:first] + after + base.content[first + len(before):]
                patch = list(difflib.unified_diff(base.content.split("\n"), content.split("\n"),
                             fromfile=f"a/{path}", tofile=f"b/{path}", lineterm=""))
                token = secrets.token_urlsafe(18)
                seen.add(path)
                if len(self.proposals) >= 100:
                    self.proposals.pop(next(iter(self.proposals)))
                self.proposals[token] = (now, path, base.version, content)
                proposals.append(dict(id=token, path=path, diff=patch))
        return proposals, rejected

    def apply(self, token):
        with self.lock:
            proposal = self.proposals.get(token) if isinstance(token, str) else None
            if not proposal or time.monotonic() - proposal[0] >= 1800:
                raise RequestError("This proposal has expired. Ask for a new preview.", 404)
            _, path, version, content = proposal
            result = self.save(path, version, content)
            del self.proposals[token]
            return result


def pick_references(refs):
    """Give different files a chance to contribute before using duplicate paths."""
    paths, first, rest = set(), [], []
    for ref in refs:
        path = ref["path"]
        (rest if path in paths else first).append(ref)
        paths.add(path)
    return first + rest
