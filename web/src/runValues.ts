import type { Named, RunEvent, Value } from './types'

const SHORT_SERIES = 8
const MAX_NOTE = 90

export type LineNote = { line: number; text: string; image?: string }

export function format(value: number | null | undefined) {
  if (value == null) return '–'
  const size = Math.abs(value)
  return size !== 0 && (size >= 1e6 || size < 1e-3) ? value.toExponential(2) : String(Number(value.toPrecision(4)))
}

export const shortType = (type: string) => type.split('.').at(-1) || type

/** Describe a value the way a reader would say it, without type names or statistics. */
export function plain(value: Value): string {
  if (value.kind === 'scalar') return value.text || ''
  if (value.kind === 'text') return JSON.stringify(value.text || '')
  if (value.kind === 'array' && value.preview && value.shape!.reduce((a, b) => a * b, 1) <= SHORT_SERIES) return `[${value.preview.map(format).join(', ')}]`
  if (value.kind === 'array') return value.image == null ? `${(value.shape || []).join(' × ')} numbers` : `image, ${value.shape!.join(' × ')}`
  if (value.kind === 'table' || value.rows) return `table, ${value.shape![0]} rows × ${value.shape![1]} columns`
  if (value.length === 0) return 'empty'
  if (value.series) return value.series.length <= SHORT_SERIES ? `[${value.series.map(format).join(', ')}]` : `${value.length} numbers`
  if (value.kind === 'sequence') return value.items?.length && value.length === value.items.length && value.length <= 3 ? value.items.map(plain).join('  +  ') : `${value.length} items`
  if (value.kind === 'mapping') return value.entries?.length === value.length && value.entries!.every(entry => entry.value.kind === 'scalar')
    ? value.entries!.map(entry => `${entry.key}: ${plain(entry.value)}`).join(', ') : `${value.length} entries`
  return value.text && !value.text.startsWith('<') ? value.text : shortType(value.type)
}

export function changedValues(event: RunEvent): { name: string; before?: Value; after: Value }[] {
  return event.changed.flatMap(change => {
    const before = event.args.find(argument => argument.name === change.name)?.value
    const fields = (change.value.fields || []).map(field => ({ field, old: before?.fields?.find(other => other.name === field.name)?.value }))
      .filter(({ field, old }) => JSON.stringify(field.value) !== JSON.stringify(old))
    return before?.fields && fields.length ? fields.map(({ field, old }) => ({ name: `${change.name}.${field.name}`, before: old, after: field.value }))
      // A number or text cannot change in place, so a different one only means the function reused the name.
      : before && ['scalar', 'text'].includes(before.kind) ? [] : [{ name: change.name, before, after: change.value }]
  })
}

/** Name what one statement changed: the attributes of an object that differ from its last recorded state, or the variable itself. */
function changedParts(event: RunEvent, index: number): Named[] {
  const steps = event.lines || []
  return steps[index].changes.flatMap(change => {
    let before = event.args.find(argument => argument.name === change.name)?.value
    for (let earlier = index - 1; earlier >= 0; earlier--) {
      const found = steps[earlier].changes.find(other => other.name === change.name)
      if (found) { before = found.value; break }
    }
    if (!before?.fields || !change.value.fields || before.type !== change.value.type) return [change]
    const parts = change.value.fields.filter(field => JSON.stringify(field.value) !== JSON.stringify(before.fields!.find(old => old.name === field.name)?.value))
    return parts.length ? parts.map(part => ({ name: `${change.name}.${part.name}`, value: part.value })) : [change]
  })
}

/** Summarize one step for the source editor: what each line last changed, next to that line. */
export function lineNotes(event: RunEvent, source: Record<string, string>, images: string[]): LineNote[] {
  const steps = event.lines || []
  const lines = new Map<number, { changes: Named[]; runs: number }>()
  steps.forEach((step, index) => {
    const entry = lines.get(step.line) || { changes: [], runs: 0 }
    const changes = changedParts(event, index)
    lines.set(step.line, { changes: changes.length ? changes : entry.changes, runs: entry.runs + 1 })
  })
  const last = steps.at(-1)?.line
  return [...lines].flatMap(([line, { changes, runs }]) => {
    const returns = line === last && !event.linesTruncated && event.result && /^return\b/.test(source[line] || '')
    const text = returns ? `returns ${plain(event.result!)}` : changes.map(change => `${change.name} = ${plain(change.value)}`).join(',  ')
    if (!text) return []
    const image = (returns ? event.result! : changes.find(change => change.value.image != null)?.value)?.image
    const clipped = text.length > MAX_NOTE ? `${text.slice(0, MAX_NOTE - 1)}…` : text
    return [{ line, text: runs > 1 ? `${clipped}  (last of ${runs})` : clipped, image: image == null ? undefined : images[image] }]
  })
}
