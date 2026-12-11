# SeeTheVibe

KAIST AI618 팀 12 프로젝트입니다.

CodeBoarding 다이어그램으로 코드 구조를 탐색하고, 선택한 코드에 대해 AI에게 질문하거나 수정을 요청하는 로컬 도구입니다.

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

## 추후 계획

GitHub 저장소 URL을 입력해 다른 프로젝트를 분석하고 다이어그램을 만드는 기능을 추가할 예정입니다.
