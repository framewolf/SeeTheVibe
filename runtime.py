"""Record example runs of the workspace and link their calls to the CodeBoarding index."""

from hashlib import sha256
import json
import os
import shlex
import subprocess
import sys
from pathlib import Path
from threading import Lock

from analysis import reference
from workspace import RequestError

TRACER = Path(__file__).resolve().parent / "tracer.py"
MAX_TRACE_BYTES = 24_000_000
IMAGE_PREFIX = "data:image/png;base64,"
UNREADABLE = "The recorded run could not be read. Record it again."
CHAT_LINES = 12
MAX_DIFFERENCES = 100


class Runtime:
    def __init__(self, workspace, trace_path, command="", python=sys.executable, limit=300):
        self.workspace = workspace
        self.trace_path = trace_path
        self.command = shlex.split(command)
        self.python = python
        self.limit = limit
        self.recording = Lock()
        self.cache = None
        self.history_path = trace_path.with_name(trace_path.stem + "-history.json")

    def snapshot(self):
        """Return the latest recorded run with every call linked to graph elements."""
        state = dict(available=False, canRun=bool(self.command), command=shlex.join(self.command))
        try:
            stat = self.trace_path.stat()
        except OSError:
            return state
        if stat.st_size > MAX_TRACE_BYTES:
            raise RequestError("The recorded run is too large to display. Record a shorter run.", 413)
        with self.workspace.lock:
            analysis = self.workspace.analysis
            version = (stat.st_mtime_ns, stat.st_size)
            if not self.cache or self.cache[0] != version or self.cache[1] is not analysis:
                try:
                    trace = json.loads(self.trace_path.read_text(encoding="utf-8"))
                    previous = self.cache[2]["stamp"] if self.cache else None
                    self.cache = (version, analysis, project(trace, analysis, previous))
                except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
                    raise RequestError(UNREADABLE, 422) from exc
            run = self.cache[2]
            stale = any(self.modified(path) > stat.st_mtime_ns for path in {event["file"] for event in run["events"]}
                        if path in analysis.files)
            history = read_json(self.history_path)
        comparison = None
        if history and history.get("current", {}).get("id") == run["stamp"] and history.get("previous"):
            comparison = compare(history["previous"], history["current"])
        return {**state, **run, "available": True, "stale": stale, "comparison": comparison}

    def remember(self, old, new):
        """Keep a summary of the new run and of the last earlier run that behaved differently."""
        history = read_json(self.history_path) or {}
        known = history.get("current") or {}
        if old and known.get("id") == old["id"]:
            old = known
        previous = history.get("previous") if old and known is old and behavior(old) == behavior(new) else old
        partial = self.history_path.with_name(self.history_path.name + ".partial")
        partial.write_text(json.dumps(dict(current=new, previous=previous), ensure_ascii=False), encoding="utf-8")
        os.replace(partial, self.history_path)

    def modified(self, path):
        try:
            return (self.workspace.root / path).stat().st_mtime_ns
        except OSError:
            return 0

    def record(self):
        """Run the configured script under the tracer and return the new snapshot."""
        if not self.command:
            raise RequestError("Start SeeTheVibe with --run to record runs from the workspace.", 409)
        if not self.recording.acquire(blocking=False):
            raise RequestError("A run is already being recorded.", 409)
        try:
            self.trace_path.parent.mkdir(parents=True, exist_ok=True)
            before = signature(self.trace_path)
            old = summarize(read_json(self.trace_path))
            done = subprocess.run(
                # Bytecode caches compare whole seconds and file size, so a quick edit could run the old code.
                [self.python, "-B", str(TRACER), "--root", str(self.workspace.root), "--output", str(self.trace_path), *self.command],
                cwd=self.workspace.root, stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace",
                timeout=self.limit or None)
        except subprocess.TimeoutExpired as exc:
            raise RequestError(f"The run did not finish within {self.limit} s.", 504) from exc
        except OSError as exc:
            raise RequestError("The Python interpreter for runs could not be started.", 500) from exc
        finally:
            self.recording.release()
        written = signature(self.trace_path) not in (None, before)
        if done.returncode < 0:
            raise RequestError(f"The run was stopped by signal {-done.returncode} before the recorder could save it.", 500)
        if done.returncode and not written:
            reason = (done.stderr.strip().splitlines() or ["The tracer stopped without a message."])[-1]
            raise RequestError(f"The run could not be recorded. {reason[:300]}", 500)
        if not written:
            raise RequestError("The script ended the process before the recorder could save the run, for example with os._exit.", 500)
        new = summarize(read_json(self.trace_path), self.workspace.root)
        if new:
            self.remember(old, new)
        return self.snapshot()


