// Sketch mode: the user rearranges a variant's own elements by hand (moves, resizes, copies, hides,
// reorders and recolors them), then asks the agent to build a new variant from the arrangement.
// The variant itself never changes: the sketch is drawn over it (stage.ts), kept as a draft in this
// browser while the user works, and sent as a `sketch` action with pictures of the variant before
// and after (references/sketch.md says what the agent does with it).
//
// It is opened from a variant's menu (comments/decide.tsx), on desktop and phone. While it is on,
// commenting and the copy picker are off, and the design hears no pointer or key (comments.busy()).
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode, type PointerEvent as RPointerEvent } from 'react'
import { Menu } from '@base-ui/react/menu'
import { Popover } from '@base-ui/react/popover'
import { uiBox } from '../portals'
import { useNarrow } from '../comments/options'
import { flexDrag } from './flex'
import { DragMode } from './drag-mode'
import { PhoneBar } from './phone'
import { t, tn } from '../i18n'
import type { Host } from '../comments/ctx'
import { climb } from '../comments/dom'
import { Icon, PRIMARY } from '../comments/ui'
import type { Store } from '../comments/store'
import { variantRef } from '../variants'
import { adopt, attach, commit, changed, countParts, cut, cutAway, draftKey, inside, duplicate, duplicateAll, empty, group as saveGroup, hide, history, lift, order, payload, place, readDraft, recolor, redo, remove, removeAll, restore, roots, setOf, shift, tidy, undo, ungroup, unhide, type Box, type El, type History, type Item, type Size, type Sketch } from './model'
import { capture, colorsOf, createStage, designAt, drawsBox, elOf, findEl, holesOf, inkRect, itemAtPoint, outerSvg, partAt, rootOf, scaleOf, svgPart, targetsOf, toPage, unseenShape } from './stage'
import { snapEdges, snapMove, type Gap, type Guide } from './guides'


/**
 * What is selected: one of the sketch's items, or an element of the design not lifted yet. A part of a
 * moved group (entered with a double-click) names the group it is shown in (`inside`). Several at
 * once (a box dragged around them, or Shift+click) are `items` and `els`: they move, copy and hide
 * together, each as its own item. Ctrl+G saves them as a group (the items' `set`): a click on one of
 * them selects them all again.
 */
type One = { item: string } | { el: El }
type Many = { items: string[]; els: El[] }
type Sel = { item: string } | { el: El; inside?: string } | Many | null
const stageSize = (mount: HTMLElement | null): Size | null => {
  if (!mount) return null
  const root = rootOf(mount)
  if (root === mount) return null
  // A picture outside the artboard can add scrollbars. Measure the source layout without them.
  const layer = mount.querySelector<HTMLElement>(':scope > [data-sketch-layer]')
  const display = layer?.style.display ?? ''
  if (layer?.childElementCount) layer.style.display = 'none'
  const { offsetWidth: w, offsetHeight: h } = root
  if (layer?.childElementCount) layer.style.display = display
  return w > 0 && h > 0 ? { w, h } : null
}
const isMany = (s: Sel): s is Many => !!s && 'items' in s
/** The members of a selection, one by one (a part chosen inside a group is not one of several). */
const membersOf = (s: Sel): One[] => !s ? [] : isMany(s) ? [...s.items.map(item => ({ item })), ...s.els.map(el => ({ el }))]
  : 'item' in s ? [s] : s.inside ? [] : [{ el: s.el }]
// What a drawing holds that draws nothing on its own (and the text of its tooltips).
const NOT_PARTS = new Set(['defs', 'clippath', 'mask', 'pattern', 'marker', 'symbol', 'lineargradient', 'radialgradient', 'filter', 'title', 'desc', 'style', 'script', 'metadata'])
const keyOf = (o: One) => 'item' in o ? o.item : `el:${o.el.selector}`
/** A list of members as a selection: none, one, or several. */
const selOf = (list: One[]): Sel => {
  const seen = new Set<string>(), all = list.filter(o => !seen.has(keyOf(o)) && !!seen.add(keyOf(o)))
  if (!all.length) return null
  if (all.length === 1) return all[0]
  return { items: all.flatMap(o => 'item' in o ? [o.item] : []), els: all.flatMap(o => 'el' in o ? [o.el] : []) }
}
export type SketchState = {
  absolute: boolean
  on: boolean
  /** Left with Done: the sketch stays drawn on the variant (not editable) until Edit or Show original. */
  kept: boolean
  proto: string; variant: string
  h: History
  sel: Sel
  /** Items of the draft that no longer match their element (the variant changed since). */
  lost: number
  sending: boolean
  error: string
  /** The note box under the bar, before Build sends. */
  asking: boolean
  /** Just sent: the bar says so for a moment. */
  sent: boolean
  /**
   * A variant can have several sketches, to compare layouts: the one on screen (`slot`, from 1) and
   * all of them (`slots`, the one on screen among them even while it is empty).
   */
  slot: number
  slots: number[]
}

