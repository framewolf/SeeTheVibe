export type Level = 'components' | 'files' | 'symbols'
export type Reference = { path: string; start: number; end: number; name: string }
export type NodeItem = {
  id: string; title: string; detail: string; refs: Reference[]; kind: 'component' | 'file' | 'symbol';
  scope?: string; childCount?: number; fileCount?: number; symbolCount?: number; file?: string;
  qualifiedName?: string; symbolType?: string;
}
export type EdgeItem = {
  id: string; title: string; label: string; detail: string; refs: Reference[]; kind: 'edge';
  source: string; target: string; count: number;
}
export type Item = NodeItem | EdgeItem
export type GraphLocation = { scope: string; level: Level; file?: string }
export type Graph = GraphLocation & {
  nodes: NodeItem[]; edges: EdgeItem[]; breadcrumbs: { id: string; title: string }[]; detail: string; childCount: number;
}
export type WorkspaceInfo = {
  name: string; description: string; analysis: string; generatedAt: string;
  fileCount: number; mode: 'demo' | 'openai'; model: string;
}
export type Source = { path: string; content: string; version: string; stale: boolean }
export type Document = Source & { original: string }
export type Annotation = { item: Item; note: string; location: GraphLocation }
export type Excerpt = { path: string; start: number; end: number; text: string; stale: boolean; name: string }
export type SentAnnotation = { id: string; title: string; kind: Item['kind']; detail: string; note: string; excerpts: Excerpt[] }
export type Proposal = { id: string; path: string; diff: string[] }
export type Reply = { message: string; proposals: Proposal[]; rejected: number; annotations: SentAnnotation[] }
export type Turn = { id: string; message: string; attachments: Annotation[]; reply?: Reply; error?: string }

export function itemTitle(item: Item) {
  return item.kind === 'edge' ? item.label : item.title
}

export function basename(path: string) {
  return path.split('/').at(-1) || path
}
