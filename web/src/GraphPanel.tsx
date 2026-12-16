import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Background, BaseEdge, ControlButton, Controls, getViewportForBounds, Handle, MarkerType, Position, ReactFlow } from '@xyflow/react'
import type { CoordinateExtent, Edge, EdgeProps, Node, NodeProps, OnMove, ReactFlowInstance } from '@xyflow/react'
import {
  Activity, ArrowDown, ArrowDownRight, ArrowLeft, ArrowRight, Braces, Check, ChevronDown, ChevronRight, FileCode2, Focus, FolderTree, GitFork,
  Layers3, Link2, List, Maximize2, Minimize2, Network, Paperclip, Play, Scan, ScanEye, Search, CircleCheck, CirclePlus, Minus, StepForward, X,
} from 'lucide-react'
import type { AgentContext, FileContext } from './agentContext'
import type { Graph, GraphLocation, Item, NodeItem, Reference } from './types'
import { basename, itemTitle } from './types'
import { dependencyFocus, layoutDiagram, NODE_HEIGHT, NODE_WIDTH } from './graphLayout'
import type { Direction, Route } from './graphLayout'
import type { NodeRun, Overlay } from './runOverlay'
import '@xyflow/react/dist/style.css'

const MAX_ZOOM = 2.8
const FIT_PADDING = { top: '40px', bottom: '40px', left: '22px', right: '22px' } as const
const OVERVIEW_FIT_PADDING = { top: '24px', bottom: '24px', left: '16px', right: '16px' } as const
const PAN_MARGIN = { x: 18, y: 24 }
const OVERVIEW_PAN_MARGIN = { x: 12, y: 18 }
const TOUCH_PAN_ONLY: number[] = []
const COLORS = ['violet', 'blue', 'pink', 'amber', 'mint', 'indigo']
const ATTACHED_LABEL = 'Attached to chat'
const RUN_COLOR = '#c2410c'
const RUN_LABELS = { current: 'Running now', stack: 'Waiting', done: 'Has run', idle: 'Has not run yet' }
const NOT_RUN: NodeRun = { state: 'idle', calls: 0, total: 0 }
type FlowNode = Node<{ item: NodeItem; color: string; anchor: boolean; related: boolean; attached: boolean; run?: NodeRun; context?: FileContext }, 'architecture'>
type FlowEdge = Edge<{ route: Route; attached: boolean }, 'routed'>
// The edge renderer uses absolute Dagre routes. React Flow needs the fixed card dimensions and ports up front.
const CARD_SIZE = { width: NODE_WIDTH, height: NODE_HEIGHT }
const CARD_HANDLES: NonNullable<FlowNode['handles']> = [
  { type: 'source', position: Position.Bottom, x: NODE_WIDTH / 2, y: NODE_HEIGHT, width: 1, height: 1 },
  { type: 'target', position: Position.Top, x: NODE_WIDTH / 2, y: 0, width: 1, height: 1 },
]

type Props = {
  staticOnly?: boolean; scripted?: boolean
  context: AgentContext; onContext: () => void; graph: Graph | null; location: GraphLocation; selected: Item | null; attached: string[];
  onLocation: (location: GraphLocation) => void; onSelect: (item: Item) => void;
  onClearSelection: () => void; onAttach: (item: Item) => void; onOpen: (ref: Reference) => void;
  onToggleAttachment: (item: Item, origin: GraphLocation) => void;
  loading: boolean; error: string; expanded: boolean; canExpand: boolean; resizing: boolean;
  onExpand: (expanded: boolean) => void;
  overlay: Overlay | null; canReplay: boolean; runMode: boolean; runAvailable: boolean;
  onRunMode: (shown: boolean) => void; onNextCall: (id: string) => void; children?: ReactNode;
}

export function ItemIcon({ kind, size = 17 }: { kind: Item['kind']; size?: number }) {
  const Icon = kind === 'component' ? Layers3 : kind === 'file' ? FileCode2 : kind === 'symbol' ? Braces : kind === 'step' ? Activity : Link2
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />
}

