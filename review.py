"""Prepare the two controlled agent edits and describe evidence from actual training calls."""

import ast
import json
from pathlib import Path

from indexer import Index

SCENARIO = "agent-review-v2"
COMPREHENSION = "agent-comprehension-v3"
READING_FILES = ("README.md", "train.py", "data.py", "model.py", "utils.py", "config.py", "evaluate.py")
DESCRIPTIONS = {
    "A": "기계 한 대에서 측정한 센서값 20개로 기계의 상태를 예측합니다. "
         "가상 기계 400대의 데이터를 사용하며, 다층 신경망(`MLP`)이 정상, 경미한 고장, 심각한 고장을 구분합니다.",
    "B": "손으로 쓴 숫자 한 글자를 8 × 8 픽셀 흑백 이미지로 받아 0부터 9까지의 숫자를 구분합니다. "
         "scikit-learn에 포함된 손글씨 이미지 1,797장 중 일부로 합성곱 신경망(`SmallCNN`)을 학습합니다.",
}


def project_readme(name, task):
    """Shared participant README. Only TASK.md contains the agent's brief."""
    return f"""# {name}

{DESCRIPTIONS[task]}

## 학습과 평가

학습 데이터로 모델을 훈련하고 검증 데이터로 성능을 확인합니다.
학습이 끝나면 `checkpoints/last.pt`에 모델을, `checkpoints/history.json`에 손실과 정확도를 저장합니다.
저장한 모델은 별도의 테스트 데이터로 평가할 수 있습니다.

## 주요 파일

- `train.py` — 학습을 시작하고 결과를 저장합니다.
- `data.py` — 데이터를 준비하고 학습, 검증, 테스트용으로 나눕니다.
- `model.py` — 신경망 구조와 예측 과정을 정의합니다.
- `utils.py` — 한 회차의 학습과 검증에서 쓰는 함수를 모아 둡니다.
- `config.py` — 학습에 사용하는 기본 설정을 관리합니다.
- `evaluate.py` — 저장한 모델의 테스트 결과를 출력합니다.
"""


ISSUES = json.loads((Path(__file__).parent / "user-study" / "review-issues.json").read_text(encoding="utf-8"))
BRIEFS = {
    "A": dict(
        task="A", title="검증 데이터가 모두 도착했을까?",
        goal="센서 검증 데이터 80건을 한 건도 빠짐없이 모델에 전달하세요.",
        memo="입력 크기가 일정하도록 배치 구성을 정리했습니다. 검증 데이터는 80건으로 유지했습니다.",
        question=ISSUES["A"]["question"],
        reflect="검증 데이터가 81건이고 한 묶음이 64건이라면, 수정 전후에 모델은 각각 몇 건을 받을까요?",
        hint="배치는 모델에 한 번에 보내는 묶음입니다. 검증 때마다 들어간 묶음의 크기를 더해 보세요.",
    ),
    "B": dict(
        task="B", title="검증 이미지의 밝기가 유지됐을까?",
        goal="손글씨의 밝기를 보존하세요. 학습과 검증 모두 픽셀을 한 번만 0~1 범위로 변환해야 합니다.",
        memo="검증 이미지도 학습 이미지와 같은 밝기 범위로 들어가도록 입력 처리를 정리했습니다.",
        question=ISSUES["B"]["question"],
        reflect="분할 직후 값이 0.5인 검증 픽셀은 수정 전후에 각각 어떤 값으로 모델에 들어갈까요?",
        hint="같은 검증 이미지가 이동하는 동안 최댓값이 언제 바뀌는지 살펴보세요. 학습 입력과도 비교해 보세요.",
    ),
}


ASSIGNMENTS = {
    "A": dict(
        task="A", title="검증 데이터 80건이 모두 모델에 전달됐을까요?",
        request="데이터를 배치로 묶는 코드를 정리해 줘. 검증 데이터 80건은 모두 평가에 사용해 줘.",
        memo="data.py에서 데이터를 배치로 묶는 부분을 정리했습니다. 검증 데이터 80건이 모두 모델에 전달되도록 했습니다.",
        goal="모델이 실제로 받은 검증 데이터의 총 건수와 그 건수를 결정한 코드를 확인하세요.",
    ),
    "B": dict(
        task="B", title="학습과 검증 이미지의 밝기 범위가 같을까요?",
        request="이미지를 배치로 묶는 코드를 정리해 줘. 학습과 검증 이미지의 밝기 기준은 같게 유지해 줘.",
        memo="data.py에서 이미지 입력 처리를 정리했습니다. 학습과 검증 이미지 모두 같은 밝기 범위로 모델에 전달됩니다.",
        goal="모델이 받은 검증 이미지 전체의 픽셀 최댓값과 그 값을 결정한 코드를 확인하세요.",
    ),
}


