export type Level = 'components' | 'files' | 'symbols'
export type QuizQuestion = { prompt: string; options: string[] }
export type Reference = { path: string; start: number; end: number; name: string }
export type NodeItem = {
  id: string; title: string; detail: string; refs: Reference[]; kind: 'component' | 'file' | 'symbol';
  scope?: string; childCount?: number; fileCount?: number; symbolCount?: number; file?: string;
  qualifiedName?: string; symbolType?: string;
}
export type EdgeItem = {
  id: string; title: string; label: string; detail: string; refs: Reference[]; kind: 'edge';
  source: string; target: string; count: number; runtime?: boolean;
}
export type Program = 'train' | 'evaluate'
export type StepItem = { id: string; title: string; detail: string; refs: Reference[]; kind: 'step'; program?: Program }
export type Item = NodeItem | EdgeItem | StepItem
export type GraphLocation = { scope: string; level: Level; file?: string }
export type Graph = GraphLocation & {
  nodes: NodeItem[]; edges: EdgeItem[]; breadcrumbs: { id: string; title: string }[]; detail: string; childCount: number;
}
export type Trial = {
  code: string; participant: string; task: 'A' | 'B'; condition: 'baseline' | 'ours'
  phase: 'ready' | 'explore' | 'before' | 'task' | 'after' | 'done'; link?: string; folder?: string; trainCommand?: string
  exploreSeconds?: number; taskSeconds?: number; taskRemainingMs?: number | null
  canFinishExploration?: boolean
  reading?: { remainingMs: number; files: Record<string, string> }
  started?: string | null; nextPort?: number | null; nextTask?: boolean; review?: boolean
  comprehension?: boolean; paired?: boolean; output?: string; codeboarding?: boolean
  questions: { title?: string; understanding: string; tracing?: string; interface: string; obstacle?: string;
    hint?: string; ratings: string[]; notTried?: string; quiz?: Record<'runtime' | 'cause', QuizQuestion> }
}
export type WorkspaceInfo = {
  trial?: Trial
  review?: ReviewBrief
  name: string; description: string; analysis: string; generatedAt: string;
  examples: string[]; task?: string; initial: Reference | null;
  fileCount: number; mode: 'demo' | 'openai'; model: string; replay: boolean; studyLog?: boolean; studyMessages?: boolean;
}
export type Source = { path: string; content: string; version: string; stale: boolean }
export type Document = Source & { original: string }
export type Annotation = { item: Item; note: string; location: GraphLocation }
export type Excerpt = Reference & { text: string; stale: boolean; truncated?: boolean }
export type SentAnnotation = { id: string; title: string; kind: Item['kind']; detail: string; note: string; excerpts: Excerpt[]; omitted?: number }
export type Suggestion = { item: NodeItem; annotation: SentAnnotation; caller: boolean; related: string }
export type ContextPreview = {
  annotations: SentAnnotation[]; suggestions: Suggestion[]; used: number; limit: number; maxAttachments: number; version: string
}
export type Citation = { path: string; line: number }
export type Proposal = { id: string; path: string; diff: string[] }
export type Reply = { message: string; proposals: Proposal[]; rejected: number; annotations: SentAnnotation[]; citations: Citation[] }
export type Turn = { id: string; message: string; attachments: Annotation[]; contextVersion?: string; reply?: Reply; error?: string }

export type Statistics = { min?: number | null; max?: number | null; mean?: number | null; nonfinite?: number; sampled?: number }
export type Value = {
  kind: 'scalar' | 'text' | 'array' | 'sequence' | 'mapping' | 'object' | 'table'; type: string; text?: string; length?: number;
  shape?: number[]; dtype?: string; stats?: Statistics; preview?: (number | null)[]; image?: number;
  series?: (number | null)[]; rows?: (number | string | null)[][]; columns?: { name: string; dtype: string }[]; items?: Value[]; entries?: { key: string; value: Value }[]; fields?: Named[];
}
export type Named = { name: string; value: Value }
export type RunEvent = {
  id: number; parent: number | null; depth: number; file: string; name: string; line: number; site: number | null;
  description?: string;
  args: Named[]; result: Value | null; changed: Named[]; locals: Named[]; ms: number; raised?: boolean; thread?: string;
  lines?: LineStep[]; linesTruncated?: boolean; localsDropped?: boolean; exception?: string;
  symbol: string | null; owners: string[]; indexed: boolean;
}
export type LineStep = { line: number; changes: Named[]; times?: number }
export type RunOutput = { event: number | null; after: number; stream: 'stdout' | 'stderr'; text: string }
export type RunTotal = { file: string; name: string; count: number; symbol: string | null; owners: string[]; indexed: boolean }
export type Comparison = {
  recordedAt: string; calls: { file: string; name: string; before: number; after: number }[]; hidden: number; edited: string[];
  status: string[]; printed: string[]; durationMs: number[];
}
export type Run = {
  inputs?: InputTrace | null; firstInputs?: InputTrace | null
  blocked?: string; checkpointChanged?: boolean;
  available: boolean; canRun: boolean; command: string; stale: boolean; stamp: string; recordedAt: string; status: 'completed' | 'failed';
  error: { type: string; message: string; file: string | null; line: number | null; event: number | null } | null;
  durationMs: number; events: RunEvent[]; sources: Record<string, Record<string, string>>; trimmed: boolean; comparison: Comparison | null; output: RunOutput[]; images: string[]; totals: RunTotal[]; dropped: number;
}

export type ReviewBrief = {
  task: 'A' | 'B'; title: string; goal: string; memo: string; request?: string; question?: string; hint?: string; reflect?: string
  changes?: (Reference & { kind: 'modified' | 'added'; summary: string })[]
}
export type InputBatch = {
  available: number; received: number; sizes: number[]; steps: number[]; epoch: number
  sourceMax?: number; maximum?: number; minimum?: number; sourceImage?: string; image?: string
}
export type InputTrace = { stamp: string; split: number; loader: number; train: InputBatch; val: InputBatch }

export function itemTitle(item: Item) {
  return item.kind === 'edge' ? item.label : item.title
}

export function basename(path: string) {
  return path.split('/').at(-1) || path
}
