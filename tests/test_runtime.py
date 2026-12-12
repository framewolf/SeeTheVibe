import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
import unittest.mock

from indexer import Index
from runtime import Runtime
from tracer import Values, fingerprint, fit, size_of
from workspace import RequestError, Workspace

PROJECT = Path(__file__).resolve().parents[1]
EXAMPLE = PROJECT / "examples" / "pipeline"
VISION_EXAMPLE = PROJECT / "examples" / "policy"

try:
    import numpy
except ImportError:
    numpy = None
try:
    import torch
except ImportError:
    torch = None
try:
    from PIL import Image as pillow
except ImportError:
    pillow = None
try:
    import pandas
except ImportError:
    pandas = None


def record(root, script, *arguments, limits=()):
    """Trace one script run and return the stored trace."""
    output = root / ".seethevibe" / "trace.json"
    subprocess.run([sys.executable, str(PROJECT / "tracer.py"), "--root", str(root), "--output", str(output), *limits,
                    str(root / script), *arguments], cwd=root, check=True, capture_output=True)
    return json.loads(output.read_text(encoding="utf-8"))


class TemporaryWorkspace(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()

    def write(self, name, text):
        (self.root / name).write_text(text, encoding="utf-8")


class TracerTests(TemporaryWorkspace):
    def test_example_run_records_the_call_tree_with_values_and_output(self):
        shutil.copytree(EXAMPLE, self.root, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".seethevibe", "__pycache__"))
        trace = record(self.root, "main.py", "--epochs", "8")
        events = trace["events"]
        names = [event["name"] for event in events]
        self.assertEqual((trace["status"], trace["command"], trace["dropped"]), ("completed", ["main.py", "--epochs", "8"], 0))
        self.assertEqual(names[:3], ["<module>", "main", "load_csv"])
        self.assertEqual(names.count("EarlyStopping.step"), 8)
        for event in events[1:]:
            self.assertLess(event["parent"], event["id"])
            self.assertEqual(event["depth"], events[event["parent"]]["depth"] + 1)
        normalize = events[names.index("normalize")]
        self.assertEqual((normalize["file"], events[normalize["parent"]]["name"]), ("preprocess.py", "main"))
        self.assertEqual(normalize["args"][0]["value"]["shape"], [96, 4])
        self.assertAlmostEqual(normalize["result"]["items"][0]["stats"]["mean"], 0, places=6)
        step = [event for event in events if event["name"] == "EarlyStopping.step"][0]
        fields = {field["name"]: field["value"]["text"] for field in step["changed"][0]["value"]["fields"]}
        self.assertEqual((step["changed"][0]["name"], fields["stale"]), ("self", "0"))
        self.assertNotEqual(fields["best"], "inf")
        history = events[names.index("train_loop")]["result"]["items"][1]
        self.assertEqual(len(history["series"]), 8)
        report = [event["id"] for event in events if event["name"] == "report"]
        self.assertIn("8 epochs", trace["output"][-1]["text"])
        self.assertTrue(all(chunk["after"] >= (chunk["event"] or 0) for chunk in trace["output"]))
        self.assertEqual(events[report[0]]["site"], 36)

        # How often a comprehension reports its line depends on the Python version, so only repetition is checked.
        normalize_steps = [(step["line"], step.get("times", 1) > 1, [change["name"] for change in step["changes"]]) for step in normalize["lines"]]
        self.assertEqual(normalize_steps[:4], [(6, False, []), (7, False, ["columns"]), (8, True, ["means"]), (9, True, ["deviations"])])
        self.assertEqual(trace["sources"]["preprocess.py"]["8"], "means = [sum(column) / len(column) for column in columns]")
        loop = events[names.index("train_loop")]
        first_epoch = [step for step in loop["lines"] if step["line"] == 32][0]
        self.assertEqual([change["name"] for change in first_epoch["changes"]], ["weights"])
        self.assertEqual(first_epoch["changes"][0]["value"]["length"], 5)
        stop = [step for step in events if step["name"] == "EarlyStopping.step"][0]["lines"]
        self.assertEqual([(step["line"], [change["name"] for change in step["changes"]]) for step in stop], [(13, []), (14, ["self"]), (15, []), (18, [])])
        loader = events[names.index("load_csv")]
        self.assertEqual((len(loader["lines"]), loader["linesTruncated"]), (400, True))

    def test_failed_run_keeps_the_trace_and_marks_the_raising_call(self):
        self.write("main.py", "def parse(text):\n    return int(text)\n\n\ndef load():\n    return parse('n/a')\n\n\nload()\n")
        trace = record(self.root, "main.py")
        error = trace["error"]
        self.assertEqual((trace["status"], trace["exitCode"], error["type"]), ("failed", 1, "ValueError"))
        self.assertEqual((error["file"], error["line"], trace["events"][error["event"]]["name"]), ("main.py", 2, "parse"))
        self.assertEqual([event.get("raised", False) for event in trace["events"]], [True, True, True])
        self.assertEqual(trace["events"][2]["exception"], "ValueError: invalid literal for int() with base 10: 'n/a'")
        self.assertIn("ValueError", "".join(chunk["text"] for chunk in trace["output"] if chunk["stream"] == "stderr"))

    def test_handled_exceptions_mark_only_the_calls_they_left(self):
        self.write("main.py", "def risky(value):\n    if value % 7 == 0:\n        raise ValueError(value)\n    return value\n\n\n"
                              "def guarded(values):\n    total = 0\n    for value in values:\n        try:\n            total += risky(value)\n"
                              "        except ValueError:\n            total -= 1\n    return total\n\n\n"
                              "def busy(rounds):\n    total = 0\n    for index in range(rounds):\n        total += index % 3\n    return total\n\n\n"
                              "print(guarded(range(15)), busy(200_000))\n")
        trace = record(self.root, "main.py")
        risky = [event for event in trace["events"] if event["name"] == "risky"]
        guarded = next(event for event in trace["events"] if event["name"] == "guarded")
        busy = next(event for event in trace["events"] if event["name"] == "busy")
        self.assertEqual([event.get("exception") for event in risky if event.get("raised")], ["ValueError: 0", "ValueError: 7", "ValueError: 14"])
        self.assertNotIn("raised", guarded)
        self.assertEqual((trace["status"], len(busy["lines"]), busy["linesTruncated"], busy["result"]["text"]), ("completed", 400, True, "199999"))
        self.assertEqual(trace["output"][0]["text"], "81 199999\n")

    def test_call_limit_drops_details_and_keeps_totals(self):
        self.write("main.py", "def inner(value):\n    return value\n\n\ndef square(value):\n    return inner(value) ** 2\n\n\n"
                              "total = sum(square(value) for value in range(50))\nprint(total)\n")
        trace = record(self.root, "main.py", limits=["--max-calls", "5"])
        names = [event["name"] for event in trace["events"]]
        totals = {row["name"]: row["count"] for row in trace["totals"]}
        self.assertEqual((names.count("square"), names.count("inner"), trace["dropped"]), (5, 5, 45))
        self.assertEqual((totals["square"], totals["inner"]), (50, 50))
        self.assertEqual(trace["output"][0]["text"], "40425\n")

    def changes(self, trace, name):
        event = next(event for event in trace["events"] if event["name"] == name)
        return [[change["name"] for change in step["changes"]] for step in event["lines"]]

    def test_in_place_changes_of_containers_and_attributes_are_recorded(self):
        self.write("main.py", "class Box:\n    def __init__(self):\n        self.items = [1, 2]\n\n\ndef edit(box):\n    items = [1, 2, 3]\n"
                              "    items[0] = 5\n    table = {'a': 1}\n    table['a'] = 2\n    box.items[1] = 9\n    same = items[1]\n    return table\n\n\nedit(Box())\n")
        self.assertEqual(self.changes(record(self.root, "main.py"), "edit"), [["items"], ["items"], ["table"], ["table"], ["box"], ["same"], []])

    @unittest.skipUnless(numpy, "NumPy is not installed.")
    def test_in_place_array_updates_are_recorded(self):
        self.write("main.py", "import numpy as np\n\n\ndef edit(w):\n    w -= 0.5\n    layers = [np.zeros(2), np.zeros(2)]\n    layers[1][0] = 7\n"
                              "    total = w.sum()\n    return total\n\n\nedit(np.ones(4))\n")
        self.assertEqual(self.changes(record(self.root, "main.py"), "edit"), [["w"], ["layers"], ["layers"], ["total"], []])

    @unittest.skipUnless(numpy, "NumPy is not installed.")
    def test_large_arrays_are_compared_in_every_channel(self):
        frame = numpy.zeros((480, 640, 3), dtype=numpy.uint8)
        for channel in range(3):
            before = fingerprint(frame)
            frame[..., channel] = 9
            self.assertNotEqual(fingerprint(frame), before)
        self.assertEqual(fingerprint(numpy.array(3.0))[1], ())

    @unittest.skipUnless(torch, "PyTorch is not installed.")
    def test_an_optimizer_step_changes_the_model_weights(self):
        self.write("main.py", "import torch\n\n\ndef train(net):\n    optimizer = torch.optim.SGD(net.parameters(), lr=0.1)\n    net(torch.ones(2, 3)).sum().backward()\n"
                              "    optimizer.step()\n    return None\n\n\ntrain(torch.nn.Linear(3, 1))\n")
        trace = record(self.root, "main.py")
        self.assertEqual(self.changes(trace, "train"), [["optimizer"], [], ["net"], []])
        net = next(event for event in trace["events"] if event["name"] == "train")["changed"][0]
        self.assertEqual([field["name"] for field in net["value"]["fields"]][-2:], ["weight", "bias"])

    def test_imports_and_class_bodies_are_not_calls(self):
        self.write("helper.py", "class Scale:\n    factor = 2\n\n    def apply(self, value):\n        return value * self.factor\n")
        self.write("main.py", "from helper import Scale\n\nprint(Scale().apply(21))\n")
        trace = record(self.root, "main.py")
        self.assertEqual([(event["file"], event["name"]) for event in trace["events"]], [("main.py", "<module>"), ("helper.py", "Scale.apply")])


    @unittest.skipUnless(numpy, "NumPy is not installed.")
    def test_vision_example_records_one_thumbnail_per_distinct_array(self):
        shutil.copytree(VISION_EXAMPLE, self.root, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".seethevibe", "__pycache__"))
        trace = record(self.root, "main.py", "--steps", "2")
        names = [event["name"] for event in trace["events"]]
        crop = trace["events"][names.index("crop")]
        attention = trace["events"][names.index("Policy.attention")]
        self.assertEqual(names[:6], ["<module>", "main", "Policy.__init__", "observe", "render", "crop"])
        self.assertEqual((crop["args"][0]["value"]["shape"], crop["result"]["shape"]), ([120, 160, 3], [96, 160, 3]))
        self.assertNotEqual(crop["args"][0]["value"]["image"], crop["result"]["image"])
        self.assertEqual((attention["args"][1]["value"]["dtype"], attention["result"]["shape"]), ("float32", [32, 32]))
        render = trace["events"][names.index("render")]
        painted = [change["value"]["image"] for step in render["lines"] for change in step["changes"] if change["name"] == "frame"]
        self.assertTrue({10, 11, 12, 14} <= {step["line"] for step in render["lines"] if any(change["name"] == "frame" for change in step["changes"])})
        self.assertEqual(painted[-1], render["result"]["image"])
        self.assertEqual(len(trace["images"]), len(set(trace["images"])))
        self.assertEqual([chunk["text"] for chunk in trace["output"]], ["step 0  steer -1.06\n", "step 1  steer -0.85\n"])


