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
from analysis import Analysis
from server import APP_DIR, CLASSIFIERS, DIST, ClassifierExample, Server, Session, classifier_python
from review import BRIEFS, COMPREHENSION, READING_FILES, SCENARIO, assignment, prepare_review
from study import StudyLog
from workspace import RequestError

DATA = APP_DIR / "study-data"
TASKS = {"A": CLASSIFIERS[0], "B": CLASSIFIERS[1]}
PARTICIPANTS = [f"P{n:02d}" for n in range(11)]  # P00 is reserved for rehearsal.
PHASES = ("ready", "explore", "before", "task", "after", "done")
EXPLORE_SECONDS = 60
TASK_SECONDS = 210
FORM = APP_DIR / "user-study" / "CreateStudyForm.gs"
SCALES = {
    "understanding": "현재 프로젝트에서 데이터가 준비되어 모델에 전달되기까지의 과정을 설명할 수 있다.",
    "interface": "사용한 도구에서 Agent가 변경한 코드와 관련된 정보를 직관적으로 찾을 수 있었다.",
    "ratings": ["전혀 그렇지 않다", "그렇지 않다", "보통이다", "그렇다", "매우 그렇다"],
}
# Answer keys are one-based, like the response values, and never sent to the browser.
QUIZ = {
    "A": {
        "runtime": ("실제 검증 과정에서 모델에 전달된 데이터는 총 몇 건인가요?",
                    ["16건", "64건", "80건", "240건", "잘 모르겠다"], 2),
        "cause": ("현재 코드에서 검증 데이터가 모델에 전달되는 방식을 가장 정확하게 설명한 것은 무엇인가요?",
                  ["모든 검증 데이터가 전달된다.", "일부 데이터가 무작위로 제거된다.",
                   "마지막 배치가 설정된 크기보다 작으면 제외된다.", "모델의 정확도에 따라 데이터가 제외된다.", "잘 모르겠다."], 3),
    },
    "B": {
        "runtime": ("실제 검증 과정에서 모델에 전달된 이미지의 전체 픽셀 최댓값은 얼마인가요?",
                    ["0.0625", "0.5", "1", "16", "잘 모르겠다"], 1),
        "cause": ("현재 코드에서 검증 이미지의 픽셀 값은 어떻게 처리되나요?",
                  ["학습 이미지와 동일하게 한 번만 정규화된다.", "정규화가 중복으로 적용된다.",
                   "정규화가 전혀 적용되지 않는다.", "모델의 예측 결과에 따라 정규화된다.", "잘 모르겠다."], 2),
    },
}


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
        self.explore_analysis = None
        original_map = self.folder / "analysis-before.json"
        self.lock = Lock()
        self.paired = not args.task
        self.links = form_links(args.forms, self.code)
        self.labels = dict(participant=participant, task=task, condition=condition(participant, task))
        if args.resume:
            self.state = json.loads(self.path.read_text(encoding="utf-8"))
            scenario = self.state.get("scenario")
        else:
            scenario = SCENARIO if self.links else COMPREHENSION
        self.comprehension = scenario == COMPREHENSION
        settings = dict(**self.labels, project=self.name, survey="google" if self.links else "local",
                        agent="off" if self.baseline else "openai" if args.agent else "demo")
        if self.comprehension and (self.baseline or not args.agent):
            settings["agent"] = "scripted"
        if args.resume:
            if any(self.state.get(key) != value for key, value in settings.items()):
                raise ValueError("참가자, 과제, 설문 방식과 에이전트 설정을 처음과 동일하게 지정하세요.")
        else:
            if self.folder.exists():
                raise ValueError(f"{self.code} 기록이 이미 있습니다. 이어서 진행하려면 --resume을 사용하세요.")
            version = subprocess.check_output(["git", "-C", str(APP_DIR), "rev-parse", "HEAD"], text=True).strip()
            self.folder.mkdir(parents=True)
            checkout(self.name, self.root, version)
            if self.comprehension:
                # Record the comparison on both tasks. Resumed pairs keep their original tools.
                settings["baselineView"] = "codeboarding-md"
                # Keep both the original source and its line references for exploration.
                (self.folder / "data-before.txt").write_bytes((self.root / "data.py").read_bytes())
                if not self.baseline:
                    original_map.write_bytes((self.root / ".codeboarding/analysis.json").read_bytes())
            prepare_review(self.root, task, comprehension=self.comprehension)
            self.save(dict(**settings, revision=version, phase="ready", scenario=scenario, created=now()))
        self.timed_reading = scenario in (SCENARIO, COMPREHENSION)
        self.codeboarding = self.baseline and self.state.get("baselineView") == "codeboarding-md"
        if self.comprehension:
            if not self.baseline and self.state["phase"] in ("ready", "explore"):
                if not original_map.exists():
                    # Resume an existing rehearsal from its own revision, before prepare_review.
                    target = f"{self.state['revision']}:examples/{self.name}/.codeboarding/analysis.json"
                    original_map.write_bytes(subprocess.check_output(["git", "-C", str(APP_DIR), "show", target]))
                self.explore_analysis = Analysis(original_map)
                self.explore_analysis.scopes["root"]["description"] = "파일을 선택해 코드를 읽고, Symbols에서 함수 사이의 관계를 살펴보세요."
            self.questions = SCALES
            self.review = assignment(self.root, task)
            if "output" not in self.state:
                # Run the controlled example before starting the participant's clock.
                output = subprocess.check_output([self.python, "-B", "train.py"], cwd=self.root,
                                                 text=True, timeout=args.run_limit or None)
                self.save({**self.state, "output": output.strip()})
        else:
            self.questions = json.JSONDecoder().raw_decode(FORM.read_text(encoding="utf-8").split("const SURVEY = ", 1)[1])[0]
            self.review = BRIEFS[task] if self.timed_reading or scenario == "agent-review-v1" else None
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

    def _finish_exploration(self, current):
        # Both the timer and the button finish under the trial lock. A background
        # tab may check the timer long after the allotted minute has elapsed.
        deadline = datetime.fromisoformat(self.state["exploreEnds"])
        self.save({**self.state, "phase": "before", "exploreFinished": min(current, deadline).isoformat()})

    def public(self):
        with self.lock:
            # Only reading advances the phase automatically. When review time
            # runs out the browser hides the workspace until the user proceeds.
            reading = None
            if self.state["phase"] == "explore":
                current = datetime.now(timezone.utc)
                left = datetime.fromisoformat(self.state["exploreEnds"]) - current
                if left.total_seconds() <= 0:
                    self._finish_exploration(current)
                else:
                    files = {name: (self.root / name).read_text(encoding="utf-8") for name in READING_FILES}
                    if self.comprehension:
                        files["data.py"] = (self.folder / "data-before.txt").read_text(encoding="utf-8")
                    reading = dict(remainingMs=round(left.total_seconds() * 1000), files=files)
            state = self.state
        phase = state["phase"]
        remaining_ms = None
        if self.comprehension and phase == "task":
            elapsed = datetime.now(timezone.utc) - datetime.fromisoformat(state["started"])
            remaining_ms = max(0, round((TASK_SECONDS - elapsed.total_seconds()) * 1000))
        folder = self.root if phase == "task" and not self.comprehension else None
        command = None
        if folder and self.baseline and os.name == "posix":
            command = f"cd {shlex.quote(str(folder))} && {shlex.join([self.python, 'train.py'])}"
        questions = self.questions
        if self.comprehension and phase == "after":
            questions = {**questions, "quiz": {
                key: dict(prompt=prompt, options=options)
                for key, (prompt, options, _) in QUIZ[self.labels["task"]].items()
            }}
        return dict(**self.labels, phase=phase, code=self.code, questions=questions,
                    comprehension=self.comprehension, paired=self.paired, codeboarding=self.codeboarding,
                    output=state.get("output") if phase == "task" else None,
                    reading=reading, taskSeconds=TASK_SECONDS if self.timed_reading else 240,
                    exploreSeconds=EXPLORE_SECONDS if self.timed_reading else None,
                    canFinishExploration=self.comprehension,
                    started=state.get("started"), taskRemainingMs=remaining_ms, review=bool(self.review),
                    nextTask=self.paired and phase == "done" and self.labels["task"] == "A",
                    folder=str(folder) if folder else None,
                    trainCommand=command, link=self.links.get(phase))

    def advance(self, body):
        with self.lock:
            phase = self.state["phase"]
            if self.comprehension and body.get("phase") == "explore" and phase in ("explore", "before"):
                # The timer or a previous click may already have opened the survey.
                if phase == "explore":
                    self._finish_exploration(datetime.now(timezone.utc))
                return {"phase": "before"}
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
                if phase == "before":
                    fields = ("understanding",)
                elif self.comprehension:
                    fields = ("runtime", "cause", "interface", "understanding")
                else:
                    fields = ("tracing", "interface", "obstacle", "understanding")
                if not isinstance(values, dict) or set(values) != set(fields):
                    raise RequestError("모든 문항에 답해 주세요.")
                for key, value in values.items():
                    if key == "obstacle":
                        if not isinstance(value, str) or not value.strip() or len(value) > 2000:
                            raise RequestError("경험을 2,000자 이내로 적어 주세요.")
                    elif key == "tracing" and value == "NA":
                        continue
                    elif type(value) is not int or not 1 <= value <= 5:
                        raise RequestError("각 문항에서 보기 하나를 골라 주세요.")
                updates[phase] = dict(**values, submitted=now())
                if self.comprehension and phase == "after":
                    scores = {key: int(values[key] == answer)
                              for key, (_, _, answer) in QUIZ[self.labels["task"]].items()}
                    updates["scores"] = dict(**scores, total=sum(scores.values()),
                                             change=values["understanding"] - self.state["before"]["understanding"])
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
    parser.add_argument("--forms", type=Path, help="Use the legacy v2 Google Forms study instead of the local comprehension study.")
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
    except (OSError, KeyError, ValueError, TypeError, subprocess.SubprocessError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    raise SystemExit(main())
