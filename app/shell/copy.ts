// Copy options: other words for a design's lines, offered when the user asks for other copy. A
// variant declares its lines (src/copy.ts, useCopy): an id, a label, and options whose first is
// the line as it reads today. It shows what this store says for each line, and marks the line's
// element `data-copy="<id>"` so the page's picker (comments/copy.tsx) can find it. Any component
// of the design may declare its own lines (the variant, a part in parts.tsx): the design's lines
// are all of theirs together, in the order the page shows them.
//
// The choices are the page's, not the design's: kept per session and variant ("today/C") by their
// words, so a hot reload (Claude editing the file) keeps them, and every place the variant is
// mounted (the stage, a lobby card) shows the same line. They live in the tab's sessionStorage: a
// reload keeps them, and each tab, so each shot `proto shoot` takes, starts from the design as
// written. A choice Claude has made the line's first option is done, so it goes; so does one whose
// words are no longer among the options. The user's own words stay until they are the first option.
// What was last sent to Claude for each line is kept the same way, beside them, so a reload neither
// sends a line twice nor forgets a change made since; it goes with its line's choice. Going back to
// today's words after other words went is a choice too (`back`), not none: when Claude's edit for
// the earlier words lands and reorders the options, the line still reads what the user went back
// to, and that is still there to send. Once Claude is done and copy mode closes, one that went
// goes, and one that never went is a plain choice again.

import { notify, shared } from './shared'

/** One line with options. options[0] is the line as it reads today. */
export type CopyLine = { id: string; label: string; options: string[]; settled?: boolean }
/** What was chosen for a line: one of its options, or the user's own words; `back` when it is the
 *  way back to today's words after others were sent. */
export type Choice = { text: string; own?: boolean; back?: boolean }
/** What was sent from one variant: the last batch, the words each line was last sent with, and
 *  every line sent (the bar names them while Claude answers). */
export type Sent = { batch: string; texts: Record<string, string>; ids: string[] }

// What comes back from sessionStorage is checked entry by entry (another tab's older shape, a hand
// edit): what doesn't fit is dropped, so it can never break the picker.
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const load = (key: string) => { try { const v = JSON.parse(sessionStorage.getItem(key) ?? '{}'); return isMap(v) ? v : {} } catch { return {} } }
const keep = <T>(map: Record<string, unknown>, fits: (v: unknown) => T | null) => Object.fromEntries(Object.entries(map).flatMap(([k, v]) => { const x = fits(v); return x ? [[k, x]] : [] })) as Record<string, T>
const choiceFits = (v: unknown): Choice | null => isMap(v) && typeof v.text === 'string' ? { text: v.text, ...(v.own === true ? { own: true } : {}), ...(v.back === true ? { back: true } : {}) } : null
const sentFits = (v: unknown): Sent | null => isMap(v) && typeof v.batch === 'string' && isMap(v.texts) && Array.isArray(v.ids)
  ? { batch: v.batch, texts: keep(v.texts, t => (typeof t === 'string' ? t : null)), ids: v.ids.filter((x): x is string => typeof x === 'string') }
  : null
// What a variant passes is taken as it comes, so a line without options or a label is skipped.
const clean = (list: unknown): CopyLine[] => (Array.isArray(list) ? list : []).filter(l => l && typeof l.id === 'string' && l.id && Array.isArray(l.options) && l.options.length && l.options.every((o: unknown) => typeof o === 'string'))
  .map(l => ({ id: l.id, label: typeof l.label === 'string' && l.label ? l.label : l.id, options: l.options, settled: l.settled === true }))
/** A choice still stands while it differs from the first option (or is the way back to it) and,
 *  unless it is the user's own, is one of the options. */