def read_json(path):
    """Return a stored JSON object, or None when it is missing, too large, or unreadable."""
    try:
        if path.stat().st_size > MAX_TRACE_BYTES:
            return None
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def summarize(trace, root=None):
    """Reduce a run to what a later run is compared with; source hashes are only valid right after recording."""
    try:
        printed = [line for chunk in trace["output"] if chunk["stream"] == "stdout" for line in chunk["text"].splitlines() if line.strip()]
        totals = [[row["file"], row["name"], row["count"]] for row in trace["totals"]]
        files = {}
        for path in {row[0] for row in totals} if root else ():
            files[path] = sha256((root / path).read_bytes()).hexdigest()
        return dict(id=trace["id"], recordedAt=trace["recordedAt"], status=trace["status"], durationMs=trace["durationMs"],
                    totals=totals, printed=printed[-1][:300] if printed else "", files=files)
    except (OSError, KeyError, TypeError):
        return None


def behavior(summary):
    return sorted(summary["totals"]), summary["printed"], summary["status"]


def compare(previous, current):
    """List the functions whose call counts differ between two runs, along with edited files and the last printed lines."""
    before = {(file, name): count for file, name, count in previous["totals"]}
    after = {(file, name): count for file, name, count in current["totals"]}
    rows = [dict(file=key[0], name=key[1], before=before.get(key, 0), after=after.get(key, 0))
            for key in {**after, **before} if before.get(key, 0) != after.get(key, 0)]
    rows.sort(key=lambda row: (bool(row["before"]), bool(row["after"]), -abs(row["after"] - row["before"])))
    edited = [path for path, digest in current["files"].items() if previous["files"].get(path, digest) != digest]
    return dict(recordedAt=previous["recordedAt"], calls=rows[:MAX_DIFFERENCES], hidden=max(0, len(rows) - MAX_DIFFERENCES), edited=sorted(edited),
                status=[previous["status"], current["status"]], printed=[previous["printed"], current["printed"]],
                durationMs=[previous["durationMs"], current["durationMs"]])


def signature(path):
    """Identify one version of a file, or return None when it is missing."""
    try:
        stat = path.stat()
    except OSError:
        return None
    return stat.st_ino, stat.st_mtime_ns, stat.st_size


def project(trace, analysis, previous_stamp=None):
    """Validate a trace and attach the symbol, owning components, and chat context of every call."""
    if trace.get("version") != 2 or not isinstance(trace["events"], list):
        raise ValueError("Unsupported trace.")
    command = shlex.join(str(part) for part in trace["command"])
    # Attachments name the run they came from, so a call attached before recording again cannot be confused with a new one.
    stamp = trace.get("id") if isinstance(trace.get("id"), str) and trace["id"].isalnum() else \
        sha256(json.dumps([trace.get("recordedAt"), trace.get("durationMs"), len(trace["events"])]).encode()).hexdigest()[:10]
    targets = {}

    def target(path, name, line):
        if (path, name) not in targets:
            key = locate(analysis, path, name, line)
            keys = [key] if key else analysis.files.get(path, [])
            # A call without its own symbol belongs to the components that hold every symbol of its file.
            shared = set.intersection(*({cid for cid, members in analysis.members.items() if key in members} for key in keys)) if keys else set()
            targets[path, name] = dict(symbol=f"symbol:{key}" if key else None, owners=sorted(shared), indexed=path in analysis.files)
        return targets[path, name]

    events = []
    for index, row in enumerate(trace["events"]):
        parent = row["parent"]
        if row["id"] != index or not (parent is None or isinstance(parent, int) and 0 <= parent < index):
            raise ValueError("Calls are out of order.")
        if not all(isinstance(row[key], str) for key in ("file", "name")) or not isinstance(row["line"], int):
            raise ValueError("A call has no location.")
        events.append(dict(row, **target(row["file"], row["name"], row["line"])))

    # Training and evaluation can share a map. Only replace this recording's attachments.
    if previous_stamp:
        for key in [key for key in analysis.elements if key.startswith(f"trace:{previous_stamp}:")]:
            del analysis.elements[key]
    output = [chunk for chunk in trace.get("output", []) if isinstance(chunk.get("text"), str)]
    for event in events:
        if not event["indexed"]:
            continue
        symbol = analysis.elements.get(event["symbol"])
        refs = [symbol["refs"][0] if symbol else reference(event["file"], event["line"], event["line"], event["name"])]
        lines = [f"Step {event['id'] + 1} of {len(events)} recorded while running `{command}`.",
                 f"{event['name']} at {event['file']}:{event['line']}."]
        caller = events[event["parent"]] if event["parent"] is not None else None
        if caller and isinstance(event.get("site"), int):
            lines.append(f"Called from {caller['name']} at {caller['file']}:{event['site']}.")
            if caller["indexed"]:
                refs.append(reference(caller["file"], event["site"], event["site"], f"Call site · {caller['name']}"))
        # A model and its optimizer can fill the entire attachment budget on their own.
        if event.get("result"):
            lines.append(f"Returned: {render(event['result'])}")
        for label, key in (("Arguments", "args"), ("Changed during the call", "changed"), ("Locals at return", "locals")):
            if event.get(key):
                lines.append(f"{label}: " + "; ".join(f"{item['name']} = {render(item['value'])}" for item in event[key]))
        steps = [step for step in event.get("lines", []) if step.get("changes")]
        if steps:
            lines.append("Line by line, after each statement ran:")
            lines.extend(f"  line {step['line']}{' ×' + str(step['times']) if step.get('times') else ''}: "
                         + "; ".join(f"{item['name']} = {render(item['value'])}" for item in step["changes"]) for step in steps[:CHAT_LINES])
            if len(steps) > CHAT_LINES:
                lines.append(f"  … {len(steps) - CHAT_LINES} more statements changed variables.")
        if event.get("exception"):
            lines.append(f"Raised {event['exception']}.")
        elif event.get("raised"):
            lines.append("An exception passed through this call.")
        printed = "".join(chunk["text"] for chunk in output if chunk.get("event") == event["id"]).strip()
        if printed:
            lines.append(f"Printed: {printed[:600]}")
        identity = f"trace:{stamp}:{event['id']}"
        analysis.elements[identity] = dict(id=identity, kind="step", title=f"Step {event['id'] + 1} · {event['name']}",
                                           detail="\n".join(lines), refs=refs)

    sources = {path: {line: text for line, text in lines.items() if isinstance(text, str)}
               for path, lines in (trace.get("sources") or {}).items() if isinstance(lines, dict)}
    images = [image if isinstance(image, str) and image.startswith(IMAGE_PREFIX) else "" for image in trace.get("images", [])]
    totals = [dict(file=row["file"], name=row["name"], count=row["count"], **target(row["file"], row["name"], 0))
              for row in trace.get("totals", [])]
    return dict(stamp=stamp, recordedAt=trace.get("recordedAt", ""), python=trace.get("python", ""), status=trace.get("status", "completed"),
                error=trace.get("error"), exitCode=trace.get("exitCode", 0), durationMs=trace.get("durationMs", 0),
                events=events, sources=sources, output=output, images=images, trimmed=bool(trace.get("trimmed")), totals=totals, dropped=trace.get("dropped", 0),
                limits=trace.get("limits", {}))


