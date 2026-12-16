"""Run both assigned classifier tasks in sequence, or rehearse one task."""

import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
from threading import Lock
from urllib.parse import parse_qsl, urlencode, urlsplit

from agent import Agent
from server import APP_DIR, CLASSIFIERS, DIST, ClassifierExample, Server, Session, classifier_python
from review import BRIEFS, READING_FILES, SCENARIO, prepare_review
from study import StudyLog
from workspace import RequestError

DATA = APP_DIR / "study-data"
TASKS = {"A": CLASSIFIERS[0], "B": CLASSIFIERS[1]}
PARTICIPANTS = [f"P{n:02d}" for n in range(11)]  # P00 is reserved for rehearsal.
PHASES = ("ready", "explore", "before", "task", "after", "done")
EXPLORE_SECONDS = 60
TASK_SECONDS = 210
FORM = APP_DIR / "user-study" / "CreateStudyForm.gs"


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def condition(participant, task):
    first_baseline = participant == "P00" or int(participant[1:]) % 2 == 1
    return "baseline" if (task == "A") == first_baseline else "ours"


def form_links(path, code):
    if not path:
        return {}
    raw = json.loads(path.read_text(encoding="utf-8"))
    links = {}
    for phase, label in (("before", "사용 전"), ("after", "사용 후")):
        url = urlsplit(raw[phase])
        pairs = parse_qsl(url.query, keep_blank_values=True)
        if (url.scheme != "https" or url.netloc != "docs.google.com"
                or not re.fullmatch(r"/forms/(?:u/\d+/)?d/(?:e/)?[\w-]+/viewform", url.path)
                or not any(k.startswith("entry.") and v == label for k, v in pairs)
                or not any(k.startswith("entry.") and v == "P00-A" for k, v in pairs)):
            raise ValueError(f"createStudyForm 실행 로그에서 ‘{label}’ 링크를 확인하세요.")
        query = urlencode([(k, code if v == "P00-A" else v) for k, v in pairs])
        links[phase] = url._replace(query=query).geturl()
    if urlsplit(links["before"]).path != urlsplit(links["after"]).path:
        raise ValueError("사용 전과 사용 후 링크는 같은 설문에서 가져오세요.")
    return links


def checkout(name, destination, version):
    """Only copy tracked example files from the committed revision, never local edits or checkpoints."""
    prefix = f"examples/{name}/"

    def git(*args):
        return subprocess.check_output(["git", "-C", str(APP_DIR), *args])

    files = git("ls-tree", "-r", "--name-only", "-z", version, "--", prefix).decode().strip("\0").split("\0")
    if prefix + "train.py" not in files:
        raise ValueError(f"Classifier {name} not found in this revision.")
    for path in files:
        target = destination / Path(path).relative_to(prefix)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(git("show", f"{version}:{path}"))


