import { Bot, Terminal, TriangleAlert, UserRound } from 'lucide-react'
import issues from '../../user-study/review-issues.json'
import type { ReviewBrief, Trial } from './types'

export { issues }

export function AgentRecord({ trial, brief }: { trial: Trial; brief: ReviewBrief }) {
  return <div className="agent-record">
    <div><strong><UserRound size={15} />요청</strong><p>{brief.request}</p></div>
    <div><strong><Bot size={16} />Agent 작업 완료 <small>실험용 대화</small></strong><p>{brief.memo}</p></div>
    <div><strong><Terminal size={15} />실제 실행 결과 <small>train.py · 1회</small></strong><pre>{trial.output}</pre></div>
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