function AttachmentBadge() {
  return <span className="attachment-badge" aria-hidden="true"><Check size={12} strokeWidth={2.8} /></span>
}

function ArchitectureNode({ data, selected }: NodeProps<FlowNode>) {
  const { item, color, anchor, related, attached, run, context } = data
  const status = [item.title, context?.label, run && (run.total ? `${RUN_LABELS[run.state]} · ran ${run.calls} of ${run.total} times` : 'Does not run'), attached && ATTACHED_LABEL]
  const subtitle = item.kind === 'component' ? `${item.fileCount} ${item.fileCount === 1 ? 'file' : 'files'}`
    : item.kind === 'file' ? `${item.symbolCount} ${item.symbolCount === 1 ? 'symbol' : 'symbols'}`
    : `${item.symbolType} · ${basename(item.file || '')}`
  return <div className={`architecture-node ${context ? 'scope-' + context.state : ''} ${color} ${selected ? 'chosen' : ''} ${anchor ? 'anchor' : ''} ${related ? 'related' : ''} ${attached ? 'node-attached' : ''} ${run ? `run-${run.state}` : ''}`} title={status.filter(Boolean).join(' · ')}>
    <Handle type="target" position={Position.Top} isConnectable={false} />
    <span className="node-icon"><ItemIcon kind={item.kind} size={17} /></span>
    <span className="node-copy"><strong>{item.title}</strong><small>{context?.label || subtitle}</small></span>
    {!!run?.total && <span className="run-badge" aria-hidden="true">{run.calls}<small>/{run.total}</small></span>}
    {context ? <span className="scope-icon">{context.state === 'included' ? <CircleCheck size={17} /> : context.state === 'suggested' ? <CirclePlus size={17} /> : <Minus size={15} />}</span>
      : attached ? <AttachmentBadge /> : !run && <ChevronRight className="node-arrow" size={14} />}
    <Handle type="source" position={Position.Bottom} isConnectable={false} />
  </div>
}

const nodeTypes = { architecture: ArchitectureNode }

function RoutedEdge({ id, data, markerEnd, style, label, labelStyle, labelBgStyle, interactionWidth }: EdgeProps<FlowEdge>) {
  if (!data?.route.path) return null
  const { path, label: center } = data.route
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} interactionWidth={interactionWidth}
      label={label} labelX={center.x} labelY={center.y - (data.attached ? 24 : 0)} labelStyle={labelStyle} labelBgStyle={labelBgStyle}
      labelBgPadding={[6, 4]} labelBgBorderRadius={5} />
    {data.attached && <g className="edge-attachment-marker" transform={`translate(${center.x},${center.y})`} pointerEvents="none" aria-hidden="true">
      <circle r={10} />
      <Check x={-6} y={-6} size={12} strokeWidth={2.8} />
    </g>}
  </>
}

const edgeTypes = { routed: RoutedEdge }

function graphItemId(target: EventTarget) {
  return (target as Element).closest<HTMLElement>('.react-flow__node, .react-flow__edge')?.dataset.id
}

