import dagre from '@dagrejs/dagre'
import type { EdgeItem, NodeItem } from './types'

export const NODE_WIDTH = 192
export const NODE_HEIGHT = 66
export type Direction = 'TB' | 'LR'
type Point = { x: number; y: number }
type Size = { width: number; height: number }
export type Route = { path: string; label: Point }
type LayeredDiagram = {
  positions: Map<string, Point>;
  routes: Map<string, Route>;
  bounds: Point & Size;
  direction: Direction;
}

const GROUP_GAP = 38

function bounds(points: Point[]) {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const { x, y } of points) {
    box.left = Math.min(box.left, x)
    box.top = Math.min(box.top, y)
    box.right = Math.max(box.right, x)
    box.bottom = Math.max(box.bottom, y)
  }
  return { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top }
}

function distance(a: Point, b: Point) {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function along(a: Point, b: Point, length: number) {
  const fraction = length / distance(a, b)
  return { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction }
}

function route(input: Point[]): Route {
  const points = input.filter((p, index) => index === 0 || distance(p, input[index - 1]) > 0.1)
  const end = points.length - 1
  if (end < 1) return { path: '', label: points[0] }
  // Leave room for the arrowhead at the boundary of the target card.
  points[end] = along(points[end], points[end - 1], Math.min(4, distance(points[end], points[end - 1]) / 2))
  const xy = (p: Point) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`
  const lengths = points.slice(1).map((point, index) => distance(points[index], point))
  let halfway = lengths.reduce((sum, length) => sum + length, 0) / 2
  let label = points[0]
  for (const [index, length] of lengths.entries()) {
    if (halfway <= length) { label = along(points[index], points[index + 1], halfway); break }
    halfway -= length
  }
  const turns = points.slice(1, -1).map((point, index) => {
    const prev = points[index]
    const next = points[index + 2]
    const radius = Math.min(10, distance(point, prev) / 3, distance(point, next) / 3)
    return `L ${xy(along(point, prev, radius))} Q ${xy(point)} ${xy(along(point, next, radius))}`
  })
  return { path: [`M ${xy(points[0])}`, ...turns, `L ${xy(points[end])}`].join(' '), label }
}

function layeredLayout(full: dagre.graphlib.Graph, groups: string[][], direction: Direction, pane: Size): LayeredDiagram {
  // Lay out disconnected subgraphs independently so isolated files cannot stretch a rank.
  const boxes = groups.map(ids => {
    const group = new Set(ids)
    const graph = full.filterNodes(id => group.has(id))
    graph.setGraph({ rankdir: direction, nodesep: 31, ranksep: direction === 'TB' ? 42 : 66,
      edgesep: 15, acyclicer: 'greedy', ranker: 'network-simplex' })
    dagre.layout(graph)
    const positions = new Map(ids.map(id => {
      const { x, y } = graph.node(id)
      return [id, { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 }]
    }))
    const paths = graph.edges().map(edge => [edge.name!, graph.edge(edge).points as Point[]] as const)
    const box = bounds([...positions.values()].flatMap(p => [p, { x: p.x + NODE_WIDTH, y: p.y + NODE_HEIGHT }])
      .concat(paths.flatMap(([, points]) => points)))
    return { ...box, positions, paths }
  })
  const area = boxes.reduce((sum, box) => sum + (box.width + GROUP_GAP) * (box.height + GROUP_GAP), 0)
  const rowWidth = Math.max(Math.sqrt(area * pane.width / Math.max(1, pane.height)), ...boxes.map(box => box.width))
  const rows: { boxes: typeof boxes; width: number; height: number }[] = []
  for (const box of boxes) {
    let row = rows.at(-1)
    if (!row || row.width + GROUP_GAP + box.width > rowWidth) {
      row = { boxes: [], width: 0, height: 0 }
      rows.push(row)
    }
    row.width += (row.boxes.length ? GROUP_GAP : 0) + box.width
    row.height = Math.max(row.height, box.height)
    row.boxes.push(box)
  }
  const positions = new Map<string, Point>()
  const routes = new Map<string, Route>()
  const width = Math.max(...rows.map(row => row.width))
  let y = 0
  for (const row of rows) {
    let x = (width - row.width) / 2
    for (const box of row.boxes) {
      const translate = (p: Point) => ({ x: p.x + x - box.x, y: p.y + y - box.y + (row.height - box.height) / 2 })
      box.positions.forEach((p, id) => positions.set(id, translate(p)))
      box.paths.forEach(([id, points]) => routes.set(id, route(points.map(translate))))
      x += box.width + GROUP_GAP
    }
    y += row.height + GROUP_GAP
  }
  return { positions, routes, direction, bounds: { x: 0, y: 0, width, height: y - GROUP_GAP } }
}

export function layoutDiagram(nodes: NodeItem[], edges: EdgeItem[], pane: Size, direction: Direction | 'auto' = 'auto'): LayeredDiagram | null {
  if (!nodes.length) return null
  const graph = new dagre.graphlib.Graph({ multigraph: true })
  nodes.forEach(node => graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT }))
  edges.forEach(edge => graph.setEdge(edge.source, edge.target, { weight: Math.max(1, Math.min(5, Math.ceil(Math.log2(edge.count + 1)))) }, edge.id))
  const groups = dagre.graphlib.alg.components(graph).sort((a, b) => b.length - a.length)
  if (direction !== 'auto') return layeredLayout(graph, groups, direction, pane)
  const vertical = layeredLayout(graph, groups, 'TB', pane)
  if (!edges.length) return vertical
  const horizontal = layeredLayout(graph, groups, 'LR', pane)
  const scale = (diagram: LayeredDiagram) => Math.min(pane.width / diagram.bounds.width, pane.height / diagram.bounds.height)
  // The HTML renderer in CodeBoarding uses LR. Prefer its reading direction when it fits as well.
  return scale(horizontal) >= scale(vertical) * .97 ? horizontal : vertical
}

export function dependencyFocus(nodes: NodeItem[], edges: EdgeItem[], anchor?: string) {
  const links = new Map(nodes.map(node => [node.id, new Map<string, number>()]))
  for (const { source, target, count } of edges) {
    if (source === target) continue
    links.get(source)?.set(target, (links.get(source)?.get(target) || 0) + count)
    links.get(target)?.set(source, (links.get(target)?.get(source) || 0) + count)
  }
  const center = anchor || [...nodes].sort((a, b) => links.get(b.id)!.size - links.get(a.id)!.size)[0]?.id
  const neighbors = [...(links.get(center) || [])].sort((a, b) => b[1] - a[1]).slice(0, 6)
  return { center, ids: new Set([center, ...neighbors.map(([id]) => id)]) }
}
