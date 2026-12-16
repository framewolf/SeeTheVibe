import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, ClipboardList, Clock3, Copy, ExternalLink, FileCode2, FolderGit2 } from 'lucide-react'
import Markdown from 'react-markdown'
import { useAdvance } from './useAdvance'
import { Modal } from './Modal'
import { StudyReader } from './StudyReader'
import { ReviewClock } from './ReviewTimer'
import type { QuizQuestion, Trial, WorkspaceInfo } from './types'
import './study.css'

const goals = {
  A: '학습 정확도가 검증 정확도보다 10%p 이상 높은 회차마다 경고를 한 번 출력하고 학습을 계속하세요.',
  B: '검증 정확도가 처음 95% 이상이 되면 해당 회차 번호를 출력하고 학습을 멈추세요.',
}

export function TaskTimer({ started, duration = 240 }: { started: string; duration?: number }) {
  const end = Date.parse(started) + duration * 1000
  const remaining = () => Math.min(duration, Math.max(0, Math.ceil((end - Date.now()) / 1000)))
  const [seconds, setSeconds] = useState(remaining)
  useEffect(() => {
    const tick = () => setSeconds(remaining())
    const timer = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [end])
  return <span className={`trial-clock${seconds <= 30 ? ' ending' : ''}`} title="시간이 끝나면 설문으로 이동하세요. 자동으로 제출되지 않습니다.">
    <Clock3 size={14} aria-hidden />
    {seconds ? <span role="timer" aria-label="남은 작업 시간">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
      : <span role="status">저장 후 설문으로</span>}
  </span>
}

export function ReviewEnded({ trial }: { trial: Trial }) {
  const { pending, error, advance } = useAdvance('task')
  return <main className="survey-page review-ended">
    <article>
      <header><b>{trial.code}</b>Agent 작업 검토</header>
      <h1 role="status">검토 시간이 끝났습니다</h1>
      <p>이제 이 탭에서 방금 살펴본 코드와 사용 경험에 관한 4문항에 답해 주세요. 확인하지 못한 객관식 문항은 ‘잘 모르겠다’를 선택해도 됩니다.</p>
      {error && <p role="alert">{error}</p>}
      <footer><span>사후 설문은 직접 제출해야 합니다.</span>
        <button className="button primary" disabled={pending} onClick={() => void advance()}>
          {pending ? '이동 중…' : '사용 후 설문으로'} <ArrowRight size={16} />
        </button>
      </footer>
    </article>
  </main>
}

function Scale({ trial, name, index }: { trial: Trial; name: 'understanding' | 'tracing' | 'interface'; index: number }) {
  const q = trial.questions
  return <fieldset className="trial-question">
    <legend><b>{index}.</b> {q[name]}</legend>
    <div className="trial-ratings">
      {q.ratings.map((label, i) => <label key={i}>
        <input required type="radio" name={name} value={i + 1} />
        <span><b>{i + 1}</b>{label}</span>
      </label>)}
    </div>
    {name === 'tracing' && <label className="trial-check"><input type="radio" name={name} value="NA" />{q.notTried}</label>}
  </fieldset>
}

function Choice({ question, name, index }: { question: QuizQuestion; name: 'runtime' | 'cause'; index: number }) {
  return <fieldset className="trial-question">
    <legend><b>{index}.</b> {question.prompt}</legend>
    <div className={`quiz-options ${name}`}>
      {question.options.map((text, i) => <label key={text}>
        <input required type="radio" name={name} value={i + 1} /><span>{text}</span>
      </label>)}
    </div>
  </fieldset>
}

const examples = {
  A: {
    title: '센서 데이터 분류',
    summary: '기계의 센서 측정값을 보고 기계가 정상인지, 고장이 있다면 얼마나 심한지 예측합니다.',
    input: '기계 한 대의 센서값 20개', model: '다층 신경망 (MLP)', output: '정상 · 경미한 고장 · 심각한 고장',
  },
  B: {
    title: '손글씨 숫자 분류',
    summary: '손으로 쓴 숫자 한 글자를 흑백 이미지로 받아 어떤 숫자인지 예측합니다.',
    input: '8 × 8 픽셀 흑백 이미지', model: '합성곱 신경망 (CNN)', output: '0부터 9까지의 숫자 중 하나',
  },
}

export const projectFiles = [
  ['train.py', '학습 실행'], ['evaluate.py', '모델 평가'],
  ['data.py', '데이터 준비'], ['model.py', '신경망 정의'],
  ['config.py', '실행 설정'], ['utils.py', '공통 함수'],
]

function toolName(trial: Trial) {
  if (trial.codeboarding) return 'CodeBoarding 구조 문서'
  return trial.condition === 'baseline' ? '코드 지도 + 코드 뷰어' : 'SeeTheVibe'
}

function ToolIntro({ trial }: { trial: Trial }) {
  return <section className="tool-intro">
    <h2>검토 도구 · {toolName(trial)}</h2>
    {trial.condition === 'baseline'
      ? <p>먼저 파일 목록에서 코드를 읽습니다. 사전 설문 후에는 이 탭에서 <b>구조도와 소스 코드</b>를 살펴봅니다.</p>
      : <p>먼저 이 탭에서 <b>지도의 파일 이름을 눌러 코드</b>를 읽습니다. 사전 설문 후에는 ‘입력 추적하기’로 실행값도 확인할 수 있어요.</p>}
  </section>
}

function ProjectIntro({ name, trial, onNext, pending, error }: {
  name: string; trial: Trial; onNext: () => void; pending?: boolean; error?: string
}) {
  const example = examples[trial.task]
  const ready = trial.phase === 'ready'
  return <article className="project-intro">
    <header><b>{trial.code}</b><span>예제 {trial.task} 소개</span><span className="survey-duration">{ready ? '아직 시작 전' : '예제 요약'}</span></header>
    <h1>{example.title}</h1>
    <div className="project-repo"><FolderGit2 size={17} aria-hidden />
      <code>comibear/<strong>{name}</strong></code><span>실험용 사본</span>
    </div>
    <p>{example.summary}</p>
    {trial.comprehension && ready && <section className="study-plan">
      <h2>{trial.paired ? `전체 10문항 · ${trial.task === 'A' ? '첫 번째 프로젝트 (1~5번)' : '두 번째 프로젝트 (6~10번)'}` : '단일 프로젝트 · 5문항'}</h2>
      <p>미리 준비한 Agent의 설명과 실제 코드가 일치하는지 확인합니다. 직접 수정할 필요는 없습니다.</p>
      <ol>
        <li><b>코드 탐색</b>{trial.canFinishExploration ? '최대 1분' : '1분'}</li><li><b>사전 설문</b>1문항</li>
        <li><b>작업 검토</b>3분 30초</li><li><b>사후 설문</b>4문항</li>
      </ol>
    </section>}
    <dl className="project-io">
      <div><dt>입력</dt><dd>{example.input}</dd></div>
      <div><dt>모델</dt><dd>{example.model}</dd></div>
      <div><dt>예측 결과</dt><dd>{example.output}</dd></div>
    </dl>
    {trial.comprehension && ready && <ToolIntro trial={trial} />}
    <details open={!trial.comprehension || !ready} className="project-file-list">
      <summary>주요 파일과 역할</summary>
      <ul className="project-files">
        {projectFiles.map(([file, role]) => <li key={file}><FileCode2 size={15} aria-hidden /><code>{file}</code><span>{role}</span></li>)}
      </ul>
    </details>
    {trial.comprehension && ready && <small className="study-privacy">과제 번호와 함께 응답, 실행 내역, 화면 조작 기록이 저장됩니다. 언제든 중단할 수 있습니다.</small>}
    {error && <p role="alert">{error}</p>}
    <footer>
      {ready ? <span>{trial.canFinishExploration
        ? '탐색을 마치면 ‘사전 설문으로’를 누르세요.'
        : 'README와 코드를 자유롭게 살펴보세요.'}<br />1분이 지나면 사전 설문으로 자동 이동합니다.</span>
        : <span>다음 화면에서 지금의 이해도를 묻습니다.<br />사전 설문을 마치면 과제 타이머가 시작됩니다.</span>}
      <button className="button primary" disabled={pending} onClick={onNext}>{ready ? '1분 탐색 시작' : '사전 설문으로'} <ArrowRight size={16} /></button>
    </footer>
  </article>
}

export function Survey({ trial, name }: { trial: Trial; name: string }) {
  const { questions: q, phase, code, task, link, comprehension } = trial
  const before = phase === 'before'
  const offset = comprehension && trial.paired && task === 'B' ? 5 : 0
  const total = trial.paired ? 10 : 5
  const [intro, setIntro] = useState(before && !trial.exploreSeconds)
  const [missing, setMissing] = useState(() => [2, 3, 4, 5].map(n => n + offset))
  const localPost = comprehension && phase === 'after'
  const showIntro = (visible: boolean) => {
    setIntro(visible)
    window.scrollTo(0, 0)
  }
  const { pending, error, advance } = useAdvance(phase)
  if (phase === 'ready') return <main className="survey-page before">
    <ProjectIntro trial={trial} name={name} pending={pending} error={error} onNext={() => void advance()} />
  </main>
  if (phase === 'explore' && trial.reading) return <StudyReader trial={trial} name={name} reading={trial.reading} />
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (link) { void advance({ submitted: true }); return }
    const answers: Record<string, string | number> = {}
    new FormData(e.currentTarget).forEach((v, key) => {
      answers[key] = key === 'obstacle' || v === 'NA' ? String(v).trim() : Number(v)
    })
    void advance({ answers })
  }
  return <main className={`survey-page ${phase}${localPost ? ' local-post' : ''}`}>
    {intro && <ProjectIntro trial={trial} name={name} onNext={() => showIntro(false)} />}
    <article hidden={intro}>
      <header><b>{code}</b><span>{examples[task].title} · <code>{name}</code></span>
        {phase !== 'done' && <span className="survey-duration">{before ? '1문항 · 약 15초' : '4문항 · 약 1분'}</span>}
      </header>
      {comprehension && <div className="survey-progress" aria-label="설문 진행 순서">
        {Array.from({ length: total }, (_, i) => <span key={i}
          className={i < offset + (before ? 0 : phase === 'done' ? 5 : 1) ? 'submitted' : i < offset + (before ? 1 : 5) ? 'current' : ''} />)}
      </div>}
      {phase === 'done' ? <>
        <h1>{comprehension ? `전체 ${total}문항 중 ${offset + 5}문항을 제출했습니다.` : `과제 ${task}의 응답을 마쳤습니다.`}</h1>
        {trial.nextTask || trial.nextPort ? <>
          <p>아래 버튼으로 같은 탭에서 B를 이어 가세요. B 소개 화면에서 ‘1분 탐색 시작’을 누르기 전까지 쉴 수 있습니다.</p>
          <a className="button primary" href={trial.nextTask ? '/B/' : `http://127.0.0.1:${trial.nextPort}/`} rel="noreferrer">B 예제 소개로 <ArrowRight size={16} /></a>
        </> : comprehension ? <p>응답이 저장됐습니다. 이제 이 탭을 닫으셔도 됩니다. 참여해 주셔서 감사합니다.</p> : <p>{task === 'A' ? '진행자에게 완료를 알리고 다음 과제 안내를 기다려 주세요.' : '참여해 주셔서 감사합니다. 진행자에게 완료를 알려 주세요.'}</p>}
      </> : <>
        <h1>{before ? '사용 전 이해도' : comprehension ? 'Agent 작업 이해도와 사용 경험' : '사용 후 경험'}</h1>
        {before ? <>
          <p>{trial.exploreSeconds
            ? '방금 읽은 README와 코드를 바탕으로 지금 설명할 수 있는 정도에 답해 주세요. 설문을 마치면 3분 30초 동안 과제를 진행합니다.'
            : '예제 소개를 읽고, 코드를 열기 전인 지금 설명할 수 있는 정도에 답해 주세요.'}</p>
          <button className="text-button" disabled={pending} onClick={() => showIntro(true)}><ArrowLeft size={15} />예제 요약 다시 보기</button>
          {comprehension && <div className="trial-goal before-tool">
            <strong>제출 후 바로 검토 시작 · {toolName(trial)}</strong>
            {trial.codeboarding ? '이 탭에서 구조도를 보고 컴포넌트 목록의 파일 이름을 눌러 변경된 코드를 확인하세요.'
              : trial.condition === 'baseline'
              ? '이 탭에 파일 지도와 data.py가 열립니다. 지도에서 다른 파일을 눌러 코드도 살펴보세요.'
              : '다음 화면에서 ‘입력 추적하기’를 눌러 실제 실행값을 확인할 수 있습니다.'}
            <span>남은 시간은 화면 상단에 표시됩니다. 검토 화면에서 알림음을 켜면 30초 전과 종료 시 소리가 납니다.</span>
          </div>}
          {!trial.review && <div className="trial-goal"><strong>이번 과제 · 4분</strong>{goals[task]}</div>}
        </> : <p>{comprehension
          ? '방금 검토한 Agent의 코드와 실행 결과를 기준으로 답해 주세요. 확인하지 못한 내용은 ‘잘 모르겠다’를 선택하세요.'
          : '작업을 마치지 못했어도 방금 사용한 화면을 기준으로 답해 주세요.'}</p>}
        <form onSubmit={submit} onChange={localPost ? e => {
          const questions = Array.from(e.currentTarget.querySelectorAll('fieldset'))
          setMissing(questions.flatMap((field, i) => field.querySelector(':checked') ? [] : [offset + i + 2]))
        } : undefined}>
          {link ? <div className="trial-external">
            <a className="button primary" href={link} target="_blank" rel="noreferrer">Google 설문 열기 <ExternalLink size={16} /></a>
            <p>새 탭에서 과제 코드 <strong>{code}</strong>와 응답 시점 <strong>{before ? '사용 전' : '사용 후'}</strong>을 확인하고 제출한 뒤 돌아오세요.</p>
            <label className="trial-check"><input type="checkbox" required />Google 설문을 제출했습니다.</label>
          </div> : <>
            {!before && q.quiz && <>
              <Choice question={q.quiz.runtime} name="runtime" index={offset + 2} />
              <Choice question={q.quiz.cause} name="cause" index={offset + 3} />
              <Scale trial={trial} name="interface" index={offset + 4} />
            </>}
            {!before && !comprehension && <>
              <Scale trial={trial} name="tracing" index={2} />
              <Scale trial={trial} name="interface" index={3} />
              <label className="trial-question"><strong>4. {q.obstacle}</strong>
                <small>{q.hint}</small><textarea name="obstacle" rows={2} maxLength={2000} required />
              </label>
            </>}
            <Scale trial={trial} name="understanding" index={offset + (before ? 1 : 5)} />
          </>}
          <footer>
            {error ? <p role="alert">{error}</p> : localPost ? <span role="status">
              <b>{4 - missing.length} / 4문항 응답</b>　{missing.length === 4 ? '아래까지 스크롤해 네 문항에 모두 답해 주세요.'
                : missing.length ? `아직 답하지 않은 문항은 ${missing.join(', ')}번입니다.` : '선택한 답을 확인하고 제출해 주세요.'}
            </span> : <span>{link ? '설문 응답은 Google Forms에 저장됩니다.' : '응답은 연구 서버에 과제 코드와 함께 저장됩니다.'}
              {before && ' 과제 진행 중 화면 조작 기록이 저장되며, 언제든 참여를 중단할 수 있습니다.'}</span>}
            <button className="button primary" disabled={pending}>{pending ? '저장 중…' : link ? '제출 확인' : before ? comprehension ? '제출하고 Agent 작업 보기' : '과제 시작' : '응답 제출'} <ArrowRight size={16} /></button>
          </footer>
        </form>
      </>}
    </article>
  </main>
}

