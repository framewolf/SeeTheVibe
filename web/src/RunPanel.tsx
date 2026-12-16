import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent, ReactNode } from 'react'
import { AlertCircle, ArrowRight, ChevronLeft, ChevronRight, Code2, Paperclip, Pause, Play, RotateCw, StepBack, StepForward } from 'lucide-react'
import { Modal } from './Modal'
import { ExampleControls } from './ClassifierExamples'
import { changedValues, format, plain, shortType } from './runValues'
import type { Comparison, Named, Program, Run, RunEvent, Statistics, StepItem, Value } from './types'

const SPEEDS = [0.5, 1, 2, 4]
const STEP_DELAY = 3000
const BASIC_TYPES = new Set(['int', 'float', 'bool', 'NoneType', 'complex'])
const SHORT_SERIES = 8

export function stepItem(event: RunEvent, stamp: string): StepItem {
  return {
    id: `trace:${stamp}:${event.id}`, kind: 'step', title: `Step ${event.id + 1} · ${event.name}`, detail: `${event.file}:${event.line}`,
    refs: [{ path: event.file, start: event.line, end: event.line, name: event.name }],
  }
}

function localTime(text: string) {
  const date = new Date(text)
  if (Number.isNaN(date.valueOf())) return ''
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function Spread({ stats }: { stats?: Statistics }) {
  if (!stats || (stats.min == null && !stats.nonfinite)) return null
  return <span className="value-stats">
    {stats.min != null && <>min {format(stats.min)} · max {format(stats.max)} · mean {format(stats.mean)}</>}
    {!!stats.nonfinite && <strong className="value-warning">{stats.min != null && ' · '}{stats.nonfinite} non-finite</strong>}
    {!!stats.sampled && <> · from {stats.sampled.toLocaleString()} sampled values</>}
  </span>
}

function Sparkline({ series, length, mark, label }: { series: (number | null)[]; length: number; mark?: number; label: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const width = 150
  const height = 34
  const inset = 5
  const known = series.flatMap((value, index) => value == null ? [] : [{ value, index }])
  if (known.length < 2) return null
  const low = Math.min(...known.map(point => point.value))
  const high = Math.max(...known.map(point => point.value))
  const x = (index: number) => inset + index * (width - 2 * inset) / (series.length - 1)
  const y = (value: number) => high === low ? height / 2 : height - inset - (value - low) * (height - 2 * inset) / (high - low)
  const wanted = hover ?? mark ?? series.length - 1
  const focus = known.reduce((best, point) => Math.abs(point.index - wanted) < Math.abs(best.index - wanted) ? point : best)
  const every = Math.ceil(length / series.length)
  const track = (event: PointerEvent<SVGSVGElement>) => {
    const position = (event.clientX - event.currentTarget.getBoundingClientRect().left - inset) / ((width - 2 * inset) / (series.length - 1))
    setHover(Math.max(0, Math.min(series.length - 1, Math.round(position))))
  }
  return <span className="sparkline">
    <svg width={width} height={height} role="img" onPointerMove={track} onPointerLeave={() => setHover(null)}
      aria-label={`${label}: ${length} values from ${format(known[0].value)} to ${format(known.at(-1)!.value)}, lowest ${format(low)}, highest ${format(high)}`}>
      <polyline className="sparkline-line" points={known.map(point => `${x(point.index).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ')} />
      <line className="sparkline-rule" x1={x(focus.index)} x2={x(focus.index)} y1={2} y2={height - 2} />
      <circle className="sparkline-dot" cx={x(focus.index)} cy={y(focus.value)} r={3.5} />
    </svg>
    <span className="sparkline-read">#{focus.index * every + 1} · {format(focus.value)}</span>
  </span>
}

function ValueView({ value, images, label }: { value: Value; images: string[]; label: string }) {
  if (value.kind === 'scalar') {
    return <span className="value"><code className="value-code">{value.text}</code>{!BASIC_TYPES.has(value.type) && <span className="value-type">{value.type}</span>}</span>
  }
  if (value.kind === 'text') {
    const clipped = (value.length || 0) > (value.text || '').length
    return <span className="value"><code className="value-code">{value.type === 'str' ? JSON.stringify(value.text) : value.text}</code>{clipped && <span className="value-type">{value.length} characters</span>}</span>
  }
  if (value.kind === 'array') {
    const image = value.image == null ? '' : images[value.image]
    return <span className="value">
      <span className="value-type">{shortType(value.type)} · {value.dtype} · {value.shape?.join(' × ')}</span>
      {image && <img className="value-image" src={image} alt={`Preview of ${label}`} />}
      {!image && !!value.preview?.length && <code className="value-code">[{value.preview.map(format).join(', ')}{value.shape && value.shape.reduce((a, b) => a * b, 1) > value.preview.length ? ', …' : ''}]</code>}
      <Spread stats={value.stats} />
    </span>
  }
  if (value.kind === 'sequence' && value.series) {
    return <span className="value">
      <span className="value-type">{value.type} · {value.length} numbers</span>
      {value.series.length <= SHORT_SERIES ? <code className="value-code">[{value.series.map(format).join(', ')}]</code>
        : <Sparkline series={value.series} length={value.length || value.series.length} label={label} />}
      <Spread stats={value.stats} />
    </span>
  }
  if (value.kind === 'table' && value.shape && value.columns && value.rows) {
    const [rows, columns] = value.shape
    return <span className="value">
      <span className="value-type">{shortType(value.type)} · {rows} rows × {columns} columns</span>
      <table className="value-table"><thead><tr>{value.columns.map(column => <th key={column.name} title={column.dtype}>{column.name}</th>)}{columns > value.columns.length && <th>…</th>}</tr></thead>
        <tbody>{value.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}
          {rows > value.rows.length && <tr><td colSpan={value.columns.length}>… {rows - value.rows.length} more rows</td></tr>}</tbody></table>
    </span>
  }
  if (value.kind === 'sequence' && value.rows && value.shape) {
    const [rows, columns] = value.shape
    return <span className="value">
      <span className="value-type">{value.type} · {rows} rows × {columns} columns</span>
      <table className="value-table"><tbody>
        {value.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{format(cell as number | null)}</td>)}{columns > row.length && <td>…</td>}</tr>)}
        {rows > value.rows.length && <tr><td colSpan={Math.min(columns, value.rows[0].length + 1)}>… {rows - value.rows.length} more rows</td></tr>}
      </tbody></table>
      <Spread stats={value.stats} />
    </span>
  }
  const parts: Named[] = value.kind === 'sequence' ? (value.items || []).map((item, index) => ({ name: `[${index}]`, value: item }))
    : value.kind === 'mapping' ? (value.entries || []).map(entry => ({ name: entry.key, value: entry.value })) : value.fields || []
  const hidden = value.kind === 'object' ? 0 : (value.length || 0) - parts.length
  return <span className="value">
    <span className="value-type">{value.kind === 'object' ? shortType(value.type) : `${value.type} · ${value.length} ${value.kind === 'mapping' ? 'entries' : 'items'}`}</span>
    {value.kind === 'object' && !parts.length && value.text && <code className="value-code">{value.text}</code>}
    {!!parts.length && <ValueList items={parts} images={images} prefix={label} nested />}
    {!!parts.length && hidden > 0 && <span className="value-type">… {hidden} more</span>}
  </span>
}

function ValueList({ items, images, prefix = '', nested = false }: { items: Named[]; images: string[]; prefix?: string; nested?: boolean }) {
  return <ul className={`value-list ${nested ? 'nested' : ''}`}>
    {items.map(item => <li key={item.name}><span className="value-name">{item.name}</span><ValueView value={item.value} images={images} label={prefix ? `${prefix} ${item.name}` : item.name} /></li>)}
  </ul>
}

const isSimple = (value: Value) => value.kind === 'scalar' || (value.kind === 'text' && (value.length || 0) <= 160)
  || (value.kind === 'object' && !value.fields?.length)

function Plain({ items, images }: { items: Named[]; images: string[] }) {
  return <ul className="plain-list">{items.map(item => <li key={item.name}>
    {item.name && <span className="value-name">{item.name}</span>}
    {isSimple(item.value) ? <span className="plain-value">{plain(item.value)}</span> : <details className="plain-value">
      <summary title="Show the values">{plain(item.value)}</summary>
      <ValueView value={item.value} images={images} label={item.name || 'result'} />
    </details>}
    {item.value.image != null && images[item.value.image] && <img className="value-image" src={images[item.value.image]} alt={`Preview of ${item.name || 'result'}`} />}
  </li>)}</ul>
}

function Compare({ comparison, events, onStep, onClose }: { comparison: Comparison; events: RunEvent[]; onStep: (step: number) => void; onClose: () => void }) {
  const { calls, edited, printed, status } = comparison
  return <Modal title="What changed" onClose={onClose}>
    <div className="run-compare">
      <p>{edited.length ? <>You edited {edited.map(path => <code key={path}>{path}</code>)} and ran the program again.</> : 'You ran the program again.'}</p>
      <div className="compare-result">
        <section><h3>Before{status[0] === 'failed' && ' · failed'}</h3><code>{printed[0] || 'Nothing printed'}</code></section>
        <ArrowRight size={16} aria-label="became" />
        <section className="compare-now"><h3>Now{status[1] === 'failed' && ' · failed'}</h3><code>{printed[1] || 'Nothing printed'}</code></section>
      </div>
      {!!calls.length && <table><thead><tr><th>How many times each function ran</th><th>Before</th><th>Now</th></tr></thead>
        <tbody>{calls.map(row => {
          const first = events.find(event => event.file === row.file && event.name === row.name)
          return <tr key={`${row.file}:${row.name}`}>
            <td>{first ? <button className="text-button" title="Show it in the replay" onClick={() => { onStep(first.id); onClose() }}>{row.name}</button> : row.name}
              {!row.before ? <span className="compare-new">new</span> : !row.after ? <span className="compare-gone">no longer runs</span> : null}</td>
            <td>{row.before}</td><td>{row.after}</td></tr>
        })}</tbody></table>}
      {comparison.hidden > 0 && <p>{comparison.hidden} more functions are not listed.</p>}
    </div>
  </Modal>
}

type Props = {
  program?: Program; onProgram: (program: Program) => void;
  guide: ReactNode;
  run: Run | null; step: number; outside: boolean; recording: boolean; error: string; attached: string[]; follow: boolean;
  onFollow: () => void; onStep: (step: number) => void; onRecord: () => void; onAttach?: (item: StepItem) => void; onShowEverywhere: () => void;
}

/** Keep the first and last time each function runs, so that playback does not sit through every repetition of a loop. */
function highlights(events: RunEvent[]) {
  const first = new Map<string, number>()
  const last = new Map<string, number>()
  for (const { id, file, name } of events) {
    const key = `${file}:${name}`
    if (!first.has(key)) first.set(key, id)
    last.set(key, id)
  }
  return [...new Set([...first.values(), ...last.values()])].sort((a, b) => a - b)
}

export function RunPanel({ run, step, guide, outside, recording, error, attached, follow, onFollow, onStep, onRecord, onAttach, onShowEverywhere, program: exampleProgram, onProgram }: Props) {
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [skip, setSkip] = useState(true)
  const [comparing, setComparing] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const printout = useRef<HTMLPreElement>(null)
  const advance = useRef(onStep)
  advance.current = onStep
  const events = run?.available ? run.events : []
  const last = events.length - 1
  const event = events[Math.min(step, last)] as RunEvent | undefined
  const shown = useMemo(() => highlights(events), [events])
  const upcoming = skip ? shown.find(id => id > step) : step < last ? step + 1 : undefined
  useEffect(() => {
    if (!playing) return
    if (upcoming === undefined) { setPlaying(false); return }
    const timer = window.setTimeout(() => advance.current(upcoming), STEP_DELAY / speed)
    return () => window.clearTimeout(timer)
  }, [playing, step, upcoming, speed])
  const siblings = useMemo(() => event ? events.filter(other => other.file === event.file && other.name === event.name) : [], [event, events])
  const printed = useMemo(() => (run?.available ? run.output : []).filter(chunk => chunk.after <= step), [run, step])
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
    if (printout.current) printout.current.scrollTop = printout.current.scrollHeight
  }, [step, printed.length])
  const togglePlay = () => {
    if (!playing && upcoming === undefined) onStep(0)
    setPlaying(!playing)
  }
  useEffect(() => {
    if (last < 0) return
    // Video-player keys: comma and period step, K plays or pauses. Typing in a field or the editor is left alone.
    const keys = (key: KeyboardEvent) => {
      const target = key.target as HTMLElement
      if (key.ctrlKey || key.metaKey || key.altKey || target.closest('input, textarea, select, [contenteditable=true], dialog')) return
      if (key.key === ',' || key.key === '.') {
        key.preventDefault()
        setPlaying(false)
        advance.current(Math.max(0, Math.min(last, step + (key.key === '.' ? 1 : -1))))
      } else if (key.key.toLowerCase() === 'k') {
        key.preventDefault()
        togglePlay()
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [last, step, playing, upcoming])

  const program = run?.command || 'the program'
  const controls = exampleProgram && <ExampleControls run={run} program={exampleProgram} recording={recording}
    onProgram={onProgram} onPause={() => setPlaying(false)} onStep={onStep} />
  const record = run?.canRun && <button className={`button ${run.available && !run.stale ? 'subtle' : 'primary'}`} disabled={recording} onClick={() => { setPlaying(false); onRecord() }}
    title={run.available ? `Run ${program} again and replace this recording` : undefined}>
    <RotateCw size={13} className={recording ? 'spinning' : ''} />
    {onAttach ? (recording ? 'Running…' : run.available ? 'Run again' : 'Run and record')
      : (recording ? '기록 중…' : run.available ? '다시 실행' : '입력 추적하기')}
  </button>
  if (!run || !run.available || !event) {
    return <section className="run-panel" aria-label="Replay">
      {controls}
      <div className="run-empty">
        <Play size={22} aria-hidden="true" />
        <strong>{run?.blocked || (!run ? 'Loading…' : run.available ? 'Nothing from this workspace ran.' : 'See what happens when the code runs')}</strong>
        {run?.canRun && <span><code>{program}</code>을 한 번 실행하고 함수 호출과 입출력을 기록해요. 지도에서 한 단계씩 확인하세요.</span>}
        {run && !run.canRun && !run.blocked && <span>서버를 시작할 때 <code>--run "main.py"</code>로 기록할 프로그램을 지정하세요.</span>}
        {record}
        {error && <p className="run-notice error" role="alert"><AlertCircle size={14} />{error}</p>}
      </div>
    </section>
  }

  const returns = siblings.map(other => other.result?.kind === 'scalar' && ['int', 'float'].includes(shortType(other.result.type)) ? Number(other.result.text) : null)
  const order = siblings.indexOf(event)
  const caller = event.parent === null ? undefined : events[event.parent]
  const item = stepItem(event, run.stamp)
  const isAttached = attached.includes(item.id)
  const go = (target: number) => { setPlaying(false); onStep(Math.max(0, Math.min(last, target))) }
  const failing = run.error?.event
  const inputs = event.args.filter(argument => argument.name !== 'self' && argument.name !== 'cls')
  const returned = event.result && !(event.result.kind === 'scalar' && event.result.type === 'NoneType') ? event.result : null
  const changes = changedValues(event)
  const about = [`${program}, recorded ${localTime(run.recordedAt)}`, run.dropped > 0 && `${run.dropped} repeated steps were counted but not recorded`,
    run.trimmed && 'line details near the end were left out'].filter(Boolean).join('; ')
  return <section className="run-panel" aria-label="Replay">
    {controls}
    <p className="run-sentence" title={event.name === '<module>' ? event.file : `${event.name} in ${event.file}`}>
      {event.name === '<module>' ? <><strong>{event.file}</strong> starts running</>
        : caller && caller.name !== '<module>' ? <><button title="Go to the step that called it" onClick={() => go(caller.id)}>{caller.name}</button> runs <strong>{event.name}</strong></>
          : <><strong>{event.name}</strong> runs</>}
      {event.name !== '<module>' && <small> in {event.file}</small>}
    </p>
    <div className="run-actions">
      <span className="run-repeat">
        <button className="icon-button" aria-label="Previous time" title={`Previous time ${event.name} runs`} disabled={order <= 0} onClick={() => go(siblings[order - 1].id)}><ChevronLeft size={14} /></button>
        <span>time {order + 1} of {siblings.length}</span>
        <button className="icon-button" aria-label="Next time" title={`Next time ${event.name} runs`} disabled={order >= siblings.length - 1} onClick={() => go(siblings[order + 1].id)}><ChevronRight size={14} /></button>
      </span>
      <span className="panel-spacer" />
      {!follow && <button className="button subtle" title="Show the code of each step" onClick={onFollow}><Code2 size={13} />Show code</button>}
      {onAttach && <button className="button attach-button" disabled={isAttached || !event.indexed} title={isAttached ? 'Added to the chat' : '현재 단계의 실행값과 코드를 채팅에 첨부'}
        onClick={() => { setPlaying(false); onAttach(item) }}><Paperclip size={13} />Ask about this</button>}
      {record}
    </div>
    {error && <p className="run-notice error" role="alert"><AlertCircle size={14} />{error}</p>}
    {run.error && <p className="run-notice error" role="status"><AlertCircle size={14} /><span>The program stopped with an error: {run.error.type}: {run.error.message}</span>
      {failing != null && <button className="text-button" disabled={failing === event.id} onClick={() => go(failing)}>Show where</button>}</p>}
    {run.checkpointChanged ? <p className="run-notice" role="status">저장된 모델이 바뀌었어요. Run again으로 다시 평가하세요.</p> :
      run.stale && <p className="run-notice" role="status"><AlertCircle size={14} />The code has changed. Press Run again to update the replay.</p>}
    {run.comparison && !run.stale && <p className="run-notice changed" role="status">The program behaved differently this time.<button className="text-button" onClick={() => { setPlaying(false); setComparing(true) }}>See what changed</button></p>}
    <div className="run-body" ref={body} onPointerDown={() => setPlaying(false)}>
      {guide}
      {step === 0 && <p className="run-intro"><code>{program}</code>의 실행 기록이에요. 지도에서 <strong>주황색</strong>은 현재 단계, 코드 오른쪽은 그 줄에서 바뀐 값이에요.</p>}
      {event.raised && <p className="run-raised"><AlertCircle size={13} />This step failed. {event.exception}</p>}
      {(!!inputs.length || returned || !!changes.length || event.name !== '<module>') && <div className="run-io">
        <section aria-label="Input"><h3>Went in · 입력</h3>
          {inputs.length ? <Plain items={inputs} images={run.images} /> : <span className="value-type">Nothing</span>}
        </section>
        <ArrowRight className="run-arrow" size={16} aria-hidden="true" />
        <section aria-label="Output"><h3>Came out · 결과</h3>
          {returned ? <Plain items={[{ name: '', value: returned }]} images={run.images} /> : !changes.length && <span className="value-type">Nothing</span>}
          {!!changes.length && <ul className="plain-list">{changes.map(change => <li key={change.name}><span className="value-name">{change.name}</span>
            <span className="value-change">{change.before && <>{plain(change.before)}<ArrowRight size={11} aria-label="became" /></>}<strong>{plain(change.after)}</strong></span></li>)}</ul>}
        </section>
      </div>}
      {returns.filter(value => value != null).length > 2 && <div className="run-history"><span className="value-type">호출할 때마다 반환한 값</span>
        <Sparkline series={returns} length={returns.length} mark={order} label={`What ${event.name} returned each time`} /></div>}
      {event.linesTruncated && <p className="run-hint">호출이 길어 앞부분의 값만 기록했어요.</p>}
      {outside && <p className="run-hint">{event.indexed ? <>{event.file} is not in this view of the map. <button className="text-button" onClick={onShowEverywhere}>Show all files</button></> : <>{event.file} is not on the map.</>}</p>}
    </div>
    {(onAttach || printed.length > 0) && <div className="run-console" aria-label="Printed output"><h3>Printed so far · 지금까지 출력</h3>
      <pre ref={printout}>{printed.length ? printed.map((chunk, index) => <span key={index} className={`${chunk.stream} ${chunk.event === event.id ? 'now' : ''}`}>{chunk.text}</span>) : <span className="value-type">Nothing yet</span>}</pre>
    </div>}
    <section className="run-bar" aria-label="Replay controls">
      <button className="icon-button" aria-label="Previous step" title="Previous step (,)" disabled={step <= 0} onClick={() => go(step - 1)}><StepBack size={15} /></button>
      <button className="icon-button run-play" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (K)' : 'Play (K)'} onClick={togglePlay}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
      <button className="icon-button" aria-label="Next step" title="Next step (.)" disabled={step >= last} onClick={() => go(step + 1)}><StepForward size={15} /></button>
      <input type="range" aria-label="Replay position" min={1} max={events.length} value={event.id + 1} onChange={change => go(Number(change.target.value) - 1)} />
      <span className="run-position" aria-live="off" title={about}>Step {event.id + 1} of {events.length}</span>
      <label title="각 함수가 처음과 마지막으로 실행된 단계만 재생해요."><input type="checkbox" checked={skip} onChange={change => setSkip(change.target.checked)} />Skip repeats</label>
      <select aria-label="Replay speed" title="Replay speed" value={speed} onChange={change => setSpeed(Number(change.target.value))}>
        {SPEEDS.map(option => <option key={option} value={option}>{option}×</option>)}
      </select>
    </section>
    {comparing && run.comparison && <Compare comparison={run.comparison} events={events} onStep={go} onClose={() => setComparing(false)} />}
  </section>
}
