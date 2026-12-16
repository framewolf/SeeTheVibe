import { ArrowUpRight, Bot, FileDiff, Terminal, TriangleAlert, UserRound } from 'lucide-react'
import issues from '../../user-study/review-issues.json'
import type { Reference, ReviewBrief, Trial } from './types'

export { issues }

export function editLines(ref: Reference) {
  return ref.end === ref.start ? `${ref.start}행` : `${ref.start}–${ref.end}행`
}

export function AgentChanges({ brief, onOpen }: { brief: ReviewBrief; onOpen: (ref: Reference) => void }) {
  const edits = brief.changes
  if (!edits?.length) return null
  return <section className="agent-changes" aria-label="Agent가 변경한 코드">
    <div><FileDiff size={16} aria-hidden /><strong>Agent가 변경한 코드</strong><code>{edits[0].path}</code>
      <span>누르면 해당 코드로 이동합니다</span>
    </div>
    {edits.map(edit => <button key={edit.name} onClick={() => onOpen(edit)}>
      <span className={edit.kind}>{edit.kind === 'added' ? '추가' : '수정'}</span>
      <code>{edit.name}()</code>
      <span className="edit-lines">{editLines(edit)}</span>
      <span className="edit-summary">{edit.summary}</span>
      <ArrowUpRight size={15} aria-hidden />
    </button>)}
  </section>
}

export function AgentRecord({ trial, brief }: { trial: Trial; brief: ReviewBrief }) {
  return <div className="agent-record">
    <div className="agent-exchange">
      <strong><UserRound size={15} aria-hidden />요청</strong><p>{brief.request}</p>
      <strong><Bot size={16} aria-hidden />Agent 설명</strong><p>{brief.memo}</p>
    </div>
    <div className="agent-output">
      <strong><Terminal size={15} aria-hidden />실제 실행 결과 <small>train.py · 1회</small></strong>
      <pre>{trial.output}</pre>
      <p>{brief.task === 'A'
        ? '첫 줄의 val은 검증용으로 준비한 건수입니다. 모델이 실제로 받은 건수와 비교해 보세요.'
        : '첫 줄의 val은 검증 이미지 수입니다. 밝기는 모델에 들어간 픽셀 값으로 비교하세요.'}</p>
    </div>
  </div>
}

export function ReviewBriefing({ brief }: { brief: ReviewBrief }) {
  const issue = issues[brief.task]
  return <div className="review-briefing">
    <div className="review-memo">
      <strong><Bot size={17} />Agent 작업 메모 <small>실험용 시나리오</small></strong>
      <p>{brief.memo}</p>
    </div>
    <div className="review-memo reported">
      <strong><TriangleAlert size={16} />보고된 증상 · {issue.title}</strong>
      <p>{issue.symptom}</p>
    </div>
  </div>
}