class ValuesTests(unittest.TestCase):
    def test_summaries_are_bounded_and_json_safe(self):
        class Stopper:
            def __init__(self):
                self.best, self.stale, self._hidden = float("inf"), 3, "x" * 500

        values = Values()
        series = values.describe([1.0, float("nan"), 3.0] * 200)
        table = values.describe([[1, 2.5], [3, 4.5]])
        mixed = values.describe({"name": "run", "sizes": (1, "two"), "deep": [[["too", "deep"]]]})
        stopper = values.describe(Stopper())
        json.dumps([series, table, mixed, stopper], allow_nan=False)
        self.assertEqual((series["length"], len(series["series"]), series["stats"]), (600, 60, dict(min=1.0, max=3.0, mean=2.0, nonfinite=200)))
        self.assertIsNone(series["series"][1])
        self.assertEqual((table["shape"], table["rows"]), ([2, 2], [[1, 2.5], [3, 4.5]]))
        self.assertEqual(mixed["entries"][1]["value"]["items"][1], dict(kind="text", type="str", text="two", length=3))
        self.assertNotIn("items", mixed["entries"][2]["value"]["items"][0])
        self.assertEqual([field["name"] for field in stopper["fields"]], ["best", "stale", "_hidden"])
        self.assertEqual(stopper["fields"][0]["value"]["text"], "inf")
        self.assertEqual(len(stopper["fields"][2]["value"]["text"]), 160)

    @unittest.skipUnless(numpy, "NumPy is not installed.")
    def test_arrays_report_statistics_and_image_thumbnails(self):
        values = Values()
        frame = numpy.zeros((3, 120, 200), dtype=numpy.float32)
        frame[0, :60] = 1.0
        image = values.describe(frame)
        batch = values.describe(frame[None].repeat(2, axis=0))
        weights = values.describe(numpy.array([[1.0, numpy.nan], [3.0, 4.0]]))
        self.assertEqual((image["shape"], image["dtype"], image["stats"]), ([3, 120, 200], "float32", dict(min=0.0, max=1.0, mean=number_of(1 / 6))))
        self.assertEqual((image["image"], batch["image"], len(values.images)), (0, 0, 1))
        self.assertTrue(values.images[0].startswith("data:image/png;base64,iVBORw0KGgo"))
        self.assertEqual((weights["stats"]["nonfinite"], weights["preview"], "image" in weights), (1, [1.0, None, 3.0, 4.0], False))
        self.assertEqual(values.describe(numpy.float32(0.5)), dict(kind="scalar", type="numpy.float32", text="0.5"))
        json.dumps([image, batch, weights], allow_nan=False)

    @unittest.skipUnless(pandas, "pandas is not installed.")
    def test_data_frames_show_columns_and_first_rows(self):
        frame = pandas.DataFrame({"area": [95.2, 151.1] * 5, "city": ["Daejeon", "Seoul"] * 5})
        table = Values().describe(frame)
        series = Values().describe(frame["area"])
        self.assertEqual((table["kind"], table["shape"], table["columns"][1]), ("table", [10, 2], dict(name="city", dtype="object")))
        self.assertEqual(table["rows"][:2], [["95.2", "Daejeon"], ["151.1", "Seoul"]])
        self.assertEqual((series["kind"], series["preview"][:2], series["stats"]["max"]), ("array", [95.2, 151.1], 151.1))
        json.dumps([table, series], allow_nan=False)

    @unittest.skipUnless(numpy, "NumPy is not installed.")
    def test_array_thumbnails_match_the_plain_python_encoder(self):
        frame = numpy.linspace(-3, 5, 3 * 40 * 50, dtype=numpy.float32).reshape(3, 40, 50)
        frame[1, 5, 5] = numpy.nan
        cases = [(frame, "chw", frame.transpose(1, 2, 0), "float32"), (frame.transpose(1, 2, 0), "hwc", frame.transpose(1, 2, 0), "float32"),
                 (frame[0], "hw", frame[0][..., None], "float32"), (frame[0] / 8 + .5, "hw", (frame[0] / 8 + .5)[..., None], "float32"),
                 ((frame[0] > 0).astype(numpy.uint8) * 255, "hw", ((frame[0] > 0).astype(numpy.uint8) * 255)[..., None], "uint8")]
        for value, layout, grid, dtype in cases:
            fast, plain = Values(), Values()
            fast.encode(numpy, grid.astype(numpy.float64), dtype)
            plain.encode_lists(value.tolist(), layout, dtype)
            self.assertEqual(fast.images, plain.images, layout)
        values = Values()
        self.assertEqual(values.describe(frame)["image"], 0)

    def test_images_stop_at_the_limit(self):
        values = Values()
        values.images = ["data:image/png;base64,"] * 256
        self.assertNotIn("image", values.describe(numpy.zeros((32, 32)) if numpy else [0]))

    @unittest.skipUnless(numpy, "NumPy is not installed.")
    def test_large_arrays_are_summarized_from_a_strided_sample(self):
        large = Values().describe(numpy.arange(2_000_000, dtype=numpy.float32).reshape(1000, 2000).T)
        self.assertEqual(large["stats"]["sampled"], 500_000)
        self.assertEqual((large["stats"]["min"], large["preview"][:2]), (0.0, [0.0, 4000.0]))
        self.assertLess(abs(large["stats"]["mean"] - 999_999) / 999_999, 0.01)
        self.assertNotIn("sampled", Values().describe(numpy.ones((1000, 1000)))["stats"])


    def test_tensors_pictures_and_failing_objects_are_summarized(self):
        class Broken:
            def __repr__(self):
                raise RuntimeError("no text")

            def __len__(self):
                raise RuntimeError("no length")

        values = Values()
        broken = values.describe([Broken()])
        self.assertEqual((broken["length"], broken["items"][0]["kind"], broken["items"][0]["fields"]), (1, "object", []))
        self.assertTrue(broken["items"][0]["type"].endswith(".Broken"))
        if torch:
            batch = values.describe(torch.rand(2, 3, 40, 60, requires_grad=True))
            self.assertEqual((batch["type"], batch["shape"], batch["dtype"], "image" in batch), ("torch.Tensor", [2, 3, 40, 60], "float32", True))
            self.assertEqual(values.describe(torch.tensor(1.5)), dict(kind="scalar", type="torch.Tensor", text="1.5"))
            self.assertEqual(values.describe(torch.tensor([1.0, float("nan")]))["stats"], dict(min=None, max=None, mean=None, nonfinite=1))
            self.assertEqual(values.describe(torch.empty(0, 3))["stats"], {})
        if pillow:
            picture = values.describe(pillow.new("RGBA", (300, 120), (200, 30, 30, 255)))
            self.assertEqual((picture["shape"], picture["dtype"], "image" in picture), ([120, 300, 4], "RGBA", True))
        json.dumps([broken, values.images], allow_nan=False)


