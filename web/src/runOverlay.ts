import type { EdgeItem, Graph, Reference, Run } from './types'

export type NodeRun = { state: 'current' | 'stack' | 'done' | 'idle'; calls: number; total: number }
export type EdgeRun = { state: 'current' | 'done' | 'idle'; calls: number; total: number }
export type RunIndex = {
  at: (string | null)[]; links: (string | null)[]; nodeTotals: Map<string, number>; edgeTotals: Map<string, number>; extra: EdgeItem[];
}
export type Overlay = { nodes: Map<string, NodeRun>; edges: Map<string, EdgeRun>; extra: EdgeItem[]; outside: boolean }

const MAX_EVIDENCE = 8

/** Place every recorded call on the node and edge that represent it in one graph view. */
export function indexRun(graph: Graph, run: Run): RunIndex {
  const ids = new Set(graph.nodes.map(node => node.id))
  const titles = new Map(graph.nodes.map(node => [node.id, node.title]))
  const scopes = new Map(graph.nodes.flatMap(node => node.scope ? [[node.scope, node.id] as const] : []))
  const resolve = (target: { file: string; symbol: string | null; owners: string[] }) => {
    if (graph.level === 'components') return target.owners.map(owner => scopes.get(owner)).find(Boolean) ?? null
    const id = graph.level === 'files' ? `file:${graph.scope}:${target.file}` : target.symbol
    return id && ids.has(id) ? id : null
  }
  const at = run.events.map(resolve)
  const nodeTotals = new Map<string, number>()
  for (const row of run.totals) {
    const id = resolve(row)
    if (id) nodeTotals.set(id, (nodeTotals.get(id) || 0) + row.count)
  }
  const indexed = new Map(graph.edges.map(edge => [`${edge.source}\n${edge.target}`, edge.id]))
  const observed = new Map<string, EdgeItem>()
  const edgeTotals = new Map<string, number>()
  const links = run.events.map((event, index) => {
    const caller = event.parent === null ? null : run.events[event.parent]
    const source = caller && at[caller.id]
    const target = at[index]
    if (!caller || !source || !target || source === target) return null
    const key = `${source}\n${target}`
    let id = indexed.get(key)
    if (!id) {
      id = `runtime:${graph.scope}:${graph.level}:${graph.file || ''}:${key}`
      const edge = observed.get(id) || {
        id, kind: 'edge' as const, runtime: true, source, target, title: 'found only by running',
        label: `${titles.get(source)} → ${titles.get(target)}`, detail: '', refs: [], count: 0,
      }
      const pair = `${caller.name} → ${event.name}`
      if (!edge.detail.split('\n').includes(pair)) edge.detail += `${edge.detail ? '\n' : ''}${pair}`
      const refs: Reference[] = []
      if (caller.indexed && event.site) refs.push({ path: caller.file, start: event.site, end: event.site, name: `Call site · ${caller.name}` })
      if (event.indexed) refs.push({ path: event.file, start: event.line, end: event.line, name: event.name })
      for (const ref of refs) {
        if (edge.refs.length < MAX_EVIDENCE && !edge.refs.some(known => known.path === ref.path && known.start === ref.start)) edge.refs.push(ref)
      }
      edge.count += 1
      observed.set(id, edge)
    }
    edgeTotals.set(id, (edgeTotals.get(id) || 0) + 1)
    return id
  })
  return { at, links, nodeTotals, edgeTotals, extra: [...observed.values()] }
}

/** Describe which nodes and edges have run, are on the call stack, or are running at one step. */
export function overlayAt(index: RunIndex, run: Run, step: number): Overlay {
  const nodes = new Map<string, NodeRun>()
  const edges = new Map<string, EdgeRun>()
  for (const [id, total] of index.nodeTotals) nodes.set(id, { state: 'idle', calls: 0, total })
  for (const [id, total] of index.edgeTotals) edges.set(id, { state: 'idle', calls: 0, total })
  const last = Math.min(step, run.events.length - 1)
  for (let position = 0; position <= last; position++) {
    const node = index.at[position]
    if (node) {
      const entry = nodes.get(node) || { state: 'idle' as const, calls: 0, total: 0 }
      nodes.set(node, { state: 'done', calls: entry.calls + 1, total: Math.max(entry.total, entry.calls + 1) })
    }
    const edge = index.links[position]
    if (edge) {
      const entry = edges.get(edge)!
      edges.set(edge, { ...entry, state: position === last ? 'current' : 'done', calls: entry.calls + 1 })
    }
  }
  for (let ancestor = run.events[last]?.parent; ancestor != null; ancestor = run.events[ancestor].parent) {
    const node = index.at[ancestor]
    if (node) nodes.set(node, { ...nodes.get(node)!, state: 'stack' })
  }
  const current = index.at[last]
  if (current) nodes.set(current, { ...nodes.get(current)!, state: 'current' })
  return { nodes, edges, extra: index.extra, outside: !current }
}
