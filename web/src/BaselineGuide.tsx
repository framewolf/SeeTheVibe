import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronRight, ClipboardList, Copy, FolderOpen, Terminal } from 'lucide-react'
import { Modal } from './Modal'
import { issues, ReviewBriefing } from './ReviewBriefing'
import { projectFiles, TaskTimer } from './StudyPanel'
import type { GraphLocation, ReviewBrief, Trial } from './types'
import './baseline.css'

type GuideProps = { trial: Trial; brief: ReviewBrief }

function CopyAction({ command, value }: { command?: boolean; value: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle')
  const label = command ? '실행 명령' : '경로'
  useEffect(() => {
    if (status !== 'copied') return
    const id = window.setTimeout(() => setStatus('idle'), 2500)
    return () => window.clearTimeout(id)
  }, [status])
  async function copy() {
    try { await navigator.clipboard.writeText(value); setStatus('copied') }
    catch { setStatus('manual') }
  }
  return <div className="baseline-copy">
    <button className="button" onClick={copy} title={value}>
      {status === 'copied' ? <Check size={14} /> : <Copy size={14} />}
      <span aria-live="polite">{label} {status === 'copied' ? '복사됨' : '복사'}</span>
    </button>
    {status === 'manual' && <div role="status">아래 내용을 직접 복사하세요.<code>{value}</code></div>}
  </div>
}

const steps = [
  { id: 1, title: '코드 지도 열기' },
  { id: 2, title: '파일 지도 보기' },
  { id: 3, title: 'VS Code로 이동' },
  { id: 4, title: '출력문 추가 및 재실행' },
  { id: 5, title: '오류 수정 및 재검증' },
  { id: 6, title: '과제 마치기' },
] as const

type Step = typeof steps[number]['id']

function Overview({ trial, brief }: GuideProps) {
  const descriptions = {
    1: '프로젝트의 전체 구조와 각 부분의 역할을 살펴보세요.',
    2: '파일과 연결선을 눌러 데이터 준비부터 모델 입력까지 따라가세요.',
    3: '파일 → 폴더 열기에 경로를 붙여 넣고 관련 파일을 여세요.',
    4: brief.task === 'A'
      ? '모델에 실제로 전달된 검증 건수를 출력해 확인하세요.'
      : '검증 이미지 전체의 픽셀 최댓값을 분할 직후와 모델 입력 직전에 비교하세요.',
    5: brief.task === 'A'
      ? '검증 데이터가 빠지는 원인을 고치고 80건 모두 전달되는지 확인하세요.'
      : '검증 이미지가 어두워지는 원인을 고치고 밝기가 유지되는지 확인하세요.',
    6: '웹으로 돌아와 ‘과제 마치기’를 누르고 사용 후 설문에 답하세요.',
  }
  return <ol className="baseline-steps">
    {steps.map(({ id, title }) => <li key={id}>
      <strong>{title}</strong>
      <p>{descriptions[id]}</p>
      {id === 3 && trial.folder && <CopyAction value={trial.folder} />}
      {id === 4 && trial.trainCommand && <CopyAction command value={trial.trainCommand} />}
    </li>)}
  </ol>
}

function Resources({ trial, brief }: GuideProps) {
  return <div className="baseline-resources">
    <details><summary>막혔을 때 볼 힌트</summary><p>{brief.hint}</p></details>
    <details><summary>경로와 명령 직접 보기</summary>
      <p><FolderOpen size={14} />VS Code의 폴더 열기</p><code>{trial.folder}</code>
      <p><Terminal size={14} />터미널 실행 명령</p><code>{trial.trainCommand ?? 'python train.py'}</code>
    </details>
  </div>
}

export function BaselineBrief({ trial, brief, name, initial, onClose }: GuideProps & { name: string; initial: boolean; onClose: () => void }) {
  return <Modal title="과제 안내 · 코드 지도와 VS Code" className="baseline-dialog" onClose={onClose}>
    <div className="baseline-body">
      <div className="baseline-meta">
        <strong>{trial.code} · {name}</strong>
        {trial.started && <TaskTimer started={trial.started} duration={trial.taskSeconds} />}
      </div>
      <h2>{brief.task === 'A' ? '검증 데이터 80건이 모두 모델에 전달되도록 고치세요.' : '학습과 검증 이미지의 픽셀을 0~1로 한 번만 변환하도록 고치세요.'}</h2>
      <p className="baseline-lead">웹에서 코드 구조를 살펴보고 <b>VS Code에서 증상을 재현하고 수정</b>하세요.</p>
      <ReviewBriefing brief={brief} />
      <Overview trial={trial} brief={brief} />
      <Resources trial={trial} brief={brief} />
    </div>
    <div className="modal-actions">
      <span>{initial ? '지도를 열면 2단계 ‘파일 지도 보기’가 강조돼요.' : '지도로 돌아가면 보던 단계에서 이어갈 수 있어요.'}</span>
      <button className="button primary" onClick={onClose} data-dialog-focus>{initial ? '코드 지도 열기' : '지도로 돌아가기'} <ArrowRight size={15} /></button>
    </div>
  </Modal>
}

type WalkthroughProps = GuideProps & {
  location: GraphLocation
  selectedFile?: string
  onNavigate: (location: GraphLocation) => void
  onFinish: () => void
}

export function BaselineGuide(props: WalkthroughProps) {
  if (!props.trial.comprehension) return <RepairGuide {...props} />
  const { trial, brief, location, onNavigate, onFinish } = props
  const filesOpen = location.level === 'files' && location.scope === 'root'
  return <aside className="panel baseline-guide" aria-label="검토 순서">
    <div className="baseline-body">
      <section className="baseline-current">
        <div className="baseline-now">코드 수정 없이 검토하기</div>
        <h2>{filesOpen ? 'VS Code에서 코드 확인' : '파일 관계 살펴보기'}</h2>
        {filesOpen ? <>
          <p>VS Code의 <b>파일 → 폴더 열기</b>에 복사한 경로를 붙여 넣으세요. SSH라면 같은 서버에서 여세요.</p>
          {trial.folder && <CopyAction value={trial.folder} />}
        </> : <>
          <p>파일 지도를 열고 <b>data.py</b>를 눌러 어떤 파일과 연결되는지 확인하세요.</p>
          <button className="button primary" onClick={() => onNavigate({ scope: 'root', level: 'files' })}>파일 지도 보기 <ArrowRight size={15} /></button>
        </>}
      </section>
      <ol className="baseline-steps">
        <li><strong>VS Code에서 파일 읽기</strong>
          <p>Agent가 변경한 data.py와 연결된 파일을 열어 보세요.</p>
          {!filesOpen && trial.folder && <CopyAction value={trial.folder} />}
        </li>
        <li><strong>Agent 설명과 실행 결과 비교</strong>
          <p>{brief.goal} 상단 <b>과제 보기</b>에서 대화와 학습 로그를 다시 볼 수 있어요.</p>
          {trial.trainCommand && <><p>필요하면 VS Code 터미널에 실행 명령을 붙여 넣으세요.</p><CopyAction command value={trial.trainCommand} /></>}
        </li>
        <li><strong>이 탭에서 사후 4문항 응답</strong>
          <p>확인하지 못한 내용은 ‘잘 모르겠다’를 선택해도 됩니다.</p>
          <button className="button" onClick={onFinish}>검토 마치기 <ArrowRight size={14} /></button>
        </li>
      </ol>
    </div>
  </aside>
}

function RepairGuide({ trial, brief, location, selectedFile, onNavigate, onFinish }: WalkthroughProps) {
  const body = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [step, setStep] = useState<Step>(2)
  const [measurement, setMeasurement] = useState('')
  const filesOpen = location.level === 'files' && location.scope === 'root'
  const current = step === 1 && location.level !== 'components' ? 2 : step
  const file = projectFiles.find(([path]) => path === selectedFile)
  const sensor = brief.task === 'A'
  const issue = issues[brief.task]
  const value = Number(measurement)
  const hasMeasurement = measurement !== '' && Number.isFinite(value) && value >= 0 && (!sensor || Number.isSafeInteger(value))

  function goTo(next: Step) {
    if (next === 1) onNavigate({ scope: 'root', level: 'components' })
    if (next === 2) onNavigate({ scope: 'root', level: 'files' })
    setStep(next)
    body.current?.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }
  const nextButton = (label: string, next: Step) =>
    <button className="button primary" onClick={() => goTo(next)}>{label}<ArrowRight size={15} /></button>

  function action() {
    switch (current) {
      case 1:
      case 2:
        if (filesOpen) return <>
          <p>파일을 누르면 연결선이 강조돼요. 데이터를 준비하는 파일과 모델에 전달하는 파일을 찾아보세요.</p>
          {file && <p>선택한 파일 <b>{file[0]} · {file[1]}</b></p>}
          {nextButton('다음 · VS Code에서 파일 여는 법', 3)}
        </>
        return <>
          <p>{location.level === 'components'
            ? '전체 구조를 살펴봤다면 파일 지도를 열어 보세요. 데이터가 준비되어 모델에 전달되는 경로를 찾는 단계예요.'
            : '지금은 프로젝트의 일부만 보이고 있어요. 전체 파일 지도를 열어 다른 파일과의 연결을 확인하세요.'}</p>
          {nextButton('파일 지도 보기', 2)}
        </>
      case 3:
        return <>
          <p>이 탭은 열어 두세요. VS Code의 <b>파일 → 폴더 열기</b>에 경로를 붙여 넣으세요. SSH라면 같은 서버에 연결하세요.</p>
          <p>{file ? <><b>{file[0]}</b>부터 열고 연결된 파일의 코드를 확인하세요.</> : '지도에서 찾은 파일을 열어 실제 코드를 확인하세요.'}</p>
          {trial.folder && <CopyAction value={trial.folder} />}
          {nextButton('관련 파일을 열었어요', 4)}
        </>
      case 4:
        return <>
          <strong className="baseline-symptom">확인할 증상 · {issue.title}</strong>
          <p>{sensor
            ? <><code>val 80</code>은 준비한 건수예요. 검증 중 모델 호출 직전에 <code>print</code>로 각 묶음의 크기를 출력하세요. 합계가 80건보다 적은가요?</>
            : <>분할 직후의 검증 픽셀 최댓값을 출력하세요. 모델 호출 직전에도 각 검증 묶음의 최댓값을 출력해 그중 가장 큰 값과 비교하세요.</>}</p>
          <p>저장한 뒤 VS Code의 <b>터미널 → 새 터미널</b>에 {trial.trainCommand ? '복사한 실행 명령을 붙여 넣고' : <><code>python train.py</code>를 입력하고</>} Enter를 누르세요.</p>
          {trial.trainCommand && <CopyAction command value={trial.trainCommand} />}
          <label className="baseline-measurement">
            {sensor ? '검증 입력 합계' : '검증 입력 최댓값'} 메모 (선택)
            <input type="number" min="0" step={sensor ? 1 : 'any'} value={measurement}
              onChange={event => setMeasurement(event.target.value)} placeholder={sensor ? '건수' : '최댓값'} />
          </label>
          {measurement && !hasMeasurement && <small role="alert">{sensor ? '0 이상의 정수로 적어 주세요.' : '0 이상의 숫자로 적어 주세요.'}</small>}
          {nextButton('실제 입력을 확인했어요', 5)}
        </>
      case 5:
        return <>
          <div className="baseline-observation">
            <strong className="baseline-symptom">보고된 증상 · {issue.title}</strong>
            <p>{issue.symptom}</p>
            {hasMeasurement && <b>내 메모 · {sensor
              ? <>검증 입력 {value}건{value < 80 && ` · 목표보다 ${80 - value}건 부족`}</>
              : <>검증 입력 최댓값 {value}</>}</b>}
          </div>
          <p><b>VS Code에서</b> {sensor ? '검증 데이터가 빠지는 지점' : '검증 이미지의 밝기가 바뀌는 지점'}을 찾아 고치세요. 분할과 배치 크기는 유지하세요.</p>
          <p><b>저장 후 같은 명령으로 재실행하세요.</b> {issue.check}</p>
          {trial.trainCommand && <CopyAction command value={trial.trainCommand} />}
          {nextButton('수정 전후를 비교했어요', 6)}
        </>
      case 6:
        return <>
          <p>VS Code에서 수정한 파일을 저장하세요. 아래 버튼을 누른 뒤 확인 창에서 <b>사용 후 설문으로</b>를 선택하세요.</p>
          <button className="button primary" onClick={onFinish}>과제 마치기<ArrowRight size={15} /></button>
        </>
    }
  }

  return <aside className="panel baseline-guide" aria-label="VS Code 과제 진행 순서">
    <div className="baseline-body" ref={body}>
      <section className="baseline-current">
        <div aria-live="polite">
          <div className="baseline-now">지금 할 일 <span>{current} / {steps.length}</span></div>
          <h2 ref={heading} tabIndex={-1}>{current === 2 && filesOpen ? '파일 간 연결 확인' : steps[current - 1].title}</h2>
        </div>
        <div key={current}>{action()}</div>
      </section>
      <div className="baseline-order"><ClipboardList size={16} /><strong>전체 순서</strong><span>단계를 눌러 이동하세요</span></div>
      <ol className="baseline-jumps">
        {steps.map(({ id, title }) => <li key={id}>
          <button onClick={() => goTo(id)} aria-current={id === current ? 'step' : undefined}>
            <span>{id}</span>{title}<ChevronRight size={15} />
          </button>
        </li>)}
      </ol>
      <div className="trial-goal"><strong>완료 기준</strong>{brief.goal}</div>
      <Resources trial={trial} brief={brief} />
    </div>
  </aside>
}