def number_of(value):
    return float(f"{value:.6g}")


class FitTests(unittest.TestCase):
    def test_latest_calls_lose_line_steps_then_locals_until_the_trace_fits(self):
        heavy = dict(kind="text", type="str", text="x" * 100, length=100)
        events = [dict(id=index, lines=[dict(line=1, changes=[dict(name="text", value=heavy)])] * 5,
                       locals=[dict(name="text", value=heavy)] * 3) for index in range(10)]
        trace = dict(events=events)
        whole = size_of(trace)
        size = fit(trace, budget=whole - 2_000)
        self.assertEqual((size, trace["trimmed"]), (size_of(trace), True))
        self.assertLessEqual(size, whole - 2_000)
        self.assertEqual([bool(event["lines"]) for event in events], [True] * 7 + [False] * 3)
        self.assertTrue(all(event["locals"] for event in events))
        self.assertTrue(events[-1]["linesTruncated"])
        fit(trace, budget=1_000)
        self.assertEqual(([bool(event["lines"]) for event in events], events[0]["localsDropped"]), ([False] * 10, True))


class RuntimeTests(TemporaryWorkspace):
    def setUp(self):
        super().setUp()
        shutil.copytree(EXAMPLE, self.root, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".seethevibe", "__pycache__"))
        self.workspace = Workspace(self.root, self.root / ".codeboarding" / "analysis.json")
        self.runtime = Runtime(self.workspace, self.root / ".seethevibe" / "trace.json", "main.py --epochs 6")

    def test_recorded_calls_link_to_the_index_and_attach_as_chat_context(self):
        self.assertEqual(self.runtime.snapshot(), dict(available=False, canRun=True, command="main.py --epochs 6"))
        run = self.runtime.record()
        events = {event["name"]: event for event in reversed(run["events"])}
        components = {node["title"]: node["scope"] for node in self.workspace.analysis.graph("root", "components")["nodes"]}
        self.assertEqual((run["available"], run["status"], run["stale"]), (True, "completed", False))
        self.assertEqual((events["EarlyStopping.step"]["symbol"], events["EarlyStopping.step"]["owners"]),
                         ("symbol:early_stopping.EarlyStopping.step", [components["Train"]]))
        self.assertEqual((events["<module>"]["symbol"], events["<module>"]["owners"]), (None, [components["Entry point"]]))
        self.assertIn(events["report"]["symbol"], self.workspace.analysis.elements)
        self.assertIn(dict(file="train.py", name="predict", count=13, symbol="symbol:train.predict",
                           owners=[components["Train"]], indexed=True), run["totals"])
        step = events["EarlyStopping.step"]
        annotations, _ = self.workspace.context([dict(id=f"trace:{run['stamp']}:{step['id']}", note="Why does it stop?")])
        self.assertEqual((annotations[0]["kind"], annotations[0]["note"]), ("step", "Why does it stop?"))
        self.assertIn("Called from train_loop at train.py:37.", annotations[0]["detail"])
        self.assertIn("Arguments: self = early_stopping.EarlyStopping(patience=5", annotations[0]["detail"])
        self.assertEqual([(excerpt["path"], excerpt["name"]) for excerpt in annotations[0]["excerpts"]],
                         [("early_stopping.py", "early_stopping.EarlyStopping.step"), ("train.py", "Call site · train_loop")])
        self.assertIn("Line by line, after each statement ran:\n  line 14: self = early_stopping.EarlyStopping(", annotations[0]["detail"])

        self.runtime.record()
        with self.assertRaises(RequestError) as older:
            self.workspace.context([dict(id=f"trace:{run['stamp']}:{step['id']}", note="")])
        self.assertEqual(older.exception.status, 409)

    def test_recording_again_compares_with_the_last_run_that_behaved_differently(self):
        self.assertIsNone(self.runtime.record()["comparison"])
        self.assertIsNone(self.runtime.record()["comparison"])
        source = self.root / "train.py"
        source.write_text(source.read_text().replace("stop = stopper.step(loss)", "stop = False"))
        for _ in range(2):
            comparison = self.runtime.record()["comparison"]
            self.assertEqual(comparison["calls"], [dict(file="early_stopping.py", name="EarlyStopping.step", before=6, after=0)])
            self.assertEqual((comparison["edited"], comparison["status"]), (["train.py"], ["completed", "completed"]))
        source.write_text(source.read_text().replace("stop = False", "stop = check(loss)") + "\n\ndef check(loss):\n    return loss < 0\n")
        restarted = Runtime(self.workspace, self.runtime.trace_path, "main.py --epochs 6")
        self.assertEqual(restarted.record()["comparison"]["calls"], [dict(file="train.py", name="check", before=0, after=6)])

    def test_snapshot_reports_edited_sources_and_survives_an_index_reload(self):
        self.runtime.record()
        source = self.root / "train.py"
        later = self.runtime.trace_path.stat().st_mtime_ns + 5_000_000_000
        os.utime(source, ns=(later, later))
        self.workspace.reload()
        run = self.runtime.snapshot()
        self.assertTrue(run["stale"])
        self.assertIn(f"trace:{run['stamp']}:0", self.workspace.analysis.elements)

    @unittest.skipUnless(hasattr(signal, "SIGKILL"), "SIGKILL is not available on this platform.")
    def test_a_run_that_ends_the_process_keeps_the_previous_trace_and_reports_why(self):
        self.runtime.record()
        previous = self.runtime.trace_path.read_bytes()
        self.write("quit.py", "import os\nprint('bye', flush=True)\nos._exit(0)\n")
        self.write("killed.py", "import os, signal\nos.kill(os.getpid(), signal.SIGKILL)\n")
        for script, message in (("quit.py", "os._exit"), ("killed.py", "signal 9")):
            self.runtime.command = [script]
            with self.assertRaises(RequestError) as ended:
                self.runtime.record()
            self.assertIn(message, str(ended.exception))
        self.assertEqual(self.runtime.trace_path.read_bytes(), previous)

    def write(self, name, text):
        (self.root / name).write_text(text, encoding="utf-8")

    def test_unreadable_trace_and_missing_command_are_reported(self):
        self.runtime.trace_path.parent.mkdir()
        self.runtime.trace_path.write_text('{"version": 1, "events": [{"id": 3}]}', encoding="utf-8")
        with self.assertRaises(RequestError) as unreadable:
            self.runtime.snapshot()
        self.assertEqual(unreadable.exception.status, 422)
        with self.assertRaises(RequestError) as missing:
            Runtime(self.workspace, self.runtime.trace_path).record()
        self.assertEqual(missing.exception.status, 409)


class IndexerTests(unittest.TestCase):
    def test_example_indexes_match_their_sources(self):
        for example in (EXAMPLE, VISION_EXAMPLE):
            stored = json.loads((example / ".codeboarding" / "analysis.json").read_text(encoding="utf-8"))
            built = Index(example).build(json.loads((example / "components.json").read_text(encoding="utf-8")))
            built = json.loads(json.dumps(built))
            stored.pop("metadata")
            built.pop("metadata")
            self.assertEqual(built, stored)
        stored = json.loads((EXAMPLE / ".codeboarding" / "analysis.json").read_text(encoding="utf-8"))
        self.assertIn(["train.train_loop", "early_stopping.EarlyStopping.step", [[37, 15]], ""], stored["edges"])
        self.assertNotIn("main.report", {edge[1] for edge in stored["edges"]})


if __name__ == "__main__":
    unittest.main()