export function createSketch(host: Host, comments: Store, sessionId: string, stopOthers: () => void) {
  let state: SketchState = { absolute: false, on: false, kept: false, proto: '', variant: '', h: history(), sel: null, lost: 0, sending: false, error: '', asking: false, sent: false, slot: 1, slots: [1] }
  const listeners = new Set<() => void>()
  const stage = createStage()
  const set = (patch: Partial<SketchState>) => { state = { ...state, ...patch }; listeners.forEach(l => l()) }
  const route = () => `${state.proto}/${state.variant}`
  const mount = () => {
    const m = host.mount()
    return m && m.dataset.route === route() ? m : m?.querySelector<HTMLElement>(`[data-mount][data-route="${route()}"]`) ?? (m && !m.dataset.route ? m : null)
  }
  // Sketch 1 is kept where a variant's one sketch always was; sketch 2 and on next to it.
  const slotKey = (r: string, n: number) => n === 1 ? draftKey(sessionId, r) : `${draftKey(sessionId, r)}#${n}`
  /** The sketches of a variant kept in this browser, by number. */
  const storedSlots = (r: string): number[] => {
    const base = draftKey(sessionId, r), found: number[] = []
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        const n = k === base ? 1 : k?.startsWith(`${base}#`) ? Number(k.slice(base.length + 1)) : NaN
        if (Number.isInteger(n) && n >= 1 && readDraft(localStorage.getItem(k!))) found.push(n)
      }
    } catch { /* storage unavailable */ }
    return found.sort((a, b) => a - b)
  }
  const waiting = (r: string, n: number) => !!comments.get().inbox?.batches.some(b => b.comments.some(c => c.route === r && c.action === 'sketch' && (c.slot ?? 1) === n && !c.done && !c.withdrawn))
  // The sketch last open on each variant, opened again by Edit and Continue sketch.
  const lastSlot = new Map<string, number>()
  const save = () => {
    try {
      const key = slotKey(route(), state.slot)
      const size = stageSize(mount())
      if (!countParts(state.h.now)) localStorage.removeItem(key)
      else if (size) localStorage.setItem(key, JSON.stringify({ ...state.h.now, stage: size }))
    } catch { /* storage blocked: the sketch lasts while the page does */ }
  }
  let opening = 0
  const locked = () => state.sending || state.sent
  let picking: { base: History; lifted: History['now']; id: string } | null = null
  // The last color the picker sent, drawn at the next frame (`recolorFlush`).
  let tinting: [string, string] | null = null, tintFrame = 0
  const draw = () => { const m = mount(); if (m && (state.on || state.kept)) stage.show(m, state.h.now) }
  /** One edit, as one step of undo. */
  const apply = (h: History, sel?: Sel) => {
    if (locked()) return
    // A saved group left with one part (the others hidden or gone) is no group.
    const now = tidy(h.now)
    if (now !== h.now) h = { ...h, now }
    if (countParts(h.now) > 200) { set({ error: t('A sketch holds up to 200 parts.') }); return }
    set({ h, ...(sel !== undefined ? { sel } : {}), error: '' }); save(); draw() }

  const api = {
    get: () => state,
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
    stage,
    mount,
    draw,
    /**
     * Opens sketch mode on a variant (the one on screen), with its draft if there is one: the sketch
     * last open on it, or `slot`. `view` shows it as Done leaves it, not edited.
     */
    start(proto: string, variant: string, { slot, view = false }: { slot?: number; view?: boolean } = {}) {
      if (state.sending) return
      stopOthers()
      if (state.on || state.kept) api.stop()
      const r = `${proto}/${variant}`, stored = storedSlots(r), last = lastSlot.get(r)
      let n = slot ?? (last && stored.includes(last) ? last : stored[0] ?? 1)
      // With none kept, a new one: not one already sent and waiting (its draft went with it).
      if (slot === undefined && !stored.length) while (waiting(r, n)) n++
      lastSlot.set(r, n)
      set({ on: !view, kept: view, proto, variant, sel: null, error: '', asking: false, sent: false, lost: 0, h: history(), slot: n, slots: [...new Set([...stored, n])].sort((a, b) => a - b) })
      let draft: ReturnType<typeof readDraft> = null
      try { draft = readDraft(localStorage.getItem(slotKey(r, n))) } catch { /* none */ }
      draw()
      if (!draft) return
      // The variant may still be loading (opened from another variant's menu): wait for its elements
      // for up to a second. Until then nothing is restored, and the stored draft is left alone.
      const was = ++opening, d = draft
      let tries = 0
      const attempt = () => {
        if (!(state.on || state.kept) || opening !== was || state.h.past.length || countParts(state.h.now)) return
        const m = mount(), size = stageSize(m)
        const result = m && size ? restore(d, size, el => {
          const node = findEl(m, el)
          return node ? elOf(m, node) : null
        }) : null
        if ((!result || result.lost) && ++tries < 60) { requestAnimationFrame(attempt); return }
        if (!result) return
        set({ h: history(result.sketch), lost: result.lost })
        draw()
      }
      attempt()
    },
    /** Leaves sketch mode and shows the variant as it is; the draft stays for next time. */
    stop() {
      if (!state.on && !state.kept) return
      opening++
      picking = null
      stage.clear(mount())
      set({ on: false, kept: false, sel: null, asking: false, error: '' })
    },
    /** Done: leaves editing, and the sketch stays drawn on the variant (the draft is kept as it is). */
    done() {
      if (!state.on || locked()) return
      if (!changed(state.h.now)) { api.stop(); return }
      set({ on: false, kept: true, sel: null, asking: false, error: '' })
      draw()
    },
    resume(asking = false) {
      if (state.kept && !locked()) set({ on: true, kept: false, asking })
    },
    /** Shows another sketch of the variant, edited or as Done left it, as the one on screen is. */
    open(slot: number) {
      if ((!state.on && !state.kept) || locked() || slot === state.slot) return
      api.recolorEnd()
      api.start(state.proto, state.variant, { slot, view: state.kept })
    },
    /** A new sketch of the variant, blank or a copy of the one on screen, opened to edit. */
    add(copy: boolean) {
      if (!state.on || locked()) return
      api.recolorEnd()
      // Past every sketch there is, and every one sent and waiting (its draft went with it).
      let n = Math.max(...state.slots, ...storedSlots(route())) + 1
      while (waiting(route(), n)) n++
      lastSlot.set(route(), n)
      set({ slot: n, slots: [...state.slots, n], h: history(copy ? state.h.now : undefined), sel: null, lost: 0, asking: false, error: '' })
      save()
      draw()
    },
    /** Whether a variant has a sketch kept from before (Decide says Continue sketch). */
    hasDraft(proto: string, variant: string): boolean {
      if (state.proto === proto && state.variant === variant && (state.on || state.kept) && countParts(state.h.now)) return true
      return storedSlots(`${proto}/${variant}`).length > 0
    },
    /** Leaves sketch mode and forgets the draft: the variant shows as it is. */
    cancel() {
      if (locked()) return
      set({ h: history() })
      save()
      api.stop()
    },
    escape(): boolean {
      if (!state.on) return false
      if (locked()) return true
      if (state.asking) { set({ asking: false }); return true }
      // Inside a group, Esc goes back out to the whole group first.
      if (state.sel && 'el' in state.sel && state.sel.inside) { set({ sel: { item: state.sel.inside } }); return true }
      if (state.sel) { set({ sel: null }); return true }
      api.done()
      return true
    },
    setAbsolute(absolute: boolean) { if (!locked()) set({ absolute, error: '' }) },
    noLayout() { set({ error: t('No layout slot here. Choose Absolute to move freely.') }) },
    select(sel: Sel) { if (!locked()) set({ sel, error: '' }) },
    /** The moved group the selection is a part of: a part picked inside it, or one put back in it. */
    groupOf(sel: Sel): Item | null {
      // A part picked among several has no `inside` kept: the group drawing it is found again.
      const id = !sel || isMany(sel) ? undefined : 'el' in sel ? sel.inside ?? api.holder(sel.el)?.id : state.h.now.items.find(i => i.id === sel.item)?.in
      return id ? state.h.now.items.find(i => i.id === id && i.kind !== 'hide') ?? null : null
    },
    /** The item for the selection, lifting a selected element first (one undo step with what follows). */
    liftSel(h: History = state.h): [History, string | null] {
      const s = state.sel
      if (locked() || !s || isMany(s)) return [h, null]
      if ('item' in s) return [h, s.item]
      // A part picked in a moved group stays in it (moves with it), as one dragged and dropped there does.
      const g = api.groupOf(s)
      const [next, id] = api.lift(h.now, s.el, g)
      return [{ ...h, now: g ? attach(next, id, g.id) : next }, id]
    },
    /**
     * The end of a drag: one undo step. `group` is where a dropped part now belongs: a group's id
     * (in it again), null (on its own), or left out to keep it as it was (a resize).
     */
    move(id: string, base: History, group?: string | null) {
      const placed = state.h.now
      const h = commit(base, group === undefined ? placed : attach(placed, id, group ?? undefined))
      apply(h, { item: id })
    },
    /**
     * The items for a selection of several, lifting its design elements first (with what follows, one
     * undo step); null when that would pass the cap.
     */
    liftMany(now: Sketch = state.h.now): [Sketch, string[]] | null {
      const s = state.sel
      if (locked() || !isMany(s)) return null
      if (now.items.length + s.els.length > 200) { set({ error: t('A sketch holds up to 200 parts.') }); return null }
      const ids = [...s.items]
      for (const el of s.els) {
        // A part of a moved group starts where the group's picture shows it, and stays in the group.
        const g = api.holder(el, now)
        const [n, id] = api.lift(now, el, g)
        now = g ? attach(n, id, g.id) : n
        ids.push(id)
      }
      return [now, ids]
    },
    /**
     * Lifts an element (see the model's `lift`); what was lifted from inside it before stays drawn
     * over it, and moves with it where it still sits on it (`adopt`).
     */
    lift(now: Sketch, el: El, group?: Item | null): [Sketch, string] {
      // A part of a copy is another copy, of the part; the design's element stays where it is.
      const part = group?.kind === 'copy' ? cut(now, el, group, api.holds(el)) : null
      if (part) return part
      const fresh = !now.items.some(i => i.kind !== 'copy' && i.kind !== 'hide' && i.el.selector === el.selector)
      const [next, id] = lift(now, el, group)
      const m = mount(), node = fresh && m ? findEl(m, el) : null
      if (!node) return [next, id]
      return [adopt(next, id, o => { const n = findEl(m!, o.el); return !!n && n !== node && node.contains(n) }), id]
    },
    /** Whether an element is inside `el` in the design; none when `el` is not found (the model then goes by boxes). */
    holds(el: El): ((o: El) => boolean) | undefined {
      const m = mount(), node = m && findEl(m, el)
      if (!node) return undefined
      return o => { const n = findEl(m!, o); return n ? n !== node && node.contains(n) : false }
    },
    /** The moved group an element is drawn in, if any: the innermost lifted element holding it. */
    holder(el: El, now: Sketch = state.h.now): Item | null {
      const m = mount(), node = m && findEl(m, el)
      if (!node) return null
      let best: Item | null = null, bestNode: HTMLElement | null = null
      for (const it of now.items) {
        if (it.kind !== 'move' || !it.to) continue
        const n = findEl(m!, it.el)
        if (n && n !== node && n.contains(node) && (!bestNode || bestNode.contains(n))) { best = it; bestNode = n }
      }
      return best
    },
    /** Selects several (or one, or none). */
    pick(list: One[]) { if (!locked()) set({ sel: selOf(list), error: '' }) },
    /** The end of a drag of several: one undo step. */
    settle(base: History, now: Sketch, sel: Sel) { apply(commit(base, now), sel) },
    /** While dragging: drawn at once, one undo step when the drag ends (`move`). */
    live(id: string, to: Box, from: Sketch) { api.liveNow(place(from, id, to)) },
    /** Drawn at once, with no undo step of its own (the drag's end makes the step). */
    liveNow(now: History['now']) { if (locked()) return; state = { ...state, h: { ...state.h, now } }; listeners.forEach(l => l()); draw() },
    nudge(dx: number, dy: number) {
      const many = api.liftMany()
      if (many) { apply(commit(state.h, shift(many[0], many[1], dx, dy)), { items: many[1], els: [] }); return }
      if (isMany(state.sel)) return
      const [h, id] = api.liftSel()
      const it = id ? h.now.items.find(i => i.id === id) : undefined
      if (!it?.to) return
      apply(commit(state.h, place(h.now, id!, { ...it.to, x: it.to.x + dx, y: it.to.y + dy })), { item: id! })
    },
    duplicate() {
      const many = api.liftMany()
      if (many) { const [next, made] = duplicateAll(...many); if (made.length) apply(commit(state.h, next), selOf(made.map(item => ({ item })))); return }
      if (isMany(state.sel)) return
      const [h, id] = api.liftSel()
      if (!id) return
      const [next, nid] = duplicate(h.now, id)
      if (nid) apply(commit(state.h, next), { item: nid })
    },
    hide() {
      const s = state.sel
      if (!s) return
      if (isMany(s)) { apply(commit(state.h, s.els.reduce((n, el) => hide(n, el)[0], removeAll(state.h.now, s.items))), null); return }
      // A part picked in a copy is taken out of the copy only: the design keeps it.
      const copy = 'el' in s ? api.groupOf(s) : null
      const away = copy?.kind === 'copy' && 'el' in s ? cutAway(state.h.now, s.el, copy, api.holds(s.el)) : null
      apply(commit(state.h, away ?? ('item' in s ? remove(state.h.now, s.item) : hide(state.h.now, s.el)[0])), null)
    },
    unhide(id: string) { apply(commit(state.h, unhide(state.h.now, id))) },
    /** Saves several selected as one group (Ctrl+G), lifting its design elements first: one undo step. */
    group() {
      const many = api.liftMany()
      if (!many) return
      const next = saveGroup(...many)
      if (next !== many[0]) apply(commit(state.h, next), { items: setOf(next, many[1][0]).length > 1 ? setOf(next, many[1][0]) : many[1], els: [] })
    },
    /** Breaks up the saved groups the selection is in (Ctrl+Shift+G); the parts stay selected. */
    ungroup() {
      const s = state.sel
      const ids = isMany(s) ? s.items : s && 'item' in s ? [s.item] : []
      const next = ungroup(state.h.now, ids)
      if (next !== state.h.now) apply(commit(state.h, next))
    },
    /** The saved group the selection is, if it is exactly one. */
    savedOf(sel: Sel): string | null {
      if (!isMany(sel) || sel.els.length) return null
      const sets = new Set(sel.items.map(id => state.h.now.items.find(i => i.id === id)?.set))
      const [set] = sets
      return sets.size === 1 && set && state.h.now.items.filter(i => i.set === set && i.kind !== 'hide').length === sel.items.length ? set : null
    },
    /** Whether the selection has a part of a saved group in it. */
    inSaved(sel: Sel): boolean {
      const ids = isMany(sel) ? sel.items : sel && 'item' in sel ? [sel.item] : []
      return ids.some(id => !!state.h.now.items.find(i => i.id === id)?.set)
    },
    order(dir: 1 | -1) {
      const [h, id] = api.liftSel()
      if (id) apply(commit(state.h, order(h.now, id, dir)), { item: id })
    },
    recolor(from: string, to: string) {
      const [h, id] = api.liftSel()
      if (id) apply(commit(state.h, recolor(h.now, id, from, to)), { item: id })
    },
    /** While the color picker moves: drawn, no undo step. `recolorEnd` makes the one step. */
    recolorLive(from: string, to: string) {
      if (locked()) return
      // The picker can close with no change event (back to the color it opened with): a pick left from
      // then is not this one when the selection or the history moved on since.
      const sel = state.sel
      if (picking && (state.h.past !== picking.base.past || !(sel && 'item' in sel && sel.item === picking.id))) {
        // Ending it selects its element again (or nothing): this pick is for what is selected now.
        if (state.h.past === picking.base.past) { api.recolorEnd(); set({ sel }) }
        else picking = null
      }
      if (!picking) {
        const [h, id] = api.liftSel()
        if (!id) return
        picking = { base: state.h, lifted: h.now, id }
        // Lifted and selected at once, so the next input of this pick finds it as it left it.
        if (h.now !== state.h.now) api.liveNow(h.now)
        if (!(state.sel && 'item' in state.sel && state.sel.item === id)) set({ sel: { item: id } })
      }
      // The picker sends many inputs a frame: only the last one in a frame is drawn.
      tinting = [from, to]
      tintFrame ||= requestAnimationFrame(api.recolorFlush)
    },
    recolorFlush() {
      cancelAnimationFrame(tintFrame); tintFrame = 0
      const p = picking, c = tinting
      tinting = null
      if (!p || !c) return
      api.liveNow(recolor(p.lifted, p.id, c[0], c[1]))
      if (!(state.sel && 'item' in state.sel && state.sel.item === p.id)) set({ sel: { item: p.id } })
    },
    recolorEnd() {
      api.recolorFlush()
      const p = picking
      picking = null
      if (p && state.h.now !== p.lifted) apply(commit(p.base, state.h.now), { item: p.id })
      // No color changed: the lift made for the pick is taken back.
      else if (p && p.lifted !== p.base.now && state.h.past === p.base.past) { api.liveNow(p.base.now); set({ sel: null }) }
    },
    parent() {
      const s = state.sel, m = mount()
      if (locked() || !s || !('el' in s) || !m) return
      const node = findEl(m, s.el), up = node && climb(m, node)
      // Climbing out of a part reaches its group again.
      const group = api.groupOf(s), groupNode = group && findEl(m, group.el)
      if (group && groupNode && (!up || up === groupNode || !groupNode.contains(up))) { set({ sel: { item: group.id } }); return }
      const el = up && elOf(m, up)
      if (el) set({ sel: { el, ...(group ? { inside: group.id } : {}) } })
    },
    undo() { apply(undo(state.h), null) },
    redo() { apply(redo(state.h), null) },
    reset() { apply(commit(state.h, empty()), null) },
    ask(on: boolean) { if (!locked()) set({ asking: on, error: '' }) },
    /** Sends the sketch: pictures of the variant before and after, and its items. */
    async send(note: string) {
      const m = mount(), size = stageSize(m)
      if (!m || !size || locked() || !state.on || !changed(state.h.now)) return
      api.recolorEnd()
      const requestRoute = route(), slot = state.slot, key = slotKey(requestRoute, slot), v = variantRef(null, state.variant)
      const which = slot > 1 ? `sketch ${slot}` : 'sketch'
      const sketch = payload(state.h.now, size, el => {
        const n = findEl(m, el)
        return n ? elOf(m, n)?.rect : undefined
      })
      const words = note.trim()
      const active = () => state.on && route() === requestRoute && mount() === m
      set({ sending: true, error: '' })
      try {
        const dark = host.dark()
        const viewport = { w: innerWidth, h: innerHeight, phone: innerWidth < 640 }
        stage.pause(true, m)
        // Stops the send when the page changed under the pictures. Leaving Sketch mode or the variant is the
        // user's own choice and needs no word; a reload of the variant (an edit landing) would otherwise drop
        // the send without a sign, so it says so. The draft stays in storage either way, ready to send again.
        const gone = () => {
          if (active()) return false
          const reloaded = state.on && route() === requestRoute
          set({ sending: false, error: reloaded ? t('The page reloaded while sending. Press Build from sketch again.') : '' })
          return true
        }
        const before = await capture(m, dark).finally(() => stage.pause(false, m))
        if (gone()) return
        const after = await capture(m, dark)
        if (gone()) return
        await host.send({
          theme: dark ? 'dark' : 'light',
          viewport,
          comments: [{
            route: requestRoute, action: 'sketch', ...(slot > 1 ? { slot } : {}),
            text: words ? `Build a new variant from my ${which} of ${v}: ${words}` : `Build a new variant from my ${which} of ${v}`,
            sketch,
            images: [before && { dataUrl: before, name: 'before.png' }, after && { dataUrl: after, name: 'after.png' }].filter(Boolean) as { dataUrl: string; name: string }[],
          }],
        })
        try { localStorage.removeItem(key) } catch { /* storage unavailable */ }
        if (!state.on || route() !== requestRoute) { set({ sending: false }); return }
        set({ h: history(), sending: false, asking: false, sent: true })
        stage.clear(m)
        const sentAt = opening
        window.setTimeout(() => { if (opening === sentAt && state.sent) { set({ sent: false }); api.stop() } }, 1800)
      } catch (e) {
        set({ sending: false, error: e instanceof Error ? e.message : t('Could not send') })
      }
    },
    listening: () => !!comments.get().inbox?.listening,
    /** Whether the sketch on screen waits with the agent (each sketch one at a time, like the other requests). */
    pending: () => waiting(route(), state.slot),
  }
  return api
}
export type SketchApi = ReturnType<typeof createSketch>

