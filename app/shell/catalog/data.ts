import { useSyncExternalStore } from 'react'
import { post } from '../transport'
import type { Proto } from '../shell'

export type Token = { name: string; value: string; kind: string; dark: boolean }
export type Entry = {
  id: string; name: string; app: string; status: 'existing' | 'planned' | 'copied'
  file: string | null; source: string | null; preview: string | null; story: string | null
  version: string; exported: string; props: string[]; from?: string; bytes: number; lines: number; uses: string[]
}
export type App = { app: string; entries: Entry[]; tokens: Token[] }
export const prefix = '__catalog-'
export const componentId = (slug = '') => slug.startsWith(prefix) ? slug.slice(prefix.length) : ''

// A stage-only subject. Never enters the prototype registry, gallery, picks or shares.
export function componentSubject(slug: string): Proto | undefined {
  const id = componentId(slug)
  if (!/^[\w-]+(?:\.[a-f0-9]{12})?$/.test(id)) return
  const title = titles.get(id) ?? id.split('.')[0]
  return { id: slug, title, kind: 'web', ask: '', created: '', archived: false, also: [], favorites: [],
    screen: [0, 0], about: {}, states: [], variants: [{ id: 'A', name: title, file: '/src/protos/' + slug + '/A.tsx', load: async () => null }] }
}

export async function request<T>(op: string, id?: string): Promise<T> {
  const response = await post('catalog', { op, id })
  if (!response.ok) throw Error('catalog')
  return response.json()
}
// The sidebar, stage and inspector share one poll while any of them is open.
const titles = new Map<string, string>()
let snapshot: { apps: App[] | null; failed: boolean } = { apps: null, failed: false }
const listeners = new Set<() => void>()
let timer: number, pending = false, previous = ''
async function update() {
  if (document.hidden || pending) return
  pending = true
  try {
    const apps = await request<App[]>('list')
    const next = JSON.stringify(apps)
    if (previous === next && !snapshot.failed) return
    previous = next
    titles.clear()
    for (const app of apps) for (const entry of app.entries) titles.set(entry.id, entry.name)
    snapshot = { apps, failed: false }
  } catch {
    snapshot = { ...snapshot, failed: true }
  } finally { pending = false }
  listeners.forEach(f => f())
}
function subscribe(f: () => void) {
  listeners.add(f)
  if (listeners.size === 1) {
    void update()
    timer = window.setInterval(update, 6000)
    document.addEventListener('visibilitychange', update)
  }
  return () => {
    listeners.delete(f)
    if (!listeners.size) {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }
}
const idle = () => () => {}
export function useCatalog(active: boolean) {
  return useSyncExternalStore(active ? subscribe : idle, () => snapshot)
}
