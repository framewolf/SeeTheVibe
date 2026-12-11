from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from agent import Agent
from analysis import Analysis
from workspace import RequestError, Workspace

PROJECT = Path(__file__).resolve().parents[1]
DEMO_REPOSITORY = PROJECT / "demo-repo"
REPOSITORY = DEMO_REPOSITORY if DEMO_REPOSITORY.is_dir() else PROJECT.parent / "CodeBoarding"
ANALYSIS = REPOSITORY / ".codeboarding" / "analysis.json"
PATH = "codeboarding_cli/main.py"


class AnalysisTests(unittest.TestCase):
    def test_overview_rolls_up_descendant_relationships(self):
        analysis = Analysis(ANALYSIS)
        graph = analysis.graph("root", "components")
        self.assertGreater(len(graph["edges"]), 0)
        node_ids = {node["id"] for node in graph["nodes"]}
        for edge in graph["edges"]:
            self.assertIn(edge["source"], node_ids)
            self.assertIn(edge["target"], node_ids)
            self.assertTrue(edge["refs"])

    def test_legacy_index_supports_edges_and_symbol_locations(self):
        analysis = Analysis(REPOSITORY / "tests/fixtures/legacy_analysis.json")
        edge = analysis.graph("root", "components")["edges"][0]
        graph = analysis.graph("1", "files")
        self.assertEqual(edge["title"], "saves with")
        self.assertEqual({ref["path"] for ref in edge["refs"]}, {"app/parser.py", "app/store.py"})
        self.assertEqual(graph["nodes"][0]["file"], "app/parser.py")
        self.assertEqual(analysis.graph("1", "symbols", "app/parser.py")["nodes"][0]["title"], "parse")


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.path = root / PATH
        self.path.parent.mkdir()
        self.path.write_bytes((REPOSITORY / PATH).read_bytes())
        self.workspace = Workspace(root, ANALYSIS)
        self.symbol = next(item for item in self.workspace.analysis.symbols.values()
                           if item["file"] == PATH and item["title"] == "build_parser")
        self.attachment = dict(id=self.symbol["id"], note="Focus on parsing.")

    def test_openai_reply_uses_annotation_and_generates_reviewable_edit(self):
        agent = Agent(demo=True)
        agent.key = "test-key"
        text = "def build_parser() -> argparse.ArgumentParser:"
        reply = dict(message="Add a brief comment.", edits=[dict(path=PATH, before=text, after="# Parser setup\n" + text)])
        response = dict(status="completed", output=[{"type": "message", "content": [
            {"type": "output_text", "text": json.dumps(reply)},
        ]}])
        with patch("agent.urlopen", return_value=BytesIO(json.dumps(response).encode())) as provider:
            result = agent.respond(self.workspace, {"message": "Add a comment.", "attachments": [self.attachment]})
        request = json.loads(provider.call_args.args[0].data)
        context = json.loads(request["input"][-1]["content"])["annotations"][0]
        self.assertEqual(request["text"]["format"]["type"], "json_schema")
        self.assertEqual(context["note"], "Focus on parsing.")
        self.assertIn(text, context["excerpts"][0]["text"])
        self.assertNotIn("# Parser setup", self.path.read_text())
        self.workspace.apply(result["proposals"][0]["id"])
        self.assertIn("# Parser setup\n" + text, self.path.read_text())

    def test_reviewed_proposal_cannot_overwrite_new_source_version(self):
        reply = Agent(demo=True).respond(self.workspace, {
            "message": "Add a source comment to the attached Python declaration.",
            "attachments": [self.attachment],
        })
        token = reply["proposals"][0]["id"]
        before = self.path.read_text()
        self.path.write_text("# external\n" + before)
        with self.assertRaises(RequestError) as conflict:
            self.workspace.apply(token)
        self.assertEqual(conflict.exception.status, 409)
        self.assertEqual(self.path.read_text(), "# external\n" + before)

    def test_write_preserves_bom_and_crlf(self):
        self.path.write_bytes(b"\xef\xbb\xbfline one\r\nline two\r\n")
        old = self.workspace.read(PATH)
        self.workspace.save(PATH, old.version, old.content.replace("two", "updated"))
        self.assertEqual(self.path.read_bytes(), b"\xef\xbb\xbfline one\r\nline updated\r\n")


if __name__ == "__main__":
    unittest.main()
