import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { AlertCircle, Blocks, Check, ChevronRight, CircleHelp, FileDiff, FolderCode, GitFork, RefreshCw, X } from 'lucide-react'
import { api, graphUrl } from './api'
import { ChatPanel } from './ChatPanel'
import { ExamplePicker } from './ClassifierExamples'
import { ContextDialog } from './ContextPanel'
import { attachmentIds, CONTEXT_FILES, useAgentContext } from './agentContext'
import { Modal } from './Modal'
import { GraphPanel } from './GraphPanel'
import { CodeBoardingPanel } from './CodeBoardingPanel'
import { PaneDivider } from './PaneDivider'
import { QuickStart, hasSeenOnboarding, rememberOnboarding } from './QuickStart'
import { startStudy, track } from './log'
import { StudyBar, Survey, ReviewEnded, type StudyDialog } from './StudyPanel'
import { TimedReview } from './ReviewTimer'
import { ReadingControls, readingHint } from './StudyReader'
import { ReviewTools, type ReviewView } from './ReviewTools'
import { editLines } from './ReviewBriefing'
import { BaselineGuide } from './BaselineGuide'
import { indexRun, overlayAt } from './runOverlay'
import { RunPanel } from './RunPanel'
import { StepGuide } from './StepGuide'
import { lineNotes } from './runValues'
import type { PaneSizes } from './PaneDivider'
import type { Jump, RunMark } from './SourcePanel'
import { basename, itemTitle } from './types'
import type { Annotation, Document, Graph, GraphLocation, Item, Program, Proposal, Reference, Reply, Run, Source, Turn, WorkspaceInfo } from './types'
import '@fontsource-variable/inter/index.css'
import './styles.css'
import './context.css'

const OVERVIEW: GraphLocation = { scope: 'root', level: 'components' }
const SourcePanel = lazy(() => import('./SourcePanel'))
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'The operation failed.'
const singlePane = window.matchMedia('(max-width: 900px)')

function watchLayout(update: () => void) {
  singlePane.addEventListener('change', update)
  return () => singlePane.removeEventListener('change', update)
}