class Trial:
    def __init__(self, args, task=None):
        participant, task = args.participant, task or args.task
        self.code = f"{participant}-{task}"
        self.name = TASKS[task]
        self.baseline = condition(participant, task) == "baseline"
        self.folder = args.data.resolve() / participant / task
        self.root = self.folder / self.name
        self.python = args.python
        self.path = self.folder / "session.json"
        self.lock = Lock()
        self.paired = not args.task
        self.links = form_links(args.forms, self.code)
        self.questions = json.JSONDecoder().raw_decode(FORM.read_text(encoding="utf-8").split("const SURVEY = ", 1)[1])[0]
        self.labels = dict(participant=participant, task=task, condition=condition(participant, task))
        settings = dict(**self.labels, project=self.name, survey="google" if self.links else "local",
                        agent="off" if self.baseline else "openai" if args.agent else "demo")
        if args.resume:
            self.state = json.loads(self.path.read_text(encoding="utf-8"))
            if any(self.state.get(key) != value for key, value in settings.items()):
                raise ValueError("참가자, 과제, 설문 방식과 에이전트 설정을 처음과 동일하게 지정하세요.")
        else:
            if self.folder.exists():
                raise ValueError(f"{self.code} 기록이 이미 있습니다. 이어서 진행하려면 --resume을 사용하세요.")
            version = subprocess.check_output(["git", "-C", str(APP_DIR), "rev-parse", "HEAD"], text=True).strip()
            self.folder.mkdir(parents=True)
            checkout(self.name, self.root, version)
            prepare_review(self.root, task)
            self.save(dict(**settings, revision=version, phase="ready", scenario=SCENARIO, created=now()))
        self.timed_reading = self.state.get("scenario") == SCENARIO
        self.review = BRIEFS[task] if self.timed_reading or self.state.get("scenario") == "agent-review-v1" else None
        if not self.review:  # Keep the original questions when resuming a pre-review study.
            self.questions.update(
                title="코드 탐색과 기능 구현 경험 설문",
                understanding="이 프로젝트에서 학습과 검증을 담당하는 함수들이 어떻게 연결되는지 설명할 수 있다.",
                tracing="프로그램 실행 중 특정 함수에 어떤 값이 들어가고 어떤 결과가 나오는지 확인하기 쉬웠다.",
            )

    def save(self, state):
        temp = self.path.with_suffix(".tmp")
        temp.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temp.replace(self.path)
        self.state = state

    def public(self):
        with self.lock:
            # Only the reading window expires automatically. A reload or resume
            # uses its original deadline, even if the browser clock is different.
            reading = None
            if self.state["phase"] == "explore":
                left = datetime.fromisoformat(self.state["exploreEnds"]) - datetime.now(timezone.utc)
                if left.total_seconds() <= 0:
                    self.save({**self.state, "phase": "before"})
                else:
                    reading = dict(remainingMs=round(left.total_seconds() * 1000),
                                   files={name: (self.root / name).read_text(encoding="utf-8") for name in READING_FILES})
            state = self.state
        phase = state["phase"]
        command = None
        if phase == "task" and self.baseline and os.name == "posix":
            command = f"cd {shlex.quote(str(self.root))} && {shlex.join([self.python, 'train.py'])}"
        return dict(**self.labels, phase=phase, code=self.code, questions=self.questions,
                    reading=reading, taskSeconds=TASK_SECONDS if self.timed_reading else 240,
                    exploreSeconds=EXPLORE_SECONDS if self.timed_reading else None,
                    started=state.get("started"), review=bool(self.review),
                    nextTask=self.paired and phase == "done" and self.labels["task"] == "A",
                    folder=str(self.root) if phase == "task" else None, trainCommand=command, link=self.links.get(phase))

    def advance(self, body):
        with self.lock:
            phase = self.state["phase"]
            if phase in ("explore", "done") or body.get("phase") != phase:
                raise RequestError("진행 단계가 바뀌었어요. 새로고침해 주세요.", 409)
            updates = {}
            if phase == "ready":
                start = datetime.now(timezone.utc)
                updates["exploreStarted"] = start.isoformat()
                updates["exploreEnds"] = (start + timedelta(seconds=EXPLORE_SECONDS)).isoformat()
            elif phase == "task":
                updates["finished"] = now()
            elif self.links:
                if body.get("submitted") is not True:
                    raise RequestError("Google 설문 제출을 확인해 주세요.")
                updates[phase] = {"confirmed": now()}
            else:
                values = body.get("answers")
                fields = ("understanding",) if phase == "before" else ("tracing", "interface", "obstacle", "understanding")
                if not isinstance(values, dict) or set(values) != set(fields):
                    raise RequestError("모든 문항에 답해 주세요.")
                for key, value in values.items():
                    if key == "obstacle":
                        if not isinstance(value, str) or not value.strip() or len(value) > 2000:
                            raise RequestError("경험을 2,000자 이내로 적어 주세요.")
                    elif key == "tracing" and value == "NA":
                        continue
                    elif type(value) is not int or not 1 <= value <= 5:
                        raise RequestError("점수는 1~5 중에서 골라 주세요.")
                updates[phase] = dict(**values, submitted=now())
            if phase == "before":
                updates["started"] = now()
            if phase == "after":
                updates["completed"] = now()
            self.save({**self.state, **updates, "phase": PHASES[PHASES.index(phase) + 1]})
            return {"phase": self.state["phase"]}


