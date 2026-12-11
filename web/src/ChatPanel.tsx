import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowUp, Braces, ChevronRight, CircleHelp, FileDiff, MessageSquare, MousePointer2, Paperclip, Plus, Sparkles, X } from 'lucide-react'
import Markdown from 'react-markdown'
import { ItemIcon } from './GraphPanel'
import { basename, itemTitle } from './types'
import type { Annotation, GraphLocation, Proposal, Reference, SentAnnotation, Turn, WorkspaceInfo } from './types'

const EXPLAIN = 'Explain how the attached parts work together.'
const COMMENT = 'Add a source comment to the attached Python declaration.'

export function Modal({ title, children, onClose, className = '' }: { title: string; children: ReactNode; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    ref.current?.querySelector<HTMLElement>('[data-dialog-focus]')?.focus()
  }, [])
  return <dialog className={`modal ${className}`} ref={ref} onCancel={event => { event.preventDefault(); onClose() }} aria-label={title}>
    <div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button></div>
    {children}
  </dialog>
}

type Props = {
  info: WorkspaceInfo | null; annotations: Annotation[]; turns: Turn[]; pending: boolean;
  changes: Record<string, 'applied' | 'dismissed'>;
  showAttachmentTip: boolean; onDismissAttachmentTip: () => void;
  onRemove: (id: string) => void; onNote: (id: string, note: string) => void;
  onReveal: (annotation: Annotation) => void; onOpen: (ref: Reference) => void;
  onSend: (text: string) => void; onRetry: (turn: Turn) => void; onPreview: (proposal: Proposal) => void;
  onReset: () => void; onNavigate: (location: GraphLocation) => void;
}

