"""Record the calls, values, and output of one Python script run inside a workspace."""

import argparse
import ast
import base64
from collections import deque
from datetime import datetime, timezone
from hashlib import sha256
from itertools import islice
import json
import linecache
import math
import os
from pathlib import Path
import platform
import reprlib
import runpy
import secrets
import struct
import sys
import threading
import time
import traceback
import types
import zlib

VERSION = 2
MAX_TEXT = 160
MAX_ITEMS = 6
MAX_NAMES = 8
MAX_DEPTH = 2
MAX_SCAN = 4096
MAX_SERIES = 64
MAX_IMAGES = 256
MAX_STATS = 1_000_000
MAX_LINES = 400
MAX_MARK_ITEMS = 32
MAX_MARK_CELLS = 65_536
MAX_LINE_STEPS = 100_000
MAX_TRACE_BYTES = 16_000_000
MAX_OUTPUT = 20_000
THUMBNAIL = 96
SKIPPED_PARTS = {"site-packages", "dist-packages", "node_modules", "__pycache__"}
OPAQUE = (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, types.MethodType, type)
NEWLOCALS, VARARGS, VARKEYWORDS = 0x02, 0x04, 0x08


def clip(text, limit=MAX_TEXT):
    return text if len(text) <= limit else text[:limit - 1] + "…"


def type_name(value):
    kind = type(value)
    return kind.__qualname__ if kind.__module__ in ("builtins", "__main__") else f"{kind.__module__}.{kind.__qualname__}"


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def number(value):
    """Return a JSON-safe number, or None for values JSON cannot represent."""
    if isinstance(value, int) and not isinstance(value, bool) and abs(value) < 2 ** 53:
        return value
    try:
        value = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return float(f"{value:.6g}") if math.isfinite(value) else None


def statistics(values):
    finite = [float(value) for value in values if is_finite(value)]
    result = dict(min=number(min(finite)), max=number(max(finite)), mean=number(sum(finite) / len(finite))) if finite else {}
    if len(finite) < len(values):
        result["nonfinite"] = len(values) - len(finite)
    return result


def is_finite(value):
    try:
        return math.isfinite(value)
    except (TypeError, OverflowError):
        return False


def png(rows, width, height, channels):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
    header = struct.pack(">IIBBBBB", width, height, 8, 2 if channels == 3 else 0, 0, 0, 0)
    pixels = zlib.compress(b"".join(b"\x00" + row for row in rows), 6)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", pixels) + chunk(b"IEND", b"")


