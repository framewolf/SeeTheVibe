import type { GraphLocation } from './types'

export const token = document.querySelector<HTMLMetaElement>('meta[name="threadline-token"]')?.content || ''
const example = new URLSearchParams(location.search).get('example')

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'X-Threadline-Token': token, ...(example ? { 'X-SeeTheVibe-Example': example } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'The workspace request failed.')
  return data as T
}

export function graphUrl(location: GraphLocation) {
  const query = new URLSearchParams({ scope: location.scope, level: location.level })
  if (location.file) query.set('file', location.file)
  return `graph?${query.toString()}`
}
