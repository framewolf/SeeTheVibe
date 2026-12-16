"""Run SeeTheVibe on a loopback interface with a selected local workspace."""

import argparse
import json
import mimetypes
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import secrets
import sys
from urllib.parse import parse_qs, unquote, urlsplit

from agent import Agent
from agent_context import preview
from runtime import Runtime
from review import attach_review
from study import StudyLog
from workspace import RequestError, Workspace

APP_DIR = Path(__file__).resolve().parent
DIST = APP_DIR / "web" / "dist"
CLASSIFIERS = ("tabular-classifier", "digits-classifier")


def classifier_python(override=None):
    """Use the repository environment for bundled examples, including study copies."""
    if override:
        # Make relative paths usable from a participant folder. Resolving the
        # python symlink would bypass the virtual environment.
        return os.path.abspath(override) if os.path.dirname(override) else override
    local = APP_DIR / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    return str(local) if local.is_file() else sys.executable


def graph_response(analysis, query):
    scope = query.get("scope", ["root"])[0]
    level = query.get("level", ["components"])[0]
    file = query.get("file", [""])[0] if level == "symbols" else ""
    if scope not in analysis.scopes or level not in ("components", "files", "symbols"):
        raise RequestError("This graph is not in the workspace.", 404)
    if level == "symbols" and file not in analysis.files:
        raise RequestError("Choose an indexed file first.", 404)
    return analysis.graph(scope, level, file)


class ClassifierExample:
    """Only the bundled workspaces and their two fixed commands are selectable from the browser."""

    def __init__(self, name, args, *, root=None, review=None):
        self.review = review
        root = root or APP_DIR / "examples" / name
        self.workspace = Workspace(root, root / ".codeboarding" / "analysis.json")
        self.task = (root / "TASK.md").read_text(encoding="utf-8").split("\n---\n")[-1].strip()
        self.runs = {}
        if not args.no_replay:
            for program in ("train", "evaluate"):
                trace = root / ".seethevibe" / f"{program}.json"
                self.runs[program] = Runtime(self.workspace, trace, f"{program}.py", args.python, args.run_limit)
            # Evaluation reads the checkpoint written by training.
            self.runs["evaluate"].recording = self.runs["train"].recording

    def replay(self, program, record):
        if program not in self.runs:
            raise RequestError("이 예제에서 실행할 수 없는 프로그램입니다.", 404)
        runtime = self.runs[program]
        checkpoint = self.workspace.root / "checkpoints" / "last.pt"
        if program == "evaluate" and not checkpoint.is_file():
            message = "먼저 학습을 실행해 checkpoints/last.pt를 만들어 주세요."
            if record:
                raise RequestError(message, 409)
            return dict(available=False, canRun=False, command="evaluate.py", blocked=message)
        result = runtime.record() if record else runtime.snapshot()
        if self.review and program == "train" and result["available"]:
            return attach_review(result, self.review["task"], self.workspace.root, record)
        if program == "evaluate" and result["available"]:
            result["checkpointChanged"] = checkpoint.stat().st_mtime_ns > runtime.trace_path.stat().st_mtime_ns
        return result


