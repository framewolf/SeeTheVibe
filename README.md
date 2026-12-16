# SeeTheVibe

KAIST AI618 팀 12 프로젝트입니다.

CodeBoarding 다이어그램으로 코드 구조를 탐색하고, 선택한 코드에 대해 AI에게 질문하거나 수정을 요청하는 로컬 도구입니다.

## 사용자 평가 시작하기

**[진행자용 설치·운영 안내](user-study/README.md)** · **[참가자용 안내](user-study/participant.md)**

참가자는 브라우저 한 탭에서 센서 데이터와 손글씨 이미지 프로젝트를 차례로 검토합니다. CodeBoarding 구조 문서와 SeeTheVibe를 한 번씩 사용해 Agent가 바꾼 코드가 모델 입력에 어떤 영향을 주는지 확인합니다. 총 10문항이며 약 14분이 걸립니다. 두 조건 모두 VS Code, API 키, Google 설문 없이 진행합니다.

### 처음 설치하고 끝까지 연습하기

macOS 또는 Linux에서 Git, Python 3.12, Node.js 22.12 이상과 npm을 준비하세요. 두 예제와 구조도가 저장소에 포함되어 있습니다. 아래 명령은 설치부터 연습용 서버 실행까지 이어집니다.

```bash
git clone --branch geonwoo --single-branch https://github.com/framewolf/SeeTheVibe.git
cd SeeTheVibe
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm --prefix web ci
npm --prefix web run build
.venv/bin/python user_study.py P00
```

