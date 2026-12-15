import { token } from './api'
import type { Trial } from './types'

type Field = string | number | boolean | null | string[]
type Event = { type: string; at: number; data?: Record<string, Field> }

const FLUSH_DELAY = 2000
const MAX_BATCH = 200
const session = crypto.randomUUID()
const queue: Event[] = []
let enabled = false
let timer = 0

function flush(keepalive = false) {
  window.clearTimeout(timer)
  timer = 0
  while (queue.length) {
    const events = queue.splice(0, MAX_BATCH)
    void fetch('/api/log', {
      method: 'POST', keepalive, headers: { 'X-Threadline-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ session, events }),
    }).catch(() => undefined)
  }
}

/** Record one interaction event when the server keeps a study log. */
export function track(type: string, data?: Record<string, Field | undefined>) {
  if (!enabled) return
  const fields = data && Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) as Record<string, Field>
  queue.push({ type, at: Date.now(), ...(fields ? { data: fields } : {}) })
  if (queue.length >= MAX_BATCH) flush()
  else if (!timer) timer = window.setTimeout(() => flush(), FLUSH_DELAY)
}

/** Assigned sessions use the server's labels even if someone changes the address. */
export function startStudy(replay: boolean, trial?: Trial) {
  if (enabled) return
  enabled = true
  const query = new URLSearchParams(window.location.search)
  track('session', { session, iso: new Date().toISOString(), participant: trial?.participant ?? query.get('participant') ?? '',
    task: trial?.task ?? query.get('task') ?? '', condition: trial?.condition ?? query.get('condition') ?? '',
    replay, width: window.innerWidth, height: window.innerHeight })
  document.addEventListener('visibilitychange', () => {
    track(document.visibilityState === 'hidden' ? 'hidden' : 'visible')
    if (document.visibilityState === 'hidden') flush(true)
  })
  window.addEventListener('pagehide', () => flush(true))
}
