import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, Check, ChevronRight, ClipboardList, Copy, Play, RotateCw, ScanSearch } from 'lucide-react'
import { Modal } from './Modal'
import { BaselineBrief } from './BaselineGuide'
import { AgentChanges, AgentRecord, issues, ReviewBriefing } from './ReviewBriefing'
import { ReviewClock } from './ReviewTimer'
import { track } from './log'
import type { InputBatch, Reference, ReviewBrief, Run, WorkspaceInfo } from './types'
import './review.css'

export type ReviewView = 'intro' | 'brief' | 'report' | null
type Props = {
  info: WorkspaceInfo; brief: ReviewBrief; view: ReviewView; onView: (view: ReviewView) => void
  run: Run | null; busy: boolean; recording: boolean; dirty: boolean; error: string
  onRecord: () => void; onJump: (step: number) => void; onOpenChange: (ref: Reference) => void
}

function CopyField({ title, label, value }: { title: string; label: string; value: string }) {
  const [status, setStatus] = useState(label)
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setStatus('복사됨') }
    catch { setStatus('아래 내용을 직접 복사하세요') }
  }
  return <div className="trial-path">
    <strong>{title}</strong>
    <button className="text-button" onClick={copy}>{status === '복사됨' ? <Check size={14} /> : <Copy size={14} />}{status}</button>
    <code>{value}</code>
  </div>
}

function BatchRow({ label, batch, jump }: { label: string; batch: InputBatch; jump: Props['onJump'] }) {
  const gap = batch.available - batch.received
  return <div className="batch-row">
    <div className="batch-title"><b>{label}</b><span>모델 입력 <strong>{batch.received}</strong> / 준비 {batch.available}건</span></div>
    <div className="batch-track">
      {batch.sizes.map((size, i) => <button key={i} onClick={() => jump(batch.steps[i])} style={{ flexGrow: size }}
        aria-label={`${label} ${i + 1}번째 배치 ${size}건 호출 보기`} title={`${i + 1}번째 forward 호출 보기`}>{size}</button>)}
      {gap > 0 && <span style={{ flexGrow: gap }}>−{gap}</span>}
    </div>
  </div>
}

function Pixels({ img, label, maximum }: { img?: string; label: string; maximum?: number }) {
  return <div className="review-pixels">
    {img ? <img src={img} alt={label + ' 첫 검증 이미지'} /> : <span>미리보기 없음</span>}
    <strong>{label}</strong><span>최댓값 <b>{maximum}</b></span>
  </div>
}

function inputMismatch(sensor: boolean, train: InputBatch, val: InputBatch) {
  const gap = Math.abs(val.available - val.received)
  if (sensor) {
    if (val.received < val.available) return `검증 데이터 ${val.available}건 중 ${val.received}건만 모델에 전달돼 ${gap}건이 검증에서 빠졌어요.`
    if (gap) return `모델이 준비한 검증 데이터보다 ${gap}건 더 받았어요. 중복 입력을 확인하세요.`
    if (val.received !== 80) return '검증 데이터가 목표인 80건과 달라요.'
    return ''
  }
  if (val.maximum !== undefined && val.sourceMax !== undefined && val.maximum !== val.sourceMax) {
    const change = val.maximum < val.sourceMax ? '낮아졌어요' : '높아졌어요'
    return `검증 이미지의 픽셀 최댓값이 ${change}. 분할 직후 ${val.sourceMax} → 모델 입력 ${val.maximum}`
  }
  if ([train, val].some(b => b.minimum !== 0 || b.maximum !== 1)) return '학습과 검증 입력의 범위가 모두 0~1인지 확인하세요.'
  if (gap) return '일부 검증 이미지가 빠지거나 중복됐는지 확인하세요.'
  return ''
}

