import { useMemo, useState } from 'react'
import { ArrowUpRight, ChartLine, ClipboardList, FolderCode } from 'lucide-react'
import Markdown from 'react-markdown'
import { Modal } from './Modal'
import type { Program, Run, RunEvent, WorkspaceInfo } from './types'
import './classifiers.css'

export function ExamplePicker({ info, disabled, onStart }: {
  info: WorkspaceInfo; disabled: boolean; onStart: () => void
}) {
  const [open, setOpen] = useState(false)
  const pick = (name: string) => {
    const url = new URL(window.location.href)
    url.searchParams.set('example', name)
    window.location.assign(url)
  }
  return <>
    <label className="example-picker">
      <FolderCode size={16} />
      <select aria-label="분류 예제 선택" disabled={disabled} value={info.name} onChange={event => pick(event.target.value)}>
        {info.examples.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
    </label>
    <button className="button subtle example-task" onClick={() => setOpen(true)}><ClipboardList size={15} />과제 보기</button>
    {open && <Modal title={info.name + ' · 과제'} onClose={() => setOpen(false)} className="example-dialog">
      <div className="task-notes"><Markdown>{info.task}</Markdown></div>
      <div className="modal-actions">
        <button className="button subtle" onClick={() => setOpen(false)}>닫기</button>
        {info.initial && <button className="button primary" onClick={() => { setOpen(false); onStart() }}>
          {info.initial.path} 열기 <ArrowUpRight size={15} />
        </button>}
      </div>
    </Modal>}
  </>
}

type Metrics = { step: number; loss: number; accuracy: number }
type Epoch = { train: Metrics; val: Metrics }

// Match recorded calls, not a history.json that may have been overwritten by a later run.
function recordedEpochs(events: RunEvent[]) {
  const pairs: Epoch[] = []
  let train: Metrics | undefined
  for (const event of events) {
    if (event.name !== 'run_epoch' || event.file !== 'utils.py' || event.parent === null ||
      events[event.parent]?.file !== 'train.py') continue
    const [loss, accuracy] = event.result?.series || []
    const optimizer = event.args.find(a => a.name === 'optimizer')
    if (loss == null || accuracy == null || !optimizer) break
    const metrics = { step: event.id, loss, accuracy }
    if (optimizer.value.type === 'NoneType') {
      if (!train) break
      pairs.push({ train, val: metrics })
      train = undefined
    } else {
      if (train) break
      train = metrics
    }
  }
  return pairs
}

function EpochChart({ epochs, onJump }: { epochs: Epoch[]; onJump: (step: number) => void }) {
  const [metric, setMetric] = useState<'accuracy' | 'loss'>('accuracy')
  const [index, setIndex] = useState(epochs.length - 1)
  const chosen = epochs[index]
  const accuracy = metric === 'accuracy'
  const best = epochs.reduce((i, epoch, j) =>
    (accuracy ? epoch.val.accuracy > epochs[i].val.accuracy : epoch.val.loss < epochs[i].val.loss) ? j : i, 0)
  const top = accuracy ? 1 : Math.max(.01, ...epochs.flatMap(e => [e.train.loss, e.val.loss]))
  const x = (i: number) => epochs.length === 1 ? 332 : 52 + i * 560 / (epochs.length - 1)
  const y = (value: number) => 191 - 169 * value / top
  const series = ['train', 'val'] as const
  return <div className="epoch-chart">
    <div className="chart-title">
      <div className="segmented" role="group" aria-label="회차별 지표">
        <button aria-pressed={accuracy} onClick={() => setMetric('accuracy')}>정확도</button>
        <button aria-pressed={!accuracy} onClick={() => setMetric('loss')}>손실</button>
      </div>
      <span>학습</span><span>검증</span>
      <button className="text-button" onClick={() => setIndex(best)}>
        {accuracy ? '최고 검증 정확도' : '최저 검증 손실'} · {best + 1}회
      </button>
    </div>
    <svg viewBox="0 0 636 222" role="img" aria-label={`학습 및 검증 ${accuracy ? '정확도' : '손실'} 추이, 총 ${epochs.length}회`}
      onClick={event => {
        const bounds = event.currentTarget.getBoundingClientRect()
        const ratio = ((event.clientX - bounds.left) * 636 / bounds.width - 52) / 560
        setIndex(Math.round(Math.min(1, Math.max(0, ratio)) * (epochs.length - 1)))
      }}>
      {[0, .25, .5, .75, 1].map(fraction => <g key={fraction}>
        <line x1="52" x2="612" y1={y(fraction * top)} y2={y(fraction * top)} stroke="#e5e2ef" />
        <text x="41" y={y(fraction * top) + 4} textAnchor="end">{accuracy ? (100 * fraction) + '%' : (top * fraction).toFixed(2)}</text>
      </g>)}
      <text x={x(0)} y="212" textAnchor="middle">1</text>
      {epochs.length > 1 && <text x="612" y="212" textAnchor="middle">{epochs.length}</text>}
      <line x1={x(index)} x2={x(index)} y1="14" y2="191" stroke="#948aa9" strokeDasharray="4 4" />
      {series.map(key => <g className={key} key={key}>
        <polyline points={epochs.map((e, i) => `${x(i)},${y(e[key][metric])}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinejoin="round" />
        <circle cx={x(index)} cy={y(chosen[key][metric])} r="5" fill="currentColor" stroke="white" strokeWidth="2" />
      </g>)}
    </svg>
    <label>선택한 회차 <b>{index + 1} / {epochs.length}</b>
      <input type="range" min={1} max={epochs.length} value={index + 1} aria-label="학습 회차" onChange={e => setIndex(Number(e.target.value) - 1)} />
    </label>
    <div className="epoch-links">
      {series.map(key => <button key={key} className={key} onClick={() => onJump(chosen[key].step)}>
        <b>{key === 'train' ? '학습' : '검증'} 호출 보기 <ArrowUpRight size={14} /></b>
        <span>정확도 {(100 * chosen[key].accuracy).toFixed(1)}% · 손실 {chosen[key].loss.toFixed(4)}</span>
      </button>)}
    </div>
    <p>그래프에서 회차를 고르고 학습 또는 검증을 누르면 해당 run_epoch 호출로 이동해요.</p>
  </div>
}

type ExampleControlsProps = {
  program: Program; run: Run | null; recording: boolean; onProgram: (program: Program) => void
  onPause: () => void; onStep: (step: number) => void
}

export function ExampleControls({ program, run, recording, onProgram, onPause, onStep }: ExampleControlsProps) {
  const [show, setShow] = useState(false)
  const epochs = useMemo(() => program === 'train' && run?.available ? recordedEpochs(run.events) : [], [program, run])
  const title = program === 'train' ? '학습 결과' : '평가 결과'
  return <div className="example-program">
    <div className="segmented">
      <button disabled={recording} aria-pressed={program === 'train'} onClick={() => onProgram('train')}>학습</button>
      <button disabled={recording} aria-pressed={program === 'evaluate'} onClick={() => onProgram('evaluate')}>평가</button>
    </div>
    <code>{program}.py</code>
    {run?.available && <button className="text-button" onClick={() => { onPause(); setShow(true) }}>
      <ChartLine size={14} />{title}
    </button>}
    {show && run?.available && <Modal title={title} onClose={() => setShow(false)} className="example-dialog">
      <div className="example-report">
        {run.status === 'failed' && <p role="alert">실행이 중단됐어요. {run.error?.message}</p>}
        {run.checkpointChanged && <p>모델이 다시 저장됐어요. 최신 모델을 평가하려면 Run again을 누르세요.</p>}
        {!!epochs.length && <EpochChart key={run.stamp} epochs={epochs} onJump={step => { setShow(false); onStep(step) }} />}
        {program === 'evaluate' && run.output.some(o => o.text.includes('major_fault')) &&
          <p>각 클래스의 recall은 그 클래스에 속한 실제 사례 중 모델이 맞힌 비율이에요. 전체 정확도와 major_fault의 recall을 비교해 보세요.</p>}
        <details open={!epochs.length}><summary>프로그램 출력</summary><pre>{run.output.map(row => row.text).join('') || '출력이 없어요.'}</pre></details>
      </div>
    </Modal>}
  </div>
}
