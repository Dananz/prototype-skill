// Send as I add, offered to a reviewer who keeps sending one comment at a time: after three sends
// in a row of a single comment, a drawer asks whether to turn it on. Not now asks again after ten
// more; a second Not now is final. Kept per browser, as the setting itself is.
import { useSyncExternalStore } from 'react'

const KEY = 'proto-live-nudge'
/** Single-comment sends in a row before the first ask, and before the ask after a Not now. */
const FIRST = 3, AGAIN = 10
type Saved = { streak: number; declined: number }
const read = (): Saved => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return { streak: Number(s?.streak) || 0, declined: Number(s?.declined) || 0 }
  } catch { return { streak: 0, declined: 0 } }
}
let saved = read()
let open = false
const listeners = new Set<() => void>()
const save = (next: Saved) => { saved = next; try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private window: this page only */ } }
const emit = () => listeners.forEach(l => l())

export const liveNudge = {
  isOpen: () => open,
  /** A batch of this many comments was sent with Send as I add off. */
  sent(count: number) {
    if (saved.declined >= 2) return
    const streak = count === 1 ? saved.streak + 1 : 0
    const due = streak >= (saved.declined ? AGAIN : FIRST)
    save({ ...saved, streak: due ? 0 : streak })
    if (due && !open) { open = true; emit() }
  },
  /** Not now (or the drawer swiped away): one more ask later, then none. */
  decline() { save({ streak: 0, declined: saved.declined + 1 }); open = false; emit() },
  /** Turned on: nothing to ask again. */
  accept() { save({ streak: 0, declined: 2 }); open = false; emit() },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
}
export const useLiveNudgeOpen = () => useSyncExternalStore(liveNudge.subscribe, liveNudge.isOpen)
