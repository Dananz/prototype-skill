// Project servers use different ports. A host-only cookie spans those ports in this
// browser, while drafts and the rest of the comment store stay with their project.
import { useSyncExternalStore } from 'react'

const KEY = 'proto-live-nudge', LIVE = 'proto-comments-live'
const FIRST = 3, AGAIN = 10
// Until the reviewer explicitly sets the switch, only count manual sends and dismissals.
type Saved = { live?: boolean; streak: number; declined: number }
const choice = (live: boolean): Saved => ({ live, streak: 0, declined: 2 })
const progress = (s: Partial<Saved> | null): Saved => ({
  streak: Math.max(0, Math.min(AGAIN - 1, Number(s?.streak) || 0)),
  declined: Math.max(0, Math.min(2, Number(s?.declined) || 0)),
})
let saved: Saved = { streak: 0, declined: 0 }
const save = (next: Saved) => {
  saved = next
  try {
    document.cookie = `${KEY}=${encodeURIComponent(JSON.stringify(next))}; Path=/; Max-Age=34560000; SameSite=Strict`
  } catch { /* fall back to this port */ }
  try {
    if (next.live !== undefined) localStorage.setItem(LIVE, next.live ? '1' : '0')
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch { /* this page only if both stores are blocked */ }
  return next
}
const read = (): Saved => {
  let shared: Saved | undefined
  try {
    const entry = document.cookie.split('; ').find(c => c.startsWith(KEY + '='))
    if (entry) {
      const s = JSON.parse(decodeURIComponent(entry.slice(KEY.length + 1)))
      if (typeof s?.live === 'boolean') return choice(s.live)
      shared = progress(s)
    }
  } catch { /* missing or unreadable cookie */ }
  // Carry forward a choice from an older project, even if a fresh port has already
  // counted a send. A shared switch setting always wins over an old local one.
  try {
    const live = localStorage.getItem(LIVE)
    if (live === '1' || live === '0') return save(choice(live === '1'))
    const local = progress(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
    if (local.declined > (shared?.declined ?? 0) || (!shared && local.streak)) return save(local)
  } catch { /* no local history */ }
  return shared ?? saved
}

let open = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())
const close = () => { if (open) { open = false; emit() } }

export const liveNudge = {
  isOpen: () => open,
  refresh() {
    const next = read()
    if (next.live !== undefined || next.declined > saved.declined) close()
    saved = next
    return next.live ?? false
  },
  setLive(on: boolean) { save(choice(on)); close() },
  /** A batch of this many comments was sent with Send as I add off. */
  sent(count: number) {
    const current = read()
    if (current.declined >= 2) return
    const streak = count === 1 ? current.streak + 1 : 0
    const due = streak >= (current.declined ? AGAIN : FIRST)
    save({ ...current, streak: due ? 0 : streak })
    if (due && !open) { open = true; emit() }
  },
  /** Not now (or the drawer swiped away): one more ask later, then none. */
  decline() {
    const current = read()
    if (current.declined < 2) save({ streak: 0, declined: current.declined + 1 })
    close()
  },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
}
export const useLiveNudgeOpen = () => useSyncExternalStore(liveNudge.subscribe, liveNudge.isOpen)