export function GraphPanel({ staticOnly, scripted, context, onContext, graph, location, selected, attached, onLocation, onSelect, onClearSelection, onAttach, onToggleAttachment, onOpen, loading, error, expanded, canExpand, resizing, onExpand, overlay, canReplay, runMode, runAvailable, onRunMode, onNextCall, children }: Props) {
  const canAttach = !staticOnly && !scripted
  const [filter, setFilter] = useState('')
  const [showList, setShowList] = useState(false)
  const [expandedRefs, setExpandedRefs] = useState(false)
  const [focusChoice, setFocusChoice] = useState<string | null | undefined>()
  const [direction, setDirection] = useState<Direction | 'auto'>('auto')
  const [hovered, setHovered] = useState<string | null>(null)
  const [pane, setPane] = useState({ width: 0, height: 0, layoutHeight: 0 })
  const [viewZoom, setViewZoom] = useState<{ key: string; zoom: number } | null>(null)
  const diagram = useRef<HTMLDivElement>(null)
  const flow = useRef<{ key: string; instance: ReactFlowInstance<FlowNode, FlowEdge> } | null>(null)
  const fitted = useRef<{ key: string; zoom: number } | null>(null)
  useLayoutEffect(() => {
    const element = diagram.current
    if (resizing || !element) return
    const measure = (width: number, height: number) => {
      if (width > 0 && height > 0) setPane(previous => {
        if (previous.width === width && previous.height === height) return previous
        // Inspector updates can shrink the viewport without moving the nodes in the layout.
        return { width, height, layoutHeight: previous.width === width ? previous.layoutHeight : height }
      })
    }
    measure(element.clientWidth, element.clientHeight)
    const resize = new ResizeObserver(([entry]) => measure(Math.round(entry.contentRect.width), Math.round(entry.contentRect.height)))
    resize.observe(element)
    return () => resize.disconnect()
  }, [resizing])
  useEffect(() => {
    setFilter('')
    setFocusChoice(undefined)
    setHovered(null)
    setExpandedRefs(false)
  }, [location.scope, location.level, location.file, context.enabled])
  useEffect(() => setExpandedRefs(false), [selected?.id])

  const query = filter.trim().toLowerCase()
  const filtered = useMemo(() => (graph?.nodes || []).filter(node =>
    [node.title, node.file, node.detail].some(value => value?.toLowerCase().includes(query))), [graph, query])
  const scopeFor = (item: NodeItem) => context.enabled && item.file
    ? context.files.map.get(item.file) || { state: 'excluded' as const, label: context.sent ? '미전송' : '미첨부' } : undefined
  const focus = useMemo(() => {
    if (!graph || showList || query || focusChoice === null || (focusChoice === undefined && graph.nodes.length < 12)) return null
    if (context.enabled && context.files.map.size) {
      const ids = new Set(graph.nodes.filter(node => node.file && context.files.map.has(node.file)).map(node => node.id))
      return { ids, center: null }
    }
    const neighborhood = dependencyFocus(graph.nodes, graph.edges, focusChoice)
    return neighborhood.ids.size > 1 || focusChoice ? neighborhood : null
  }, [graph, showList, query, focusChoice, context.enabled, context.files])
  const visible = useMemo(() => focus ? filtered.filter(node => focus.ids.has(node.id)) : filtered, [filtered, focus])
  const runtimeEdges = overlay?.extra
  const links = useMemo(() => {
    const ids = new Set(visible.map(node => node.id))
    return [...(graph?.edges || []), ...(runtimeEdges || [])].filter(edge => ids.has(edge.source) && ids.has(edge.target))
  }, [graph, visible, runtimeEdges])
  const atOverview = location.scope === 'root' && location.level === 'components'
  const openingOverview = atOverview && !canExpand
  const fitPadding = openingOverview ? OVERVIEW_FIT_PADDING : FIT_PADDING
  const panMargin = openingOverview ? OVERVIEW_PAN_MARGIN : PAN_MARGIN
  const layoutDirection = direction === 'auto' && expanded && location.level === 'components' ? 'LR' : direction
  const layout = useMemo(() => showList || !pane.width ? null : layoutDiagram(visible, links,
    { width: pane.width, height: pane.layoutHeight }, layoutDirection), [visible, links, pane.width, pane.layoutHeight, layoutDirection, showList])
  const viewKey = `${location.scope}:${location.level}:${location.file}:${query}:${focus?.center}:${layout?.direction}:${pane.width}:${runtimeEdges?.length ?? ''}`
  const fitViewport = useMemo(() => layout && getViewportForBounds(layout.bounds, pane.width, pane.height,
    Number.EPSILON, 1.15, fitPadding), [fitPadding, layout, pane.width, pane.height])
  const latestFit = useRef(fitViewport)
  latestFit.current = fitViewport
  const translateExtent = useMemo<CoordinateExtent | undefined>(() => {
    if (!layout) return undefined
    const { x, y, width, height } = layout.bounds
    return [[x - panMargin.x, y - panMargin.y], [x + width + panMargin.x, y + height + panMargin.y]]
  }, [layout, panMargin])
  const zoom = viewZoom?.key === viewKey ? viewZoom.zoom : fitViewport?.zoom ?? 1
  const canPan = !!layout && ((layout.bounds.width + 2 * panMargin.x) * zoom > pane.width + 1
    || (layout.bounds.height + 2 * panMargin.y) * zoom > pane.height + 1)
  const trackZoom = useCallback<OnMove>((_, viewport) => {
    setViewZoom(previous => previous?.key === viewKey && previous.zoom === viewport.zoom
      ? previous : { key: viewKey, zoom: viewport.zoom })
  }, [viewKey])
  useEffect(() => {
    // Resizing the canvas can raise the zoom floor or shorten the vertical pan range.
    const current = flow.current
    if (!fitViewport || !translateExtent || current?.key !== viewKey) return
    const viewport = current.instance.getViewport()
    const previous = fitted.current
    fitted.current = { key: viewKey, zoom: fitViewport.zoom }
    // A diagram that showed everything keeps doing so when a neighboring section changes its height.
    const wasFitted = previous?.key === viewKey && previous.zoom !== fitViewport.zoom && Math.abs(viewport.zoom - previous.zoom) < 1e-3
    if (viewport.zoom < fitViewport.zoom || wasFitted) {
      void current.instance.setViewport(fitViewport)
      return
    }
    const minY = pane.height - translateExtent[1][1] * viewport.zoom
    const maxY = -translateExtent[0][1] * viewport.zoom
    const y = minY > maxY ? (minY + maxY) / 2 : Math.min(maxY, Math.max(minY, viewport.y))
    if (Math.abs(y - viewport.y) > 1) void current.instance.setViewport({ ...viewport, y })
  }, [fitViewport, pane.height, translateExtent, viewKey])
  const running = useMemo(() => overlay ? [...overlay.nodes].find(([, node]) => node.state === 'current')?.[0] : undefined, [overlay])
  useEffect(() => {
    // Keep the running node in view when the diagram is zoomed in.
    const current = flow.current
    const position = running && layout?.positions.get(running)
    if (!position || current?.key !== viewKey) return
    const { x, y, zoom } = current.instance.getViewport()
    const left = position.x * zoom + x
    const top = position.y * zoom + y
    if (left < 0 || top < 0 || left + NODE_WIDTH * zoom > pane.width || top + NODE_HEIGHT * zoom > pane.height) {
      void current.instance.setCenter(position.x + NODE_WIDTH / 2, position.y + NODE_HEIGHT / 2, { zoom, duration: 180 })
    }
  }, [running, layout, viewKey])
  const colors = useMemo(() => new Map(graph?.nodes.map((node, index) => [node.id, COLORS[index % COLORS.length]])), [graph])
  const attachedIds = new Set(attached)
  const activeEdge = selected?.kind === 'edge' && selected.id
  const highlighted = links.find(edge => edge.id === (hovered || activeEdge))
  const nodes: FlowNode[] = layout ? visible.map(item => ({
    id: item.id, type: 'architecture', data: { item, context: scopeFor(item), color: colors.get(item.id) || COLORS[0], anchor: focus?.center === item.id,
      related: highlighted?.source === item.id || highlighted?.target === item.id, attached: attachedIds.has(item.id),
      run: overlay ? overlay.nodes.get(item.id) || NOT_RUN : undefined },
    ...CARD_SIZE, measured: CARD_SIZE, handles: CARD_HANDLES, position: layout.positions.get(item.id)!, selected: selected?.id === item.id,
    ariaLabel: item.title, domAttributes: { 'aria-description': [scopeFor(item)?.label, overlay && RUN_LABELS[(overlay.nodes.get(item.id) || NOT_RUN).state],
      attachedIds.has(item.id) && ATTACHED_LABEL].filter(Boolean).join(' · ') || undefined },
    draggable: false, selectable: true,
  })) : []
  const edges: FlowEdge[] = layout ? links.map(item => {
    const active = activeEdge === item.id
    const emphasized = hovered === item.id || active
    const isAttached = attachedIds.has(item.id)
    const related = emphasized || selected?.id === item.source || selected?.id === item.target
    const run = overlay?.edges.get(item.id)
    const ran = !!run && run.state !== 'idle'
    const endpoints = [item.source, item.target].map(id => context.files.map.get(id.slice('file:root:'.length))?.state)
    const included = context.enabled && endpoints.every(state => state === 'included')
    const suggested = context.enabled && endpoints.includes('suggested') && endpoints.includes('included')
    const color = emphasized ? '#6744cb' : included ? '#1c9373' : suggested ? '#cc8a2f' : context.enabled ? '#c8c5d7'
      : isAttached ? '#6744cb' : ran ? RUN_COLOR : related ? '#9674d6' : '#9196af'
    const title = item.title.length > 52 ? `${item.title.slice(0, 49)}…` : item.title
    return { id: item.id, source: item.source, target: item.target, selected: active,
      type: 'routed', data: { route: layout.routes.get(item.id)!, attached: isAttached },
      className: run?.state === 'current' ? 'run-edge-current' : undefined,
      zIndex: emphasized || run?.state === 'current' ? 2 : isAttached || ran ? 1 : 0,
      ariaLabel: `${item.label} · ${item.title}`, interactionWidth: 18,
      domAttributes: { 'aria-description': [run && `used ${run.calls} of ${run.total} times`, isAttached && ATTACHED_LABEL].filter(Boolean).join(' · ') || undefined },
      label: emphasized ? run ? `${title} · ${run.calls} of ${run.total} times` : title : undefined,
      labelStyle: { fill: emphasized || !ran ? '#563598' : '#8a3a0b', fontSize: 11, fontWeight: 650 }, labelBgStyle: { fill: '#fff', stroke: '#e6ddef' },
      style: { stroke: color, strokeWidth: included || suggested ? 2.6 : isAttached ? 3.3 : emphasized ? 2.6 : run?.state === 'current' ? 3 : ran ? 2.1 : 1.55,
        strokeDasharray: item.runtime || suggested ? '6 4' : undefined,
        opacity: (highlighted || (overlay && !ran)) && !isAttached && !emphasized ? .34 : 1 },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 13, height: 13 },
    }
  }) : []
  const scopeCrumbs = graph?.scope === location.scope ? graph.breadcrumbs.filter(crumb => crumb.id !== 'root') : []
  const file = location.file || (selected?.kind === 'file' ? selected.file : undefined)
  const focusTitle = graph?.nodes.find(node => node.id === focus?.center)?.title
  const focusedSubset = !!focus && visible.length < filtered.length
  const canFocusSelection = !showList && !query && selected?.kind !== 'component' && selected?.kind !== 'edge'
    && !!selected && selected.id !== focus?.center && links.some(edge => edge.source === selected.id || edge.target === selected.id)
  const fitDiagram = () => {
    if (fitViewport && flow.current?.key === viewKey) {
      void flow.current.instance.setViewport(fitViewport, { duration: 180, interpolate: 'linear' })
    }
  }
  const chooseLevel = (level: GraphLocation['level']) => onLocation({ scope: location.scope, level, file: level === 'symbols' ? file : undefined })
  const observed = selected?.kind === 'edge' && !!selected.runtime
  const activateItem = (item: Item, toggle: boolean) => {
    if (!toggle && context.enabled && item.kind === 'file' && item.file && context.files.map.has(item.file)) {
      context.inspectFile(item)
      return
    }
    if (!toggle || !canAttach) onSelect(item)
    else if (!(item.kind === 'edge' && item.runtime)) onToggleAttachment(item, location)
  }
  const selectId = (id: string, toggle = false) => {
    const element = graph?.nodes.find(node => node.id === id) || links.find(edge => edge.id === id)
    if (element) activateItem(element, toggle)
  }

  const inspector = (selected || !runMode) && <div className={`inspector ${runMode ? 'floating' : ''}`}>
      {runMode && <button className="icon-button inspector-close" aria-label="Close details" onClick={onClearSelection}><X size={15} /></button>}
      {selected ? <>
        <div className="inspector-head"><span className="inspector-icon"><ItemIcon kind={selected.kind} /></span><div><div className="eyebrow">{selected.kind === 'edge' ? 'Relationship' : selected.kind}</div><h2 title={itemTitle(selected)}>{itemTitle(selected)}</h2></div></div>
        {selected.detail && <p className="inspector-detail">{observed ? `Found only by running · used ${selected.count} ${selected.count === 1 ? 'time' : 'times'}`
          : selected.kind === 'edge' ? `${selected.title} · ${selected.count} indexed ${selected.count === 1 ? 'link' : 'links'}` : selected.detail}</p>}
        <div className="inspector-actions">
          {canAttach && !observed && <button className="button attach-button" disabled={attachedIds.has(selected.id)} onClick={() => onAttach(selected)}><Paperclip size={14} />{attachedIds.has(selected.id) ? 'Attached' : 'Attach to chat'}</button>}
          {staticOnly && selected.kind === 'symbol' && selected.refs.map(ref => <code key={ref.path}>{ref.path} · {ref.start}–{ref.end}행</code>)}
          {!!overlay?.nodes.get(selected.id)?.total && <button className="button subtle" onClick={() => onNextCall(selected.id)}><StepForward size={14} /> Next step here</button>}
          {selected.kind === 'file' && selected.file && <button className="button subtle" onClick={() => onLocation({ scope: location.scope, level: 'symbols', file: selected.file })}><Braces size={14} /> View symbols</button>}
          {canFocusSelection && <button className="button subtle" onClick={() => setFocusChoice(selected.id)}><Focus size={14} /> Focus links</button>}
          {selected.kind === 'edge' && selected.refs.length > 0 && <button className="button subtle" aria-expanded={expandedRefs} onClick={() => setExpandedRefs(!expandedRefs)}><ChevronDown size={14} /> Source evidence</button>}
        </div>
        {expandedRefs && <div className="evidence"><p>{selected.detail}</p>{selected.refs.map((ref, i) => staticOnly
          ? <div key={i}><code>{ref.path}:{ref.start}</code> · {ref.name}</div>
          : <button key={i} onClick={() => onOpen(ref)}><FileCode2 size={14} />{ref.name || basename(ref.path)}<small>{basename(ref.path)}:{ref.start}</small><ArrowDownRight size={13} /></button>)}</div>}
      </> : <>
        <div className="inspector-head"><span className="inspector-icon"><GitFork size={17} /></span><div><div className="eyebrow">{location.scope === 'root' ? 'CodeBoarding map' : 'Current scope'}</div><h2>{location.scope === 'root' ? 'Repository overview' : graph?.breadcrumbs.at(-1)?.title || 'Structure'}</h2></div></div>
        <p className="inspector-detail">{graph?.detail || (!canAttach ? '노드나 연결선을 선택해 코드 구조를 살펴보세요.' :
          'Select a node or relationship to inspect its source and attach it to the agent.')}</p>
      </>}
    </div>

  return <section id="workspace-map" className={`panel map-panel ${context.enabled ? 'context-mode' : ''} ${runMode ? 'replaying' : ''}`} aria-label="Architecture map">
    <div className="panel-heading">
      <span className="heading-icon"><Network size={17} /></span><h1>Architecture</h1>
      <span className="panel-spacer" />
      {canAttach && <button className="button context-toggle" aria-label="Agent Context" aria-pressed={context.enabled}
        title={context.enabled ? '첨부 범위 닫기' : '질문에 첨부할 코드와 추천 코드 보기'} onClick={context.enabled ? context.close : onContext}>
        <ScanEye size={15} /><span>Agent Context</span>
      </button>}
      {canReplay && <button className={`button run-toggle ${runMode ? 'is-on' : ''}`} aria-pressed={runMode}
        title={runMode ? 'Close the replay' : runAvailable ? 'Watch the recorded run on the map' : 'Run the program and watch it on the map'} onClick={() => onRunMode(!runMode)}>
        <Play size={13} />Replay
      </button>}
      {canExpand && <button className="icon-button map-size-toggle" aria-label={expanded ? 'Restore split view' : 'Expand map'} aria-pressed={expanded} title={expanded ? 'Restore split view' : 'Expand map'} onClick={() => { onExpand(!expanded); setDirection('auto') }}>
        {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>}
      <button className={`icon-button ${showList ? 'is-active' : ''}`} aria-label="Toggle graph list" aria-pressed={showList} title="Switch between graph and list" onClick={() => setShowList(!showList)}><List size={17} /></button>
    </div>
    {!context.enabled && <nav className="graph-nav" aria-label="Graph navigation">
      {atOverview ? <span className="overview-current" aria-current="location">Overview</span>
        : <button className="overview-button" onClick={() => onLocation({ scope: 'root', level: 'components' })}>
          <ArrowLeft size={17} /> Back to overview
        </button>}
      {scopeCrumbs.length > 0 && <div className="breadcrumbs">
        {scopeCrumbs.map((crumb, index) => <span className="crumb" key={crumb.id}>
          <ChevronRight size={12} aria-hidden="true" />
          {index === scopeCrumbs.length - 1 ? <span className="current-scope" aria-current="location" title={crumb.title}>{crumb.title}</span>
            : <button title={crumb.title} onClick={() => onLocation({ scope: crumb.id, level: 'components' })}>{crumb.title}</button>}
        </span>)}
      </div>}
    </nav>}
    <div className="graph-toolbar">
      {context.enabled ? <div className="scope-caption">{context.sent ? '방금 보낸 코드' : '전송 전 미리보기'}
        <span>{context.files.groups.size} / {graph?.nodes.length || 0}개 파일</span>
        {context.sent && <button className="text-button" onClick={onContext}>첨부 편집</button>}</div> :
      <div className="segmented" aria-label="Graph level">
        <button disabled={!!graph && graph.childCount === 0} aria-pressed={location.level === 'components'} onClick={() => chooseLevel('components')}>Components</button>
        <button aria-pressed={location.level === 'files'} onClick={() => chooseLevel('files')}>Files</button>
        <button disabled={!file} aria-pressed={location.level === 'symbols'} onClick={() => chooseLevel('symbols')}>Symbols</button>
      </div>}
      <label className="graph-search" title="Filter graph nodes"><Search size={14} /><input aria-label="Filter graph nodes" placeholder="Filter…" value={filter} onChange={event => setFilter(event.target.value)} />{filter && <button className="clear-filter" onClick={() => setFilter('')} aria-label="Clear graph filter"><X size={13} /></button>}</label>
    </div>
    <div className="diagram" ref={diagram} onClickCapture={event => {
      if (!event.shiftKey) return
      const id = graphItemId(event.target)
      if (!id) return
      event.preventDefault()
      event.stopPropagation()
      selectId(id, true)
    }} onKeyDownCapture={event => {
      const id = graphItemId(event.target)
      if (!id) return
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        event.stopPropagation()
        selectId(id, event.shiftKey)
      } else if (event.key === 'Escape') onClearSelection()
    }}>
      {!loading && !error && <div className="diagram-bar">
        <div className="diagram-key"><span className="key-dot" />{focusedSubset ? `${visible.length} of ${filtered.length}` : filtered.length} {location.level}<span>·</span>{links.length} links</div>
        {!showList && !query && (focusTitle || (context.enabled && focusedSubset)) && <button className="diagram-focus" onClick={() => setFocusChoice(null)} title={`Showing connections to ${focusTitle}`}><Focus size={13} /><span>{focusTitle || '관련 파일'}</span><span className="show-all">Show all</span></button>}
        {!showList && !query && focusChoice === null && !!graph && graph.nodes.length >= 12 && <button className="diagram-focus" onClick={() => setFocusChoice(undefined)}><Focus size={13} /><span>Focus dependencies</span></button>}
      </div>}
      {loading ? <div className="diagram-empty" role="status">Loading map…</div>
        : error ? <div className="diagram-empty error" role="alert">{error}</div>
        : !visible.length ? <div className="diagram-empty"><FolderTree size={24} /><span>{filter ? 'No matching nodes' : 'No code structures indexed here'}</span></div>
        : showList ? <div className="graph-list">
          {[...visible, ...links].map(item => {
            const isAttached = attachedIds.has(item.id)
            return <button key={item.id} className={`${item.id === selected?.id ? 'list-selected' : ''} ${isAttached ? 'list-attached' : ''}`}
              aria-description={isAttached ? ATTACHED_LABEL : undefined} onClick={event => activateItem(item, event.shiftKey)}>
              <ItemIcon kind={item.kind} /><span>{itemTitle(item)}{item.kind === 'edge' && <small>{item.title}</small>}</span>
              {context.enabled && item.kind !== 'edge' ? <small className={`scope-${scopeFor(item)?.state}`}>{scopeFor(item)?.label}</small>
                : isAttached ? <AttachmentBadge /> : <ChevronRight size={14} />}
            </button>
          })}
        </div> : layout && fitViewport && <ReactFlow key={viewKey} aria-label="Interactive code diagram"
          nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
          defaultViewport={fitViewport} translateExtent={translateExtent}
          onInit={instance => {
            // The canvas may have been resized between the first render and this point.
            const viewport = latestFit.current || instance.getViewport()
            void instance.setViewport(viewport)
            flow.current = { key: viewKey, instance }
            fitted.current = { key: viewKey, zoom: viewport.zoom }
            trackZoom(null, viewport)
          }}
          onMove={trackZoom} panOnDrag={canPan ? true : TOUCH_PAN_ONLY}
          panActivationKeyCode={canPan ? 'Space' : null} autoPanOnNodeFocus={canPan}
          minZoom={fitViewport.zoom} maxZoom={MAX_ZOOM} nodesConnectable={false} nodesDraggable={false} deleteKeyCode={null} selectionKeyCode={null}
          onNodeClick={(_, node) => selectId(node.id)} onEdgeClick={(_, edge) => selectId(edge.id)}
          onEdgeMouseEnter={(_, edge) => setHovered(edge.id)} onEdgeMouseLeave={() => setHovered(null)}
          onlyRenderVisibleElements={nodes.length > 36} proOptions={{ hideAttribution: true }}>
          <Background color="#cfd3e3" gap={19} size={1.05} />
          <Controls position="bottom-left" orientation="horizontal" showInteractive={false} showFitView={false}>
            <ControlButton onClick={fitDiagram} title="Fit diagram" aria-label="Fit diagram"><Scan size={14} /></ControlButton>
            <ControlButton onClick={() => setDirection(layout.direction === 'TB' ? 'LR' : 'TB')}
              title={layout.direction === 'TB' ? 'Lay out left to right' : 'Lay out top to bottom'}
              aria-label={layout.direction === 'TB' ? 'Lay out left to right' : 'Lay out top to bottom'}>
              {layout.direction === 'TB' ? <ArrowRight size={14} /> : <ArrowDown size={14} />}
            </ControlButton>
          </Controls>
        </ReactFlow>}
      {runMode && inspector}
    </div>
    {overlay && !showList && <ul className="run-legend" aria-label="Run legend">
      <li><span className="legend-node run-current" />Running</li>
      <li><span className="legend-node run-stack" />Waiting</li>
      <li><span className="run-badge">2<small>/5</small></span>Ran 2 of 5 times</li>
      {!!overlay.extra.length && <li><span className="legend-dash" />Link seen only when running</li>}
    </ul>}
    {context.enabled && <div className="scope-legend">
      <span className="scope-included"><CircleCheck size={15} />{context.sent ? '전송한 코드' : '첨부한 코드'}</span>
      {!context.sent && <span className="scope-suggested"><CirclePlus size={15} />첨부 추천</span>}
      <span className="scope-excluded"><Minus size={15} />{context.sent ? '미전송' : '미첨부'}</span>
      <p>{context.sent ? '파일을 눌러 전송한 코드의 범위를 확인하세요.' : '추천 코드는 미리 보고 직접 추가하세요. 첨부한 줄만 함께 보내요.'}</p>
    </div>}
    {!runMode && (!context.enabled || selected) && inspector}
    {children}
  </section>
}
