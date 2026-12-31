// The comment layer's state, outside React so the shell's string-built chrome (the bar's button,
// the sidebar's counts, the pill) can read it and the two React roots (over the stage, in the
// rail) share it. Drafts and the unfinished comment are kept in localStorage per session, so a
// refresh (or the shell reloading itself) loses nothing.
import { useSyncExternalStore } from 'react'
import type { Inbox } from '../shell'
import type { CState, Held, Item, State } from './types'

type Saved = { items: Item[]; held: Held | null }
// Send as I add is the reviewer's way of working, not one session's: kept per browser.
const LIVE_KEY = 'proto-comments-live'
const readLive = () => { try { return localStorage.getItem(LIVE_KEY) === '1' } catch { return false } }

export function createStore(sessionId: string) {
  const key = `proto-comments-${sessionId}`
  const read = (): Saved => {
    try {
      const s = JSON.parse(localStorage.getItem(key) ?? 'null')
      return { items: Array.isArray(s?.items) ? s.items : [], held: s?.held ?? null }
    } catch { return { items: [], held: null } }
  }
  const saved = read()
  let state: State = { items: saved.items, held: saved.held, card: null, replies: {}, mode: { kind: 'idle' }, active: null, nudge: 0, pendingTag: null, place: null, scope: null, sheet: false, island: false, sending: false, wholeFocus: false, focusAsk: false, wholeTag: false, inspected: false, tagOwner: null, wholePicked: null, chosen: null, chosenOff: [], live: readLive(), error: '' }
  const listeners = new Set<() => void>()
  let timer = 0
  const persist = () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      const write = (s: Saved) => localStorage.setItem(key, JSON.stringify(s))
      try { write({ items: state.items, held: state.held }) } catch {
        // Over quota (screenshots are data URLs): keep the words, drop the pictures.
        try { write({ items: state.items.map(({ shot, shots, ...i }) => i), held: state.held && (({ shot, shots, ...h }) => h)(state.held) }) } catch { /* nothing more to do */ }
      }
    }, 250)
  }
  // The list hides the unfinished comment while its editor is open. Keep that snapshot
  // stable for draft-only edits, but always publish the full state and persist as usual.
  let list = state
  const store = {
    get: () => state,
    getList: () => list,
    set(patch: Partial<State> | ((s: State) => Partial<State>)) {
      const next = typeof patch === 'function' ? patch(state) : patch
      const keep = next.items !== undefined || next.held !== undefined
      state = { ...state, ...next }
      if (state.mode.kind !== 'compose') list = state
      else if (next.held === undefined || Object.keys(next).length !== 1) list = { ...state, held: null }
      if (keep) persist()
      if (next.live !== undefined) try { localStorage.setItem(LIVE_KEY, next.live ? '1' : '0') } catch { /* private window: on for this page only */ }
      listeners.forEach(l => l())
    },
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
  }
  return store
}
export type Store = ReturnType<typeof createStore>

export function useStore(store: Store, view: 'list' | 'editor' = 'list'): State {
  // A hot reload can leave the previous store instance mounted.
  return useSyncExternalStore(store.subscribe, view === 'editor' ? store.get : store.getList ?? store.get)
}

/**
 * A comment and the follow-ups answering Claude's replies to it, in the order they were written:
 * the thread the list shows as one row, whose state is its last turn's.
 */
export const threadOf = (items: Item[], root: Item): Item[] => [root, ...items.filter(i => i.re?.id === root.id).sort((a, b) => a.at - b.at)]
/** A thread's first comment: a follow-up whose comment is gone (deleted from another tab) stands on its own. */
export const isRoot = (items: Item[], i: Item) => !i.re || !items.some(x => x.id === i.re!.id)

/** What became of a sent comment, from the inbox the server keeps. */
export type Said = { text: string; by: 'claude' | 'codex' | 'agent'; at?: string }
export function progress(item: Item, inbox?: Inbox): { state: CState; reply: Said | null; lost?: boolean } {
  if (!item.sent) return { state: 'draft', reply: null }
  // Until the first status arrives there is nothing to say but that it was sent.
  if (!inbox) return { state: 'sent', reply: null }
  const b = inbox.batches.find(x => x.id === item.sent!.batch)
  // A batch the server no longer lists is an old one, long since answered.
  if (!b) return { state: 'done', reply: null }
  const c = b.comments.find(x => x.n === item.sent!.i)
  const said = c?.reply ?? b.reply
  const reply = said ? { text: said.text, by: said.by ?? 'claude', at: said.at } : null
  if (c?.done) return { state: 'done', reply }
  // lost: the session that took it ended before it was answered, so "Claude is on it" would be false.
  return { state: b.state === 'sent' ? 'sent' : 'seen', reply, ...(b.state === 'lost' ? { lost: true } : {}) }
}