def task_options(args, trial):
    options = argparse.Namespace(**vars(args), no_replay=trial.baseline)
    example = ClassifierExample(trial.name, options, root=trial.root, review=trial.review)
    return dict(workspace=example.workspace, agent=Agent(trial.baseline or not args.agent),
                runtime=example.runs.get("train"), study=StudyLog(trial.folder / "logs"),
                examples={trial.name: example}, trial=trial)


def preview(args):
    """A facilitator can inspect either case without surveys, timers or study logs."""
    parent = args.data.resolve() / "review-preview"
    version = subprocess.check_output(["git", "-C", str(APP_DIR), "rev-parse", "HEAD"], text=True).strip()
    examples = {}
    for task, name in TASKS.items():
        root = parent / name
        if not root.exists():
            checkout(name, root, version)
            prepare_review(root, task)
        options = argparse.Namespace(**vars(args), no_replay=False)
        examples[name] = ClassifierExample(name, options, root=root, review=BRIEFS[task])
    first = examples[TASKS["A"]]
    with Server(args.port, first.workspace, Agent(not args.agent), first.runs["train"], examples=examples) as server:
        print(f"진행자 미리보기 · http://127.0.0.1:{server.server_port} · {parent}", flush=True)
        server.serve_forever()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("participant", choices=PARTICIPANTS, help="P01–P10, or P00 for rehearsal.")
    parser.add_argument("task", nargs="?", choices=TASKS, help="Omit to run A then B with one command.")
    parser.add_argument("--preview", action="store_true", help="Try both reviews with SeeTheVibe as P00, without surveys.")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--forms", type=Path, help="JSON containing the prefilled Google Forms links.")
    parser.add_argument("--data", type=Path, default=DATA)
    parser.add_argument("--port", type=int, default=7630)
    parser.add_argument("--python", help="Interpreter for both study conditions. Prefers the project .venv.")
    parser.add_argument("--agent", action="store_true", help="Use OpenAI for the SeeTheVibe condition.")
    args = parser.parse_args()
    args.python = classifier_python(args.python)
    if args.preview and (args.participant != "P00" or args.task or args.resume or args.forms):
        parser.error("미리보기는 P00 --preview로 여세요. 참가자 설문과 별도로 저장합니다.")
    args.run_limit = 300
    if not (DIST / "index.html").is_file():
        parser.error("프런트엔드를 먼저 빌드하세요. npm --prefix web run build")
    tasks = [args.task] if args.task else list(TASKS)
    uses_agent = args.agent and any(condition(args.participant, task) == "ours" for task in tasks)
    if uses_agent and not Agent().key:
        parser.error("--agent requires OPENAI_API_KEY.")
    try:
        os.environ.setdefault("OMP_NUM_THREADS", "2")
        os.environ.setdefault("MKL_NUM_THREADS", "2")
        if args.preview:
            return preview(args)
        if not args.resume:
            for task in tasks:
                if (args.data / args.participant / task).exists():
                    parser.error(f"{args.participant}-{task} 기록이 이미 있습니다. --resume 또는 새 --data 위치를 사용하세요.")
        # Prepare both workspaces before binding the port so a busy port can be retried with --resume.
        trials = [Trial(args, task) for task in tasks]
        trial = trials[0]
        second = Session(**task_options(args, trials[1])) if not args.task else None
        with Server(args.port, **task_options(args, trial), second=second) as server:
            print(f"{trial.code} · http://127.0.0.1:{server.server_port} · {trial.root}", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        return 0
    except (OSError, KeyError, ValueError, TypeError, subprocess.CalledProcessError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    raise SystemExit(main())