class Session:
    """An independent workspace, log and browser token on a shared loopback port."""

    def __init__(self, workspace, agent, runtime, study=None, examples=None, *, trial=None):
        self.workspace = workspace
        self.agent = agent
        self.runtime = runtime
        self.study = study
        self.examples = examples
        self.trial = trial
        self.token = secrets.token_urlsafe(32)


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port, workspace, agent, runtime, study=None, examples=None, *, trial=None, second=None):
        super().__init__(("127.0.0.1", port), Handler)
        self.primary = Session(workspace, agent, runtime, study, examples, trial=trial)
        self.second = second
        self.hosts = {f"{host}:{self.server_port}" for host in ("127.0.0.1", "localhost")}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.handle_request("GET")

    def do_POST(self):
        self.handle_request("POST")

    def handle_request(self, method):
        try:
            host = self.headers.get("Host", "")
            if host not in self.server.hosts:
                raise RequestError("Use the local SeeTheVibe address.", 403)
            route = urlsplit(self.path)
            self.session = self.server.primary
            if route.path.startswith("/B/") and self.server.second:
                if self.session.trial.state["phase"] != "done":
                    raise RequestError("먼저 A 과제의 설문을 마쳐 주세요.", 403)
                self.session = self.server.second
                route = route._replace(path=route.path[2:])
            if route.path.startswith("/api/"):
                if self.headers.get("Sec-Fetch-Site") == "cross-site":
                    raise RequestError("Use the SeeTheVibe workspace tab.", 403)
                if not secrets.compare_digest(self.headers.get("X-Threadline-Token", "").encode(), self.session.token.encode()):
                    if self.session.trial:
                        raise RequestError("연구 서버에 다시 연결하려면 이 탭을 새로고침하세요. 제출 전 선택은 다시 입력해야 합니다.", 403)
                    raise RequestError("Reload the workspace tab to reconnect.", 403)
                if method == "POST" and self.headers.get("Origin") not in (None, f"http://{host}"):
                    raise RequestError("Use the SeeTheVibe workspace tab.", 403)
                result = self.api(method, route.path, parse_qs(route.query))
                self.send_json(200, result)
            elif method == "GET":
                self.asset(route.path)
            else:
                raise RequestError("Page not found.", 404)
        except RequestError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (ValueError, KeyError, TypeError, RecursionError) as exc:
            self.log_error("Invalid request or analysis (%s)", type(exc).__name__)
            self.send_json(400, {"error": "The request or CodeBoarding analysis could not be read."})
        except OSError as exc:
            self.log_error("Workspace operation failed (%s)", type(exc).__name__)
            self.send_json(500, {"error": "The workspace file could not be accessed."})

    def api(self, method, route, query):
        workspace, agent, runtime = self.session.workspace, self.session.agent, self.session.runtime
        trial = self.session.trial
        if trial:
            if method == "POST" and route == "/api/trial":
                return trial.advance(self.read_json())
            if method == "POST" and route == "/api/log":
                return self.session.study.append(self.read_json())
            if trial.state["phase"] != "task":
                if method == "GET" and route in ("/api/workspace", "/api/graph"):
                    public = trial.public()  # Check the exploration deadline on every map request.
                    analysis = trial.explore_analysis if public["phase"] == "explore" else None
                    if route == "/api/workspace":
                        return dict(name=trial.name, trial=public, replay=False, mode="demo",
                                    fileCount=len(analysis.files) if analysis else 0)
                    if analysis:
                        with workspace.lock:
                            return graph_response(analysis, query)
                raise RequestError("과제 진행 중에만 사용할 수 있어요.", 403)
            if trial.baseline:
                allowed = {"/api/workspace", "/api/graph"}
                if trial.comprehension:
                    allowed.add("/api/source")
                if trial.codeboarding and route == "/api/graph" and (
                    query.get("scope", ["root"]) != ["root"] or query.get("level", ["components"]) != ["components"]
                ):
                    raise RequestError("이 조건에서는 컴포넌트 구조도만 볼 수 있어요.", 403)
                if method != "GET" or route not in allowed:
                    raise RequestError("이 과제에서는 읽기만 할 수 있어요.", 403)
            if trial.comprehension and route in ("/api/save", "/api/apply"):
                raise RequestError("검토 중에는 Agent가 작성한 코드를 읽기만 할 수 있어요.", 403)
        example = None
        if self.session.examples:
            name = trial.name if trial else self.headers.get("X-SeeTheVibe-Example", CLASSIFIERS[0])
            example = self.session.examples.get(name)
            if not example:
                raise RequestError("등록되지 않은 예제입니다.", 404)
            workspace = example.workspace
            if (method, route) in (("GET", "/api/trace"), ("POST", "/api/trace/run")):
                if method == "POST":
                    self.read_json()
                return example.replay(query.get("program", ["train"])[0], method == "POST")
        if route.startswith("/api/trace") and not runtime:
            raise RequestError("Run replay is turned off for this workspace.", 404)
        if method == "GET" and route == "/api/trace":
            return runtime.snapshot()
        if method == "GET":
            with workspace.lock:
                analysis = workspace.analysis
                if route == "/api/workspace":
                    return dict(name=workspace.root.name, analysis=str(workspace.analysis_path),
                                trial=trial.public() if trial else None,
                                examples=list(self.session.examples or {}), task=example.task if example else None,
                                review=example.review if example else None,
                                description=analysis.description, initial=analysis.initial,
                                fileCount=len(analysis.files), generatedAt=analysis.generated_at,
                                mode=agent.mode, model=agent.model if agent.key else "Local demo",
                                replay=bool(runtime), studyLog=bool(self.session.study), studyMessages=bool(self.session.study and self.session.study.messages))
                if route == "/api/graph":
                    return graph_response(analysis, query)
                if route == "/api/source":
                    path = query.get("path", [""])[0]
                    return workspace.read(path).response(path)
        else:
            body = self.read_json()
            if route == "/api/save":
                return workspace.save(body.get("path"), body.get("version"), body.get("content"))
            if route == "/api/reload":
                workspace.reload()
                return {"ok": True}
            if route == "/api/context":
                return preview(workspace, body.get("attachments", []))
            if route == "/api/chat":
                return agent.respond(workspace, body)
            if route == "/api/apply":
                return workspace.apply(body.get("id"))
            if route == "/api/trace/run":
                return runtime.record()
            if route == "/api/log" and self.session.study:
                return self.session.study.append(body)
        raise RequestError("Unknown workspace operation.", 404)

    def read_json(self):
        if self.headers.get_content_type() != "application/json":
            raise RequestError("Expected a JSON request.", 415)
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 1_600_000:
            raise RequestError("This request is empty or too large.", 413)
        data = json.loads(self.rfile.read(size))
        if not isinstance(data, dict):
            raise RequestError("Expected a JSON object.")
        return data

    def asset(self, route):
        if route == "/":
            file = DIST / "index.html"
            if not file.is_file():
                raise RequestError("Run npm --prefix web run build from the project folder first.", 503)
            html = file.read_text(encoding="utf-8").replace("__THREADLINE_TOKEN__", self.session.token)
            if self.session.trial:
                html = html.replace('<html lang="en">', '<html lang="ko">', 1)
            data = html.encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif route.startswith("/assets/"):
            file = DIST / "assets" / Path(unquote(route)).name
            if not file.is_file():
                raise RequestError("Asset not found.", 404)
            data = file.read_bytes()
            mime = mimetypes.guess_type(file)[0] or "application/octet-stream"
        else:
            raise RequestError("Page not found.", 404)
        self.send_bytes(200, mime, data)

    def send_json(self, status, payload):
        self.send_bytes(status, "application/json; charset=utf-8", json.dumps(payload, ensure_ascii=False).encode("utf-8"))

    def send_bytes(self, status, mime, data):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--workspace", type=Path)
    group.add_argument("--examples", action="store_true", help="Open the bundled sensor and handwritten digit classifiers.")
    parser.add_argument("--analysis", type=Path, help="Path to analysis.json inside or outside the workspace.")
    parser.add_argument("--port", type=int, default=7618)
    parser.add_argument("--demo", action="store_true", help="Use the local demo even if an OpenAI key is configured.")
    parser.add_argument("--run", default="", metavar="COMMAND", help="Script and arguments to record as a run, relative to the workspace, such as \"main.py --epochs 20\".")
    parser.add_argument("--trace", type=Path, help="Path of the recorded run. Defaults to .seethevibe/trace.json in the workspace.")
    parser.add_argument("--python", help="Interpreter for recorded runs. Bundled examples prefer the project .venv.")
    parser.add_argument("--run-limit", type=int, default=300, metavar="SECONDS", help="Longest recorded run in seconds; 0 removes the limit.")
    parser.add_argument("--no-replay", action="store_true", help="Hide the run replay, for example as the baseline condition of a study.")
    parser.add_argument("--study-log", type=Path, metavar="FOLDER", help="Record interaction events of each browser session in this folder.")
    parser.add_argument("--study-log-messages", action="store_true", help="Also record the text of chat messages in the study log.")
    args = parser.parse_args()
    args.python = classifier_python(args.python) if args.examples else (args.python or sys.executable)
    if args.examples and (args.analysis or args.trace or args.run):
        parser.error("--examples selects its own maps, traces and programs.")
    root = args.workspace or APP_DIR.parent / "CodeBoarding"
    analysis_path = (args.analysis or root / ".codeboarding" / "analysis.json").resolve()
    try:
        examples = None
        if args.examples:
            # These small CPU models run poorly when every batch starts dozens of threads.
            os.environ.setdefault("OMP_NUM_THREADS", "2")
            os.environ.setdefault("MKL_NUM_THREADS", "2")
            examples = {name: ClassifierExample(name, args) for name in CLASSIFIERS}
            default = examples[CLASSIFIERS[0]]
            workspace, runtime = default.workspace, default.runs.get("train")
        else:
            workspace = Workspace(root, analysis_path)
            trace_path = (args.trace or workspace.root / ".seethevibe" / "trace.json").resolve()
            runtime = None if args.no_replay else Runtime(workspace, trace_path, args.run, args.python, args.run_limit)
        agent = Agent(args.demo)
        study = StudyLog(args.study_log.resolve(), args.study_log_messages) if args.study_log else None
        with Server(args.port, workspace, agent, runtime, study, examples) as server:
            print(f"SeeTheVibe · http://127.0.0.1:{server.server_port} · {workspace.root.name} · {agent.mode}", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        return 0
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print(f"SeeTheVibe could not start with {'--examples' if args.examples else analysis_path}: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