const useSketch = (api: SketchApi) => useSyncExternalStore(api.subscribe, api.get)

/** A frame: the overlay's boxes follow the design as it scrolls or the page resizes. */
function useFrame(on: boolean, api: SketchApi, layer: HTMLElement) {
  const [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!on) return
    let id = 0
    let previousMount: HTMLElement | null = null
    let previous: number[] = []
    let selected: Sel = null
    let nodes: HTMLElement[] = []
    const loop = () => {
      const m = api.mount(), l = layer.getBoundingClientRect(), sel = api.get().sel
      if (m !== previousMount || sel !== selected || nodes.some(n => !n.isConnected)) {
        selected = sel
        const els = isMany(sel) ? sel.els : sel && 'el' in sel ? [sel.el] : []
        nodes = m ? els.flatMap(el => { const node = findEl(m, el); return node ? [node] : [] }) : []
      }
      const root = m && rootOf(m), b = m && toPage(m, { x: 0, y: 0, w: 1, h: 1 })
      const next = b && root ? [l.x, l.y, l.width, l.height, b.x, b.y, b.w, root.offsetWidth, root.offsetHeight] : []
      for (const node of nodes) {
        const r = node.getBoundingClientRect()
        next.push(r.x, r.y, r.width, r.height)
      }
      if (m !== previousMount || next.length !== previous.length || next.some((n, k) => n !== previous[k])) {
        previous = next
        previousMount = m
        tick()
      }
      id = requestAnimationFrame(loop)
    }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [on, api, layer])
}

// Corners scale (keeping the shape unless Shift is held); the middle of an edge changes one side only.
const HANDLES = ['nw', 'ne', 'sw', 'se', 'n', 'e', 's', 'w'] as const
type Handle = typeof HANDLES[number]
const HANDLE_AT: Record<Handle, string> = {
  nw: '-left-[5px] -top-[5px] cursor-nwse-resize', se: '-bottom-[5px] -right-[5px] cursor-nwse-resize',
  ne: '-right-[5px] -top-[5px] cursor-nesw-resize', sw: '-bottom-[5px] -left-[5px] cursor-nesw-resize',
  n: '-top-[5px] left-1/2 -translate-x-1/2 cursor-ns-resize', s: '-bottom-[5px] left-1/2 -translate-x-1/2 cursor-ns-resize',
  e: '-right-[5px] top-1/2 -translate-y-1/2 cursor-ew-resize', w: '-left-[5px] top-1/2 -translate-y-1/2 cursor-ew-resize',
}

/**
 * Over the stage while sketching: the outline on what the pointer is on, the selection with its
 * corner handles, and the bar. It takes every pointer over the stage, so the design hears none.
 */
