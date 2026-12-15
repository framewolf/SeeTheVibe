import { useEffect, useMemo, useState } from 'react'
import { api } from './api'
import type { Annotation, Citation, ContextPreview, Excerpt, GraphLocation, Item, SentAnnotation } from './types'

export const CONTEXT_FILES: GraphLocation = { scope: 'root', level: 'files' }
export type FileContext = { state: 'included' | 'suggested' | 'excluded'; label: string }
export type Inspection = {
  title: string; excerpts: Excerpt[]; state: 'preview' | 'suggested' | 'sent' | 'citation'
  item?: Item; line?: number; annotation?: SentAnnotation
}

export function attachmentIds(annotations: Annotation[]) {
  return annotations.map(({ item, note }) => ({ id: item.id, note }))
}

export function rangeLabel(ref: Excerpt) {
  return (ref.start === ref.end ? String(ref.start) : `${ref.start}–${ref.end}`) + '행'
}

export function excerptSummary(excerpts: Excerpt[]) {
  const ranges = excerpts.map(rangeLabel)
  return ranges.length > 1 ? `${ranges[0]} 외 ${ranges.length - 1}곳` : ranges[0]
}

const errorText = (error: unknown) => error instanceof Error ? error.message : '첨부한 코드를 읽지 못했어요.'

export function useAgentContext(annotations: Annotation[]) {
  // A sent view is frozen to the reply. The preview is always rebuilt from saved source.
  const [mode, setMode] = useState<'off' | 'preview' | SentAnnotation[]>('off')
  const [inspection, inspect] = useState<Inspection | null>(null)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; preview?: ContextPreview; error?: string }>()
  const editing = mode === 'preview'
  const sent = Array.isArray(mode)
  const key = JSON.stringify([revision, attachmentIds(annotations)])
  const current = editing && result?.key === key ? result : null
  const preview = current?.preview
  const refresh = () => { setRevision(n => n + 1); inspect(null) }
  const close = () => { setMode('off'); inspect(null) }
  const open = () => { refresh(); setMode('preview') }

  useEffect(() => {
    if (!editing) return
    let active = true
    api<ContextPreview>('context', { attachments: attachmentIds(annotations) })
      .then(value => { if (active) setResult({ key, preview: value }) })
      .catch(error => { if (active) setResult({ key, error: errorText(error) }) })
    return () => { active = false }
  }, [editing, annotations, key])

  const records = sent ? mode : preview?.annotations
  const files = useMemo(() => {
    const groups = new Map<string, Excerpt[]>()
    const map = new Map<string, FileContext>()
    for (const record of records || []) {
      for (const ref of record.excerpts) {
        const group = groups.get(ref.path) || []
        if (!group.some(other => other.start === ref.start && other.end === ref.end)) group.push(ref)
        groups.set(ref.path, group)
      }
    }
    for (const [path, ranges] of groups) {
      map.set(path, { state: 'included', label: `${sent ? '전송' : '첨부'} · ${excerptSummary(ranges)}` })
    }
    for (const suggestion of preview?.suggestions || []) {
      const path = suggestion.item.file
      if (path && !map.has(path)) map.set(path, { state: 'suggested', label: '추천 · 미첨부' })
    }
    return { map, groups }
  }, [records, preview, sent])

  const inspectFile = (item: Item) => {
    if (item.kind !== 'file' || !item.file) return
    const excerpts = files.groups.get(item.file)
    const suggestion = preview?.suggestions.find(s => s.item.file === item.file)
    if (excerpts) inspect({ title: item.file, excerpts, state: sent ? 'sent' : 'preview' })
    else if (suggestion) inspect({ title: suggestion.item.title, state: 'suggested', item: suggestion.item,
      excerpts: suggestion.annotation.excerpts, annotation: suggestion.annotation })
  }

  const cite = (reply: SentAnnotation[], citation: Citation) => {
    const excerpt = reply.flatMap(a => a.excerpts).find(e => e.path === citation.path && e.start <= citation.line && e.end >= citation.line)
    if (excerpt) inspect({ title: `${excerpt.path}:${citation.line}`, excerpts: [excerpt], state: 'citation', line: citation.line })
  }

  return { enabled: mode !== 'off', editing, sent, files, preview, error: current?.error,
    inspection, inspect, inspectFile, cite, open, close, refresh,
    showSent: (items: SentAnnotation[]) => setMode(previous => previous === 'preview' ? items : previous) }
}

export type AgentContext = ReturnType<typeof useAgentContext>