def locate(analysis, path, name, line):
    """Return the key of the indexed symbol that declares a traced function, or None."""
    name = name.replace("<locals>.", "")
    rows = [(key, analysis.symbols[key]) for key in analysis.files.get(path, [])]
    named = [(abs(node["refs"][0]["start"] - line), key) for key, node in rows
             if node["qualifiedName"] == name or node["qualifiedName"].endswith("." + name)]
    if named or name == "<module>":
        return min(named)[1] if named else None
    # An unindexed function, such as a nested one, belongs to the smallest declaration around its first line.
    around = [(node["refs"][0]["end"] - node["refs"][0]["start"], key) for key, node in rows
              if node["refs"][0]["start"] <= line <= node["refs"][0]["end"]]
    return min(around)[1] if around else None


def render(value):
    """Describe a recorded value in one line of text for the assistant."""
    kind, name = value.get("kind"), value.get("type", "value")
    stats = value.get("stats") or {}
    spread = ", ".join(f"{key} {stats[key]}" for key in ("min", "max", "mean") if stats.get(key) is not None)
    if stats.get("nonfinite"):
        spread = ", ".join(filter(None, [spread, f"{stats['nonfinite']} non-finite"]))
    spread = f" ({spread})" if spread else ""
    if kind == "scalar":
        return value.get("text", "")
    if kind == "text":
        return json.dumps(value.get("text", ""), ensure_ascii=False)
    if kind == "array":
        return f"{name} {value.get('dtype', '')} {'×'.join(str(size) for size in value.get('shape', []))}{spread}"
    if kind == "table":
        columns = ", ".join(f"{column['name']} ({column['dtype']})" for column in value.get("columns", []))
        return f"{name} of {value['shape'][0]} rows × {value['shape'][1]} columns" + (f": {columns}" if columns else "")
    if kind == "sequence" and "shape" in value:
        return f"{name} of {value['shape'][0]} rows × {value['shape'][1]} numbers{spread}"
    if kind == "sequence" and "series" in value:
        if value.get("length") == len(value["series"]) <= 8:
            return f"{name} {value['series']}"
        return f"{name} of {value.get('length', 0)} numbers{spread}"
    if kind == "sequence":
        items = ", ".join(render(item) for item in value.get("items", []))
        return f"{name} of {value.get('length', 0)} items" + (f" [{items}{', …' if value.get('length', 0) > len(value['items']) else ''}]" if items else "")
    if kind == "mapping":
        items = ", ".join(f"{item['key']}: {render(item['value'])}" for item in value.get("entries", []))
        return f"{name} of {value.get('length', 0)} entries" + (f" {{{items}}}" if items else "")
    fields = ", ".join(f"{item['name']}={render(item['value'])}" for item in value.get("fields", []))
    return f"{name}({fields})" if fields else value.get("text") or name