export type StudyDialog = 'task' | 'finish' | null

export function StudyBar({ info, trial, busy, dirty, dialog, setDialog }: {
  info: WorkspaceInfo; trial: Trial; busy: boolean; dirty: boolean
  dialog: StudyDialog; setDialog: (dialog: StudyDialog) => void
}) {
  const [copied, setCopied] = useState(false)
  const { pending, error, advance } = useAdvance('task')
  const close = () => { if (!pending) setDialog(null) }
  const copy = async () => {
    try { await navigator.clipboard.writeText(trial.folder!); setCopied(true) }
    catch { setCopied(false) }
  }
  return <>
    {!info.review && <>
      <strong className="trial-code">{trial.code}</strong>
      <span className="trial-name">{info.name}</span>
      <button className="button subtle" onClick={() => setDialog('task')}><ClipboardList size={14} />과제 보기</button>
    </>}
    {trial.comprehension ? <ReviewClock /> : trial.started && <TaskTimer started={trial.started} duration={trial.taskSeconds} />}
    <button className="button primary" disabled={busy} onClick={() => setDialog('finish')}>{trial.comprehension ? '검토 마치기' : '과제 마치기'}</button>
    {dialog === 'task' && <Modal title={trial.code + ' · 과제 안내'} className="example-dialog" onClose={close}>
      <div className="task-notes">
        <div className="trial-goal"><strong>탐색과 구현 · 4분</strong>{goals[trial.task]}</div>
        <p>지도에서 학습과 검증이 실행되는 곳을 찾아 조건을 추가하세요. 정확도는 0~1 사이의 값입니다. 가능하면 <code>run_epoch</code>의 입력과 반환값을 한 번 확인하세요.</p>
        <p>{trial.condition === 'baseline' ? <>아래 폴더를 편집기에서 열고 저장한 뒤 <code>python train.py</code>로 결과를 확인하세요.</> :
          <>편집기에서 저장한 뒤 <strong>Replay → 학습 → Run and record</strong>로 실행하세요. 이미 실행했다면 <strong>Run again</strong>을 누르세요. 학습 결과에서 프로그램 출력을 확인하세요.</>}</p>
        <div className="trial-path">
          <strong>작업 폴더</strong>
          <button className="text-button" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? '복사됨' : '경로 복사'}</button>
          <code>{trial.folder}</code>
        </div>
        {trial.condition === 'ours' && <p>{info.mode === 'demo' ? '채팅은 로컬 예제 응답만 제공합니다.' :
          '채팅을 전송하면 질문, 첨부한 코드와 실행 정보, 최근 대화가 OpenAI로 전송됩니다.'}</p>}
        <details><summary>조건 예시와 확인 방법</summary><Markdown>{info.task}</Markdown></details>
      </div>
      <div className="modal-actions"><button className="button primary" onClick={close}>확인</button></div>
    </Modal>}
    {dialog === 'finish' && <Modal title={trial.comprehension ? '검토를 마치고 설문에 답할까요?' : '과제를 마칠까요?'} onClose={close}>
      <div className="task-notes">{trial.comprehension ? '다음 화면에서 방금 살펴본 실행 결과와 코드, 사용 경험에 관한 4문항에 답합니다. 설문을 시작하면 검토 화면으로 돌아갈 수 없습니다.' :
        dirty ? '화면에 저장하지 않은 수정 사항이 있습니다. 먼저 저장하거나 닫아 주세요.' :
        trial.condition === 'baseline' && info.review
          ? 'VS Code에서 수정한 파일을 저장했는지 확인하세요. 시간이 남았다면 같은 명령으로 다시 실행해 보세요. 설문으로 넘어가면 이 과제로 돌아올 수 없습니다.'
          : '사용 후 설문으로 넘어가면 이 화면에서 과제 작업을 계속할 수 없습니다. 편집기에서 변경한 내용을 저장했는지 확인하세요.'}
        {!dirty && info.review?.reflect && <div className="trial-goal"><strong>잠깐 생각해 보기 · 선택</strong>{info.review.reflect}</div>}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="modal-actions">
        <button className="button subtle" onClick={close}>돌아가기</button>
        <button className="button primary" disabled={dirty || busy || pending} onClick={() => void advance()}>사용 후 설문으로</button>
      </div>
    </Modal>}
  </>
}