function App({ workspace }: { workspace: WorkspaceInfo }) {
  const [info, setInfo] = useState(workspace)
  const baseline = info.trial?.condition === 'baseline'
  const baselineReview = baseline && !!info.trial?.comprehension
  const codeboarding = info.trial?.codeboarding
  const legacyBaseline = baseline && !baselineReview
  const reading = info.trial?.reading
  const mapAndSource = !!reading || baselineReview
  const scripted = mapAndSource || (info.trial?.comprehension && info.mode === 'demo')
  const [graph, setGraph] = useState<Graph | null>(null)
  const [location, setLocation] = useState<GraphLocation>(mapAndSource && !codeboarding ? { scope: 'root', level: 'files' } : OVERVIEW)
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
  const context = useAgentContext(annotations)
  const graphLocation = context.enabled ? CONTEXT_FILES : location
  const [turns, setTurns] = useState<Turn[]>([])
  const [pending, setPending] = useState(false)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [proposalError, setProposalError] = useState('')
  const [applying, setApplying] = useState(false)
  const [changes, setChanges] = useState<Record<string, 'applied' | 'dismissed'>>({})
  const [help, setHelp] = useState(false)
  const [quickStart, setQuickStart] = useState(() => !workspace.trial && !workspace.review && !hasSeenOnboarding('guide'))
  const [attachmentTip, setAttachmentTip] = useState(() => !!workspace.trial || !!workspace.review || !hasSeenOnboarding('shortcut'))
  const [reviewView, setReviewView] = useState<ReviewView>(workspace.review ? 'intro' : null)
  const [studyDialog, setStudyDialog] = useState<StudyDialog>(workspace.trial && !workspace.review && !reading ? 'task' : null)
  const [notice, setNotice] = useState('')
  const [mobilePanel, setMobilePanel] = useState('map')
  const inlineGuide = useSyncExternalStore(watchLayout, () => singlePane.matches)
  const [mapExpanded, setMapExpanded] = useState(false)
  const [resizing, setResizing] = useState(false)
  const [run, setRun] = useState<Run | null>(null)
  const [program, setProgram] = useState<Program>('train')
  const example = !!info?.examples?.length
  const programQuery = example ? `?program=${program}` : ''
  const traceRequest = useRef(0)
  const [runMode, setRunMode] = useState(false)
  const [runState, setRunState] = useState({ recording: false, error: '' })
  const [requestedStep, setStep] = useState(0)
  const [follow, setFollow] = useState(true)
  const [paneSizes, setPaneSizes] = useState<Record<'pair' | 'editor', PaneSizes>>({
    pair: { map: 69, chat: 31 }, editor: { map: 35, source: 40, chat: 25 },
  })
  const docsRef = useRef(docs)
  const fileRequest = useRef(0)
  const savingPath = useRef<string | null>(null)
  const applyingPath = useRef<string | null>(null)
  const sending = useRef(false)
  docsRef.current = docs

  const openFile = async (ref: Reference, force = false, background = false) => {
    if (!background) {
      if (context.enabled) context.close()
      setMapExpanded(false)
      setMobilePanel('source')
      track('open', { path: ref.path, line: ref.start })
    }
    const request = ++fileRequest.current
    const doc = docsRef.current[ref.path]
    setActive(ref.path)
    setTabs(previous => previous.includes(ref.path) ? previous : [...previous, ref.path])
    setSourceState({ loading: !doc || force, error: '' })
    if (ref.start > 0) setJump(previous => ({ ref, count: (previous?.count || 0) + 1 }))
    else setJump(null)
    if (!force && (doc || savingPath.current === ref.path || applyingPath.current === ref.path)) return
    try {
      // During exploration only the saved pre-review files exist in this view.
      if (reading && !Object.hasOwn(reading.files, ref.path)) throw new Error('탐색할 수 없는 파일입니다.')
      const source = reading
        ? { path: ref.path, content: reading.files[ref.path], version: '', stale: false }
        : await api<Source>(`source?${new URLSearchParams({ path: ref.path })}`)
      if (request !== fileRequest.current) return
      setDocs(previous => ({ ...previous, [ref.path]: { ...source, original: source.content } }))
      setSourceState({ loading: false, error: '' })
    } catch (error) {
      if (request === fileRequest.current) setSourceState({ loading: false, error: errorMessage(error) })
    }
  }

  const openReadme = (background = false) => void openFile({ path: 'README.md', start: 0, end: 0, name: '' }, false, background)
  const openChange = (ref: Reference) => {
    setReviewView(null)
    void openFile(ref)
  }
  useEffect(() => {
    if (reading) openReadme(true)
    else if (baselineReview && !codeboarding) void openFile({ path: 'data.py', start: 0, end: 0, name: '' }, false, true)
  }, [reading, baselineReview, codeboarding])

  useEffect(() => {
    let current = true
    setGraphState({ loading: true, error: '' })
    api<Graph>(graphUrl(graphLocation)).then(value => {
      if (!current) return
      setGraph(value)
      setGraphState({ loading: false, error: '' })
    }).catch(error => { if (current) setGraphState({ loading: false, error: errorMessage(error) }) })
    return () => { current = false }
  }, [graphLocation, revision])

  useEffect(() => {
    if (!info?.replay) return
    const request = ++traceRequest.current
    api<Run>('trace' + programQuery).then(value => {
      if (request === traceRequest.current) { setRun(value); setRunState({ recording: false, error: '' }) }
    }).catch(error => {
      if (request === traceRequest.current) setRunState({ recording: false, error: errorMessage(error) })
    })
  }, [revision, info?.replay, programQuery])

  // A saved edit can make the recorded run older than its sources.
  const refreshRun = () => {
    if (!info?.replay || runState.recording) return
    const request = traceRequest.current
    api<Run>('trace' + programQuery).then(value => {
      if (request === traceRequest.current) setRun(value)
    }).catch(() => undefined)
  }

  useEffect(() => {
    // Files may have been edited in another program while this tab was in the background.
    window.addEventListener('focus', refreshRun)
    return () => window.removeEventListener('focus', refreshRun)
  }, [info?.replay, programQuery, runState.recording])

  const chooseProgram = (next: Program) => {
    if (program === next || runState.recording) return
    ++traceRequest.current
    setProgram(next)
    setRun(null)
    setStep(0)
    setFollow(true)
    setRunState({ recording: false, error: '' })
    if (location.level === 'symbols' || location.scope !== 'root') setLocation(OVERVIEW)
    setSelected(null)
  }

  const step = Math.max(0, Math.min(requestedStep, (run?.events?.length || 1) - 1))
  const call = runMode && run?.available ? run.events[step] : undefined
  const caller = call && call.parent !== null ? run!.events[call.parent] : undefined
  const editMarks = useMemo<RunMark[]>(() => info.review?.changes?.flatMap(ref =>
    Array.from({ length: ref.end - ref.start + 1 }, (_, i) => ({
      path: ref.path, line: ref.start + i, kind: 'edit' as const,
    }))) ?? [], [info.review])
  const runMarks = useMemo<RunMark[]>(() => call ? [
    ...(caller && call.site ? [{ path: caller.file, line: call.site, kind: 'site' as const }] : []),
    { path: call.file, line: call.line, kind: 'current' as const },
    // Recorded lines no longer match the file once it has been edited.
    ...(run!.stale ? [] : lineNotes(call, run!.sources[call.file] || {}, run!.images).map(note => ({ path: call.file, kind: 'value' as const, ...note }))),
  ] : [], [call, caller, run])
  // A refreshed snapshot of the same run brings new event objects; only a different call counts as a step.
  const callKey = call ? `${run!.stamp}:${call.id}` : ''
  const guide = call && run && <StepGuide key={run.stamp} run={run} event={call} />
  const followed = useRef('')
  useEffect(() => {
    if (!follow || !call?.indexed) { followed.current = ''; return }
    if (followed.current === callKey) return
    followed.current = callKey
    void openFile({ path: call.file, start: call.line, end: call.line, name: call.name }, false, true)
  }, [follow, callKey])
  const tracked = useRef('')
  useEffect(() => {
    if (!call || tracked.current === callKey) return
    tracked.current = callKey
    track('step', { call: call.id + 1, name: call.name, file: call.file })
  }, [callKey])
  const runIndex = useMemo(() => runMode && run?.available && graph ? indexRun(graph, run) : null, [runMode, run, graph])
  const overlay = useMemo(() => runIndex && run ? overlayAt(runIndex, run, step) : null, [runIndex, run, step])

  const recordRun = async () => {
    if (info.review && dirty) {
      setNotice('수정한 코드를 먼저 저장하세요.')
      return
    }
    ++traceRequest.current
    setRunState({ recording: true, error: '' })
    const started = performance.now()
    try {
      const recorded = await api<Run>('trace/run' + programQuery, {})
      track('record', { calls: recorded.events.length, status: recorded.status, ms: Math.round(performance.now() - started) })
      setRun(recorded)
      setStep(0)
      setAnnotations(previous => previous.filter(({ item }) => item.kind !== 'step' || (example && item.program !== program)))
      setRunState({ recording: false, error: '' })
      if (info.review) setReviewView('report')
      else setNotice(`실행 과정 ${recorded.events.length}단계를 기록했어요.`)
    } catch (error) { track('record-error', { error: errorMessage(error) }); setRunState({ recording: false, error: errorMessage(error) }) }
  }

  const nextCall = (id: string) => {
    if (!runIndex) return
    const later = runIndex.at.findIndex((node, position) => node === id && position > step)
    const target = later >= 0 ? later : runIndex.at.indexOf(id)
    if (target < 0) setNotice('This ran, but its steps were not recorded in detail.')
    else setStep(target)
  }

  const dirty = Object.values(docs).some(doc => doc.content !== doc.original)
  const showReviewStep = (target?: number) => {
    if (context.enabled) context.close()
    if (!runMode) track('run-mode', { shown: true })
    setRunMode(true)
    setMapExpanded(false)
    setSelected(null)
    setFollow(true)
    if (target === undefined) {
      setMobilePanel('map')
      void recordRun()
    } else {
      setReviewView(null)
      setStep(target)
      setMobilePanel('source')
      const event = run?.events[target]
      if (event && call?.id === target) void openFile({ path: event.file, start: event.line, end: event.line, name: event.name })
    }
  }
  useEffect(() => {
    if (!dirty) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty])

  const openContext = () => {
    setNotice('')
    if (runMode) { track('run-mode', { shown: false }); setRunMode(false) }
    setSelected(null)
    context.open()
  }

  const navigate = (next: GraphLocation) => {
    if (context.enabled) context.close()
    if (location.scope === next.scope && location.level === next.level && location.file === next.file) return
    track('navigate', { scope: next.scope, level: next.level, file: next.file })
    setLocation(next)
    setSelected(null)
  }

  const reveal = (annotation: Annotation) => {
    context.close()
    if (annotation.item.kind === 'step') {
      if (annotation.item.program) chooseProgram(annotation.item.program)
      setRunMode(true)
      setStep(Number(annotation.item.id.split(':').at(-1)))
      setMobilePanel('map')
      return
    }
    setLocation(annotation.location)
    setSelected({ item: annotation.item, location: annotation.location })
    if (annotation.item.kind === 'file' && annotation.item.id.startsWith('source:') && annotation.item.refs[0]) {
      void openFile(annotation.item.refs[0])
    } else setMobilePanel('map')
  }

  const select = (item: Item) => {
    track('select', { kind: item.kind, id: item.id, level: graphLocation.level })
    setSelected({ item, location: graphLocation })
    if (context.enabled) return
    if (item.kind === 'component' && item.scope) track('navigate', { scope: item.scope, level: 'files' })
    if (item.kind === 'component' && item.scope) {
      setLocation({ scope: item.scope, level: 'files' })
    } else if (!legacyBaseline && (item.kind === 'file' || item.kind === 'symbol') && item.file) {
      const ref = item.kind === 'symbol' ? item.refs[0] : { path: item.file, start: 1, end: 1, name: item.title }
      if (ref) void openFile(ref)
    }
  }

  const attach = (item: Item, origin = graphLocation) => {
    if (context.sent) openContext()
    if (annotations.some(annotation => annotation.item.id === item.id)) return false
    if (annotations.length >= 8) { setNotice('한 번에 최대 8개 항목을 첨부할 수 있어요.'); return false }
    setAnnotations(previous => [...previous, { item, location: origin, note: '' }])
    track('attach', { kind: item.kind, id: item.id })
    if (!context.enabled) setNotice(`${itemTitle(item)} 첨부 완료`)
    return true
  }

  const removeAttachment = (id: string) => {
    if (context.sent) openContext()
    track('detach', { id })
    setAnnotations(previous => previous.filter(annotation => annotation.item.id !== id))
  }

  const dismissAttachmentTip = () => {
    setAttachmentTip(false)
    if (!info.trial) rememberOnboarding('shortcut')
  }

  const toggleAttachment = (item: Item, origin: GraphLocation) => {
    if (annotations.some(annotation => annotation.item.id === item.id)) {
      removeAttachment(item.id)
      if (!context.enabled) setNotice(`${itemTitle(item)} 첨부 해제`)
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
      track('save', { path: saved.path })
      refreshRun()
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
    if (runMode && follow) { track('follow', { on: false }); setFollow(false) }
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
      context.close()
      setRevision(previous => previous + 1)
      setNotice('CodeBoarding map reloaded.')
    } catch (error) { setNotice(errorMessage(error)) }
    finally { setReloading(false) }
  }

  const runTurn = async (turn: Turn, retry = false) => {
    if (sending.current) return
    if (context.sent) context.close()
    sending.current = true
    const preceding = retry ? turns.slice(0, turns.findIndex(previous => previous.id === turn.id)) : turns
    const history = preceding.filter(previous => previous.reply).flatMap(previous => {
      const titles = previous.attachments.map(annotation => itemTitle(annotation.item))
      const context = titles.length ? `\nPreviously attached: ${titles.join(', ')}` : ''
      return [{ role: 'user', content: previous.message + context }, { role: 'assistant', content: previous.reply!.message }]
    })
    setTurns(previous => retry ? previous.map(entry => entry.id === turn.id ? { ...entry, error: undefined } : entry) : [...previous, turn])
    setPending(true)
    const started = performance.now()
    track('send', { turn: turn.id, retry, length: turn.message.length, kinds: turn.attachments.map(annotation => annotation.item.kind),
      notes: turn.attachments.filter(annotation => annotation.note).length, text: info?.studyMessages ? turn.message : undefined })
    try {
      const reply = await api<Reply>('chat', { message: turn.message, history,
        attachments: attachmentIds(turn.attachments), contextVersion: turn.contextVersion })
      if (turn.contextVersion) {
        context.showSent(reply.annotations)
        setSelected(null)
      }
      track('reply', { turn: turn.id, ms: Math.round(performance.now() - started), proposals: reply.proposals.length, rejected: reply.rejected })
      setTurns(previous => previous.map(entry => entry.id === turn.id ? { ...entry, reply } : entry))
    } catch (error) {
      if (turn.contextVersion) context.close()
      track('reply-error', { turn: turn.id, ms: Math.round(performance.now() - started), error: errorMessage(error) })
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
      track('apply', { path: saved.path, lines: proposal.diff.filter(line => /^[+-](?![+-])/.test(line)).length })
      setProposal(null)
      setMobilePanel('source')
      setMapExpanded(false)
      context.close()
      setNotice(`Change applied to ${basename(saved.path)}.`)
      refreshRun()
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
  const layout = hasSource && !mapExpanded && !context.enabled ? 'editor' : 'pair'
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

  return <div className={`application${legacyBaseline ? ' static-study' : ''}${info.trial ? ' trial-app' : ''}${mapAndSource ? ' study-explore' : ''}`}>
    <header className="app-header">
      <div className="identity">{codeboarding ? <span>CodeBoarding</span> : <><span className="brand-mark"><Blocks size={20} strokeWidth={2.1} /></span><span>{baseline ? '코드 지도' : 'SeeTheVibe'}</span></>}</div>
      <ChevronRight size={14} className="header-divider" />
      {info.review && <ReviewTools info={info} brief={info.review} view={reviewView} onView={setReviewView} run={run}
        busy={runState.recording || saving || applying || pending} dirty={dirty} {...runState}
        onRecord={() => showReviewStep()} onJump={showReviewStep} onOpenChange={openChange} />}
      {reading ? <>
        <strong className="trial-code">{info.trial?.code}</strong>
        <span className="trial-name">{info.name}</span>
        <button className="button subtle" onClick={() => openReadme()}>README 열기</button>
        <ReadingControls remainingMs={reading.remainingMs} canFinish={info.trial?.canFinishExploration} />
      </> : info.trial ? <StudyBar info={info} trial={info.trial} dialog={studyDialog} setDialog={setStudyDialog}
        dirty={dirty} busy={runState.recording || saving || applying || pending} /> :
        info.review ? null : example ? <ExamplePicker info={info} disabled={runState.recording || saving || applying || pending}
        onStart={() => {
          if (!info.initial) return
          setRunMode(false)
          navigate({ scope: 'root', level: 'symbols', file: info.initial.path })
          void openFile(info.initial)
        }} /> :
        <div className="workspace-name" title={info?.analysis}><FolderCode size={16} />{info?.name || 'Workspace'}</div>}
      {!baseline && !scripted && <div className="header-actions">
        <button className="icon-button" aria-label="Reload CodeBoarding map" title="Reload CodeBoarding map" onClick={() => void reload()} disabled={reloading || pending || applying}><RefreshCw size={16} className={reloading ? 'spinning' : ''} /></button>
        <button className="icon-button" aria-label="Workspace help" title="Workspace help" onClick={() => { track('help'); setHelp(true) }}><CircleHelp size={17} /></button>
      </div>}
    </header>
    {reading && <div className="explore-instructions">
      <b>지도에서 파일 이름을 누르면 코드가 열립니다.</b>
      <span>데이터가 모델로 전달되는 과정을 살펴보세요. {readingHint(info.trial?.canFinishExploration)}</span>
    </div>}
    {info.trial?.comprehension && info.review && <div className="explore-instructions review-focus">
      <b>검토 목표</b><span>{info.review.goal}</span>
      {info.review.changes?.map(edit => <button key={edit.name} onClick={() => openChange(edit)}>
        <FileDiff size={14} aria-hidden />{edit.kind === 'added' ? '추가' : '수정'} · {edit.path} {editLines(edit)}
      </button>)}
    </div>}
    {!legacyBaseline && <nav className="mobile-nav" aria-label="Workspace panes">
      {([['map', 'Architecture'], ['source', 'Source'], ['chat', 'Assistant']] as const)
        .filter(([tab]) => (tab !== 'source' || hasSource) && (tab !== 'chat' || !mapAndSource))
        .map(([tab, label]) => <button key={tab} aria-pressed={mobilePanel === tab} onClick={() => { if (tab === 'source') context.close(); setMobilePanel(tab) }}>
          {mapAndSource ? (tab === 'map' ? (codeboarding ? '구조도와 목록' : '파일 지도') : '코드 보기') : label}
        </button>)}
    </nav>}
    <main className="workbench" data-mobile={mobilePanel} data-layout={layout} data-resizing={resizing || undefined} style={paneStyles}>
      {codeboarding && info.trial
        ? <CodeBoardingPanel task={info.trial.task} graph={graph} error={graphState.error} onOpen={ref => void openFile(ref)} />
        : <GraphPanel staticOnly={legacyBaseline} scripted={scripted} context={context} onContext={openContext} graph={graph} location={graphLocation}
        selected={selected && (selected.location === CONTEXT_FILES) === context.enabled ? selected.item : null} attached={annotations.map(entry => entry.item.id)}
        onLocation={navigate} onSelect={select} onClearSelection={() => setSelected(null)} onAttach={item => attach(item, selected?.location)}
        onToggleAttachment={toggleAttachment} onOpen={ref => void openFile(ref)} expanded={mapExpanded} onExpand={setMapExpanded}
        canExpand={hasSource && !context.enabled} resizing={resizing} {...graphState}
        overlay={overlay} canReplay={!!info?.replay} runMode={runMode} runAvailable={!!run?.available} onNextCall={nextCall}
        onRunMode={shown => { if (shown) context.close(); track('run-mode', { shown }); setRunMode(shown); setFollow(true); if (!shown && selected?.item.kind === 'edge' && selected.item.runtime) setSelected(null) }}>
        {runMode && <RunPanel key={program} program={example && !info.review ? program : undefined} onProgram={chooseProgram}
          run={run} step={step} guide={inlineGuide && guide} outside={!!overlay?.outside} attached={annotations.map(entry => entry.item.id)} {...runState}
          follow={follow} onFollow={() => { track('follow', { on: true }); setFollow(true) }}
          onStep={setStep} onRecord={() => void recordRun()} onAttach={scripted ? undefined : item => attach(example ? { ...item, program } : item)}
          onShowEverywhere={() => navigate({ scope: 'root', level: 'files' })} />}
      </GraphPanel>}
      {legacyBaseline && info.trial && info.review && <BaselineGuide trial={info.trial} brief={info.review} location={graphLocation}
        selectedFile={selected?.item.kind === 'file' ? selected.item.file : graphLocation.file}
        onNavigate={navigate} onFinish={() => setStudyDialog('finish')} />}
      {layout === 'editor' && <PaneDivider left="map" right="source" label="Resize Architecture and Source"
        onResize={resizePanes} onResizing={setResizing} />}
      {hasSource && <Suspense fallback={<section id="workspace-source" className="panel source-panel" aria-label="Source editor"><div className="empty-source" role="status">Loading editor…</div></section>}>
        <SourcePanel active={active} docs={docs} tabs={tabs} jump={jump} saving={saving} marks={[...editMarks, ...runMarks]} readOnly={info.trial?.comprehension} {...sourceState}
          onOpen={ref => void openFile(ref)} onClose={closeFile} onSave={() => void save()} onChange={updateDraft} onAttach={scripted ? undefined : attachFile} onReload={mapAndSource ? undefined : reloadFile} />
      </Suspense>}
      {!baseline && !reading && <><PaneDivider key={layout} left={layout === 'editor' ? 'source' : 'map'} right="chat"
        label={layout === 'editor' ? 'Resize Source and Assistant' : 'Resize Architecture and Assistant'}
        onResize={resizePanes} onResizing={setResizing} />
      {!inlineGuide && guide}
      <ChatPanel context={context} dirty={dirty} onContext={openContext} info={info} annotations={annotations} turns={turns} pending={pending} changes={changes}
        hasRecording={run?.available}
        showAttachmentTip={attachmentTip} onDismissAttachmentTip={dismissAttachmentTip}
        onRemove={removeAttachment}
        onNote={(id, note) => setAnnotations(previous => previous.map(entry => entry.item.id === id ? { ...entry, note } : entry))}
        onReveal={reveal}
        onSend={message => { void runTurn({ id: crypto.randomUUID(), message, attachments: annotations, contextVersion: context.preview?.version }) }} onRetry={turn => void runTurn(turn, true)}
        onPreview={value => { track('preview', { path: value.path }); setProposal(value); setProposalError('') }} onReset={() => setTurns([])} /></>}
    </main>
    <footer className="app-footer"><div><GitFork size={13} /> CodeBoarding {info && <><span className="status-separator">·</span>{info.fileCount} indexed files</>}</div><div>{date && <span className="analysis-date">Analyzed {date}<span className="status-separator">·</span></span>}<span><span className="online-dot" /> Local workspace</span></div></footer>
    {notice && <div className="toast" role="status"><span>{notice}</span><button className="icon-button" onClick={() => setNotice('')} aria-label="Dismiss notification"><X size={15} /></button></div>}
    {context.inspection && <ContextDialog inspection={context.inspection} pending={pending}
      onClose={() => context.inspect(null)} onOpen={ref => void openFile(ref)}
      onAttach={item => attach(item, { scope: 'root', level: 'symbols', file: item.kind === 'symbol' ? item.file : undefined })} />}
    {proposal && <Modal title="Review proposed change" onClose={() => { if (!applying) setProposal(null) }}>
      <div className="diff-path"><FileDiff size={17} />{proposal.path}</div>
      <div className="diff" aria-label="Proposed diff">{proposal.diff.map((line, index) => {
        const type = index < 2 ? 'header' : line.startsWith('@@') ? 'hunk' : line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : ''
        return <div className={type} key={index}>{line || ' '}</div>
      })}</div>
      {proposalError && <p className="proposal-error" role="alert"><AlertCircle size={15} />{proposalError}</p>}
      <div className="modal-actions"><button className="button subtle" disabled={applying} onClick={() => { track('dismiss', { path: proposal.path }); setChanges(previous => ({ ...previous, [proposal.id]: 'dismissed' })); setProposal(null) }}>Dismiss change</button><button className="button primary" disabled={applying} onClick={() => void apply()}><Check size={16} />{applying ? 'Applying…' : 'Apply change'}</button></div>
    </Modal>}
    {info && quickStart && !help && <QuickStart onClose={closeQuickStart} onExplore={exploreFromQuickStart} />}
    {help && <Modal title="Using SeeTheVibe" onClose={() => setHelp(false)}><div className="help-content">
      <p>지도에서 컴포넌트를 누르면 관련 파일이 열려요. 파일을 선택하고 <strong>View symbols</strong>를 누르면 함수와 클래스의 관계를 볼 수 있어요.</p>
      <p>화면을 나누는 선을 드래그하거나 왼쪽·오른쪽 화살표로 창 크기를 조절하세요. <strong>Fit diagram</strong>은 지도를 한 화면에 맞춰요.</p>
      <p><kbd>Shift</kbd> + 클릭으로 노드나 연결선을 첨부하고, 한 번 더 누르면 해제해요. 연결선은 <strong>Source evidence</strong>에서 호출 위치를 확인할 수 있어요.</p>
      <p><strong>Agent Context</strong>에서 초록색은 첨부한 코드, 주황색은 아직 첨부하지 않은 추천 코드예요. 파일을 누르면 실제로 보낼 줄과 메모를 확인할 수 있어요. 답변 아래의 근거를 누르면 질문을 보낸 시점의 코드가 열려요.</p>
      {info?.replay && <p><strong>Replay</strong>에서는 주황색이 현재 실행 중인 부분이에요. <kbd>,</kbd>와 <kbd>.</kbd>으로 한 단계씩 이동하고 <kbd>K</kbd>로 재생하거나 멈춰요. Function guide의 핀을 누르면 설명을 고정할 수 있어요.</p>}
      <p><kbd>Ctrl</kbd> + <kbd>S</kbd> 또는 <kbd>⌘</kbd> + <kbd>S</kbd>로 저장한 코드만 첨부돼요. 제안된 변경은 <strong>Review diff</strong>에서 먼저 확인하세요.</p>
      {info?.mode === 'demo' && <p>로컬 데모는 첨부 요약과 예제 답변을 제공해요. 실제 AI에 질문하려면 <code>OPENAI_API_KEY</code>를 설정하고 서버를 다시 시작하세요.</p>}
      <button className="button subtle" onClick={() => { setHelp(false); setQuickStart(true) }}>Show quick start <ChevronRight size={14} /></button>
    </div></Modal>}
  </div>
}

const root = createRoot(document.getElementById('root')!)
api<WorkspaceInfo>('workspace').then(workspace => {
  if (workspace.trial) {
    document.documentElement.lang = 'ko'
    document.title = workspace.trial.code + ' · ' + workspace.name + ' · 코드 탐색 연구'
  }
  const trial = workspace.trial
  if (trial?.phase === 'explore' && trial.reading && trial.comprehension && trial.condition === 'ours') {
    root.render(<App workspace={workspace} />)
    return
  }
  if (workspace.trial && workspace.trial.phase !== 'task') {
    root.render(<Survey trial={workspace.trial} name={workspace.name} />)
    return
  }
  if (workspace.studyLog) startStudy(workspace.replay, workspace.trial)
  const app = <App workspace={workspace} />
  root.render(workspace.trial?.comprehension ? <TimedReview trial={workspace.trial} ended={<ReviewEnded trial={workspace.trial} />}>{app}</TimedReview> : app)
}).catch(error => root.render(<p role="alert">{errorMessage(error)}</p>))