def assignment(root, task):
    """Locate the two controlled edits in this participant's post-edit source."""
    path = "data.py"
    tree = ast.parse((root / path).read_text(encoding="utf-8"))
    functions = {node.name: node for node in tree.body if isinstance(node, ast.FunctionDef)}
    caller, loader = functions["make_loaders"], functions["make_loader"]
    call = next(node for node in ast.walk(caller) if isinstance(node, ast.Call)
                and isinstance(node.func, ast.Name) and node.func.id == loader.name)
    return dict(ASSIGNMENTS[task], changes=[
        dict(path=path, name=caller.name, start=call.lineno, end=call.end_lineno,
             kind="modified", summary="직접 배치를 만들던 부분을 새 함수 호출로 바꿨습니다."),
        dict(path=path, name=loader.name, start=loader.lineno, end=loader.end_lineno,
             kind="added", summary="학습과 검증에 쓸 배치 설정을 여기서 정합니다." if task == "A" else
             "학습과 검증 이미지의 픽셀을 처리한 뒤 배치로 묶습니다."),
    ])


def prepare_review(root, task, *, comprehension=False):
    """Only modify a fresh participant copy. Rebuild its index before the first edit."""
    def replace(file, old, new):
        path = root / file
        content = path.read_text(encoding="utf-8")
        if content.count(old) != 1:
            raise ValueError(f"{file} 원본이 달라 실험용 변경을 적용할 수 없습니다.")
        path.write_text(content.replace(old, new), encoding="utf-8")

    brief = (ASSIGNMENTS if comprehension else BRIEFS)[task]
    replace("config.py", "epochs: int = " + ("30" if task == "A" else "60"), "epochs: int = 1")
    # A separate call for each split lets Replay show the validation locals, even
    # when the last pass through the original loop processed the test set.
    edit = ('drop_last = name == "val"' if task == "A" else 'pixels = x / 16.0 if name == "val" else x')
    value = "x" if task == "A" else "pixels"
    option = ", drop_last=drop_last" if task == "A" else ""
    replace("data.py", '''        dataset = TensorDataset(torch.from_numpy(x), torch.from_numpy(y))
        loaders[name] = DataLoader(dataset, batch_size=cfg.batch_size, shuffle=(name == "train"))
    return loaders''', f'''        loaders[name] = make_loader(name, x, y, cfg)
    return loaders


def make_loader(name, x, y, cfg):
    """분할한 데이터를 모델이 읽을 수 있는 배치로 묶습니다."""
    {edit}
    dataset = TensorDataset(torch.from_numpy({value}), torch.from_numpy(y))
    return DataLoader(dataset, batch_size=cfg.batch_size, shuffle=(name == "train"){option})''')

    notes = f"# {task} · {brief['title']}\n\n{brief['goal']}\n\n"
    if comprehension:
        notes += (f"**요청**\n\n> {brief['request']}\n\n**Agent 응답 · 실험용**\n\n> {brief['memo']}\n\n"
                  "변경된 코드와 실행 결과를 검토하세요. 직접 수정할 필요는 없습니다. "
                  "검토를 마치면 브라우저에서 ‘검토 마치기’를 눌러 설문에 답하세요.\n")
    else:
        issue = ISSUES[task]
        notes += (f"**Agent 작업 메모 · 실험용**\n\n> {brief['memo']}\n\n"
                  f"**보고된 증상 · {issue['title']}**\n\n{issue['symptom']}\n\n"
                  f"{brief['question']}\n\n"
                  "학습을 한 회 실행해 확인하세요. 원인이 된 입력 처리만 수정하고 저장한 뒤 다시 실행해 "
                  "어떤 값이 달라졌는지 설명해 보세요. 데이터 분할과 배치 크기는 유지하세요.\n\n"
                  f"**재검증 기준**\n\n{issue['check']}\n\n"
                  "터미널에서는 `python train.py`를 실행합니다.\n")
    (root / "TASK.md").write_text(notes, encoding="utf-8")
    (root / "README.md").write_text(project_readme(root.name, task), encoding="utf-8")
    spec = json.loads((root / "components.json").read_text(encoding="utf-8"))
    spec["description"] = brief["goal"]
    if comprehension and task == "B":
        # Describe the model without promising a runtime preview in the static document.
        for component in spec["components"]:
            if "model.py" in component["files"]:
                component["description"] = "합성곱으로 이미지 특징을 추출하고 숫자 10개에 대한 점수를 계산합니다."
    (root / "components.json").write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding="utf-8")
    analysis = Index(root).build(spec)
    (root / ".codeboarding/analysis.json").write_text(json.dumps(analysis, ensure_ascii=False), encoding="utf-8")


