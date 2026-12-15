// Paste the whole file in a new project at https://script.google.com/home/projects/create
// Run createStudyForm. Keep this object valid JSON so the local survey can use it too.
const SURVEY = {
  "title": "코드 탐색과 기능 구현 경험 설문",
  "understanding": "이 프로젝트에서 학습과 검증을 담당하는 함수들이 어떻게 연결되는지 설명할 수 있다.",
  "tracing": "프로그램 실행 중 특정 함수에 어떤 값이 들어가고 어떤 결과가 나오는지 확인하기 쉬웠다.",
  "interface": "제공된 코드 탐색 화면에서 원하는 정보를 어디서 찾을지 바로 알 수 있었다.",
  "obstacle": "코드를 이해하거나 기능을 구현하면서 가장 헷갈리거나 막혔던 지점은 무엇이었나요? 어떤 방법을 시도했고, 결과는 어땠나요?",
  "hint": "해결하지 못했다면 어디까지 시도했는지 적어 주세요. 막힌 점이 없었다면 ‘없음’이라고 적어 주세요. 이름, 연락처, 코드 원문은 적지 마세요.",
  "ratings": ["전혀 그렇지 않다", "그렇지 않다", "보통이다", "그렇다", "매우 그렇다"],
  "notTried": "확인을 시도하지 않음"
}

function createStudyForm() {
  const properties = PropertiesService.getScriptProperties()
  const saved = properties.getProperty('studyForm')
  if (saved) {
    const previous = JSON.parse(saved)
    console.log(previous.editor)
    console.log(JSON.stringify(previous.links))
    return
  }

  // Create a draft. The organizer chooses respondent access and publishes it.
  const form = FormApp.create(SURVEY.title, false)
  form.setDescription('과제마다 시작 전과 종료 후에 한 번씩 응답합니다. 진행자가 제공한 과제 코드와 응답 시점을 확인하세요. 이름과 이메일은 묻지 않습니다. 참여는 자율이며 언제든 중단할 수 있습니다.')
    .setCollectEmail(false)
    .setLimitOneResponsePerUser(false)
    .setAllowResponseEdits(false)
    .setPublishingSummary(false)
    .setShowLinkToRespondAgain(false)
    .setShuffleQuestions(false)
    .setConfirmationMessage('응답을 저장했습니다. 이 탭을 닫고 과제 화면에서 제출 확인을 눌러 주세요.')

  const code = form.addListItem().setTitle('과제 코드').setRequired(true)
  const codes = []
  for (let n = 0; n <= 10; n++) {
    const id = 'P' + String(n).padStart(2, '0')
    codes.push(id + '-A', id + '-B')
  }
  code.setChoiceValues(codes)
  const phase = form.addMultipleChoiceItem().setTitle('응답 시점').setRequired(true)
  const pre = form.addPageBreakItem().setTitle('사용 전 · 과제 시작 전')
  scale_(form, '1. ' + SURVEY.understanding)
  // Navigation on a page break applies to the page immediately BEFORE it.
  const post = form.addPageBreakItem().setTitle('사용 후 · 방금 마친 과제')
  post.setGoToPage(FormApp.PageNavigationType.SUBMIT)
  phase.setChoices([phase.createChoice('사용 전', pre), phase.createChoice('사용 후', post)])
  form.addMultipleChoiceItem().setTitle('2. ' + SURVEY.tracing)
    .setChoiceValues(SURVEY.ratings.map((label, i) => (i + 1) + ' · ' + label).concat(SURVEY.notTried))
    .setRequired(true)
  scale_(form, '3. ' + SURVEY.interface)
  form.addParagraphTextItem().setTitle('4. ' + SURVEY.obstacle).setHelpText(SURVEY.hint).setRequired(true)
  scale_(form, '5. ' + SURVEY.understanding)

  function link(label) {
    return form.createResponse().withItemResponse(code.createResponse('P00-A'))
      .withItemResponse(phase.createResponse(label)).toPrefilledUrl()
  }
  const result = {editor: form.getEditUrl(), links: {before: link('사용 전'), after: link('사용 후')}}
  properties.setProperty('studyForm', JSON.stringify(result))
  console.log(result.editor)
  console.log(JSON.stringify(result.links))
}

function scale_(form, title) {
  return form.addScaleItem().setTitle(title).setBounds(1, 5)
    .setLabels(SURVEY.ratings[0], SURVEY.ratings[4]).setRequired(true)
}