function InputReport({ brief, run, onJump }: Pick<Props, 'brief' | 'onJump'> & { run: Run }) {
  const data = run.inputs
  if (run.status === 'failed') return <div role="alert" className="review-alert">
    <b>실행이 중단됐어요. 코드를 확인하고 다시 실행하세요.</b>
    <pre>{run.error?.message || run.output.slice(-2).map(o => o.text).join('')}</pre>
  </div>
  if (!data) return <p role="alert">학습과 검증의 입력을 모두 확인할 수 없어요. 한 회차를 끝까지 실행하고 Replay에서 실제 호출을 확인하세요.</p>
  const first = run.firstInputs?.val
  const { train, val } = data
  const sensor = brief.task === 'A'
  const finding = inputMismatch(sensor, train, val)
  const same = !finding
  const metric = (batch: InputBatch) => sensor ? `${batch.received}건` : String(batch.maximum)
  return <>
    <div className="review-path">
      <button onClick={() => onJump(data.split)}>데이터 분할 <ArrowUpRight /></button><ChevronRight />
      <button onClick={() => onJump(data.loader)}>배치 구성 <ArrowUpRight /></button><ChevronRight />
      <button onClick={() => onJump(val.steps[0])}>검증 입력 <ArrowUpRight /></button>
    </div>
    {sensor ? <div className="review-viz">
      <BatchRow label="학습" batch={train} jump={onJump} />
      <BatchRow label="검증" batch={val} jump={onJump} />
      <small>한 칸은 모델 호출 한 번이에요. 숫자를 누르면 해당 배치의 입력으로 이동합니다.</small>
    </div> : <div className="review-viz">
      <div className="review-images">
        <Pixels img={val.sourceImage} label="데이터 분할 직후" maximum={val.sourceMax} />
        <ArrowRight size={20} />
        {first && <Pixels img={first.image} label="첫 실행 · 검증 입력" maximum={first.maximum} />}
        <Pixels img={val.image} label={first ? '이번 실행 · 검증 입력' : '모델의 검증 입력'} maximum={val.maximum} />
      </div>
      <small>각 단계의 첫 검증 이미지를 같은 밝기 기준으로 표시했어요. 최댓값은 검증 전체 기준입니다.</small>
      <div className="review-ranges">
        <button onClick={() => onJump(train.steps[0])}>학습 입력 <b>{train.minimum} ~ {train.maximum}</b><ArrowUpRight /></button>
        <button onClick={() => onJump(val.steps[0])}>검증 입력 <b>{val.minimum} ~ {val.maximum}</b><ArrowUpRight /></button>
      </div>
    </div>}
    <div className={`review-finding${same ? ' match' : ''}`}>
      <strong>{finding || (sensor ? '준비한 건수와 전달된 건수가 같아요.' : '검증 입력의 밝기 범위가 유지됐어요.')}</strong>
      {first && <span>{sensor ? '검증 입력' : '검증 최댓값'} · 첫 실행 {metric(first)} → 이번 실행 {metric(val)}</span>}
      <span>{brief.request ? '위 단계 이름을 눌러 해당 코드와 실행값을 살펴보세요. 검토가 끝나면 상단의 ‘검토 마치기’를 누르세요.'
        : same ? '어떤 코드가 이 값에 영향을 줬는지 한 문장으로 설명해 보세요.' : issues[brief.task].check}</span>
    </div>
  </>
}

