import { Bot, TriangleAlert } from 'lucide-react'
import issues from '../../user-study/review-issues.json'
import type { ReviewBrief } from './types'

export { issues }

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