class Values:
    """Reduce live objects to small JSON descriptions with optional image thumbnails."""

    def __init__(self):
        self.images = []
        self.image_ids = {}
        self.repr = reprlib.Repr()
        self.repr.maxstring = self.repr.maxother = self.repr.maxlong = MAX_TEXT

    def describe(self, value, depth=0):
        try:
            return self.inspect(value, depth)
        except Exception:
            return dict(kind="object", type=type_name(value), text="unreadable")

    def inspect(self, value, depth):
        kind = type_name(value)
        if value is None or isinstance(value, (bool, int, float, complex)):
            return dict(kind="scalar", type=kind, text=self.scalar(value))
        if isinstance(value, str):
            return dict(kind="text", type=kind, text=clip(value), length=len(value))
        if isinstance(value, (bytes, bytearray)):
            return dict(kind="text", type=kind, text=self.repr.repr(bytes(value[:MAX_TEXT])), length=len(value))
        if isinstance(getattr(value, "shape", None), tuple) and hasattr(value, "dtype") and hasattr(value, "tolist"):
            return self.array(value, kind)
        if len(getattr(value, "shape", ())) == 2 and hasattr(value, "columns") and hasattr(value, "dtypes") and hasattr(value, "iloc"):
            return self.table(value, kind)
        if (type(value).__module__ or "").startswith("PIL.") and hasattr(value, "thumbnail"):
            return self.picture(value, kind)
        if isinstance(value, dict):
            summary = dict(kind="mapping", type=kind, length=len(value))
            if depth < MAX_DEPTH:
                summary["entries"] = [dict(key=clip(key) if isinstance(key, str) else self.repr.repr(key),
                                         value=self.describe(item, depth + 1)) for key, item in islice(value.items(), MAX_ITEMS)]
            return summary
        if isinstance(value, (list, tuple, set, frozenset, range, deque)):
            return self.sequence(value, kind, depth)
        summary = dict(kind="object", type=kind)
        if type(value).__repr__ is not object.__repr__:
            summary["text"] = clip(self.repr.repr(value))
        fields = getattr(value, "__dict__", None)
        if isinstance(fields, dict) and depth < MAX_DEPTH:
            names = sorted((name for name, item in fields.items() if not name.startswith("__") and not isinstance(item, OPAQUE)),
                           key=lambda name: name.startswith("_"))
            members = [(name, fields[name]) for name in names]
            if is_module(value):
                # The private attributes of a module only wrap its parameters and submodules.
                members = [member for member in members if not member[0].startswith("_")] + list(islice(value.named_parameters(), MAX_NAMES))
            summary["fields"] = [dict(name=name, value=self.describe(item, depth + 1)) for name, item in members[:MAX_NAMES]]
        return summary

    def scalar(self, value):
        if isinstance(value, float):
            return f"{value:.6g}"
        try:
            return clip(repr(value))
        except ValueError:
            return f"int with {value.bit_length()} bits"

    def sequence(self, value, kind, depth):
        summary = dict(kind="sequence", type=kind, length=len(value))
        head = value[:MAX_SCAN] if isinstance(value, (list, tuple)) else ()
        if head and all(is_number(item) for item in head):
            step = math.ceil(len(head) / MAX_SERIES)
            summary.update(series=[number(item) for item in head[::step]], stats=statistics(head))
            return summary
        width = len(head[0]) if head and isinstance(head[0], (list, tuple)) else 0
        table = head[:MAX_SCAN // max(1, width)]
        if width and all(isinstance(row, (list, tuple)) and len(row) == width and all(is_number(cell) for cell in row) for row in table):
            summary.update(shape=[len(value), width], stats=statistics([cell for row in table for cell in row]),
                           rows=[[number(cell) for cell in row[:MAX_ITEMS]] for row in table[:MAX_ITEMS - 1]])
            return summary
        if depth < MAX_DEPTH:
            summary["items"] = [self.describe(item, depth + 1) for item in islice(value, MAX_ITEMS)]
        return summary

    def array(self, value, kind):
        shape = [int(size) for size in value.shape]
        if not shape:
            return dict(kind="scalar", type=kind, text=self.scalar(value.tolist()))
        summary = dict(kind="array", type=kind, shape=shape, dtype=str(value.dtype).removeprefix("torch."))
        if hasattr(value, "detach"):
            value = value.detach()
        size = math.prod(shape)
        try:
            # Large arrays are summarized from an evenly strided view, which copies nothing and stays on its device.
            stride = max(1, math.floor((size / MAX_STATS) ** (1 / len(shape))))
            while math.prod(math.ceil(length / stride) for length in shape) > MAX_STATS:
                stride += 1
            sample = value[tuple(slice(None, None, stride) for _ in shape)] if stride > 1 else value
            count = math.prod(math.ceil(length / stride) for length in shape)
            missing = int((sample != sample).sum())
            stats = dict(min=number(sample.min()), max=number(sample.max()), mean=number(float(sample.sum()) / count)) if count else {}
            if missing:
                stats["nonfinite"] = missing
            if stride > 1:
                stats["sampled"] = count
            summary["stats"] = stats
            head = sample.reshape(-1)[:MAX_NAMES] if hasattr(sample, "reshape") else sample.iloc[:MAX_NAMES]
            summary["preview"] = [number(item) for item in head.tolist()]
        except Exception:
            pass
        try:
            image = self.thumbnail(value, shape, summary["dtype"])
            if image is not None:
                summary["image"] = image
        except Exception:
            pass
        return summary

    def table(self, value, kind):
        """Summarize a data frame by its column names and types and its first rows."""
        rows, columns = (int(size) for size in value.shape)
        names = list(value.columns[:MAX_ITEMS])
        types = value.dtypes
        head = value.iloc[:MAX_ITEMS - 1, :MAX_ITEMS]
        return dict(kind="table", type=kind, shape=[rows, columns],
                    columns=[dict(name=clip(str(name), 40), dtype=str(types.iloc[index])) for index, name in enumerate(names)],
                    rows=[[clip(self.scalar(cell) if isinstance(cell, float) else str(cell), 40) for cell in row]
                          for row in head.itertuples(index=False, name=None)])

    def thumbnail(self, value, shape, dtype):
        if len(self.images) >= MAX_IMAGES:
            return None
        if len(shape) == 4:
            value, shape = value[0], shape[1:]
        if len(shape) == 2:
            layout, (height, width) = "hw", shape
        elif len(shape) == 3 and shape[2] in (1, 3, 4):
            layout, (height, width) = "hwc", shape[:2]
        elif len(shape) == 3 and shape[0] in (1, 3, 4):
            layout, (height, width) = "chw", shape[1:]
        else:
            return None
        if min(height, width) < 8:
            return None
        step = math.ceil(max(height, width) / THUMBNAIL)
        small = value[:, ::step, ::step] if layout == "chw" else value[::step, ::step]
        numpy = sys.modules.get("numpy")
        if numpy is not None:
            try:
                grid = numpy.asarray(small.cpu() if hasattr(small, "cpu") else small, dtype=numpy.float64)
            except Exception:
                grid = None
            if grid is not None and grid.ndim == len(shape):
                return self.encode(numpy, grid.transpose(1, 2, 0) if layout == "chw" else grid[..., None] if layout == "hw" else grid, dtype)
        return self.encode_lists(small.tolist(), layout, dtype)

    def encode_lists(self, rows, layout, dtype):
        """Encode nested lists in channel-first, channel-last, or single-channel layout without NumPy."""
        if layout == "chw":
            grid = [[[plane[y][x] for plane in rows] for x in range(len(rows[0][0]))] for y in range(len(rows[0]))]
        elif layout == "hwc":
            grid = rows
        else:
            grid = [[[cell] for cell in row] for row in rows]
        channels = 3 if len(grid[0][0]) >= 3 else 1
        cells = [float(cell) for row in grid for pixel in row for cell in pixel[:channels]]
        finite = [cell for cell in cells if math.isfinite(cell)]
        low, high = (min(finite), max(finite)) if finite else (0.0, 0.0)
        if dtype == "uint8":
            low, scale = 0.0, 1.0
        elif low >= 0 and high <= 1:
            low, scale = 0.0, 255.0
        else:
            scale = 255.0 / (high - low) if high > low else 0.0
        levels = bytes(round((cell - low) * scale) if math.isfinite(cell) else 0 for cell in cells)
        stride = len(grid[0]) * channels
        lines = [levels[start:start + stride] for start in range(0, len(levels), stride)]
        return self.store(png(lines, len(grid[0]), len(grid), channels))

    def encode(self, numpy, grid, dtype):
        """Scale an image grid of shape (height, width, channels) to bytes and store it as a PNG."""
        grid = grid[..., :3] if grid.shape[2] >= 3 else grid[..., :1]
        finite = numpy.isfinite(grid)
        low, high = (float(grid[finite].min()), float(grid[finite].max())) if finite.any() else (0.0, 0.0)
        if dtype == "uint8":
            low, scale = 0.0, 1.0
        elif low >= 0 and high <= 1:
            low, scale = 0.0, 255.0
        else:
            scale = 255.0 / (high - low) if high > low else 0.0
        levels = numpy.where(finite, numpy.rint((numpy.where(finite, grid, low) - low) * scale), 0).clip(0, 255).astype(numpy.uint8)
        return self.store(png([row.tobytes() for row in levels], levels.shape[1], levels.shape[0], levels.shape[2]))

    def picture(self, value, kind):
        width, height = value.size
        summary = dict(kind="array", type=kind, shape=[height, width, len(value.getbands())], dtype=value.mode)
        try:
            small = value.copy()
            small.thumbnail((THUMBNAIL, THUMBNAIL))
            small = small.convert("RGB")
            data, stride = small.tobytes(), small.size[0] * 3
            image = self.store(png([data[start:start + stride] for start in range(0, len(data), stride)], *small.size, 3))
            if image is not None:
                summary["image"] = image
        except Exception:
            pass
        return summary

    def store(self, data):
        key = sha256(data).digest()
        if key not in self.image_ids:
            if len(self.images) >= MAX_IMAGES:
                return None
            self.image_ids[key] = len(self.images)
            self.images.append("data:image/png;base64," + base64.b64encode(data).decode("ascii"))
        return self.image_ids[key]


def is_module(value):
    """Tell whether a value is a neural network module with named parameters."""
    return not isinstance(value, type) and callable(getattr(value, "named_parameters", None)) and callable(getattr(value, "state_dict", None))


def content_mark(value):
    """Return a token for the contents of an array: the version counter of a tensor or a checksum of sampled elements."""
    if hasattr(value, "detach"):
        return value._version
    if not hasattr(value, "tobytes"):
        return None
    # Only the longest axes are thinned out, so short ones such as color channels are always compared in full.
    strides, lengths = [1] * len(value.shape), list(value.shape)
    while math.prod(lengths) > MAX_MARK_CELLS:
        axis = lengths.index(max(lengths))
        strides[axis] *= 2
        lengths[axis] = math.ceil(value.shape[axis] / strides[axis])
    return zlib.crc32(value[tuple(slice(None, None, stride) for stride in strides)].tobytes())


def fingerprint(value, depth=0):
    """Return a cheap token that changes when a variable is rebound or its contents change in place."""
    if value is None or isinstance(value, (bool, int, float, complex)):
        return type(value), repr(value)
    if isinstance(value, str) and len(value) <= 64:
        return str, value
    identity = id(value)
    try:
        if isinstance(getattr(value, "shape", None), tuple):
            return identity, tuple(value.shape), content_mark(value)
        if is_module(value):
            return identity, tuple(parameter._version for _, parameter in islice(value.named_parameters(), MAX_MARK_ITEMS))
        size = len(value) if hasattr(value, "__len__") else None
        if depth >= 2:
            return identity, size
        if isinstance(value, (list, tuple, deque)):
            stride = math.ceil(size / MAX_MARK_ITEMS) if isinstance(value, (list, tuple)) and size else 1
            items = islice(value[::stride] if stride > 1 else value, MAX_MARK_ITEMS)
            return identity, size, tuple(fingerprint(item, depth + 1) for item in items)
        if isinstance(value, dict):
            return identity, size, tuple(fingerprint(item, depth + 1) for item in islice(value.values(), MAX_MARK_ITEMS))
        fields = getattr(value, "__dict__", None)
        if isinstance(fields, dict) and not isinstance(value, OPAQUE):
            return identity, size, tuple((name, fingerprint(item, depth + 1)) for name, item in islice(fields.items(), MAX_MARK_ITEMS))
        return identity, size
    except Exception:
        return identity, None


class Tee:
    def __init__(self, recorder, stream, name):
        self.recorder, self.stream, self.name = recorder, stream, name

    def write(self, text):
        self.recorder.capture(self.name, text)
        return self.stream.write(text)

    def __getattr__(self, name):
        return getattr(self.stream, name)


class Recorder:
    def __init__(self, root, max_events, max_calls):
        self.root = os.path.realpath(root)
        self.max_events, self.max_calls = max_events, max_calls
        self.values = Values()
        self.events, self.output, self.totals = [], [], {}
        self.own = os.path.realpath(__file__)
        self.paths = {}
        self.frames = {}
        self.state = threading.local()
        self.lock = threading.Lock()
        self.dropped = self.output_size = 0
        self.line_budget = MAX_LINE_STEPS
        self.statements = {}
        self.descriptions = {}
        self.sources = {}

    def source(self, filename):
        """Return the workspace-relative path of a recorded source file, or None."""
        if filename not in self.paths:
            path = None
            real = os.path.realpath(filename)
            if not filename.startswith("<") and real != self.own and real.startswith(self.root + os.sep):
                parts = Path(os.path.relpath(real, self.root)).parts
                if not any(part in SKIPPED_PARTS or part.startswith(".") for part in parts):
                    path = "/".join(parts)
            self.paths[filename] = path
        return self.paths[filename]

    def statement(self, filename, line):
        """Return the first line of the innermost statement that contains a line."""
        if filename not in self.statements:
            starts = {}
            try:
                tree = ast.parse("".join(linecache.getlines(filename)))
                spans = []
                for node in ast.walk(tree):
                    if isinstance(node, ast.stmt):
                        spans.append((node.lineno, node.end_lineno))
                    if not isinstance(node, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef)):
                        continue
                    doc = ast.get_docstring(node)
                    if doc:
                        # co_firstlineno includes decorators. Use a separate key for the module body.
                        start = None if node is tree else (node.decorator_list or [node])[0].lineno
                        summary = doc.split("\n\n", 1)[0]
                        self.descriptions[filename, start] = clip(" ".join(summary.split()), 280)
                for start, end in sorted(spans, key=lambda span: span[0] - span[1]):
                    for number in range(start, end + 1):
                        starts[number] = start
            except (SyntaxError, ValueError, RecursionError):
                pass
            self.statements[filename] = starts
        return self.statements[filename].get(line, line)

    def thread(self):
        state = self.state
        if not hasattr(state, "stack"):
            state.stack, state.skip = [], None
        return state

    def trace(self, frame, event, value):
        """Global trace function: start recording a call and return the tracer for its lines."""
        return self.enter(frame) if event == "call" else None

    def local(self, frame, event, value):
        if event == "line":
            self.step(frame)
        elif event == "exception":
            stack = self.state.stack
            if stack and stack[-1]["frame"] is frame:
                stack[-1]["exception"] = value
        elif event == "return":
            self.leave(frame, value)
        return self.local

    def unwind(self, frame, event, value):
        if event == "return":
            self.leave(frame, value)
        return self.unwind

    def enter(self, frame):
        code = frame.f_code
        path = self.source(code.co_filename)
        state = self.thread()
        # Class bodies, comprehensions, and imported module bodies are not steps; their callees join the enclosing call.
        inline = code.co_name.startswith("<") or not code.co_flags & NEWLOCALS
        if path is None or inline and (state.stack or code.co_name != "<module>"):
            return
        name = function_name(frame)
        with self.lock:
            count = self.totals[path, name] = self.totals.get((path, name), 0) + 1
            if state.skip is not None:
                return
            if count > self.max_calls or len(self.events) >= self.max_events:
                # Calls made inside an unrecorded call stay unrecorded so the stored tree has no gaps.
                state.skip = frame
                self.frames.pop(id(frame), None)
                self.dropped += 1
                frame.f_trace_lines = False
                return self.unwind
            parent = state.stack[-1] if state.stack else None
            event = dict(id=len(self.events), parent=parent["event"]["id"] if parent else None, depth=len(state.stack),
                         file=path, name=name, line=code.co_firstlineno, site=parent["frame"].f_lineno if parent else None,
                         args=[], result=None, changed=[], locals=[], lines=[], ms=0.0)
            self.events.append(event)
        if threading.current_thread() is not threading.main_thread():
            event["thread"] = threading.current_thread().name
        arity = code.co_argcount + code.co_kwonlyargcount + bool(code.co_flags & VARARGS) + bool(code.co_flags & VARKEYWORDS)
        scope = frame.f_locals
        event["args"] = [dict(name=argument, value=self.values.describe(scope[argument]))
                         for argument in code.co_varnames[:arity][:2 * MAX_NAMES] if argument in scope]
        self.frames[id(frame)] = event
        seen = {name: fingerprint(item) for name, item in scope.items()}
        state.stack.append(dict(frame=frame, event=event, started=time.perf_counter(), line=None, repeats=0, seen=seen))
        if self.line_budget <= 0:
            frame.f_trace_lines = False
        return self.local

    def step(self, frame):
        """Record which local variables the line that just finished changed."""
        stack = self.state.stack
        if not stack or stack[-1]["frame"] is not frame:
            return
        entry = stack[-1]
        # A line after an exception means this call handled it.
        entry.pop("exception", None)
        line = self.statement(frame.f_code.co_filename, frame.f_lineno)
        if line == entry["line"]:
            # A loop inside one statement, such as a comprehension, reports the statement once per iteration.
            entry["repeats"] += 1
            return
        self.finish_line(entry)
        entry["line"], entry["repeats"] = line, 0

    def finish_line(self, entry):
        line, event, frame = entry["line"], entry["event"], entry["frame"]
        if line is None:
            return
        if len(event["lines"]) >= MAX_LINES or self.line_budget <= 0:
            # Stop line events for this call so that a long loop runs at nearly full speed.
            event["linesTruncated"] = True
            frame.f_trace_lines = False
            return
        self.line_budget -= 1
        changes, seen = [], entry["seen"]
        for name, item in frame.f_locals.items():
            if name.startswith("__") or isinstance(item, OPAQUE):
                continue
            mark = fingerprint(item)
            if seen.get(name) != mark:
                seen[name] = mark
                if len(changes) < MAX_NAMES:
                    changes.append(dict(name=name, value=self.values.describe(item)))
        step = dict(line=line, changes=changes)
        if entry["repeats"]:
            step["times"] = entry["repeats"] + 1
        event["lines"].append(step)
        lines = self.sources.setdefault(event["file"], {})
        if str(line) not in lines:
            lines[str(line)] = clip(linecache.getline(frame.f_code.co_filename, line).strip(), 120)

    def leave(self, frame, value):
        state = self.thread()
        if state.skip is frame:
            state.skip = None
        elif state.stack and state.stack[-1]["frame"] is frame:
            self.finish_line(state.stack[-1])
            entry = state.stack.pop()
            event, started = entry["event"], entry["started"]
            start = None if event["name"] == "<module>" else event["line"]
            description = self.descriptions.get((frame.f_code.co_filename, start))
            if description:
                event["description"] = description
            event["ms"] = round((time.perf_counter() - started) * 1000, 3)
            # Without line events a handled exception cannot be told apart, so only traced calls are marked here.
            if entry.get("exception") and frame.f_trace_lines:
                kind, error = entry["exception"][:2]
                event["raised"] = True
                event["exception"] = clip(f"{kind.__name__}: {error}" if str(error) else kind.__name__, 200)
            event["result"] = self.values.describe(value)
            scope, seen = frame.f_locals, set()
            for argument in event["args"]:
                seen.add(argument["name"])
                after = self.values.describe(scope[argument["name"]]) if argument["name"] in scope else argument["value"]
                if after != argument["value"]:
                    event["changed"].append(dict(name=argument["name"], value=after))
            names = [name for name, item in scope.items()
                     if name not in seen and not name.startswith("_") and not isinstance(item, OPAQUE)]
            event["locals"] = [dict(name=name, value=self.values.describe(scope[name])) for name in names[:MAX_NAMES]]

    def capture(self, stream, text):
        if not isinstance(text, str) or not text:
            return
        stack = getattr(self.state, "stack", None)
        event = stack[-1]["event"]["id"] if stack else None
        with self.lock:
            text = text[:MAX_OUTPUT - self.output_size]
            self.output_size += len(text)
            # A replay shows a chunk once it reaches the last call that had started when the text was written.
            chunk = dict(event=event, after=len(self.events) - 1, stream=stream, text=text)
            last = self.output[-1] if self.output else None
            if last and all(last[key] == chunk[key] for key in ("event", "after", "stream")):
                last["text"] += text
            elif text:
                self.output.append(chunk)

    def run(self, script, arguments):
        """Run the script as __main__ and return the recorded trace."""
        started = time.perf_counter()
        status, error, code = "completed", None, 0
        stdout, stderr = sys.stdout, sys.stderr
        here = os.path.dirname(os.path.abspath(__file__))
        sys.argv = [script, *arguments]
        sys.path[:] = [os.path.dirname(script), *(path for path in sys.path if os.path.abspath(path or os.getcwd()) != here)]
        sys.stdout, sys.stderr = Tee(self, stdout, "stdout"), Tee(self, stderr, "stderr")
        threading.settrace(self.trace)
        sys.settrace(self.trace)
        try:
            runpy.run_path(script, run_name="__main__")
        except SystemExit as exc:
            sys.settrace(None)
            code = exc.code if isinstance(exc.code, int) else 0 if exc.code is None else 1
            if isinstance(exc.code, str):
                print(exc.code, file=sys.stderr)
            if code:
                status, error = "failed", dict(self.failure(exc), message=f"The script exited with status {code}.")
        except BaseException as exc:
            sys.settrace(None)
            status, code, error = "failed", 1, self.failure(exc)
            traceback.print_exception(exc)
        finally:
            sys.settrace(None)
            threading.settrace(None)
            sys.stdout, sys.stderr = stdout, stderr
        return dict(version=VERSION, id=secrets.token_hex(5), command=[self.source(script) or os.path.basename(script), *arguments],
                    recordedAt=datetime.now(timezone.utc).isoformat(timespec="seconds"), python=platform.python_version(),
                    status=status, error=error, exitCode=code, durationMs=round((time.perf_counter() - started) * 1000, 1),
                    events=self.events, sources=self.sources, output=self.output, images=self.values.images,
                    totals=[dict(file=file, name=name, count=count) for (file, name), count in self.totals.items()],
                    dropped=self.dropped, limits=dict(events=self.max_events, calls=self.max_calls))

    def failure(self, exc):
        """Describe an uncaught exception and mark the recorded calls it passed through."""
        error = dict(type=type(exc).__name__, message=clip(str(exc), 400), file=None, line=None, event=None)
        step = exc.__traceback__
        while step:
            frame = step.tb_frame
            path = self.source(frame.f_code.co_filename)
            if path:
                error.update(file=path, line=step.tb_lineno)
                # A traceback keeps its frames alive, so the latest call recorded for a frame id belongs to that frame.
                event = self.frames.get(id(frame))
                if event and (event["file"], event["name"]) == (path, function_name(frame)):
                    event["raised"] = True
                    error["event"] = event["id"]
            step = step.tb_next
        return error