export function ReviewTools({ info, brief, view, onView, run, busy, recording, dirty, error, onRecord, onJump, onOpenChange }: Props) {
  const trial = info.trial
  const project = trial ? `${trial.code} · ${info.name}` : `미리보기 · ${brief.task === 'A' ? '센서 데이터' : '손글씨 이미지'}`
  const baseline = trial?.condition === 'baseline'
  const report = view === 'report' && run?.available
  const recorded = trial?.comprehension && run?.available
  const close = () => onView(null)
  const blocked = busy || dirty || !run?.canRun
  const select = !trial && <select className="review-select" aria-label="검토 과제 선택" value={info.name} disabled={busy || dirty}
    onChange={e => { const url = new URL(location.href); url.searchParams.set('example', e.target.value); location.assign(url) }}>
    {info.examples.map(name => <option key={name} value={name}>{name === 'tabular-classifier' ? 'A · 센서 데이터' : 'B · 손글씨 이미지'}</option>)}
  </select>
  useEffect(() => {
    if (report && run.inputs) track('input-comparison', { repeated: !!run.firstInputs, stale: run.stale })
  }, [report, run?.stamp])
  const record = <button className={recorded && run.inputs ? 'button subtle' : 'button primary'} disabled={blocked} onClick={onRecord}
    title={dirty ? '변경 사항을 먼저 저장하세요' : 'train.py 한 회차 실행'}>
    {recording ? <RotateCw className="spinning" size={14} /> : <Play size={14} />}
    {recording ? '기록 중…' : run?.available ? '다시 실행' : '입력 추적하기'}
  </button>
  const compare = <button className={recorded ? 'button primary' : 'button subtle'} onClick={() => onView('report')}>
    <ScanSearch size={14} />입력 비교
  </button>
  return <>
    <div className="review-toolbar">
      {trial ? <><strong className="trial-code">{trial.code}</strong><span className="trial-name">{info.name}</span></> : select}
      <button className="button subtle" onClick={() => onView('brief')}><ClipboardList size={14} />과제 보기</button>
      {!baseline && <>
        {run?.available && compare}
        {record}
      </>}
    </div>
    {view && baseline && !trial.comprehension && <BaselineBrief trial={trial} brief={brief} name={info.name} initial={view === 'intro'} onClose={close} />}
    {view && (!baseline || trial.comprehension) && <Modal className={trial?.comprehension ? 'review-dialog study-review' : 'review-dialog'} title={report ? '실행 기록 · 모델 입력 비교' : 'Agent 변경 검토'} onClose={close}>
      <div className="review-content">
        <div className="review-kicker">{!trial && !report ? select : <strong>{project}</strong>}
          {trial?.comprehension ? <ReviewClock /> :
            <span>{trial ? (trial.taskSeconds === 210 ? '검토 3분 30초' : '검토 4분') : '진행자 미리보기'} · 학습 1회</span>}</div>
        <h2>{brief.title}</h2>
        <p>{brief.goal}</p>
        {report ? <>
          {(run.stale || dirty) && <p className="review-alert">이전 코드의 기록입니다. 수정한 코드를 저장하고 다시 실행하세요.</p>}
          <InputReport brief={brief} run={run} onJump={onJump} />
          {!trial && run.firstInputs && <details><summary>다른 입력이라면?</summary>{brief.reflect}</details>}
        </> : trial?.comprehension ? <>
          <AgentChanges brief={brief} onOpen={onOpenChange} />
          <AgentRecord trial={trial} brief={brief} />
          <div className="review-instructions">
            <p>{trial.codeboarding
              ? <>다른 코드와의 연결은 <b>구조도와 코드 보기</b>에서 확인하세요. 컴포넌트 목록에서 파일을 열 수 있습니다.</>
              : baseline
              ? <>지도에서 파일 이름을 눌러 <b>data.py</b>와 연결된 코드를 확인하세요.</>
              : <><b>{recorded ? '입력 비교' : '입력 추적하기'}</b>에서 단계 이름을 누르면 코드와 실행값을 볼 수 있습니다.</>}</p>
            <p><b>과제 보기</b>로 이 창을 다시 열 수 있습니다. 코드는 읽기만 하고, 확인이 끝나면 <b>검토 마치기</b>를 누르세요.</p>
          </div>
        </> : <>
          <ReviewBriefing brief={brief} />
          <ol className="review-steps">
            <li><b>예상하기</b><span>{issues[brief.task].question}</span></li>
            <li><b>확인하기</b><span>입력 추적하기를 눌러 실제 데이터와 모델 호출을 확인하세요.</span></li>
            <li><b>다시 검증하기</b><span>분할과 배치 크기는 유지하고 수정 후 저장해 다시 실행하세요. {issues[brief.task].check}</span></li>
          </ol>
          <details><summary>막혔을 때 볼 힌트</summary>{brief.hint}</details>
          {trial?.folder && <CopyField title="내 작업 폴더" label="경로 복사" value={trial.folder} />}
          <small>{info.mode === 'demo' ? '채팅은 예시 답변을 제공합니다. 실행값은 실제 코드에서 기록합니다.' :
            '채팅 시 질문, 첨부 코드와 실행 정보, 최근 대화가 OpenAI로 전송됩니다.'}</small>
        </>}
        {error && <p className="review-alert" role="alert">{error}</p>}
      </div>
      <div className="modal-actions">
        <button className={baseline ? 'button primary' : 'button subtle'} onClick={close}>{trial?.codeboarding ? '구조도와 코드 보기' : baseline ? '지도와 코드 보기' : report ? '기록으로 돌아가기' : '지도로 살펴보기'}</button>
        {baseline ? null : report && run.inputs ? <button className="button primary" onClick={() => onJump(run.inputs!.loader)}>배치 구성 코드 보기 <ArrowRight size={15} /></button>
          : recorded && !report ? compare : record}
      </div>
    </Modal>}
  </>
}
