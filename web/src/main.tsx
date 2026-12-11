import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { AlertCircle, Blocks, Check, ChevronRight, CircleHelp, FileDiff, FolderCode, GitFork, RefreshCw, X } from 'lucide-react'
import { api, graphUrl } from './api'
import { ChatPanel, Modal } from './ChatPanel'
import { GraphPanel } from './GraphPanel'
import { PaneDivider } from './PaneDivider'
import { QuickStart, hasSeenOnboarding, rememberOnboarding } from './QuickStart'
import type { PaneSizes } from './PaneDivider'
import type { Jump } from './SourcePanel'
import { basename, itemTitle } from './types'
import type { Annotation, Document, Graph, GraphLocation, Item, Proposal, Reference, Reply, Source, Turn, WorkspaceInfo } from './types'
import '@fontsource-variable/inter/index.css'
import './styles.css'

const OVERVIEW: GraphLocation = { scope: 'root', level: 'components' }
const SourcePanel = lazy(() => import('./SourcePanel'))
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'The operation failed.'

function App() {
  const [info, setInfo] = useState<WorkspaceInfo | null>(null)
  const [graph, setGraph] = useState<Graph | null>(null)
  const [location, setLocation] = useState(OVERVIEW)
  const [selected, setSelected] = useState<{ item: Item; location: GraphLocation } | null>(null)
  const [graphState, setGraphState] = useState({ loading: true, error: '' })
  const [revision, setRevision] = useState(0)
  const [reloading, setReloading] = useState(false)
  const [docs, setDocs] = useState<Record<string, Document>>({})
  const [tabs, setTabs] = useState<string[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [jump, setJump] = useState<Jump | null>(null)
  const [sourceState, setSourceState] = useState({ loading: false, error: '' })
  const [saving, setSaving] = useState(false)
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [turns, setTurns] = useState<Turn[]>([])
  const [pending, setPending] = useState(false)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [proposalError, setProposalError] = useState('')
  const [applying, setApplying] = useState(false)
  const [changes, setChanges] = useState<Record<string, 'applied' | 'dismissed'>>({})
  const [help, setHelp] = useState(false)
  const [quickStart, setQuickStart] = useState(() => !hasSeenOnboarding('guide'))
  const [attachmentTip, setAttachmentTip] = useState(() => !hasSeenOnboarding('shortcut'))
  const [notice, setNotice] = useState('')
  const [mobilePanel, setMobilePanel] = useState('map')
  const [mapExpanded, setMapExpanded] = useState(false)
  const [resizing, setResizing] = useState(false)
  const [paneSizes, setPaneSizes] = useState<Record<'pair' | 'editor', PaneSizes>>({
    pair: { map: 69, chat: 31 }, editor: { map: 35, source: 40, chat: 25 },
  })
  const docsRef = useRef(docs)
  const fileRequest = useRef(0)
  const savingPath = useRef<string | null>(null)
  const applyingPath = useRef<string | null>(null)
  const sending = useRef(false)
  docsRef.current = docs

  const openFile = async (ref: Reference, force = false) => {
    setMapExpanded(false)
    setMobilePanel('source')
    const request = ++fileRequest.current
    const doc = docsRef.current[ref.path]
    setActive(ref.path)
    setTabs(previous => previous.includes(ref.path) ? previous : [...previous, ref.path])
    setSourceState({ loading: !doc || force, error: '' })
    if (ref.start > 0) setJump(previous => ({ ref, count: (previous?.count || 0) + 1 }))
    else setJump(null)
    if (!force && (doc || savingPath.current === ref.path || applyingPath.current === ref.path)) return
    try {
      const source = await api<Source>(`source?${new URLSearchParams({ path: ref.path })}`)
      if (request !== fileRequest.current) return
      setDocs(previous => ({ ...previous, [ref.path]: { ...source, original: source.content } }))
      setSourceState({ loading: false, error: '' })
    } catch (error) {
      if (request === fileRequest.current) setSourceState({ loading: false, error: errorMessage(error) })
    }
  }

  useEffect(() => {
    let current = true
    api<WorkspaceInfo>('workspace').then(workspace => {
      if (!current) return
      setInfo(workspace)
    }).catch(error => { if (current) setNotice(errorMessage(error)) })
    return () => { current = false }
  }, [])

  useEffect(() => {
    let current = true
    setGraphState({ loading: true, error: '' })
    api<Graph>(graphUrl(location)).then(value => {
      if (!current) return
      setGraph(value)
      setGraphState({ loading: false, error: '' })
    }).catch(error => { if (current) setGraphState({ loading: false, error: errorMessage(error) }) })
    return () => { current = false }
  }, [location, revision])

  const dirty = Object.values(docs).some(doc => doc.content !== doc.original)
  useEffect(() => {
    if (!dirty) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty])

  const navigate = (next: GraphLocation) => {
    if (location.scope === next.scope && location.level === next.level && location.file === next.file) return
    setLocation(next)
    setSelected(null)
  }

  const reveal = (annotation: Annotation) => {
    setLocation(annotation.location)
    setSelected({ item: annotation.item, location: annotation.location })
    if (annotation.item.kind === 'file' && annotation.item.id.startsWith('source:') && annotation.item.refs[0]) {
      void openFile(annotation.item.refs[0])
    } else setMobilePanel('map')
  }

  const select = (item: Item) => {
    setSelected({ item, location })
    if (item.kind === 'component' && item.scope) {
      setLocation({ scope: item.scope, level: 'files' })
    } else if ((item.kind === 'file' || item.kind === 'symbol') && item.file) {
      const ref = item.kind === 'symbol' ? item.refs[0] : { path: item.file, start: 1, end: 1, name: item.title }
      if (ref) void openFile(ref)
    }
  }

  const attach = (item: Item, origin = location) => {
    if (annotations.some(annotation => annotation.item.id === item.id)) return false
    if (annotations.length >= 8) { setNotice('Attach up to 8 diagram items per message.'); return false }
    setAnnotations(previous => [...previous, { item, location: origin, note: '' }])
    setNotice(`${itemTitle(item)} attached to chat.`)
    return true
  }

  const removeAttachment = (id: string) => {
    setAnnotations(previous => previous.filter(annotation => annotation.item.id !== id))
  }

  const dismissAttachmentTip = () => {
    setAttachmentTip(false)
    rememberOnboarding('shortcut')
  }

  const toggleAttachment = (item: Item, origin: GraphLocation) => {
    if (annotations.some(annotation => annotation.item.id === item.id)) {
      removeAttachment(item.id)
      setNotice(`${itemTitle(item)} removed from chat.`)
    } else if (!attach(item, origin)) return
    if (attachmentTip) dismissAttachmentTip()
  }

  const attachFile = () => {
    if (!active) return
    const ref = jump?.ref.path === active ? jump.ref : { path: active, start: 1, end: 1, name: '' }
    if (selected?.item.kind === 'symbol' && selected.item.file === active) {
      attach(selected.item, selected.location)
      return
    }
    attach({ id: `source:${active}`, kind: 'file', title: basename(active), file: active, detail: active, refs: [ref] })
  }

  const updateDraft = (path: string, value: string) => {
    setDocs(previous => previous[path] ? { ...previous, [path]: { ...previous[path], content: value } } : previous)
  }

  const save = async () => {
    const doc = active ? docsRef.current[active] : undefined
    if (!doc || doc.content === doc.original || savingPath.current || applyingPath.current === doc.path) return
    savingPath.current = doc.path
    setSaving(true)
    setSourceState({ loading: false, error: '' })
    try {
      const saved = await api<Source>('save', { path: doc.path, version: doc.version, content: doc.content })
      setDocs(previous => ({ ...previous, [doc.path]: { ...saved, original: saved.content,
        content: previous[doc.path]?.content ?? saved.content } }))
      setNotice(`${basename(saved.path)} saved.`)
    } catch (error) { setSourceState({ loading: false, error: errorMessage(error) }) }
    finally { savingPath.current = null; setSaving(false) }
  }

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && active) {
        event.preventDefault()
        void save()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [active])

  const reloadFile = () => {
    if (!active || savingPath.current === active || applyingPath.current === active) return
    const doc = docsRef.current[active]
    if (doc && doc.content !== doc.original && !window.confirm(`Discard unsaved changes to ${basename(active)} and reload from disk?`)) return
    void openFile({ path: active, start: 0, end: 0, name: '' }, true)
  }

  const closeFile = (path: string) => {
    if (savingPath.current === path || applyingPath.current === path) return
    const doc = docsRef.current[path]
    if (doc && doc.content !== doc.original && !window.confirm(`Discard unsaved changes to ${basename(path)}?`)) return
    const remaining = tabs.filter(file => file !== path)
    setTabs(remaining)
    setDocs(previous => {
      const next = { ...previous }
      delete next[path]
      return next
    })
    if (active === path) {
      ++fileRequest.current
      const next = remaining.at(-1)
      if (next) void openFile({ path: next, start: 0, end: 0, name: '' })
      else {
        setActive(null)
        setSourceState({ loading: false, error: '' })
        setMobilePanel('map')
        setMapExpanded(false)
      }
    }
  }

  const reload = async () => {
    setReloading(true)
    try {
      await api('reload', {})
      setInfo(await api<WorkspaceInfo>('workspace'))
      setLocation(OVERVIEW)
      setSelected(null)
      setAnnotations([])
      setRevision(previous => previous + 1)
      setNotice('CodeBoarding map reloaded.')
    } catch (error) { setNotice(errorMessage(error)) }
    finally { setReloading(false) }
  }

  const runTurn = async (turn: Turn, retry = false) => {
    if (sending.current) return
    sending.current = true
    const preceding = retry ? turns.slice(0, turns.findIndex(previous => previous.id === turn.id)) : turns
    const history = preceding.filter(previous => previous.reply).flatMap(previous => {
      const titles = previous.attachments.map(annotation => itemTitle(annotation.item))
      const context = titles.length ? `\nPreviously attached: ${titles.join(', ')}` : ''
      return [{ role: 'user', content: previous.message + context }, { role: 'assistant', content: previous.reply!.message }]
    })
    setTurns(previous => retry ? previous.map(entry => entry.id === turn.id ? { ...entry, error: undefined } : entry) : [...previous, turn])
    setPending(true)
    try {
      const reply = await api<Reply>('chat', { message: turn.message, history,
        attachments: turn.attachments.map(annotation => ({ id: annotation.item.id, note: annotation.note })) })
      setTurns(previous => previous.map(entry => entry.id === turn.id ? { ...entry, reply } : entry))
    } catch (error) {
      setTurns(previous => previous.map(entry => entry.id === turn.id ? { ...entry, error: errorMessage(error) } : entry))
    } finally { setPending(false); sending.current = false }
  }

  const apply = async () => {
    if (!proposal || applyingPath.current) return
    const doc = docsRef.current[proposal.path]
    if (doc && doc.content !== doc.original) { setProposalError('Save or close the source draft before applying this proposal.'); return }
    if (savingPath.current === proposal.path) { setProposalError('Wait for the current save to finish.'); return }
    applyingPath.current = proposal.path
    setApplying(true)
    setProposalError('')
    try {
      const saved = await api<Source>('apply', { id: proposal.id })
      setDocs(previous => ({ ...previous, [saved.path]: { ...saved, original: saved.content } }))
      setTabs(previous => previous.includes(saved.path) ? previous : [...previous, saved.path])
      ++fileRequest.current
      setActive(saved.path)
      const start = Number(proposal.diff.find(line => line.startsWith('@@'))?.match(/\+(\d+)/)?.[1] || 1)
      setJump(previous => ({ ref: { path: saved.path, start, end: start, name: '' }, count: (previous?.count || 0) + 1 }))
      setSourceState({ loading: false, error: '' })
      setChanges(previous => ({ ...previous, [proposal.id]: 'applied' }))
      setProposal(null)
      setMobilePanel('source')
      setMapExpanded(false)
      setNotice(`Change applied to ${basename(saved.path)}.`)
    } catch (error) { setProposalError(errorMessage(error)) }
    finally { setApplying(false); applyingPath.current = null }
  }

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const generatedAt = info?.generatedAt ? new Date(info.generatedAt) : null
  const date = generatedAt && !Number.isNaN(generatedAt.valueOf()) ? generatedAt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''
  const hasSource = tabs.length > 0
  const layout = hasSource && !mapExpanded ? 'editor' : 'pair'
  const paneStyles = Object.fromEntries(Object.entries(paneSizes[layout]).map(([pane, size]) => [`--pane-${pane}`, `${size}fr`])) as CSSProperties
  const resizePanes = (sizes: PaneSizes) => setPaneSizes(previous => ({ ...previous, [layout]: sizes }))
  const closeQuickStart = () => {
    setQuickStart(false)
    rememberOnboarding('guide')
  }
  const exploreFromQuickStart = () => {
    setMobilePanel('map')
    closeQuickStart()
    requestAnimationFrame(() => document.querySelector<HTMLElement>('#workspace-map .react-flow__node')?.focus({ preventScroll: true }))
  }

  return <div className="application">
    <header className="app-header">
      <div className="identity"><span className="brand-mark"><Blocks size={20} strokeWidth={2.1} /></span><span>SeeTheVibe</span></div>
      <ChevronRight size={14} className="header-divider" />
      <div className="workspace-name" title={info?.analysis}><FolderCode size={16} />{info?.name || 'Workspace'}</div>
      <div className="header-actions">
        <button className="icon-button" aria-label="Reload CodeBoarding map" title="Reload CodeBoarding map" onClick={() => void reload()} disabled={reloading || pending || applying}><RefreshCw size={16} className={reloading ? 'spinning' : ''} /></button>
        <button className="icon-button" aria-label="Workspace help" title="Workspace help" onClick={() => setHelp(true)}><CircleHelp size={17} /></button>
      </div>
    </header>
    <nav className="mobile-nav" aria-label="Workspace panes">
      {([['map', 'Architecture'], ['source', 'Source'], ['chat', 'Assistant']] as const)
        .filter(([tab]) => tab !== 'source' || hasSource)
        .map(([tab, label]) => <button key={tab} aria-pressed={mobilePanel === tab} onClick={() => setMobilePanel(tab)}>{label}</button>)}
    </nav>
    <main className="workbench" data-mobile={mobilePanel} data-layout={layout} data-resizing={resizing || undefined} style={paneStyles}>
      <GraphPanel graph={graph} location={location} selected={selected?.item || null} attached={annotations.map(entry => entry.item.id)}
        onLocation={navigate} onSelect={select} onClearSelection={() => setSelected(null)} onAttach={item => attach(item, selected?.location)}
        onToggleAttachment={toggleAttachment} onOpen={ref => void openFile(ref)} expanded={mapExpanded} onExpand={setMapExpanded}
        canExpand={hasSource} resizing={resizing} {...graphState} />
      {layout === 'editor' && <PaneDivider left="map" right="source" label="Resize Architecture and Source"
        onResize={resizePanes} onResizing={setResizing} />}
      {hasSource && <Suspense fallback={<section id="workspace-source" className="panel source-panel" aria-label="Source editor"><div className="empty-source" role="status">Loading editor…</div></section>}>
        <SourcePanel active={active} docs={docs} tabs={tabs} jump={jump} saving={saving} {...sourceState}
          onOpen={ref => void openFile(ref)} onClose={closeFile} onSave={() => void save()} onChange={updateDraft} onAttach={attachFile} onReload={reloadFile} />
      </Suspense>}
      <PaneDivider key={layout} left={layout === 'editor' ? 'source' : 'map'} right="chat"
        label={layout === 'editor' ? 'Resize Source and Assistant' : 'Resize Architecture and Assistant'}
        onResize={resizePanes} onResizing={setResizing} />
      <ChatPanel info={info} annotations={annotations} turns={turns} pending={pending} changes={changes}
        showAttachmentTip={attachmentTip} onDismissAttachmentTip={dismissAttachmentTip}
        onRemove={removeAttachment}
        onNote={(id, note) => setAnnotations(previous => previous.map(entry => entry.item.id === id ? { ...entry, note } : entry))}
        onReveal={reveal} onOpen={ref => void openFile(ref)} onNavigate={navigate}
        onSend={message => { void runTurn({ id: crypto.randomUUID(), message, attachments: annotations }) }} onRetry={turn => void runTurn(turn, true)}
        onPreview={value => { setProposal(value); setProposalError('') }} onReset={() => setTurns([])} />
    </main>
    <footer className="app-footer"><div><GitFork size={13} /> CodeBoarding {info && <><span className="status-separator">·</span>{info.fileCount} indexed files</>}</div><div>{date && <span className="analysis-date">Analyzed {date}<span className="status-separator">·</span></span>}<span><span className="online-dot" /> Local workspace</span></div></footer>
    {notice && <div className="toast" role="status"><span>{notice}</span><button className="icon-button" onClick={() => setNotice('')} aria-label="Dismiss notification"><X size={15} /></button></div>}
    {proposal && <Modal title="Review proposed change" onClose={() => { if (!applying) setProposal(null) }}>
      <div className="diff-path"><FileDiff size={17} />{proposal.path}</div>
      <div className="diff" aria-label="Proposed diff">{proposal.diff.map((line, index) => {
        const type = index < 2 ? 'header' : line.startsWith('@@') ? 'hunk' : line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : ''
        return <div className={type} key={index}>{line || ' '}</div>
      })}</div>
      {proposalError && <p className="proposal-error" role="alert"><AlertCircle size={15} />{proposalError}</p>}
      <div className="modal-actions"><button className="button subtle" disabled={applying} onClick={() => { setChanges(previous => ({ ...previous, [proposal.id]: 'dismissed' })); setProposal(null) }}>Dismiss change</button><button className="button primary" disabled={applying} onClick={() => void apply()}><Check size={16} />{applying ? 'Applying…' : 'Apply change'}</button></div>
    </Modal>}
    {info && quickStart && !help && <QuickStart onClose={closeQuickStart} onExplore={exploreFromQuickStart} />}
    {help && <Modal title="Using SeeTheVibe" onClose={() => setHelp(false)}><div className="help-content">
      <p>Select a component to open its file dependency graph. Use Components to explore its subcomponents. Open a file to edit it, or use <strong>View symbols</strong> to jump to declarations and call sites.</p>
      <p>Drag a divider between panes to change their widths. You can also focus a divider and use the left and right arrow keys.</p>
      <p>Drag to explore when the map extends beyond the canvas. Use <strong>Fit diagram</strong> to bring the whole map back into view.</p>
      <p><kbd>Shift</kbd> + click any node or relationship to attach it to chat. Repeat the gesture to remove it. You can also select an item and use <strong>Attach to chat</strong>. Click a context chip to write a note.</p>
      <p>Select a relationship and open <strong>Source evidence</strong> to see its source references.</p>
      <p>Save source edits with <kbd>Ctrl</kbd> + <kbd>S</kbd> or <kbd>⌘</kbd> + <kbd>S</kbd>. The assistant receives saved excerpts. Review proposed changes in the diff before applying them.</p>
      {info?.mode === 'demo' && <p>The local demo summarizes indexed context and previews a Python comment. Restart with <code>OPENAI_API_KEY</code> for model responses.</p>}
      <button className="button subtle" onClick={() => { setHelp(false); setQuickStart(true) }}>Show quick start <ChevronRight size={14} /></button>
    </div></Modal>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