def size_of(value):
    return len(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def fit(trace, budget=MAX_TRACE_BYTES):
    """Drop line steps, then locals, from the latest calls until the trace fits the byte budget."""
    size = size_of(trace)
    if size <= budget:
        return size
    trace["trimmed"] = True
    size = size_of(trace)
    for key in ("lines", "locals"):
        for event in reversed(trace["events"]):
            if size <= budget:
                return size
            if event[key]:
                before = size_of(event)
                event[key] = []
                event["linesTruncated" if key == "lines" else "localsDropped"] = True
                size += size_of(event) - before
    return size


def function_name(frame):
    code = frame.f_code
    name = getattr(code, "co_qualname", None)
    if name is None:
        # Python 3.10 has no qualified code names, so methods take the class of their first argument.
        owner = frame.f_locals.get(code.co_varnames[0]) if code.co_argcount and code.co_varnames[0] in ("self", "cls") else None
        owner = owner if isinstance(owner, type) or owner is None else type(owner)
        name = f"{owner.__qualname__}.{code.co_name}" if owner else code.co_name
    return name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd(), help="Workspace whose source files are recorded.")
    parser.add_argument("--output", type=Path, required=True, help="Path of the trace JSON to write.")
    parser.add_argument("--max-events", type=int, default=5000, help="Recorded calls per run.")
    parser.add_argument("--max-calls", type=int, default=200, help="Recorded calls per function.")
    parser.add_argument("script", type=Path, help="Python script to run.")
    parser.add_argument("arguments", nargs=argparse.REMAINDER, help="Arguments passed to the script.")
    args = parser.parse_args()
    script = args.script.resolve()
    if not script.is_file():
        parser.error(f"{args.script} is not a file.")
    output = args.output.resolve()
    trace = Recorder(args.root, args.max_events, args.max_calls).run(str(script), args.arguments)
    fit(trace)
    output.parent.mkdir(parents=True, exist_ok=True)
    partial = output.with_name(output.name + ".partial")
    with partial.open("w", encoding="utf-8") as handle:
        json.dump(trace, handle, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    os.replace(partial, output)
    print(f"Recorded {len(trace['events'])} calls from {trace['command'][0]} ({trace['status']}).", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
