import { memo, useMemo, useState } from 'react'
import { BookOpen, ChevronDown, Pin, PinOff } from 'lucide-react'
import { changedValues, plain } from './runValues'
import type { Run, RunEvent } from './types'

type Guide = { owner: RunEvent; start: number; end: number; count: number }

function sameFunction(a: RunEvent, b: RunEvent) {
  return a.file === b.file && a.line === b.line && a.name === b.name
}

/** Follow the entry function's calls. Each call owns its helpers, even across files. */
function functionGuides(events: RunEvent[]) {
  const root = events[0]
  const top = events.filter(event => event.parent === root.id)
  // Scripts commonly delegate the whole workflow to a single main function.
  const wrapper = root.name === '<module>' && top.length === 1 &&
    (top[0].name === 'main' || (top[0].file === root.file && top[0].result?.type === 'NoneType'))
  const entry = wrapper ? top[0] : root
  const guides: Guide[] = []
  for (const event of events) {
    const previous = guides.at(-1)
    const parent = event.parent === null ? undefined : guides[event.parent]
    const setup = previous?.owner === entry && event.name.endsWith('.__init__')
    let owner = event === root ? entry : event
    if (parent && (event.parent !== entry.id || setup)) owner = parent.owner

    // A loop can invoke the same function many times before moving to the next task.
    const last = previous?.owner
    const repeat = last && last !== owner && owner === event && last.parent === event.parent && last.site === event.site &&
      last.thread === event.thread && sameFunction(last, event) && !event.raised && !last.raised
    if (previous && (last === owner || repeat)) {
      previous.end = event.id
      if (repeat) previous.count++
      guides.push(previous)
    } else {
      guides.push({ owner, start: event.id, end: event.id, count: 1 })
    }
  }
  return guides
}

function outcome(run: Run, guide: Guide, caller: RunEvent | null) {
  const { owner: event, count } = guide
  if (event.raised || event.exception) return event.exception || '예외가 발생해 호출이 중단됐어요.'
  if (count > 1) return `연속으로 ${count}회 실행돼요.`
  const result = event.result
  const changes = changedValues(event)
  if (changes.length) {
    const updated = changes.map(change => `${change.name} → ${plain(change.after)}`)
    return `변경된 값 · ${updated.join(', ')}`
  }
  if (result && result.type !== 'NoneType') {
    const arrays = event.args.filter(arg => arg.value.kind === 'array')
    if (arrays.length === 1 && arrays[0].value.shape && result.kind === 'array' && result.shape) {
      const before = arrays[0].value.shape.join(' × ')
      const after = result.shape.join(' × ')
      if (before !== after) return `크기 ${before} → ${after}`
    }
    const destination = caller && caller.name !== '<module>' ? `${caller.name}에 반환` : '반환값'
    const value = result.image != null && result.shape ? `${result.shape.join(' × ')} 이미지` : plain(result)
    return `${destination} · ${value}`
  }
  const printed = run.output.filter(chunk => chunk.event === event.id).map(chunk => chunk.text).join('').trim()
  if (printed) {
    const lines = printed.split('\n')
    return lines.length === 1 ? `출력 · “${printed}”` : `${lines.length}줄을 출력해요.`
  }
  return '반환값이 없어요.'
}

const GuideNotes = memo(function GuideNotes({ run, guide }: { run: Run; guide: Guide }) {
  const { owner, start } = guide
  const caller = owner.parent === null ? null : run.events[owner.parent]
  const site = caller && owner.site ? run.sources[caller.file]?.[owner.site] : undefined
  const description = owner.description || (start === 0 ? run.events[0].description : '') || ''
  const [goal, ...details] = description.split(/(?<=[.!?])\s+(?=[A-Z가-힣])/)
  const calls = run.events.filter(call => call.parent === owner.id)
  const names = [...new Set(calls.map(call => call.name))]
  const how = details.join(' ') || names.slice(0, 4).join(' → ') + (names.length > 4 ? ` 외 ${names.length - 4}개` : '')
  return <div className="step-explanation">
    <strong>{owner.name === '<module>' ? owner.file : owner.name}</strong>
    <ul>
      {goal && <li><b>목적</b><span>{goal}</span></li>}
      {!goal && site && <li><b>호출</b><code>{site}</code></li>}
      {how && <li><b>과정</b><span>{how}</span></li>}
      <li><b>{owner.raised ? '오류' : '결과'}</b><span>{outcome(run, guide, caller)}</span></li>
    </ul>
  </div>
})

export function StepGuide({ run, event }: { run: Run; event: RunEvent }) {
  const [open, setOpen] = useState(true)
  const [pinned, setPinned] = useState<number | null>(null)
  const guides = useMemo(() => functionGuides(run.events), [run.events])
  const guide = guides[pinned ?? event.id]
  const { start, end } = guide
  const pinLabel = pinned === null ? '재생 중에도 이 설명 고정' : '고정 해제하고 현재 함수 따라가기'
  return <section className="panel step-guide" aria-label="Function guide">
    <header onPointerDown={e => e.stopPropagation()}>
      <button type="button" className="guide-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <BookOpen size={16} aria-hidden="true" />Function guide
        <span>{start === end ? `Step ${start + 1}` : `Steps ${start + 1}–${end + 1}`}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <button type="button" className="icon-button guide-pin" title={pinLabel} aria-label={pinLabel} aria-pressed={pinned !== null}
        onClick={() => setPinned(pinned === null ? event.id : null)}>
        {pinned === null ? <Pin size={15} /> : <PinOff size={15} />}
      </button>
    </header>
    {open && <GuideNotes key={start} run={run} guide={guide} />}
  </section>
}
