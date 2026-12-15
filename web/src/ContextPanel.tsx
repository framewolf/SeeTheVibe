import { lazy, Suspense } from 'react'
import { ArrowUpRight, Braces, Check, ChevronRight, CircleAlert, FileCode2, Lightbulb, Plus, RefreshCw, X } from 'lucide-react'
import { excerptSummary, rangeLabel } from './agentContext'
import type { AgentContext, Inspection } from './agentContext'
import { Modal } from './Modal'
import { basename } from './types'
import type { Annotation, Item, Reference, SentAnnotation } from './types'

const SourceExcerpt = lazy(() => import('./SourcePanel').then(module => ({ default: module.SourceExcerpt })))

function warnings(record: SentAnnotation) {
  const messages = []
  if (record.excerpts.some(e => e.stale)) messages.push('분석 이후 변경됨')
  if (record.excerpts.some(e => e.truncated)) messages.push('일부 코드만 포함')
  if (record.omitted) messages.push(`참조 ${record.omitted}곳 제외`)
  return messages.join(' · ')
}

type Props = {
  context: AgentContext; annotations: Annotation[]; dirty: boolean; pending: boolean
  onRemove: (id: string) => void
}

export function ContextPanel({ context, annotations, dirty, pending, onRemove }: Props) {
  const { preview, error, inspect } = context
  const maxed = preview && (annotations.length >= preview.maxAttachments || preview.used >= preview.limit)
  return <div className="context-panel" aria-label="전송 전 미리보기" role="region">
    <div className="context-title"><h2>다음 질문에 첨부할 코드</h2><span>{annotations.length}</span>
      <button className="icon-button" onClick={context.refresh} title="저장된 코드 다시 확인" aria-label="저장된 코드 다시 확인"><RefreshCw size={15} /></button>
    </div>
    {!preview && !error && <p role="status">저장된 코드를 확인하고 있어요…</p>}
    {error && <div className="chat-error" role="alert">{error}</div>}
    {dirty && <p className="context-warn"><CircleAlert size={15} />저장하지 않은 수정은 포함되지 않아요.</p>}
    {!annotations.length && <p className="context-empty">지도에서 파일을 선택한 뒤 <b>Attach to chat</b>을 누르세요. Shift+클릭으로 바로 첨부할 수도 있어요.</p>}
    {annotations.map(({ item }, index) => {
      const a = preview?.annotations[index]
      const paths = [...new Set(a?.excerpts.map(e => e.path))]
      const note = a && warnings(a)
      return <div className="context-entry" key={item.id}>
        <button className="context-pick" disabled={!a} onClick={() => a && inspect({ title: a.title, excerpts: a.excerpts, state: 'preview', annotation: a })}>
          <span className="context-icon">{a && !paths.length ? <CircleAlert size={17} /> : <Check size={17} />}</span>
          <span className="entry-text"><b title={paths.join(', ')}>{paths.length === 1 ? basename(paths[0]) : a?.title || item.title}</b>
            {a && <small>{paths.length ? [item.kind !== 'file' && a.title, paths.length > 1 ? `${paths.length}개 파일` : excerptSummary(a.excerpts)].filter(Boolean).join(' · ') : '코드 없이 설명과 메모만 포함'}</small>}
            {note && <small className="context-warn">{note}</small>}
          </span>
        </button>
        <button className="icon-button" disabled={pending} title="첨부 해제" aria-label={`${item.title} 첨부 해제`} onClick={() => onRemove(item.id)}><X size={15} /></button>
      </div>
    })}
    {preview && <>
      <div className="context-budget"><span>저장된 코드 {preview.used.toLocaleString()} / {preview.limit.toLocaleString()}자</span><span>첨부 {annotations.length} / {preview.maxAttachments}</span></div>
      <progress value={preview.used} max={preview.limit} aria-label="첨부한 코드 분량" />
      {maxed && <p className="context-warn">한도에 도달했어요. 다른 코드를 추가하려면 첨부를 해제하세요.</p>}
      {preview.annotations.some(a => a.omitted || a.excerpts.some(e => e.truncated)) &&
        <p className="context-warn">길이 제한이나 파일 접근 문제로 빠진 부분이 있어요. 각 항목을 눌러 범위를 확인하세요.</p>}
      {!!preview.suggestions.length && <>
        <h3><Lightbulb size={17} />추가하면 좋은 코드</h3>
        <p>첫 번째 첨부의 호출 관계에서 찾았어요. 직접 추가해야 전송돼요.</p>
        {preview.suggestions.map(({ item, annotation, caller, related }) =>
          <div className="context-entry suggestion" key={item.id}>
            <button className="context-pick" onClick={() => inspect({ state: 'suggested', title: item.title, item, annotation, excerpts: annotation.excerpts })}>
              <span className="context-icon"><Plus size={17} /></span>
              <span className="entry-text"><b title={item.file}>{basename(item.file!)}</b>
                <small>{caller ? `${item.title} → ${related}` : `${related} → ${item.title}`}</small>
              </span>
              <span className="read-link">코드 보기<ChevronRight size={14} /></span>
            </button>
          </div>)}
      </>}
    </>}
  </div>
}

export function ContextDialog({ inspection, onClose, onOpen, onAttach, pending }: {
  inspection: Inspection; onClose: () => void; onOpen: (ref: Reference) => void
  onAttach: (item: Item) => void; pending: boolean
}) {
  const { title, state, excerpts, item, annotation, line } = inspection
  const label = { suggested: '추천 · 미첨부', preview: '전송 전 미리보기', sent: '질문에 첨부한 코드', citation: '답변의 근거' }[state]
  return <Modal title={title} className={`context-dialog ${state}`} onClose={onClose}>
    <div className="snapshot-body">
      <div className="snapshot-info"><span>{label}</span>
        {state === 'sent' || state === 'citation' ? '질문을 보낸 시점의 코드예요.' : '디스크에 저장된 코드 기준이에요.'}
      </div>
      {annotation?.note && <p className="snapshot-note">{annotation.note}</p>}
      {annotation?.detail && <details className="snapshot-note" open={annotation.kind === 'step' || !excerpts.length}>
        <summary>{annotation.kind === 'step' ? '실행값과 호출 정보' : '첨부 설명'}</summary><pre>{annotation.detail}</pre>
      </details>}
      {annotation && warnings(annotation) && <p className="snapshot-note context-warn">{warnings(annotation)}</p>}
      {excerpts.map((e, i) => <div key={i} className="snapshot-block">
        <header><FileCode2 size={16} /><strong>{e.path}</strong><span>{rangeLabel(e)}</span>
          <button className="text-button" title="현재 파일에서 열기" onClick={() => { onClose(); onOpen({ ...e, start: line ?? e.start }) }}>
            Source <ArrowUpRight size={14} />
          </button>
        </header>
        <Suspense fallback={<pre>{e.text}</pre>}><SourceExcerpt excerpt={e} line={line} /></Suspense>
      </div>)}
      {!excerpts.length && <p className="snapshot-note">이 항목에는 전송 가능한 소스 코드가 없어요.</p>}
    </div>
    <div className="modal-actions">
      <button className="button subtle" onClick={onClose}>닫기</button>
      {item && <button className="button primary" disabled={pending || !excerpts.length} onClick={() => { onAttach(item); onClose() }}>
        <Braces size={15} />이 {item.kind === 'symbol' ? item.symbolType === 'Class' ? '클래스' : '함수' : '코드'} 첨부
      </button>}
    </div>
  </Modal>
}