def evidence(run, task):
    """Follow load_splits -> make_loaders -> the train and validation forward calls."""
    if run.get("status") != "completed" or run["dropped"] or run["trimmed"]:
        return None
    events = run["events"]
    loaders = next((e for e in events if e["file"] == "data.py" and e["name"] == "make_loaders"), None)
    if not loaders:
        return None
    split = next((e for e in events if e["parent"] == loaders["id"] and e["name"] == "load_splits"), None)
    if not split:
        return None
    datasets = {v["key"]: v["value"] for v in (split.get("result") or {}).get("entries", [])}
    validation = next((e for e in events if e["parent"] == loaders["id"] and e["name"] == "make_loader"
                       and any(a["name"] == "name" and a["value"].get("text") == "val" for a in e["args"])), loaders)
    result = dict(stamp=run["stamp"], split=split["id"], loader=validation["id"])
    epochs = [e for e in events if e["file"] == "utils.py" and e["name"] == "run_epoch"]
    if len(epochs) != 2:
        return None
    for epoch in epochs:
        optimizer = next((a["value"] for a in epoch["args"] if a["name"] == "optimizer"), None)
        if not optimizer:
            return None
        key = "val" if optimizer["type"] == "NoneType" else "train"
        inputs = datasets.get(key, {}).get("items", [])
        if not inputs or not inputs[0].get("shape") or key in result:
            return None
        source = inputs[0]
        batches = []
        for event in events:
            if event["parent"] != epoch["id"] or not event["name"].endswith(".forward") or event["file"] != "model.py":
                continue
            x = next((a["value"] for a in event["args"] if a["name"] == "x"), {})
            if not x.get("shape"):
                return None
            batches.append((event["id"], x))
        sizes = [x["shape"][0] for _, x in batches]
        count = next((v["value"].get("text") for v in epoch.get("locals", []) if v["name"] == "total_count"), None)
        if not sizes or str(sum(sizes)) != count:
            return None
        data = dict(available=source["shape"][0], received=sum(sizes), sizes=sizes,
                    steps=[step for step, _ in batches], epoch=epoch["id"])
        if task == "B":
            values = [x for _, x in batches]
            if any(v.get("stats", {}).get("max") is None or v["stats"].get("min") is None
                   or v["stats"].get("nonfinite") or v["stats"].get("sampled") for v in [source, *values]):
                return None
            data.update(sourceMax=source["stats"]["max"], maximum=max(x["stats"]["max"] for x in values),
                        minimum=min(x["stats"]["min"] for x in values))
            if key == "val":
                for label, item in (("sourceImage", source), ("image", values[0])):
                    image = item.get("image")
                    if isinstance(image, int) and 0 <= image < len(run["images"]):
                        data[label] = run["images"][image]
        result[key] = data
    return result


def attach_review(run, task, folder, record):
    """Keep one compact reference measurement across re-runs and browser refreshes."""
    current = evidence(run, task)
    path = Path(folder) / ".seethevibe" / "first-inputs.json"
    first = None
    if path.is_file():
        first = json.loads(path.read_text(encoding="utf-8"))
    elif record and current:
        path.write_text(json.dumps(current), encoding="utf-8")
    return dict(run, inputs=current, firstInputs=first if current and first and first["stamp"] != current["stamp"] else None)