const stands = (line: CopyLine, c?: Choice | null): c is Choice => !!c && typeof c.text === 'string' && !!c.text.trim() && (c.text !== line.options[0] || !!c.back) && (!!c.own || line.options.includes(c.text))
// One store for a page and the page in its device view (shared.ts): the design in the frame shows
// and keeps the same choices as the stage.
export const copy = shared('copy', () => {
  // Per design: each component's lines (keyed by the component, so one declaring again replaces its
  // own), and all of them together, with the JSON that tells a real change from a re-render.
  const callers = new Map<Element, Map<unknown, CopyLine[]>>()
  const lines = new Map<Element, CopyLine[]>()
  const keys = new Map<Element, string>()
  const routes = new WeakMap<Element, string>()
  const subs = new Set<() => void>()
  let store = ''
  let saved: Record<string, Record<string, Choice>> = {}
  let went: Record<string, Sent> = {}
  // A preview while an option is pointed at: shown on that one design only, never kept.
  let peeked: { host: Element; id: string; text: string } | null = null
  // Words shown for now by the options panel (comments/options.tsx: holding to see the original, a
  // tile being drawn), any number of lines at once; never kept, never sent.
  const held = new Map<Element, Map<string, string>>()
  let version = 0

  const bump = () => { version++; notify(subs) }
  const persist = () => {
    try { sessionStorage.setItem(store, JSON.stringify(saved)); sessionStorage.setItem(`${store}-sent`, JSON.stringify(went)) } catch { /* private mode or full: they last until a reload */ }
  }

  /** The design's lines from all its components: a line two of them declare (a part used twice)
   *  counts once, and they follow the order their elements have in the design. True when that changed. */
  function merge(host: Element) {
    const seen = new Set<string>(), all: CopyLine[] = []
    for (const list of callers.get(host)?.values() ?? []) for (const line of list) if (!seen.has(line.id)) { seen.add(line.id); all.push(line) }
    const order = [...new Set([...host.querySelectorAll<HTMLElement>('[data-copy]')].map(el => el.dataset.copy))]
    const at = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i }
    all.sort((a, b) => at(a.id) - at(b.id))
    // No lines is no key: compared as an empty list, so declaring none again is no change (it was,
    // every time, and a design whose useCopy got [] re-rendered itself forever).
    const k = JSON.stringify(all)
    if ((keys.get(host) ?? '[]') === k) return false
    if (all.length) { lines.set(host, all); keys.set(host, k) } else { lines.delete(host); keys.delete(host) }
    return true
  }

  const copy = {
    /** Where the choices are kept: one key per session (proto-copy-<id>, and -sent for what was sent).
     *  Set once: the page in a device view, sharing this store, leaves it as the page set it. */
    configure(session: string) {
      if (store) return
      store = `proto-copy-${session}`
      saved = keep(load(store), v => (isMap(v) ? keep(v, choiceFits) : null))
      went = keep(load(`${store}-sent`), sentFits)
    },
    /** The variant a host is about to mount ("today/C"), set by the shell before it mounts. */
    bind(host: Element, route: string) { routes.set(host, route) },
    routeOf: (host: Element | null | undefined) => (host && routes.get(host)) || '',

    /** A component of the design mounted in host declares its lines (on every render); `caller` is
     *  that component, the same on each call. Choices the lines no longer allow are dropped here, as
     *  the design has the line (the first component to declare it), with what was sent for them; a
     *  line nobody declares right now keeps its choice. Only a real change re-renders the designs. */
    set(host: Element, caller: unknown, list: CopyLine[]) {
      const next = clean(list)
      let mine = callers.get(host)
      if (!mine) callers.set(host, mine = new Map())
      mine.set(caller, next)
      const changed = merge(host)
      const route = copy.routeOf(host), kept = saved[route], ids = new Set(next.map(l => l.id))
      const gone = copy.of(host).filter(line => ids.has(line.id) && kept?.[line.id] && !stands(line, kept[line.id]))
      for (const line of gone) { delete kept![line.id]; delete went[route]?.texts?.[line.id] }
      if (kept && !Object.keys(kept).length) delete saved[route]
      if (gone.length) persist()
      if (changed || gone.length) bump()
    },
    /** The component unmounted: its lines go with it. */
    drop(host: Element, caller: unknown) {
      const mine = callers.get(host)
      if (!mine?.delete(caller)) return
      if (!mine.size) callers.delete(host)
      if (peeked?.host === host && !callers.has(host)) peeked = null
      if (!callers.has(host)) held.delete(host)
      if (merge(host)) bump()
    },
    of: (host: Element | null | undefined) => (host && lines.get(host)) || [],

    /** What to show for each line: a preview, else the choice, else today's words. Pure, so a design
     *  can call it while it renders, before its lines are declared. */
    texts(host: Element | null | undefined, list: CopyLine[]) {
      const mine = host ? saved[copy.routeOf(host)] : undefined
      const out: Record<string, string> = {}
      for (const line of clean(list)) {
        const c = mine?.[line.id]
        const h = host ? held.get(host)?.get(line.id) : undefined
        out[line.id] = h ?? (peeked && peeked.host === host && peeked.id === line.id ? peeked.text : stands(line, c) ? c.text : line.options[0])
      }
      return out
    },
    /** The choice that stands for a line of the design in host, if any. */
    choiceOf(host: Element | null | undefined, id: string): Choice | null {
      const line = copy.of(host).find(l => l.id === id), c = host ? saved[copy.routeOf(host)]?.[id] : undefined
      return line && stands(line, c) ? { text: c.text, ...(c.own ? { own: true } : {}), ...(c.back ? { back: true } : {}) } : null
    },
    /** Lines of the design in host that read other than today, with what they read. */
    changed: (host: Element | null | undefined) => copy.of(host).flatMap(line => { const c = copy.choiceOf(host, line.id); return c && c.text !== line.options[0] ? [{ line, choice: c }] : [] }),
    /** Choose for a line: an option, the user's own words, or null for today's. */
    choose(host: Element, id: string, choice: Choice | null) {
      const route = copy.routeOf(host), line = copy.of(host).find(l => l.id === id)
      if (!route || !line) return
      const text = choice?.text.trim() || line.options[0], sentAs = went[route]?.texts?.[id]
      // Own words that match an option are that option; today's words, after others were sent, are
      // the way back to them.
      const c: Choice = { text, ...(choice?.own && !line.options.includes(text) ? { own: true } : {}), ...(text === line.options[0] && sentAs !== undefined && sentAs !== text ? { back: true } : {}) }
      const mine = saved[route] ??= {}
      if (stands(line, c)) mine[id] = c
      else delete mine[id]
      if (!Object.keys(mine).length) delete saved[route]
      persist()
      bump()
    },
    /** What was last sent from a variant, if anything since copy mode last closed after Claude's answer. */
    sentOf: (route: string): Sent | null => went[route] ?? null,
    /** A batch went: each line's words as sent. */
    sent(route: string, batch: string, texts: Record<string, string>) {
      const w = went[route]
      went[route] = { batch, texts: { ...w?.texts, ...texts }, ids: [...new Set([...w?.ids ?? [], ...Object.keys(texts)])] }
      persist()
      bump()
    },
    /** Claude is done with what was sent, and copy mode closed: the bar starts over. */
    unsend(route: string) {
      const w = went[route]
      if (!w) return
      // A way back that went is done with it; one that never went has nothing left to go back from,
      // so it is a plain choice again (gone while its words are the first option).
      const mine = saved[route]
      for (const [id, c] of Object.entries(mine ?? {})) {
        if (c.back && w.texts?.[id] === c.text) delete mine![id]
        else if (c.back) delete c.back
      }
      if (mine && !Object.keys(mine).length) delete saved[route]
      delete went[route]
      persist()
      bump()
    },
    /** Show other words on a line for now (pointing at an option), or stop (null). */
    peek(host: Element, id: string, text: string | null) {
      if (text === null ? !peeked : peeked?.host === host && peeked.id === id && peeked.text === text) return
      peeked = text === null ? null : { host, id, text }
      bump()
    },
    /** Show words on a line for now, over a preview and a choice, or stop (null). Several lines may
     *  be held at once; nothing is kept or sent. */
    hold(host: Element, id: string, text: string | null) {
      const mine = held.get(host)
      if ((mine?.get(id) ?? null) === text) return
      if (text === null) { mine!.delete(id); if (!mine!.size) held.delete(host) }
      else if (mine) mine.set(id, text)
      else held.set(host, new Map([[id, text]]))
      bump()
    },
    subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } },
    /** Bumped on every change: what a design re-renders on. */
    version: () => version,
  }
  return copy
})