1. 터미널에 주소가 출력될 때까지 기다린 뒤 같은 컴퓨터에서 [평가 화면](http://127.0.0.1:7630/)을 엽니다. 터미널은 열어 둡니다.
2. **1분 탐색 시작**을 누르고 코드를 읽습니다. 준비되면 **사전 설문으로**를 누릅니다. 1분이 지나면 자동으로 이동합니다.
3. 사전 1문항을 제출하면 최대 3분 30초 동안 검토합니다. **Agent가 변경한 코드**에서 수정·추가한 행을 눌러 코드를 확인합니다. **검토 마치기 → 사용 후 설문으로**를 누르고 사후 4문항을 제출합니다.
4. **B 예제 소개로**를 누르고 두 번째 과제를 진행합니다. **전체 10문항 중 10문항을 제출했습니다**가 보이면 완료입니다.

### 본 실험과 결과 확인

`P00`은 집계에서 제외됩니다. 한 사람씩 진행할 때는 이전 탭을 닫고 터미널에서 Ctrl+C로 서버를 종료한 뒤, 저장소 루트에서 다음 참가자 번호로 실행하세요. 7~8명은 `P01`부터 `P07` 또는 `P08`까지 서로 다른 번호를 사용합니다.

```bash
.venv/bin/python user_study.py P01
```

실험이 끝나면 다음 명령으로 과제별 CSV를 만듭니다. 한 참가자에게 A와 B 두 행이 있고 모두 `phase=done`인지 확인하세요.

```bash
.venv/bin/python analyze_log.py --trials study-data --output study-data/summary.csv
```

기록을 이어가려면 같은 실행 명령에 `--resume`을 붙입니다. [도구 배정, 새 리허설, 포트 변경과 결과 해석](user-study/README.md)은 진행자만 확인하세요. 아래 일반 예제와 데모 서버는 평가에 필요하지 않습니다.

## 분류 예제 두 개로 시작하기

Python 3.12와 Node.js 22.12 이상을 권장합니다. 두 예제와 사용자 연구는 저장소 루트의 `.venv`를 함께 사용합니다. 두 저장소를 바탕으로 실험용 과제와 한국어 코드 지도를 포함했습니다. 센서 예제의 기본 샘플 수와 학습률은 각각 400과 0.01로 조정했습니다.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm --prefix web ci
npm --prefix web run build
.venv/bin/python server.py --examples --demo
```

위 명령은 macOS와 Linux 기준입니다. `.venv/bin/python`을 직접 사용하면 셸에서 환경을 활성화할 필요가 없습니다. 터미널에서 `python train.py`를 직접 실행하려면 저장소 루트에서 먼저 `source .venv/bin/activate`를 실행하세요. 일반 워크스페이스의 실행 환경은 기존 설정을 유지합니다.

| 예제 열기 | 확인할 내용 | 원본 |
|---|---|---|
| [센서 데이터 분류](http://127.0.0.1:7618/?example=tabular-classifier) | 학습 정확도가 검증 정확도보다 10%p 이상 높으면 경고를 출력하고 학습을 계속합니다. | [comibear/tabular-classifier](https://github.com/comibear/tabular-classifier/tree/9ffa2210f45c3b3a10403ce1521943a7b39bb677) |
| [손글씨 숫자 분류](http://127.0.0.1:7618/?example=digits-classifier) | 검증 정확도가 처음 95% 이상이 되는 회차를 출력하고 학습을 멈춥니다. | [comibear/digits-classifier](https://github.com/comibear/digits-classifier/tree/067284815db42c9bd6af2726afcb6df62f529f23) |

1. 상단에서 예제를 고르고 **과제 보기 → train.py 열기**를 누릅니다. 예제를 바꾸면 새 화면이 열리므로 편집 중인 내용은 먼저 저장하세요.
2. **Replay → 학습 → Run and record**로 학습합니다. **학습 결과**에서 정확도 또는 손실 그래프의 회차를 고르고 **학습 호출 보기** 또는 **검증 호출 보기**를 누르면 해당 `run_epoch` 호출로 이동합니다.
3. 수정 후 **Save → Run again → 학습 결과 → 프로그램 출력**에서 경고나 종료 회차를 확인하세요. 터미널에서는 작업 폴더에서 `python train.py`를 실행합니다. 추가 테스트가 필요하면 **평가 → Run and record → 평가 결과**에서 모델을 평가할 수 있습니다.
4. **Ask about this**로 실행 단계를 첨부하거나, **train.py**의 **main**을 Shift+클릭해 학습과 검증을 구분하는 예제 질문을 보내세요. **Agent Context**에서 추천 코드를 검토하고 답변의 근거 줄을 열어 볼 수 있습니다.

`--demo`에서는 실제 모델을 학습·평가하고, 채팅만 로컬 예제 응답을 사용합니다. 에이전트에 자유롭게 질문하거나 코드 수정을 요청하려면 `OPENAI_API_KEY`를 설정하고 `--demo`를 빼세요. 학습 환경이 별도라면 `--python <인터프리터 경로>`를 추가합니다.

각 예제의 `checkpoints/`에 학습 결과가, `.seethevibe/`에 학습·평가별 기록이 저장됩니다. 예제의 함수를 추가하거나 위치를 바꾼 경우 다음 명령으로 지도를 다시 만든 뒤 화면에서 새로고침합니다. 손글씨 예제는 폴더 이름을 `digits-classifier`로 바꿉니다.

```bash
python3 indexer.py --workspace examples/tabular-classifier --components examples/tabular-classifier/components.json
```

## 데모 실행

CodeBoarding 저장소의 소스와 미리 생성된 다이어그램을 여는 데모입니다. 채팅은 로컬 데모 응답을 사용하므로 API 키가 필요 없습니다.

Git, Python 3.10 이상, Node.js 22.12 이상이 필요합니다. 아래 첫 명령이 현재 위치에 `SeeTheVibe` 폴더를 만듭니다.

```bash
git clone https://github.com/framewolf/SeeTheVibe.git
cd SeeTheVibe
git clone --depth 1 https://github.com/CodeBoarding/CodeBoarding.git demo-repo
npm --prefix web ci
npm --prefix web run build
python3 server.py --workspace demo-repo --demo
```

서버가 실행되면 브라우저에서 [SeeTheVibe](http://127.0.0.1:7618)를 엽니다.

## 핵심 기능

- **탐색과 편집** · 컴포넌트에서 파일과 심볼로 들어가 실제 소스를 열고 수정합니다.
- **다이어그램 첨부** · 노드나 엣지를 **Shift+클릭**해 채팅에 추가합니다. 다시 Shift+클릭하면 해제되고, 첨부 칩에 메모를 적을 수 있습니다.
- **변경 검토** · AI가 제안한 수정은 diff를 확인한 뒤 적용합니다.

## Agent Context

채팅의 **보낼 코드 확인하기** 또는 지도 위 **Agent Context**를 누르면 다음 질문에 포함될 코드가 보입니다. 초록색은 첨부한 범위, 노란색은 첫 첨부의 호출 관계에서 찾은 추천 코드, 회색은 이번 질문에 첨부하지 않은 파일입니다. 추천 항목은 코드를 열어 직접 첨부해야 전송됩니다.

아래 학습 예제에서 **Files → train.py → View symbols**로 이동해 `train_loop`를 Shift+클릭하세요. 예제 질문을 보내고 **Agent Context 열기**에서 `EarlyStopping`과 `main`을 추가한 뒤 **다시 질문하기**를 누릅니다. 답변 아래 `main.py:22`를 누르면 질문 당시의 코드가 열리고, **Source**로 현재 파일의 같은 줄에 이동할 수 있습니다.

미리보기는 저장된 파일을 기준으로 합니다. 질문마다 최대 8개 항목, 항목마다 최대 4개 구간, 코드 합계 24,000자까지 첨부됩니다. 미리보기 이후 첨부 내용이 바뀌면 전송을 중단합니다. 코드 분량에는 질문과 메모, 항목 설명, 이전 대화가 포함되지 않습니다. `--demo`에서는 예제 질문에 로컬 규칙으로 응답합니다.

## 실행 재생 (동적 분석)

스크립트를 한 번 실행하면서 함수 호출, 입력과 출력 값, 출력문을 기록하고, 그 실행을 다이어그램 위에서 한 호출씩 재생합니다. 위의 `npm` 명령 두 개로 화면을 빌드한 뒤, 저장소에 포함된 예제로 확인할 수 있습니다.

```bash
python3 server.py --workspace examples/pipeline --run "main.py" --demo
```

다이어그램 위의 **Replay** 버튼을 누릅니다. 기록이 없으면 **Run and record**를 눌러 프로그램을 한 번 실행합니다. `examples/policy`는 이미지가 처리되는 과정을 보여 주는 예제이며 NumPy가 필요합니다.

- **단계 보기** · 한 단계는 함수가 한 번 실행되는 것입니다. 무엇이 실행되는지, 무엇이 들어가고(Went in) 나왔는지(Came out), 지금까지 무엇이 출력되었는지를 보여 줍니다. 지도에서 주황색이 지금 실행 중인 부분입니다.
- **코드에서 한 줄씩 보기** · Source 창이 실행 중인 함수로 이동하고, 각 줄 옆에 그 줄이 만든 값이나 이미지를 표시합니다.
- **Function guide** · 함수의 설명과 실행 기록에서 목적, 호출 과정, 결과를 보여 줍니다. 핀을 누르면 다음 단계로 넘어가도 설명이 유지되고, 고정을 풀면 현재 함수로 돌아옵니다.
- **재생** · 기본 속도는 한 단계에 3초입니다. **Skip repeats**가 켜져 있으면 함수마다 처음과 마지막 실행만 재생합니다. <kbd>,</kbd> <kbd>.</kbd>로 한 단계씩 이동하고 <kbd>K</kbd>로 재생하거나 멈춥니다.
- **질문하기** · **Ask about this**를 누르면 그 단계의 값과 코드가 채팅에 첨부됩니다.
- **고친 뒤 비교** · 코드를 고치고 **Run again**을 누른 뒤 동작이 달라졌다면 **See what changed**에서 전후를 비교합니다.

제한: 함수마다 200번, 실행마다 5,000단계, 단계마다 400줄까지 자세히 기록합니다. 큰 배열과 긴 목록은 일부만 비교하므로 작은 변경을 놓칠 수 있고, 역전파로 계산된 기울기는 표시하지 않습니다.

기록은 워크스페이스의 `.seethevibe/trace.json`에 저장됩니다. 다른 인터프리터로 실행하려면 `--python <경로>`를 지정합니다. 서버 없이 기록하려면 다음 명령을 사용합니다.

```bash
python3 tracer.py --root <workspace> --output <workspace>/.seethevibe/trace.json <script> [arguments]
```

`--run`으로 지정한 스크립트는 서버를 실행한 사용자의 권한으로 실행되므로 신뢰하는 워크스페이스에서만 사용합니다.

CodeBoarding 분석이 없는 Python 워크스페이스는 구문 트리만으로 호환 인덱스를 만들 수 있습니다.

```bash
python3 indexer.py --workspace <workspace>
```

## 데모 영상

예제 파이프라인으로 실행 재생 과정을 자막과 함께 녹화합니다. 처음 한 번은 `web` 폴더에서 `npx playwright install chromium`으로 브라우저를 설치해야 합니다. 결과는 `web/demo-results/seethevibe-replay.webm`(1440×900, 약 1분)에 저장됩니다.

```bash
npm --prefix web run build
npm --prefix web run demo
```

## 사용자 연구 기록

아래 옵션은 일반 워크스페이스에서 상호작용만 기록할 때 사용합니다. [두 분류기 비교 연구](user-study/README.md)에서는 `user_study.py`가 배정과 설문, 기록을 함께 관리합니다.

`--study-log <폴더>`를 지정하면 브라우저 세션마다 상호작용 이벤트를 `<폴더>/<세션 ID>.jsonl`에 기록합니다. 기본값은 기록하지 않음입니다. 참가자, 과제, 조건은 주소에 붙여 전달합니다.

```bash
python3 server.py --workspace examples/pipeline --run "main.py" --demo --study-log study-logs
```

브라우저에서 `http://127.0.0.1:7618/?participant=P01&task=T1&condition=replay`를 엽니다.

- **비교 조건** · 같은 명령에 `--no-replay`를 추가하면 실행 재생만 숨긴 기준 조건이 됩니다. 다이어그램, 편집기, 채팅은 그대로입니다. 주소에 적은 `condition`과 별도로, 실제로 재생 기능이 켜져 있었는지가 요약의 `replay` 열에 기록됩니다.
- **기록하는 이벤트** · 다이어그램 이동과 선택, 첨부, 메시지 전송과 응답 시간, 제안된 변경의 미리보기·적용·취소, 저장, 파일 열기, 실행 기록과 재생 단계, 도움말, 탭 숨김과 복귀.
- **메시지 내용** · 기본으로는 길이와 첨부 종류만 기록합니다. 내용까지 기록하려면 `--study-log-messages`를 추가합니다.
- **요약** · 세션마다 과제 시간, 활성 시간(2분 넘는 공백과 탭 숨김 제외), 메시지 수, 평균 응답 시간, 적용한 변경 수, 첫 적용까지의 시간, 재생 단계 수 등을 CSV로 만듭니다.

```bash
python3 analyze_log.py study-logs --output study-summary.csv
```

## 추후 계획

GitHub 저장소 URL을 입력해 다른 프로젝트를 분석하고 다이어그램을 만드는 기능을 추가할 예정입니다.