export function ChatPanel({ info, annotations, turns, pending, changes, showAttachmentTip, onDismissAttachmentTip, onRemove, onNote, onReveal, onOpen, onSend, onRetry, onPreview, onReset, onNavigate }: Props) {
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [sent, setSent] = useState<SentAnnotation | null>(null)
  const compose = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const note = annotations.find(annotation => annotation.item.id === editing)
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight }, [turns, pending])
  const preset = (value: string) => { setDraft(value); compose.current?.focus() }
  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    if (!draft.trim() || pending || !info) return
    onSend(draft.trim())
    setDraft('')
    setEditing(null)
  }
  const reset = () => { setDraft(''); setEditing(null); onReset() }

  return <section id="workspace-chat" className="panel chat-panel" aria-label="AI assistant">
    <div className="panel-heading">
      <span className="heading-icon agent-heading-icon"><Sparkles size={17} /></span><h1>Assistant</h1><span className="panel-spacer" />
      <button className="icon-button" title="New conversation" aria-label="New conversation" disabled={pending || (!turns.length && !draft)} onClick={reset}><Plus size={18} /></button>
    </div>
    <div className="chat-model"><span className={`model-dot ${info?.mode === 'openai' ? 'live' : ''}`} /><span>{info?.model || 'Loading workspace'}</span></div>
    <div className="chat-thread" ref={scroll} aria-live="polite" aria-label="Conversation">
      {turns.length === 0 && <div className="welcome">
        <div className="welcome-mark"><Sparkles size={25} strokeWidth={1.6} /></div>
        <h2>Ask about the map</h2>
        <p>Attach a node or connection to explain code, trace a dependency, or propose a change.</p>
        <div className="starters">
          <button onClick={() => preset(EXPLAIN)}><MessageSquare size={16} /><span>Explain the selected context</span><ChevronRight size={15} /></button>
          <button onClick={() => preset(info?.mode === 'demo' ? COMMENT : 'Suggest a small improvement to the attached code and show a diff.')}><FileDiff size={16} /><span>{info?.mode === 'demo' ? 'Preview a source comment' : 'Propose a change'}</span><ChevronRight size={15} /></button>
        </div>
      </div>}
      {turns.map(turn => <article className="turn" key={turn.id}>
        <div className="user-message"><p>{turn.message}</p>
          {!!turn.attachments.length && <div className="sent-chips">{turn.attachments.map(annotation => {
            const record = turn.reply?.annotations.find(item => item.id === annotation.item.id)
            return <button key={annotation.item.id} title={itemTitle(annotation.item)} onClick={() => record ? setSent(record) : onReveal(annotation)}><ItemIcon kind={annotation.item.kind} size={13} />{itemTitle(annotation.item)}</button>
          })}</div>}
        </div>
        {turn.reply && <div className="assistant-message">
          <div className="turn-label"><Sparkles size={15} /> Assistant</div>
          <div className="markdown"><Markdown components={{ a: ({ children }) => <span>{children}</span> }}>{turn.reply.message}</Markdown></div>
          {turn.reply.rejected > 0 && <p className="proposal-warning">{turn.reply.rejected} suggested {turn.reply.rejected === 1 ? 'edit was' : 'edits were'} skipped because the source text could not be matched uniquely.</p>}
          {turn.reply.proposals.map(proposal => <div key={proposal.id} className="proposal-card">
            <div><FileDiff size={16} /><strong title={proposal.path}>{basename(proposal.path)}</strong></div>
            {changes[proposal.id] ? <small>{changes[proposal.id] === 'applied' ? 'Applied' : 'Dismissed'}</small> : <button className="button subtle" onClick={() => onPreview(proposal)}>Review diff <ChevronRight size={13} /></button>}
          </div>)}
        </div>}
        {turn.error && <div className="chat-error" role="alert"><p>{turn.error}</p><button className="button subtle" disabled={pending} onClick={() => onRetry(turn)}>Retry</button></div>}
        {!turn.reply && !turn.error && <p className="thinking"><Sparkles size={15} /> Reading context…</p>}
      </article>)}
    </div>
    <form className="composer" onSubmit={submit}>
      <div className="context-row"><Paperclip size={14} /><strong>Diagram context</strong><span>{annotations.length ? `${annotations.length} attached` : 'No attachments'}</span></div>
      {showAttachmentTip && <aside className="attachment-tip" aria-label="Diagram attachment tip">
        <span className="attachment-tip-icon"><MousePointer2 size={15} aria-hidden="true" /></span>
        <p><span className="shortcut-keyboard"><strong>Shift+click</strong> a node or edge to attach it. Repeat to remove it.</span>
          <span className="shortcut-touch">Select a node or edge, then tap <strong>Attach to chat</strong>.</span></p>
        <button type="button" className="icon-button" onClick={onDismissAttachmentTip} aria-label="Dismiss attachment tip" title="Dismiss attachment tip"><X size={14} /></button>
      </aside>}
      {!!annotations.length && <div className="context-chips">{annotations.map(annotation => <div className="context-chip" key={annotation.item.id}>
        <button type="button" title={`Edit annotation for ${itemTitle(annotation.item)}`} aria-expanded={editing === annotation.item.id} onClick={() => setEditing(editing === annotation.item.id ? null : annotation.item.id)}><ItemIcon kind={annotation.item.kind} size={14} /><span>{itemTitle(annotation.item)}</span>{annotation.note && <span className="note-dot" title="Has a note" />}</button>
        <button type="button" className="chip-remove" aria-label={`Remove ${itemTitle(annotation.item)}`} onClick={() => onRemove(annotation.item.id)}><X size={13} /></button>
      </div>)}</div>}
      {note && <div className="note-editor"><label htmlFor="annotation-note">Note for this attachment</label><textarea id="annotation-note" rows={2} placeholder="What should the assistant focus on?" maxLength={1000} value={note.note} onChange={event => onNote(note.item.id, event.target.value)} /><button className="text-button" type="button" onClick={() => { onReveal(note); setEditing(null) }}>Locate on map <ChevronRight size={13} /></button></div>}
      <div className="compose-input"><textarea ref={compose} value={draft} maxLength={4000} rows={3} aria-label="Message assistant" placeholder="Ask a question or request a change…" onChange={event => setDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit() } }} />
        <div className="compose-bottom"><span>Enter to send</span><button className="send-button" aria-label="Send message" type="submit" disabled={!draft.trim() || pending || !info}><ArrowUp size={18} /></button></div>
      </div>
      <div className="chat-footnote"><CircleHelp size={13} />{info?.mode === 'demo' ? 'Local demo · uses the CodeBoarding index' : 'Attached saved source is sent to OpenAI'}</div>
    </form>
    {sent && <Modal title={sent.title} onClose={() => setSent(null)}>
      <div className="context-preview"><p>{sent.note || sent.detail.split('\n')[0]}</p>
        {sent.excerpts.map(excerpt => <div className="excerpt" key={`${excerpt.path}:${excerpt.start}:${excerpt.end}`}>
          <button className="text-button" onClick={() => { onOpen({ ...excerpt, name: excerpt.name }); setSent(null) }}><Braces size={15} />{excerpt.path}:{excerpt.start}–{excerpt.end}{excerpt.stale && ' · indexed range may have shifted'}</button>
          <pre>{excerpt.text}</pre>
        </div>)}
        {!sent.excerpts.length && <p>No readable source excerpt was attached.</p>}
        <button className="button subtle" onClick={() => { onNavigate({ scope: 'root', level: 'components' }); setSent(null) }}>Open architecture overview</button>
      </div>
    </Modal>}
  </section>
}
