import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowUp, ArrowUpRight, FileCode2, ScanEye, ChevronRight, CircleHelp, FileDiff, MessageSquare, MousePointer2, RotateCcw, Plus, Sparkles, X } from 'lucide-react'
import Markdown from 'react-markdown'
import { AgentRecord } from './ReviewBriefing'
import { ContextPanel } from './ContextPanel'
import type { AgentContext } from './agentContext'
import { ItemIcon } from './GraphPanel'
import { basename, itemTitle } from './types'
import type { Annotation, Proposal, Turn, WorkspaceInfo } from './types'

const EXPLAIN = '첨부한 코드가 어떻게 연결되는지 설명해 줘.'
const COMMENT = 'Add a source comment to the attached Python declaration.'

type Props = {
  info: WorkspaceInfo | null; annotations: Annotation[]; turns: Turn[]; pending: boolean;
  changes: Record<string, 'applied' | 'dismissed'>;
  hasRecording?: boolean; showAttachmentTip: boolean; onDismissAttachmentTip: () => void;
  onRemove: (id: string) => void; onNote: (id: string, note: string) => void;
  onReveal: (annotation: Annotation) => void; context: AgentContext; onContext: () => void; dirty: boolean;
  onSend: (text: string) => void; onRetry: (turn: Turn) => void; onPreview: (proposal: Proposal) => void;
  onReset: () => void;
}

