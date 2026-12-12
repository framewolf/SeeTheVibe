import csv
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from analyze_log import read, summarize
import analyze_log
from study import StudyLog
from workspace import RequestError

SESSION = "0d6f4c52-5a7e-4f0e-9a4d-0c9b1a2f3e4d"


class StudyLogTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name) / "logs"

    def test_events_are_appended_per_session_and_message_text_is_optional(self):
        quiet, verbose = StudyLog(self.folder), StudyLog(self.folder / "text", messages=True)
        send = dict(type="send", at=1000, data=dict(length=5, text="hello", kinds=["step", "file"], retry=False))
        quiet.append(dict(session=SESSION, events=[send]))
        quiet.append(dict(session=SESSION, events=[dict(type="reply", at=2500, data=dict(ms=1500, proposals=1))]))
        verbose.append(dict(session=SESSION, events=[send]))
        rows = [json.loads(line) for line in (self.folder / f"{SESSION}.jsonl").read_text().splitlines()]
        self.assertEqual([row["type"] for row in rows], ["send", "reply"])
        self.assertNotIn("text", rows[0])
        self.assertEqual((rows[0]["kinds"], rows[1]["ms"]), (["step", "file"], 1500))
        self.assertEqual(json.loads((self.folder / "text" / f"{SESSION}.jsonl").read_text())["text"], "hello")

    def test_invalid_batches_are_rejected_without_writing(self):
        log = StudyLog(self.folder)
        for body in (dict(session="../x", events=[dict(type="send", at=1)]), dict(session=SESSION, events=[]),
                     dict(session=SESSION, events=[dict(type="shell", at=1)]), dict(session=SESSION, events=[dict(type="send")]),
                     dict(session=SESSION, events=[dict(type="send", at=1, data={"a b": 1})]),
                     dict(session=SESSION, events=[dict(type="send", at=1, data={"value": {"nested": 1}})])):
            with self.assertRaises(RequestError):
                log.append(body)
        self.assertEqual(list(self.folder.iterdir()), [])


class SummaryTests(unittest.TestCase):
    def test_session_measures(self):
        seconds = lambda value: int(value * 1000)
        rows = [
            dict(type="session", at=0, participant="P01", task="T1", condition="replay", replay=True, session=SESSION, iso="2026-12-15T10:00:00Z"),
            dict(type="run-mode", at=seconds(5), shown=True), dict(type="record", at=seconds(10)),
            dict(type="step", at=seconds(12)), dict(type="step", at=seconds(13)), dict(type="follow", at=seconds(14)),
            dict(type="attach", at=seconds(20), kind="step"), dict(type="send", at=seconds(30)),
            dict(type="reply", at=seconds(34), ms=4000, proposals=1), dict(type="run-mode", at=seconds(35), shown=False),
            dict(type="hidden", at=seconds(40)), dict(type="visible", at=seconds(100)),
            dict(type="preview", at=seconds(101)), dict(type="apply", at=seconds(110)), dict(type="navigate", at=seconds(400)),
        ]
        summary = summarize(rows)
        self.assertEqual((summary["participant"], summary["task"], summary["condition"]), ("P01", "T1", "replay"))
        self.assertIs(summary["replay"], True)
        self.assertEqual((summary["duration_s"], summary["active_s"]), (400.0, 50.0))
        self.assertEqual((summary["messages"], summary["mean_reply_s"], summary["proposals"], summary["applied"]), (1, 4.0, 1, 1))
        self.assertEqual((summary["first_apply_s"], summary["run_mode_s"]), (110.0, 30.0))
        self.assertEqual((summary["runs_recorded"], summary["replay_steps"], summary["call_attachments"]), (1, 2, 1))

    def test_command_writes_one_row_per_session(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / f"{SESSION}.jsonl"
            path.write_text('{"type":"session","at":0}\nnot json\n{"type":"send","at":1500}\n')
            with patch("sys.stderr", io.StringIO()) as errors:
                self.assertEqual(len(read(path)), 2)
            self.assertIn("line 2", errors.getvalue())
            output = io.StringIO()
            with patch("sys.argv", ["analyze_log.py", folder]), patch("sys.stdout", output), patch("sys.stderr", io.StringIO()):
                analyze_log.main()
            rows = list(csv.DictReader(io.StringIO(output.getvalue())))
            self.assertEqual((rows[0]["session"], rows[0]["messages"], rows[0]["duration_s"]), (SESSION, "1", "1.5"))


if __name__ == "__main__":
    unittest.main()