export function SketchLayer({ api, host }: { api: SketchApi; host: Host }) {
  const s = useSketch(api)
  const narrow = useNarrow()
  const header = narrow ? host.layer.closest('[data-zone]')?.parentElement?.querySelector<HTMLElement>('[data-sketch-header]') : null
  const [multi, setMulti] = useState(false)
  const pan = useRef<{ x: number; y: number; moved: boolean; scrollers: HTMLElement[] } | null>(null)
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    if (!s.on || !narrow) { setMulti(false); setDragging(false) }
  }, [s.on, narrow])
  useFrame(s.on, api, host.layer)
  const over = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<Box | null>(null)
  const hoverFrame = useRef(0)
  const hoverPoint = useRef<{ x: number; y: number; inside: boolean } | null>(null)
  const clearHoverFrame = () => {
    cancelAnimationFrame(hoverFrame.current)
    hoverFrame.current = 0
    hoverPoint.current = null
  }
  useEffect(() => clearHoverFrame, [s.on])
  const [drop, setDrop] = useState<Item | null>(null)
  // The box dragged around parts to select them (on the layer, in px).
  const [band, setBand] = useState<Box | null>(null)
  // Smart guides while dragging: the lines a picture snapped to, and gaps shown equal (variant px).
  const [guides, setGuides] = useState<{ guides: Guide[]; gaps: Gap[] } | null>(null)
  const drag = useRef<{
    id: string | null; el: El | null; inside?: Item | null; start: { x: number; y: number }; from: Box | null; base: History; handle: Handle | null; moved: boolean; k: number
    /** Dragging a box to select (`add`: to what is selected; `toggle`: what a Shift+click with no drag adds or takes out). */
    box?: { toggle: One | null; was: One[] }
    flex?: ReturnType<typeof flexDrag>
    preview?: Sketch
    lifted?: Sketch
    /** Dragging a selection of several: `pick` is what a click with no drag selects alone. */
    many?: { pick: One[]; lifted: Sketch | null; ids: string[] }
    /** What a dragged picture lines up with, found once per drag (variant px). */
    targets?: Box[]
  } | null>(null)
  useEffect(() => () => {
    drag.current?.flex?.clear()
    drag.current = null
    pan.current = null
  }, [s.on])
  // The boxes the pictures in `ids` (and what moves with them) can line up with: the other pictures
  // and what the design shows (a copy's own original included: lining a copy up with it is common).
  const targetsFor = (now: Sketch, ids: string[]): Box[] => {
    const moving = new Set(ids)
    for (let grew = true; grew;) {
      grew = false
      for (const i of now.items) if (i.in && moving.has(i.in) && !moving.has(i.id)) { moving.add(i.id); grew = true }
    }
    const mnt = api.mount()
    return [...now.items.filter(i => i.kind !== 'hide' && i.to && !moving.has(i.id)).map(i => i.to!), ...(mnt ? targetsOf(mnt, new Set()) : [])]
  }
  const showGuides = (g: { guides: Guide[]; gaps: Gap[] } | null) => setGuides(g && (g.guides.length || g.gaps.length) ? { guides: g.guides, gaps: g.gaps } : null)

  // The canvas still moves while sketching, as it does outside: the middle button drags it and
  // Ctrl + wheel zooms at the pointer (view/gestures.ts), a plain wheel scrolls it. The overlay is
  // over the canvas, so those are handed to the canvas's own area.
  useEffect(() => {
    const o = over.current
    if (!s.on || !o) return
    const area = () => document.querySelector<HTMLElement>('[data-view-area]')
    const wheel = (e: WheelEvent) => {
      const a = area()
      e.preventDefault()
      if (!a || api.get().sending) return
      if (e.ctrlKey || e.metaKey) a.dispatchEvent(new WheelEvent('wheel', { deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, clientX: e.clientX, clientY: e.clientY, ctrlKey: true, bubbles: true, cancelable: true }))
      else a.scrollBy({ left: e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, top: e.shiftKey && !e.deltaX ? 0 : e.deltaY })
    }
    const middle = (e: PointerEvent) => {
      const a = area()
      if (e.button !== 1 || e.pointerType !== 'mouse' || !a || api.get().sending) return
      e.preventDefault(); e.stopPropagation()
      setHover(null)
      // The area takes the pointer from here (it captures it), so the drag's moves go to it.
      a.dispatchEvent(new PointerEvent('pointerdown', { pointerId: e.pointerId, pointerType: 'mouse', isPrimary: e.isPrimary, button: 1, buttons: e.buttons, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true }))
    }
    // No autoscroll and no middle click on what is under the overlay.
    const hush = (e: MouseEvent) => { if (e.button === 1) e.preventDefault() }
    o.addEventListener('wheel', wheel, { passive: false })
    o.addEventListener('pointerdown', middle, true)
    o.addEventListener('mousedown', hush); o.addEventListener('auxclick', hush)
    return () => {
      o.removeEventListener('wheel', wheel)
      o.removeEventListener('pointerdown', middle, true)
      o.removeEventListener('mousedown', hush); o.removeEventListener('auxclick', hush)
    }
  }, [s.on, api])

  // Keys while sketching, before the shell and the design get them.
  useEffect(() => {
    if (!s.on) return
    const key = (e: KeyboardEvent) => {
      // Keys typed in a field, or in a dialog the shell opened over the stage, are theirs.
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=dialog], [role=menu], [role=listbox]')
      if (typing || e.defaultPrevented) return
      const mod = e.metaKey || e.ctrlKey
      const step = e.shiftKey ? 10 : 1
      const go = (f: () => void) => { e.preventDefault(); e.stopPropagation(); if (!api.get().sending && !api.get().sent) f() }
      // A letter with Ctrl is matched by the key's place too: in another layout (Hebrew, say) G types
      // another letter, and the browser's own Ctrl+G (find) would take it. A Latin layout's own letter
      // wins (AZERTY's Z is where QWERTY has W).
      const letter = (l: string) => /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() === l : e.code === `Key${l.toUpperCase()}`
      if (e.key === 'Escape') return go(() => api.escape())
      if (mod && letter('z')) return go(() => e.shiftKey ? api.redo() : api.undo())
      if (mod && letter('y')) return go(() => api.redo())
      if (mod && letter('d')) return go(() => api.duplicate())
      if (mod && letter('g')) return go(() => e.shiftKey ? api.ungroup() : api.group())
      if (!api.get().sel) return
      if (e.key === 'ArrowLeft') return go(() => api.nudge(-step, 0))
      if (e.key === 'ArrowRight') return go(() => api.nudge(step, 0))
      if (e.key === 'ArrowUp') return go(() => api.nudge(0, -step))
      if (e.key === 'ArrowDown') return go(() => api.nudge(0, step))
      if (e.key === 'Delete' || e.key === 'Backspace') return go(() => api.hide())
      if (e.key === ']') return go(() => api.order(1))
      if (e.key === '[') return go(() => api.order(-1))
    }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [s.on, api])

  if (s.kept && header) return <PhoneBar api={api} s={s} header={header} />
  if (s.kept) return (
    <div data-sketch-kept role="status" className="pointer-events-auto absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-black/10 bg-white p-1 text-zinc-900 shadow-lg shadow-black/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100">
      <span className="flex items-center gap-1.5 px-2 text-[13px] font-semibold"><Icon name="sketch" className="size-4" />{s.slots.length > 1 ? t('Sketch') : t('Your sketch')}</span>
      <Slots api={api} s={s} edit={false} />
      <button data-sketch-edit className="h-8 rounded-lg px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10" onClick={() => api.start(s.proto, s.variant)}>{t('Edit sketch')}</button>
      <button data-sketch-original className="h-8 rounded-lg px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10" onClick={() => api.stop()} title={t('Show the variant as it is; the sketch is kept for next time')}>{t('Show original')}</button>
    </div>
  )
  if (!s.on) return null
  const m = api.mount()
  if (!m) return null
  const L = host.layer.getBoundingClientRect()
  const local = (b: Box): Box => ({ x: b.x - L.left, y: b.y - L.top, w: b.w, h: b.h })
  // What an element draws (not its whole box: a row that only lays out panels is as wide as them).
  const pageBoxOfEl = (el: HTMLElement): Box => {
    const r = inkRect(el) ?? el.getBoundingClientRect(), frame = el.ownerDocument !== document ? el.ownerDocument.defaultView?.frameElement as HTMLElement | null : null
    if (!frame) return { x: r.left, y: r.top, w: r.width, h: r.height }
    const o = frame.getBoundingClientRect(), f = o.width / (frame.offsetWidth || 1)
    return { x: o.left + r.left * f, y: o.top + r.top * f, w: r.width * f, h: r.height * f }
  }
  // What is under a page point: a picture of the sketch first, then the design.
  // The element of the page under a page point, under the sketch's own layer.
  const rawAt = (x: number, y: number): Element | null => {
    const v = host.view?.()
    if (v?.at) return v.at(x, y)?.el ?? null
    const o = over.current
    if (o) o.style.pointerEvents = 'none'
    try { return document.elementFromPoint(x, y) } finally { if (o) o.style.pointerEvents = '' }
  }
  const under = (x: number, y: number): { item: Item } | { node: HTMLElement; el: El } | null => {
    const it = itemAtPoint(api.get().h.now.items, m, x, y)
    if (it) return { item: it }
    const node = designAt(m, rawAt(x, y))
    if (!node) return null
    const elOfNode = elOf(m, node)
    return elOfNode ? { node, el: elOfNode } : null
  }
  const selItem = s.sel && !isMany(s.sel) && 'item' in s.sel ? s.h.now.items.find(i => i.id === (s.sel as { item: string }).item) ?? null : null
  const group = api.groupOf(s.sel)
  const selBox: Box | null = selItem?.to ? local(toPage(m, selItem.to))
    : s.sel && !isMany(s.sel) && 'el' in s.sel ? group ? local(toPage(m, inside(group, s.sel.el.rect)))
      : (() => { const n = findEl(m, (s.sel as { el: El }).el); return n ? local(pageBoxOfEl(n)) : null })()
    : null
  // The group a part is chosen in: Ctrl+click goes in (a double-click too, `dbl`), and a click stays
  // in while a part of it is selected.
  const enter = (it: Item, e: { ctrlKey: boolean; metaKey: boolean }) =>
    it.kind !== 'hide' && (e.ctrlKey || e.metaKey || api.groupOf(api.get().sel)?.id === it.id)
  // A double-click on a moved group goes in, to the part under the pointer. (A pointerdown carries no
  // click count in Chrome, so this is the dblclick that follows the second click.)
  // The part picked now in a group, if any: a double-click goes on into it.
  const pickedIn = (it: Item) => { const sel = api.get().sel; return sel && !isMany(sel) && 'el' in sel && sel.inside === it.id ? findEl(m, sel.el) : null }
  const dbl = (e: { clientX: number; clientY: number }) => {
    if (api.get().sending || api.get().sent) return
    const it = itemAtPoint(api.get().h.now.items, m, e.clientX, e.clientY)
    // In a drawing on the design (an <svg>, which a click picks with what it is in), a double-click
    // picks the drawing alone, and then the part of it under the pointer, and on into that part.
    if (!it) {
      const raw = rawAt(e.clientX, e.clientY)
      if (!raw || raw.namespaceURI !== 'http://www.w3.org/2000/svg' || !designAt(m, raw)) return
      const sel = api.get().sel, top = outerSvg(raw)
      const now = sel && !isMany(sel) && 'el' in sel && !sel.inside ? findEl(m, sel.el) : null
      const el = elOf(m, (now && now.namespaceURI === 'http://www.w3.org/2000/svg' && now.contains(raw) ? svgPart(raw, now) : top) as HTMLElement)
      if (el) api.select({ el })
      return
    }
    if (it.kind === 'hide') return
    const sel = api.get().sel, chosen = !!sel && !isMany(sel) && ('item' in sel ? sel.item === it.id : sel.inside === it.id)
    // A part put back in its group (or a copy's) is its own picture: going in selects it, and once it
    // is selected, a double-click goes on into it.
    if (it.in && !chosen) { api.select({ item: it.id }); return }
    // One of a saved group (Ctrl+G) selected as the whole group: a double-click picks that one.
    if (it.set && setOf(api.get().h.now, it.id).length > 1 && !chosen) { api.select({ item: it.id }); return }
    const part = partAt(m, it, e.clientX, e.clientY, holes(it), pickedIn(it), true)
    const el = part && elOf(m, part)
    if (el) api.select({ el, inside: it.id })
  }
  const label = (el: El) => {
    const name = el.component ?? `<${el.tag}>`, text = el.text.trim().replace(/\s+/g, ' ')
    return text ? `${name} “${text.length > 24 ? text.slice(0, 23) + '…' : text}”` : name
  }
  const selEl = selItem?.el ?? (s.sel && !isMany(s.sel) && 'el' in s.sel ? s.sel.el : null)
  // Where each of several selected parts is, on the layer.
  const manyBoxes: Box[] = isMany(s.sel) ? [
    ...s.sel.items.flatMap(id => { const it = s.h.now.items.find(i => i.id === id); return it?.to ? [local(toPage(m, it.to))] : [] }),
    ...s.sel.els.flatMap(el => {
      // A part of a moved group is where the group's picture shows it, not where the design has it.
      const g = api.holder(el), n = findEl(m, el)
      return g ? [local(toPage(m, inside(g, el.rect)))] : n ? [local(pageBoxOfEl(n))] : []
    }),
  ] : []
  // What a plain click on `hit` selects: a part put back in a group is the group (see `down`).
  const oneOf = (hit: { item: Item } | { node: HTMLElement; el: El }): One => {
    if ('item' in hit) {
      const g = hit.item.in ? s.h.now.items.find(i => i.id === hit.item.in && i.kind !== 'hide' && i.to) : undefined
      return { item: (g ?? hit.item).id }
    }
    const { el } = hit, had = s.h.now.items.find(i => i.kind !== 'copy' && i.el.selector === el.selector && i.kind !== 'hide')
    return had ? { item: had.id } : { el }
  }
  /**
   * What a box dragged on the page (page px) selects: the pictures wholly in it, and the outermost
   * design elements wholly in it (never one with a part of it, nor what was lifted or hidden).
   */
  const inBox = (r: Box): One[] => {
    const holds = (b: Box) => b.w > 0 && b.h > 0 && b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h
    const meets = (b: Box) => b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y
    const now = s.h.now.items.filter(i => i.kind !== 'hide' && i.to && holds(toPage(m, i.to)))
    const out: One[] = roots(s.h.now, now.map(i => i.id)).map(item => ({ item }))
    const skip = taken()
    const html = (c: Element) => c.namespaceURI === 'http://www.w3.org/1999/xhtml'
    // A row that only lays out components (it draws nothing, has no text of its own, and each child
    // is another component's) is not a part: its components are picked instead.
    const layout = (c: HTMLElement) => {
      const kids = [...c.children].filter(html) as HTMLElement[], own = elOf(m, c)?.component
      return !!own && kids.length > 1 && !drawsBox(c) && ![...c.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())
        && kids.every(k => { const kc = elOf(m, k)?.component; return !!kc && kc !== own })
    }
    // In a drawing, its parts too: a box inside a chart picks the dots and labels it holds.
    const svg = (c: Element) => c.namespaceURI === 'http://www.w3.org/2000/svg' && !NOT_PARTS.has(c.tagName.toLowerCase())
    const walk = (e: Element, box: (c: Element) => Box) => {
      for (const c of e.children) {
        if (!(html(c) || svg(c)) || skip.has(c) || c.hasAttribute('data-sketch-layer') || unseenShape(c)) continue
        const b = box(c)
        const el = holds(b) && (svg(c) || !layout(c as HTMLElement)) && elOf(m, c as HTMLElement)
        if (el) out.push({ el })
        else if (meets(b) || !b.w || !b.h) walk(c, box)
      }
    }
    walk(rootOf(m), c => pageBoxOfEl(c as HTMLElement))
    // A moved group the box only partly covers: the parts of it the box holds, where its picture
    // shows them (they stay in the group, as a part picked in it does).
    for (const it of s.h.now.items) {
      const pb = it.kind === 'move' && it.to ? toPage(m, it.to) : null, node = pb && !holds(pb) && meets(pb) ? findEl(m, it.el) : null
      if (!pb || !node) continue
      const o = pageBoxOfEl(node), sx = pb.w / (o.w || 1), sy = pb.h / (o.h || 1)
      walk(node, c => { const q = pageBoxOfEl(c as HTMLElement); return { x: pb.x + (q.x - o.x) * sx, y: pb.y + (q.y - o.y) * sy, w: q.w * sx, h: q.h * sy } })
    }
    return out
  }
  // The box around a picture, or around all of its saved group (what a click on it selects).
  const around = (it: Item): Box => {
    const bs = setOf(s.h.now, it.id).flatMap(id => { const b = s.h.now.items.find(i => i.id === id)?.to; return b ? [b] : [] })
    const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y))
    return bs.length > 1 ? { x, y, w: Math.max(...bs.map(b => b.x + b.w)) - x, h: Math.max(...bs.map(b => b.y + b.h)) - y } : it.to!
  }
  // A part of a saved group comes with the rest of it.
  const widen = (list: One[]): One[] => list.flatMap((o): One[] => 'item' in o ? setOf(api.get().h.now, o.item).map(item => ({ item })) : [o])
  // Selects several. A design element inside another one selected goes with it already, so it is left out.
  const pickAll = (all: One[]) => {
    const list = widen(all)
    const nodeOf = (o: One) => { const el = 'el' in o ? o.el : s.h.now.items.find(i => i.id === o.item && i.kind !== 'copy')?.el; return el ? findEl(m, el) : null }
    const nodes = list.map(nodeOf)
    api.pick(list.filter((o, n) => !('el' in o) || !nodes.some((p, j) => j !== n && p && nodes[n] && p !== nodes[n] && p.contains(nodes[n]!))))
  }
  // A part of a box selection that is in a group (the group not with it) is itself, not its group.
  // A part of a drawing, or of a moved group's picture, selected among several is found by the point
  // (`x`, `y`): a click on it picks what it is in.
  const memberAt = (hit: { item: Item } | { node: HTMLElement; el: El }, sel: Sel, x?: number, y?: number): One | null => {
    const list = membersOf(sel), one = oneOf(hit)
    if ('item' in hit && list.some(o => 'item' in o && o.item === hit.item.id)) return { item: hit.item.id }
    if (list.some(o => keyOf(o) === keyOf(one))) return one
    if (x === undefined || y === undefined || !isMany(sel)) return null
    const raw = 'item' in hit ? null : rawAt(x, y)
    return sel.els.flatMap((el): One[] => {
      const g = api.holder(el), n = findEl(m, el)
      if (!n) return []
      if (g) { const b = toPage(m, inside(g, el.rect)); return 'item' in hit && hit.item.id === g.id && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h ? [{ el }] : [] }
      return raw && n.contains(raw) ? [{ el }] : []
    }).at(-1) ?? null
  }
  // The design nodes of lifted or hidden items: their spots in a group's picture are empty.
  const taken = () => new Set(s.h.now.items.filter(i => i.kind !== 'copy').map(i => findEl(m, i.el)).filter(Boolean) as Element[])
  // What a group's picture draws empty: a moved group, what was lifted off the design; a copy, its own holes.
  const holes = (it: Item) => it.kind === 'copy' ? holesOf(api.get().h.now.items, m, it) : taken()
  // The moved group a dragged part would go back in: one whose element holds the part's, under its centre.
  const dropOf = (id: string, not: Set<string> = new Set()): Item | null => {
    const now = api.get().h.now.items, it = now.find(i => i.id === id)
    const node = it && it.kind !== 'hide' && it.to ? findEl(m, it.el) : null
    if (!it?.to || !node) return null
    const cx = it.to.x + it.to.w / 2, cy = it.to.y + it.to.h / 2
    return now.filter(g => g.kind !== 'hide' && g.id !== id && !not.has(g.id) && g.to && cx >= g.to.x && cx <= g.to.x + g.to.w && cy >= g.to.y && cy <= g.to.y + g.to.h)
      .filter(g => { const n = findEl(m, g.el); return !!n && n !== node && n.contains(node) })
      .sort((a, b) => b.z - a.z)[0] ?? null
  }

  const down = (e: RPointerEvent, handle: Handle | null = null) => {
    if (e.button !== 0 || (e.pointerType === 'touch' && !e.isPrimary)) return
    e.preventDefault(); e.stopPropagation()
    if (api.get().sending || api.get().sent) return
    clearHoverFrame()
    over.current?.setPointerCapture(e.pointerId)
    pan.current = null
    if (header && e.pointerType === 'touch' && !handle && !multi) {
      const x = e.clientX - L.left, y = e.clientY - L.top
      const selected = (selBox ? [selBox] : manyBoxes).some(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
      // Outside the selection a swipe should reach the rest of the design. Defer picking
      // until release so a scroll never lifts a part or adds a step to the undo stack.
      if (!selected) {
        const scrollers: HTMLElement[] = []
        for (let n: Element | null = rawAt(e.clientX, e.clientY) ?? m; n; n = n.parentElement) {
          if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY)) scrollers.push(n as HTMLElement)
        }
        const doc = m.ownerDocument.scrollingElement
        if (doc && doc !== document.scrollingElement) scrollers.push(doc as HTMLElement)
        const area = document.querySelector<HTMLElement>('[data-view-area]')
        if (area && !scrollers.includes(area)) scrollers.push(area)
        pan.current = { x: e.clientX, y: e.clientY, moved: false, scrollers }
        return
      }
    }
    begin(e, handle)
  }
  const begin = (e: RPointerEvent, handle: Handle | null) => {
    const k = scaleOf(m).k
    if (handle && selItem) {
      drag.current = { id: selItem.id, el: null, start: { x: e.clientX, y: e.clientY }, from: { ...selItem.to! }, base: s.h, handle, moved: false, k }
      return
    }
    if (handle && s.sel && 'el' in s.sel) {
      drag.current = { id: null, el: s.sel.el, inside: group, start: { x: e.clientX, y: e.clientY }, from: null, base: s.h, handle, moved: false, k }
      return
    }
    const hit = under(e.clientX, e.clientY)
    const start = { x: e.clientX, y: e.clientY }
    // Shift: a box dragged from anywhere selects what it holds, in place of what was selected (even
    // on a selected element); a Shift+click adds or takes out one part. On the page around the
    // design, a box dragged does the same.
    const add = e.shiftKey || (!!header && multi)
    if (add || !hit) {
      if (!add) api.select(null)
      const was = api.get().sel
      drag.current = { id: null, el: null, start, from: null, base: s.h, handle: null, moved: false, k, box: { toggle: hit ? memberAt(hit, was, e.clientX, e.clientY) ?? oneOf(hit) : null, was: membersOf(was) } }
      return
    }
    // On one of several selected, a drag moves them all; a click with no drag selects it alone.
    const sel = api.get().sel, one = isMany(sel) && !(e.ctrlKey || e.metaKey) ? memberAt(hit, sel, e.clientX, e.clientY) : null
    // A selected flex card can be dragged by its children, including its label.
    if (header && e.pointerType === 'touch' && sel && 'el' in sel && !sel.inside && !('item' in hit)) {
      const parent = findEl(m, sel.el)
      if (parent?.contains(hit.node) && parent !== hit.node && !s.absolute) {
        drag.current = { id: null, el: sel.el, start, from: null, base: s.h, handle: null, moved: false, k }
        return
      }
    }
    if (one) {
      drag.current = { id: null, el: null, start, from: null, base: s.h, handle: null, moved: false, k, many: { pick: widen([one]), lifted: null, ids: [] } }
      return
    }
    // A part of a drawing picked by a double-click (`dbl`) stays picked, and a drag moves it, while
    // the pointer is on it: a click alone picks the drawing with what it is in.
    if (!('item' in hit) && sel && !isMany(sel) && 'el' in sel && !sel.inside) {
      const n = findEl(m, sel.el), raw = rawAt(e.clientX, e.clientY)
      if (n && raw && n !== hit.node && hit.node.contains(n) && n.contains(raw)) {
        drag.current = { id: null, el: sel.el, start, from: null, base: s.h, handle: null, moved: false, k }
        return
      }
    }
    if ('item' in hit && enter(hit.item, e)) {
      // A part of a moved group: chosen where the group's picture shows it.
      const part = partAt(m, hit.item, e.clientX, e.clientY, holes(hit.item), pickedIn(hit.item))
      const el = part && elOf(m, part)
      if (el) {
        api.select({ el, inside: hit.item.id })
        drag.current = { id: null, el, inside: hit.item, start: { x: e.clientX, y: e.clientY }, from: null, base: s.h, handle: null, moved: false, k }
        return
      }
    }
    if ('item' in hit) {
      // A part put back in a group is the group again, unless the group is the one being worked in or
      // the part is in a saved group (Ctrl+G), which was asked for by name.
      const g = hit.item.in && !hit.item.set && !(e.ctrlKey || e.metaKey) && api.groupOf(api.get().sel)?.id !== hit.item.in ? s.h.now.items.find(i => i.id === hit.item.in) : undefined
      const it = g?.to ? g : hit.item
      // One of a saved group selects the whole group (Ctrl+click: that one alone), and a drag moves it.
      const mates = e.ctrlKey || e.metaKey ? [it.id] : setOf(s.h.now, it.id)
      if (mates.length > 1) {
        const list = mates.map(item => ({ item }))
        api.pick(list)
        drag.current = { id: null, el: null, start, from: null, base: s.h, handle: null, moved: false, k, many: { pick: list, lifted: null, ids: [] } }
        return
      }
      api.select({ item: it.id })
      drag.current = { id: it.id, el: null, start: { x: e.clientX, y: e.clientY }, from: { ...it.to! }, base: s.h, handle: null, moved: false, k }
    } else {
      const { el } = hit
      const had = s.h.now.items.find(i => i.kind !== 'copy' && i.el.selector === el.selector)
      api.select(had && had.kind !== 'hide' ? { item: had.id } : { el })
      drag.current = { id: had && had.kind !== 'hide' ? had.id : null, el: had && had.kind !== 'hide' ? null : el, start: { x: e.clientX, y: e.clientY }, from: had?.to ? { ...had.to } : null, base: s.h, handle: null, moved: false, k }
    }
  }
  const move = (e: RPointerEvent) => {
    if (e.pointerType === 'touch' && !e.isPrimary) return
    const p = pan.current
    if (p) {
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 7) return
      if (!p.moved) api.select(null)
      p.moved = true
      let dy = p.y - e.clientY
      p.y = e.clientY
      for (const node of p.scrollers) {
        const was = node.scrollTop
        node.scrollTop += dy
        dy -= node.scrollTop - was
        if (Math.abs(dy) < 1) break
      }
      return
    }
    if (api.get().sending || api.get().sent) return
    const d = drag.current
    if (!d) {
      if (e.pointerType === 'touch') return
      hoverPoint.current = { x: e.clientX, y: e.clientY, inside: e.ctrlKey || e.metaKey }
      if (hoverFrame.current) return
      hoverFrame.current = requestAnimationFrame(() => {
        hoverFrame.current = 0
        const p = hoverPoint.current
        if (!p || api.get().sending || api.get().sent) return
        const hit = under(p.x, p.y)
        const part = hit && 'item' in hit && hit.item.kind !== 'hide' && (group?.id === hit.item.id || p.inside) ? partAt(m, hit.item, p.x, p.y, holes(hit.item)) : null
        const el = part && elOf(m, part)
        setHover(hit ? local('item' in hit ? toPage(m, el ? inside(hit.item, el.rect) : around(hit.item)) : pageBoxOfEl(hit.node)) : null)
      })
      return
    }
    const dx = (e.clientX - d.start.x) / d.k, dy = (e.clientY - d.start.y) / d.k
    if (!d.moved && Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) < (e.pointerType === 'touch' ? 6 : 3)) return
    if (header && !d.moved) setDragging(true)
    if (d.box) {
      // The box replaces what was selected: the old selection goes as soon as it starts.
      if (!d.moved) api.select(null)
      d.moved = true
      setHover(null)
      setBand(local({ x: Math.min(d.start.x, e.clientX), y: Math.min(d.start.y, e.clientY), w: Math.abs(e.clientX - d.start.x), h: Math.abs(e.clientY - d.start.y) }))
      return
    }
    // Only the explicit mode switch may lift a drag. Neither Alt, a missed target nor
    // leaving the parent changes the meaning of this gesture.
    if (!d.moved && !api.get().absolute) {
      const picked = d.many?.pick[0], sel = api.get().sel
      const original = (id: string) => d.base.now.items.find(i => i.id === id && i.kind === 'move' && !i.in)?.el
      const members = d.many && isMany(sel) ? membersOf(sel) : []
      const siblings = members.map(o => 'el' in o ? o.el : original(o.item)).filter((el): el is El => !!el)
      const el = picked ? ('el' in picked ? picked.el : original(picked.item)) : d.id ? original(d.id) : d.el
      const node = !d.inside && el && findEl(m, el)
      if (node && members.length === siblings.length) d.flex = flexDrag(m, d.base.now, node, n => elOf(m, n), d.handle, d.many ? siblings : undefined)
      if (!d.flex) {
        drag.current = null
        setDragging(false)
        api.noLayout()
        return
      }
    }
    if (d.flex) {
      d.moved = true
      setHover(null)
      const now = d.flex.move(dx, dy)
      if (countParts(now) > 200) {
        d.flex.clear()
        api.liveNow(d.base.now)
        api.settle(d.base, now, null)
        drag.current = null
        setDragging(false)
      } else {
        const reflow = now !== (d.preview ?? d.base.now)
        if (reflow) {
          d.preview = now
          d.flex.clear()
          api.liveNow(now)
          const aligned = d.flex.alignPictures(now)
          if (aligned !== now) api.liveNow(aligned)
        }
        d.flex.follow(dx, dy, reflow)
      }
      return
    }
    if (d.many) {
      // The first move lifts the selected design elements: the drag is one undo step with it.
      if (!d.moved) {
        const got = api.liftMany(api.get().h.now)
        if (!got) { drag.current = null; return }
        d.moved = true
        d.many.lifted = got[0]; d.many.ids = got[1]
        api.liveNow(got[0])
        api.select({ items: got[1], els: [] })
      }
      // The selection snaps as one box (Alt: no snapping).
      let mx = dx, my = dy
      const lifted = d.many.lifted!, boxes = roots(lifted, d.many.ids).map(id => lifted.items.find(i => i.id === id)?.to).filter(Boolean) as Box[]
      if (!e.altKey && boxes.length) {
        const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y))
        const all = { x: x + dx, y: y + dy, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y }
        d.targets ??= targetsFor(lifted, d.many.ids)
        const sn = snapMove(all, d.targets, 6 / d.k)
        mx += sn.dx; my += sn.dy
        showGuides(sn)
      } else showGuides(null)
      api.liveNow(shift(lifted, d.many.ids, mx, my))
      return
    }
    if (!d.moved) {
      d.moved = true
      // The first move lifts a design element off the design: the drag is one undo step with it.
      if (!d.id && d.el) {
        // A part resized in its group stays in it (a part dragged is put where it is dropped, `up`).
        const [lifted, id] = api.lift(api.get().h.now, d.el, d.inside)
        const now = d.handle && d.inside ? attach(lifted, id, d.inside.id) : lifted
        if (now.items.length > 200) {
          api.settle(d.base, now, null)
          drag.current = null
          return
        }
        api.liveNow(now)
        api.select({ item: id })
        d.id = id; d.from = { ...now.items.find(i => i.id === id)!.to! }
      }
      d.lifted = api.get().h.now
    }
    if (!d.id || !d.from) return
    const f = d.from
    if (!d.handle) {
      // It snaps to what is around it, by at most 6 screen px (Alt: no snapping).
      let to = { ...f, x: f.x + dx, y: f.y + dy }
      if (!e.altKey) {
        d.targets ??= targetsFor(d.lifted!, [d.id])
        const sn = snapMove(to, d.targets, 6 / d.k)
        to = { ...to, x: to.x + sn.dx, y: to.y + sn.dy }
        showGuides(sn)
      } else showGuides(null)
      api.live(d.id, to, d.lifted!)
      const t = dropOf(d.id)
      if ((t?.id ?? null) !== (drop?.id ?? null)) setDrop(t)
      return
    }
    // The opposite side stays. A corner keeps the shape unless Shift is held; an edge moves one side.
    const hd = d.handle, west = hd.includes('w'), north = hd.includes('n'), east = hd.includes('e'), south = hd.includes('s')
    let w = Math.max(4, west ? f.w - dx : east ? f.w + dx : f.w), h = Math.max(4, north ? f.h - dy : south ? f.h + dy : f.h)
    const keep = hd.length === 2 && !e.shiftKey
    if (keep) { const k = Math.max(w / f.w, h / f.h); w = f.w * k; h = f.h * k }
    let b = { x: west ? f.x + f.w - w : f.x, y: north ? f.y + f.h - h : f.y, w, h }
    // The dragged sides snap; a corner that keeps the shape snaps its side and scales to it.
    if (!e.altKey) {
      d.targets ??= targetsFor(d.lifted!, [d.id])
      const sn = snapEdges(b, { x: west ? 'start' : east ? 'end' : undefined, y: keep ? undefined : north ? 'start' : south ? 'end' : undefined }, d.targets, 6 / d.k)
      let lines = sn.guides
      if (keep && sn.box.w !== w) {
        // The snapped side sets the scale; too small a height means no snap this time.
        const nh = f.h * sn.box.w / f.w
        if (nh >= 4) {
          b = { ...sn.box, h: nh, y: north ? f.y + f.h - nh : f.y }
          lines = snapEdges(b, { x: west ? 'start' : 'end' }, d.targets, 0.5).guides
        } else lines = []
      } else b = sn.box
      showGuides({ guides: lines, gaps: [] })
    } else showGuides(null)
    api.live(d.id, b, d.lifted!)
  }
  const up = (e: RPointerEvent) => {
    if (e.pointerType === 'touch' && !e.isPrimary) return
    const p = pan.current
    pan.current = null
    if (p) {
      if (p.moved || e.type === 'pointercancel') return
      begin(e, null)
    }
    const d = drag.current
    d?.flex?.clear()
    drag.current = null
    setDragging(false)
    setGuides(null)
    if (api.get().sending || api.get().sent) { setHover(null); setBand(null); setDrop(null); return }
    // The outline from before the drag is where the element was, not what is under the pointer now.
    if (d?.moved) setHover(null)
    if (d?.flex) {
      let now = e.type === 'pointercancel' ? d.base.now : api.get().h.now
      let sel = api.get().sel
      // Once a plain free picture rejoins its slot, let the real node draw again,
      // including pseudo-elements, live inputs and responsive styling.
      const item = now.items.find(i => i.id === d.id)
      if (now !== d.base.now && item?.kind === 'move' && !item.in && !item.set && !item.colors?.length &&
        !now.items.some(i => i.in === item.id || i.of === item.id)) {
        now = { ...now, items: now.items.filter(i => i !== item) }
        sel = { el: item.el }
      }
      const refresh = (el: El) => {
        const node = findEl(m, el)
        return (node && elOf(m, node)) || el
      }
      api.settle(d.base, now, isMany(sel) ? { ...sel, els: sel.els.map(refresh) } : sel && 'el' in sel ? { el: refresh(sel.el) } : sel)
      return
    }
    if (d?.box) {
      setBand(null)
      if (d.moved) {
        const r = { x: Math.min(d.start.x, e.clientX), y: Math.min(d.start.y, e.clientY), w: Math.abs(e.clientX - d.start.x), h: Math.abs(e.clientY - d.start.y) }
        pickAll(inBox(r))
      } else if (d.box.toggle) {
        const ks = new Set(widen([d.box.toggle]).map(keyOf)), was = d.box.was
        pickAll(was.some(o => ks.has(keyOf(o))) ? was.filter(o => !ks.has(keyOf(o))) : [...was, d.box.toggle])
      }
      return
    }
    if (d?.many) {
      if (!d.moved) { api.pick(d.many.pick); return }
      // Each dropped on a group (not one of them) is in it; one whose group came along stays in it;
      // the rest are on their own.
      const ids = d.many.ids, picked = new Set(ids)
      let now = api.get().h.now
      for (const id of roots(now, ids)) {
        const it = now.items.find(i => i.id === id), to = dropOf(id, picked)?.id
        if (to) now = attach(now, id, to)
        else if (it?.in && !picked.has(it.in)) now = attach(now, id)
      }
      api.settle(d.base, now, { items: ids, els: [] })
      return
    }
    if (!d?.moved || !d.id) return
    const it = api.get().h.now.items.find(i => i.id === d.id)
    // Dropped on its group, a part is in it again; dropped elsewhere, it is on its own. A resize keeps it as it is.
    if (it?.to) api.move(d.id, d.base, d.handle ? undefined : dropOf(d.id)?.id ?? null)
    setDrop(null)
  }

  return <>
    <div data-sketch className="pointer-events-auto absolute inset-0 z-30 cursor-default select-none" ref={over}
      onPointerDown={e => down(e)} onDoubleClick={dbl} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onPointerLeave={() => { clearHoverFrame(); if (!drag.current) setHover(null) }}
      onContextMenu={e => e.preventDefault()}>
      {guides && (() => {
        // A guide is a thin line through the boxes it lines up; an equal gap, a line with its size in px.
        const line = (b: Box, key: string, gap?: number) => { const p = local(toPage(m, b)); return <div key={key} data-sketch-guide={gap === undefined ? '' : 'gap'} className="pointer-events-none absolute bg-fuchsia-500" style={{ left: Math.round(p.x), top: Math.round(p.y), width: Math.max(1, Math.round(p.w)), height: Math.max(1, Math.round(p.h)) }}>
          {gap !== undefined && <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-fuchsia-500 px-1 text-[10px] font-medium leading-4 text-white">{Math.round(gap)}</span>}</div> }
        return <>
          {guides.guides.map((g, n) => line(g.axis === 'x' ? { x: g.at, y: g.from, w: 0, h: g.to - g.from } : { x: g.from, y: g.at, w: g.to - g.from, h: 0 }, `g${n}`))}
          {guides.gaps.map((g, n) => line(g.axis === 'x' ? { x: g.from, y: g.at, w: g.to - g.from, h: 0 } : { x: g.at, y: g.from, w: 0, h: g.to - g.from }, `p${n}`, g.to - g.from))}
        </>
      })()}
      {band && <div data-sketch-band className="pointer-events-none absolute rounded-[2px] border border-sky-500 bg-sky-500/10" style={{ left: band.x, top: band.y, width: band.w, height: band.h }} />}
      {manyBoxes.map((b, n) => <div key={n} data-sketch-many className="pointer-events-none absolute ring-2 ring-sky-500" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />)}
      {manyBoxes.length > 0 && (() => { const x = Math.min(...manyBoxes.map(b => b.x)), y = Math.min(...manyBoxes.map(b => b.y))
        return <span data-sketch-name className="pointer-events-none absolute whitespace-nowrap rounded bg-sky-500 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-white" style={{ left: x, top: y - 24 }}>{api.savedOf(s.sel) ? tn(manyBoxes.length, 'Group of 1', 'Group of {n}') : tn(manyBoxes.length, '1 selected', '{n} selected')}</span> })()}
      {hover && !drag.current && <div className="pointer-events-none absolute rounded-[3px] ring-1 ring-sky-500/70" style={{ left: hover.x, top: hover.y, width: hover.w, height: hover.h }} />}
      {drop?.to && (() => { const g = local(toPage(m, drop.to)); return <div data-sketch-drop className="pointer-events-none absolute rounded-[2px] outline-dashed outline-2 outline-emerald-500" style={{ left: g.x, top: g.y, width: g.w, height: g.h }}>
        <span className="absolute -bottom-6 left-0 whitespace-nowrap rounded bg-emerald-500 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-white">{t('Put back in this group')}</span></div> })()}
      {group?.to && (() => { const g = local(toPage(m, group.to)); return <div data-sketch-group className="pointer-events-none absolute rounded-[2px] outline-dashed outline-1 outline-sky-500/80" style={{ left: g.x, top: g.y, width: g.w, height: g.h }} /> })()}
      {selBox && <div data-sketch-sel data-compact={header && (selBox.w < 50 || selBox.h < 40) ? true : undefined} className="pointer-events-none absolute ring-2 ring-sky-500" style={{ left: selBox.x, top: selBox.y, width: selBox.w, height: selBox.h }}>
        {selEl && <span data-sketch-name className="absolute -top-6 left-0 max-w-[260px] truncate whitespace-nowrap rounded bg-sky-500 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-white">{label(selEl)}</span>}
        {/* On a small selection the edge handles would cover it: only its corners scale it. */}
        {HANDLES.filter(hd => hd.length === 2 || (hd === 'n' || hd === 's' ? selBox.h : selBox.w) >= 24).map(hd => <span key={hd} data-sketch-handle={hd} onPointerDown={e => down(e, hd)}
          className={`pointer-events-auto absolute size-2.5 rounded-[2px] border border-sky-500 bg-white ${HANDLE_AT[hd]}`} />)}
      </div>}
      {!header && <Bar api={api} s={s} agent={host.agentName?.() ?? 'Agent'} />}
    </div>
    {header && <PhoneBar api={api} s={s} header={header} multi={multi} setMulti={setMulti}
      boxes={selBox ? [selBox] : manyBoxes} bounds={L} dragging={dragging}>
      <Feedback api={api} s={s} phone agent={host.agentName?.() ?? 'Agent'} />
    </PhoneBar>}
  </>
}

const BTN = 'grid size-8 shrink-0 place-items-center rounded-lg text-zinc-600 hover:bg-zinc-900/5 hover:text-zinc-900 disabled:opacity-35 disabled:hover:bg-transparent dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white'
const SEP = <span className="mx-0.5 h-5 w-px shrink-0 bg-black/10 dark:bg-white/10" />

const BAR_SURFACE = 'absolute left-1/2 m-0 w-max min-w-0 max-w-[calc(100%-24px)] -translate-x-1/2 rounded-xl border border-black/10 bg-white p-0 text-zinc-900 shadow-lg dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100'
const POPUP = 'rounded-xl border border-black/10 bg-white p-1 text-xs text-zinc-900 shadow-lg dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100'
const MENU_ITEM = 'flex h-8 w-full items-center gap-2 whitespace-nowrap rounded-lg px-2 text-start data-[highlighted]:bg-zinc-900/[.06] data-[disabled]:opacity-35 dark:data-[highlighted]:bg-white/10'

function SketchMenu({ id, name, icon, side = 'bottom', disabled, children }: {
  id: string; name: string; icon: string; side?: 'top' | 'bottom'; disabled?: boolean; children: ReactNode
}) {
  return <Menu.Root modal={false}>
    <Menu.Trigger data-sketch-menu={id} className={BTN} disabled={disabled} aria-label={name} title={name}><Icon name={icon} /></Menu.Trigger>
    <Menu.Portal container={uiBox()}>
      <Menu.Positioner side={side} align="start" sideOffset={8} collisionPadding={8} className="z-[260]">
        <Menu.Popup className={POPUP}>{children}</Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>
}

/**
 * The sketches of the variant, to flip between and compare (with Show original, the variant as it
 * is), and, while editing, + for another: blank, or a copy of the one on screen.
 */
function Slots({ api, s, edit }: { api: SketchApi; s: SketchState; edit: boolean }) {
  const [menu, setMenu] = useState(false)
  useEffect(() => setMenu(false), [s.slot])
  if (!edit && s.slots.length < 2) return null
  const item = 'flex h-8 w-full items-center rounded-lg px-2 text-start text-xs font-medium hover:bg-zinc-900/5 dark:hover:bg-white/10'
  return (
    <span data-sketch-slots className="relative flex items-center gap-0.5">
      {s.slots.length > 1 && s.slots.map(n => <button key={n} data-sketch-slot={n} aria-pressed={n === s.slot} onClick={() => api.open(n)}
        aria-label={t('Sketch {n}', { n })} title={t('Sketch {n}', { n })}
        className={`h-7 min-w-7 shrink-0 rounded-md px-1.5 text-xs font-semibold tabular-nums ${n === s.slot ? 'bg-zinc-900/[.08] text-zinc-900 dark:bg-white/15 dark:text-white' : 'text-zinc-500 hover:bg-zinc-900/5 dark:text-zinc-400 dark:hover:bg-white/10'}`}>{n}</button>)}
      {edit && <button data-sketch-add className={BTN} onClick={() => setMenu(!menu)} aria-expanded={menu} aria-haspopup="menu"
        aria-label={t('Another sketch')} title={t('Another sketch of this variant, to compare layouts')}><Icon name="plus" /></button>}
      {menu && <span role="menu" className="absolute left-0 top-[calc(100%+10px)] z-10 w-max min-w-44 rounded-xl border border-black/10 bg-white p-1 shadow-lg dark:border-white/10 dark:bg-zinc-900">
        <button role="menuitem" data-sketch-add-blank className={item} onClick={() => api.add(false)}>{t('New blank sketch')}</button>
        <button role="menuitem" data-sketch-add-copy className={item} onClick={() => api.add(true)}>{t('Duplicate this sketch')}</button>
      </span>}
    </span>
  )
}

function Bar({ api, s, agent }: { api: SketchApi; s: SketchState; agent: string }) {
  const pick = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [colorOpen, setColorOpen] = useState(false)
  const m = api.mount()
  const sel = s.sel
  const many = isMany(sel)
  const item = sel && !isMany(sel) && 'item' in sel ? s.h.now.items.find(i => i.id === sel.item) : null
  const el = item?.el ?? (sel && !isMany(sel) && 'el' in sel ? sel.el : null)
  // Read from the design once per element, not on every frame.
  const colors = useMemo(() => el && m ? colorsOf(m, el) : [], [m, el])
  const hasColors = colors.length > 0
  // The picker closed (its native change event): the color is one undo step.
  useEffect(() => {
    const p = pick.current
    if (!p) return
    const end = () => api.recolorEnd()
    p.addEventListener('change', end)
    return () => p.removeEventListener('change', end)
  }, [api, hasColors])
  useEffect(() => { setColorOpen(false); setEditing(null) }, [el?.selector, item?.id])
  const shownColor = (c: string) => item?.colors?.find(x => x.from === c)?.to ?? c
  // A group's hidden parts are not counted apart: showing the group shows them.
  const hidden = s.h.now.items.filter(i => i.kind === 'hide' && !s.h.now.items.some(g => g.id === i.in && g.kind === 'hide'))
  const any = changed(s.h.now)
  const pending = api.pending()
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()
  // The color picker edits a specific color already visible on the selection.
  const swatch = (c: string) => <button key={c} data-sketch-color={c} onClick={() => { setEditing(c); const p = pick.current; if (p) { p.value = shownColor(c); p.click() } }}
    aria-label={t('Change color {c}', { c })} title={t('Change this color')}
    className="size-5 shrink-0 rounded-full ring-1 ring-inset ring-black/15 dark:ring-white/20" style={{ background: shownColor(c) }} />

  if (s.sent) return (
    <div role="status" onPointerDown={stop} className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-black/10 bg-white px-3 py-2 text-[13px] font-medium shadow-lg dark:border-white/10 dark:bg-zinc-900">
      <Icon name="check" className="size-4 text-emerald-600" /><span>{api.listening() ? t('Sent to {agent}.', { agent }) : <>{t('Sketch sent.')} {t('It waits until {agent} listens, on its next turn.', { agent })}</>}</span>
    </div>
  )
  const selectedLabel = many
    ? tn(sel.items.length + sel.els.length, '1 selected', '{n} selected')
    : el?.text.trim().replace(/\s+/g, ' ') || el?.component || el?.tag || ''

  return <>
    <fieldset disabled={s.sending} aria-busy={s.sending} data-sketch-bar onPointerDown={stop} onPointerMove={stop}
      className={`${BAR_SURFACE} top-3`}>
      <div className="flex flex-wrap items-center justify-center p-1">
        <DragMode api={api} s={s} />
        <Slots api={api} s={s} edit />
        {SEP}
        <button className={BTN} onClick={api.undo} disabled={!s.h.past.length} aria-label={t('Undo')} title={t('Undo')}><Icon name="undo" /></button>
        <button className={BTN} onClick={api.redo} disabled={!s.h.future.length} aria-label={t('Redo')} title={t('Redo')}><span className="-scale-x-100"><Icon name="undo" /></span></button>
        {SEP}
        <Popover.Root modal={false} open={colorOpen && hasColors && !s.sending} onOpenChange={setColorOpen}>
          <Popover.Trigger data-sketch-color-trigger className={BTN} disabled={!hasColors} aria-label={t('Color')} title={t('Color')}><Icon name="palette" /></Popover.Trigger>
          <Popover.Portal container={uiBox()}>
            <Popover.Positioner side="bottom" align="start" sideOffset={8} collisionPadding={8} className="z-[260]">
              <Popover.Popup aria-label={t('Color')} className={`${POPUP} p-2`}>
                <div data-sketch-colors className="grid max-h-56 grid-cols-6 gap-2 overflow-y-auto p-1"
                  title={t('Every color it shows. A canvas is recolored by tint; a WebGL canvas cannot be.')}>
                  {colors.map(swatch)}
                </div>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
        {hasColors && <input ref={pick} type="color" className="sr-only" tabIndex={-1} aria-hidden="true"
          onChange={e => { if (editing) api.recolorLive(editing, e.target.value.toLowerCase()) }} />}
        <SketchMenu id="arrange" name={t('Arrange')} icon="layers" disabled={!sel || many || s.sending}>
          <Menu.Item className={MENU_ITEM} onClick={() => api.order(1)}><Icon name="layers" />{t('Bring forward')}</Menu.Item>
          <Menu.Item className={MENU_ITEM} onClick={() => api.order(-1)}><Icon name="shrink" />{t('Send backward')}</Menu.Item>
        </SketchMenu>
        <SketchMenu id="tools" name={t('Sketch tools')} icon="dots" disabled={s.sending}>
          {hidden.length > 0 && <Menu.Item data-sketch-restore className={MENU_ITEM} onClick={() => api.unhide(hidden.at(-1)!.id)}><Icon name="eye" />{tn(hidden.length, '1 hidden', '{n} hidden')}</Menu.Item>}
          <Menu.Item className={MENU_ITEM} onClick={api.reset} disabled={!countParts(s.h.now)}><Icon name="refresh" />{t('Reset')}</Menu.Item>
          <Menu.Item className={MENU_ITEM} onClick={api.cancel}><Icon name="x-simple" />{t('Cancel')}</Menu.Item>
        </SketchMenu>
        {SEP}
        <button className="h-8 shrink-0 rounded-lg px-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10" onClick={api.done} title={t('Stop editing; the sketch stays on the variant until you send it, edit it or show the original')}>{t('Done')}</button>
        <button data-sketch-build className={`ms-1 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-40 ${PRIMARY}`} onClick={() => api.ask(!s.asking)} disabled={!any || pending || s.sending}
          title={pending ? t('This sketch is already waiting. Delete it in Comments to send it again, or add another sketch with +.') : undefined}>
          <Icon name="send" className="size-3.5" />{pending ? t('Requested') : t('Build from sketch')}
        </button>
      </div>
      <Feedback api={api} s={s} agent={agent} />
    </fieldset>
    {sel && !s.asking && <fieldset disabled={s.sending} data-sketch-selection-bar aria-label={t('Selection tools')}
      onPointerDown={stop} onPointerMove={stop} className={`${BAR_SURFACE} bottom-3 flex items-center gap-0.5 p-1`}>
      <span className="max-w-36 truncate px-2 text-xs font-semibold" title={selectedLabel}>{selectedLabel}</span>
      {SEP}
      <button className={BTN} data-sketch-act="duplicate" onClick={api.duplicate} aria-label={t('Duplicate')} title={t('Duplicate (Ctrl+D)')}><Icon name="copy" /></button>
      <button className={BTN} data-sketch-act="hide" onClick={api.hide} aria-label={t('Hide')} title={t('Hide (Delete)')}><Icon name="eyeoff" /></button>
      <SketchMenu id="selection" name={t('Selection tools')} icon="dots" side="top" disabled={s.sending}>
        <Menu.Item data-sketch-parent className={MENU_ITEM} onClick={api.parent} disabled={!('el' in sel)}><Icon name="grow" />{t('Select the part around it')}</Menu.Item>
        <Menu.Item className={MENU_ITEM} data-sketch-act="group" onClick={api.group} disabled={!many || !!api.savedOf(sel)}><Icon name="group" />{t('Group')}</Menu.Item>
        <Menu.Item className={MENU_ITEM} data-sketch-act="ungroup" onClick={api.ungroup} disabled={!api.inSaved(sel)}><Icon name="ungroup" />{t('Ungroup')}</Menu.Item>
      </SketchMenu>
    </fieldset>}
  </>
}

function Feedback({ api, s, phone, agent }: { api: SketchApi; s: SketchState; phone?: boolean; agent: string }) {
  const note = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { if (s.asking) note.current?.focus() }, [s.asking])
  const back = () => phone ? api.done() : api.ask(false)
  return <>
      {s.sent && <p role="status" className="p-3 text-sm">{api.listening() ? t('Sent to {agent}.', { agent }) : t('Sketch sent.')}</p>}
      {s.lost > 0 && <p className="border-t border-black/[.06] px-3 py-1.5 text-xs text-amber-700 dark:border-white/10 dark:text-amber-300">{tn(s.lost, 'The variant changed: {n} part of your sketch no longer matched and was dropped.', 'The variant changed: {n} parts of your sketch no longer matched and were dropped.')}</p>}
      {s.asking && <div className="border-t border-black/[.06] p-2 dark:border-white/10">
        <textarea ref={note} disabled={s.sending} rows={2} placeholder={t('Optional: anything the agent should know about this layout')}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void api.send(note.current?.value ?? '') } if (e.key === 'Escape') { e.stopPropagation(); back() } }}
          className="block w-full resize-none rounded-lg bg-zinc-900/[.04] px-2.5 py-2 text-[13px] max-sm:text-base outline-none ring-1 ring-inset ring-transparent focus:ring-proto-primary-ring dark:bg-white/[.06]" />
        <div className="mt-1.5 flex items-center justify-end gap-1.5">
          <span className="me-auto text-xs text-zinc-500">{t('A new variant is made; this one stays as it is.')}</span>
          <button className="h-8 rounded-lg px-2.5 text-xs font-medium text-zinc-500 hover:bg-zinc-900/5 dark:hover:bg-white/10" disabled={s.sending} onClick={back}>{t('Back')}</button>
          <button data-sketch-send className={`inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 ${PRIMARY}`} disabled={s.sending} onClick={() => void api.send(note.current?.value ?? '')}>{s.sending ? t('Sending…') : t('Send')}</button>
        </div>
      </div>}
      {s.error && <p role="alert" className="border-t border-black/[.06] px-3 py-1.5 text-xs text-rose-700 dark:border-white/10 dark:text-rose-300">{s.error}</p>}
  </>
}