export function ChatPanel({ info, hasRecording, annotations, turns, pending, changes, showAttachmentTip, onDismissAttachmentTip, onRemove, onNote, onReveal, context, onContext, dirty, onSend, onRetry, onPreview, onReset }: Props) {
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const previewing = context.editing
  const scripted = info?.trial?.comprehension && info.mode === 'demo'
  const previous = turns.at(-1)
  const [usePrevious, setUsePrevious] = useState(true)
  useEffect(() => { if (!previewing) setUsePrevious(true) }, [previewing])
  const reuse = previewing && previous && usePrevious && !draft
  const value = reuse ? previous.message : draft
  const canSend = !!info && !pending && (!previewing || !!context.preview)
  const compose = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const note = annotations.find(annotation => annotation.item.id === editing)
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight }, [turns, pending, previewing])
  const preset = (value: string) => { setDraft(value); compose.current?.focus() }
  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    if (!value.trim() || !canSend) return
    onSend(value.trim())
    setDraft('')
    setEditing(null)
  }
  const reset = () => { setDraft(''); setEditing(null); context.close(); onReset() }

  return <section id="workspace-chat" className="panel chat-panel" aria-label="AI assistant">
    <div className="panel-heading">
      <span className="heading-icon agent-heading-icon"><Sparkles size={17} /></span><h1>{scripted ? '과제 기록' : 'Assistant'}</h1><span className="panel-spacer" />
      {previewing ? <button className="button subtle" onClick={context.close}><X size={14} />채팅으로</button> :
      !scripted && <button className="icon-button" title="New conversation" aria-label="New conversation" disabled={pending || (!turns.length && !draft)} onClick={reset}><Plus size={18} /></button>}
    </div>
    <div className="chat-model"><span className={`model-dot ${info?.mode === 'openai' ? 'live' : ''}`} /><span>{scripted ? 'Agent 작업 기록 · 읽기 전용' : info?.model || 'Loading workspace'}</span></div>
    {previewing ? <ContextPanel context={context} dirty={dirty} pending={pending} annotations={annotations}
      onRemove={onRemove} /> :
    <div className="chat-thread" ref={scroll} aria-live="polite" aria-label="Conversation">
      {scripted && info.trial && info.review && <>
        <div className="review-instructions"><strong>{hasRecording ? '기록과 코드 비교하기' : '입력 추적하기'}</strong>
          <p>{hasRecording
            ? <>상단 <b>입력 비교</b>로 기록을 다시 열고 단계 이름을 누르세요. 확인을 마치면 <b>검토 마치기</b>를 누르세요.</>
            : <>상단 <b>입력 추적하기</b>를 누르면 실행값을 볼 수 있어요. 코드만 보려면 지도에서 <b>Files → 파일 이름</b>을 누르세요.</>}</p>
        </div>
        <AgentRecord trial={info.trial} brief={info.review} />
      </>}
      {!scripted && turns.length === 0 && <div className="welcome">
        <div className="welcome-mark"><Sparkles size={25} strokeWidth={1.6} /></div>
        <h2>어떤 코드가 궁금하세요?</h2>
        <p>지도에서 파일이나 함수를 첨부하세요. Agent Context에서 어떤 코드가 함께 전송되는지 볼 수 있어요.</p>
        <div className="starters">
          {!!info?.examples?.length && annotations.some(a => a.item.refs.some(r => r.path === 'train.py' || r.path === 'utils.py')) &&
            <button onClick={() => preset('run_epoch에서 학습과 검증은 어떻게 구분해?')}><MessageSquare size={16} /><span>예제 질문 · 학습과 검증 구분하기</span><ChevronRight size={15} /></button>}
          {annotations.some(a => a.item.id === 'symbol:train.train_loop') &&
            <button onClick={() => preset('기본 설정에서 검증 손실이 몇 번 연속 개선되지 않으면 학습이 멈춰?')}><MessageSquare size={16} /><span>예제 질문 · 학습이 언제 멈추나요?</span><ChevronRight size={15} /></button>}
          <button onClick={() => preset(EXPLAIN)}><MessageSquare size={16} /><span>선택한 코드 설명하기</span><ChevronRight size={15} /></button>
          <button onClick={() => preset(info?.mode === 'demo' ? COMMENT : '첨부한 코드의 개선점을 찾아 변경 내용을 보여 줘.')}><FileDiff size={16} /><span>{info?.mode === 'demo' ? 'Preview a source comment' : 'Propose a change'}</span><ChevronRight size={15} /></button>
        </div>
      </div>}
      {turns.map(turn => <article className="turn" key={turn.id}>
        <div className="user-message"><p>{turn.message}</p>
          {!!turn.attachments.length && <div className="sent-chips">{turn.attachments.map(annotation => {
            const record = turn.reply?.annotations.find(item => item.id === annotation.item.id)
            return <button key={annotation.item.id} title={itemTitle(annotation.item)} onClick={() => record ? context.inspect({ title: record.title, state: 'sent', annotation: record, excerpts: record.excerpts }) : onReveal(annotation)}><ItemIcon kind={annotation.item.kind} size={13} />{itemTitle(annotation.item)}</button>
          })}</div>}
        </div>
        {turn.reply && <div className="assistant-message">
          <div className="turn-label"><Sparkles size={15} /> Assistant</div>
          <div className="markdown"><Markdown components={{ a: ({ children }) => <span>{children}</span> }}>{turn.reply.message}</Markdown></div>
          {!!turn.reply.citations.length && <div className="evidence-links"><strong>답변의 근거</strong>
            {turn.reply.citations.map(ref => <button key={`${ref.path}:${ref.line}`} title={ref.path} onClick={() => context.cite(turn.reply!.annotations, ref)}>
              <FileCode2 size={15} /><span>{ref.path}:{ref.line}</span><ArrowUpRight size={15} />
            </button>)}
          </div>}
          {turn === previous && <button className="button open-context" onClick={onContext}><ScanEye size={16} />Agent Context 열기<ChevronRight size={14} /></button>}
          {turn.reply.rejected > 0 && <p className="proposal-warning">{turn.reply.rejected} suggested {turn.reply.rejected === 1 ? 'edit was' : 'edits were'} skipped because the source text could not be matched uniquely.</p>}
          {turn.reply.proposals.map(proposal => <div key={proposal.id} className="proposal-card">
            <div><FileDiff size={16} /><strong title={proposal.path}>{basename(proposal.path)}</strong></div>
            {changes[proposal.id] ? <small>{changes[proposal.id] === 'applied' ? 'Applied' : 'Dismissed'}</small> : <button className="button subtle" onClick={() => onPreview(proposal)}>Review diff <ChevronRight size={13} /></button>}
          </div>)}
        </div>}
        {turn.error && <div className="chat-error" role="alert"><p>{turn.error}</p>{turn.contextVersion ? <button className="button subtle" onClick={onContext}>첨부 다시 확인</button> :
          <button className="button subtle" disabled={pending} onClick={() => onRetry(turn)}>Retry</button>}</div>}
        {!turn.reply && !turn.error && <p className="thinking"><Sparkles size={15} /> 첨부한 내용을 확인하고 있어요…</p>}
      </article>)}
    </div>}
    {!scripted && <form className="composer" onSubmit={submit}>
      {!previewing && <>
      <div className="context-row"><button type="button" className="text-button" aria-label="보낼 코드 확인하기" title="보낼 코드 확인하기" onClick={onContext}><ScanEye size={15} />Agent Context</button><span>{annotations.length ? `${annotations.length} attached` : '첨부 없음'}</span></div>
      {showAttachmentTip && <aside className="attachment-tip" aria-label="Diagram attachment tip">
        <span className="attachment-tip-icon"><MousePointer2 size={15} aria-hidden="true" /></span>
        <p><span className="shortcut-keyboard"><strong>Shift+click</strong>으로 노드나 연결선을 첨부하세요. 한 번 더 누르면 해제돼요.</span>
          <span className="shortcut-touch">노드나 연결선을 선택한 뒤 <strong>Attach to chat</strong>을 누르세요.</span></p>
        <button type="button" className="icon-button" onClick={onDismissAttachmentTip} aria-label="Dismiss attachment tip" title="Dismiss attachment tip"><X size={14} /></button>
      </aside>}
      {!!annotations.length && <div className="context-chips">{annotations.map(annotation => <div className="context-chip" key={annotation.item.id}>
        <button type="button" title={`Edit annotation for ${itemTitle(annotation.item)}`} aria-expanded={editing === annotation.item.id} onClick={() => setEditing(editing === annotation.item.id ? null : annotation.item.id)}><ItemIcon kind={annotation.item.kind} size={14} /><span>{itemTitle(annotation.item)}</span>{annotation.note && <span className="note-dot" title="Has a note" />}</button>
        <button type="button" className="chip-remove" aria-label={`Remove ${itemTitle(annotation.item)}`} onClick={() => onRemove(annotation.item.id)}><X size={13} /></button>
      </div>)}</div>}
      {note && <div className="note-editor"><label htmlFor="annotation-note">Note for this attachment</label><textarea id="annotation-note" rows={2} placeholder="어떤 부분을 살펴볼까요?" maxLength={1000} value={note.note} onChange={event => onNote(note.item.id, event.target.value)} /><button className="text-button" type="button" onClick={() => { onReveal(note); setEditing(null) }}>Locate on map <ChevronRight size={13} /></button></div>}
      </>}
        {reuse && <div className="previous-question"><RotateCcw size={14} />이전 질문<button type="button" className="text-button" onClick={() => { setUsePrevious(false); compose.current?.focus() }}>새 질문 작성</button></div>}
        <div className="compose-input"><textarea ref={compose} value={value} maxLength={4000} rows={3} aria-label="Message assistant" placeholder="질문하거나 코드 수정을 요청하세요…" onChange={event => { if (previewing) setUsePrevious(false); setDraft(event.target.value) }}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit() } }} />
          <div className="compose-bottom"><span>{pending ? '응답 대기 중…' : 'Enter로 전송'}</span><button className={reuse ? 'button primary' : 'send-button'} aria-label={reuse ? '다시 질문하기' : 'Send message'} type="submit" disabled={!value.trim() || !canSend}>{reuse && '다시 질문하기'}<ArrowUp size={18} /></button></div>
        </div>
        <div className="chat-footnote"><CircleHelp size={13} />{info?.mode === 'demo' ? '로컬 데모 · 예제 응답만 제공해요' : '저장된 코드 발췌와 첨부 정보, 최근 대화를 OpenAI로 보내요.'}</div>
    </form>}
  </section>
}
