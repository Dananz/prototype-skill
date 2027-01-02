// Options in place: an element a variant offers a few values for (shell/options.ts) wears a quiet dot
// at its top end corner. Hovering the element outlines it and names it; clicking the dot opens a panel
// beside the element, never over it (a sheet on a phone), with a tile per option showing what the
// element looks like with it (pictures.ts). Pointing at a tile shows it on the design, a click keeps it
// and the panel stays open to compare; the panel and the dot stay where they opened while the element
// changes size. Shift-click on a dot (or the arrows on a focused dot) steps to the next option without
// opening anything. A stepper moves between an element’s properties (its words and its size). The footer asks
// the agent for more options (in the user's words, if any), or shows the original while held (\ too).
// The comments island lists what changed (OptionsTray) and sends it in one batch: one comment per
// changed facet on its element, for the agent to make it the default and keep the tweak available.
// While sent, the dots of those elements wait; when the agent is done, the tray says it is set.
// An element with no options can ask for some (its right-click menu), and waits for them.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { Drawer } from '@base-ui/react/drawer'
import { rtl, t, tn } from '../i18n'
import { copy } from '../copy'
import { tweaks, type Tweak } from '../tweaks'
import { options, spotsOf, choiceSpotsOf, inspectorId, chosen, isChanged, nameOf, choiceOf, idsOf, MARKED, type Facet, type Spot } from '../options'
import { listen } from '../quiet'
import { dismissPreviewDrawer, revealDrawerTarget } from '../preview-drawers'
import { useAgentName, useCtx, type Host } from './ctx'
import { describe, find, frameOf, scaleOf } from './dom'
import { notifyLayoutBurst, watchLayout } from './layout-watch'
import { drawFacet, keyOf, pictureOf, pictureStore, stillOf, stopDrawing, type Picture, type Still } from './pictures'
import type { Store } from './store'
import type { Target } from './types'
import { IB, Icon, PRIMARY } from './ui'

// ---------- the state: the panel, and what was sent (kept per variant for the tab) ----------
export type AskKind = 'more' | 'promote' | 'ask'
/** A request the agent has not finished: more options for a facet, a prototype of them, options for an element that has none. */
export type Ask = { kind: AskKind; key: string; label: string; batch: string; target?: Target; seen?: boolean; listed?: boolean }
export type SentItem = { key: string; facet: string; label: string; choice: string; from: string; target?: Target; action?: 'copy' | 'option' }
/** A decision of the round (round.tsx): kept as it is, skipped, or an option picked (a pick put back to
 *  today's reads as kept). */
export type Decided = 'picked' | 'kept' | 'skipped'
/** The round on a variant: each step's decision by facet key, whether its card was put away, and
 *  whether it was ever offered there (it stays offered once it was). */
export type RoundRec = { decided: Record<string, Decided>; hidden?: boolean; offered?: boolean }
/** `listed`: the server has listed the batch (it lists the last 20), so one no longer listed is long done.
 *  `looked`: the spots whose panel was opened (or whose step was shown): looked at by the user. */
export type Rec = { sent?: { batch: string; items: SentItem[]; undo?: boolean; listed?: boolean }; prior?: Record<string, string>; dismissed?: string; asks: Ask[]; fresh: string[]; looked?: string[]; reviewed?: Record<string, string>; markers?: Record<string, { shown: boolean; alternatives: string }>; round?: RoundRec }
/** The round's card: at rest (the island's row), a step, the summary, or see-all (a bar, with the dots). */
export type RoundMode = 'rest' | 'step' | 'summary' | 'browse'
export type OptState = {
  /** The design the dots are on; null where options are off (a share, a shot, a tool, side by side). */
  stage: HTMLElement | null
  route: string
  /** The open spot's key; ASK for the ask panel, on `askEl`. */
  open: string | null
  askEl: HTMLElement | null
  tab: number
  /** The open spot's tiles are being drawn: the element under a still copy of itself. */
  cover: { html: string; w: number; h: number; box: Box } | null
  sending: boolean
  error: string
  rec: Rec
  /** Whether a round may show here (not in a still, even one with the dots). */
  roundOk: boolean
  /** The round's card, null when none shows; the step on show (a facet key) and whether it returns to the summary. */
  round: RoundMode | null
  cur: string | null
  back: boolean
  /** The comments island is hidden (focus mode): the round's row at rest cannot show. */
  veiled: boolean
}
export const ASK = '\u0000ask'
type Box = { x: number; y: number; w: number; h: number }

export function createOptionsStore(session: string) {
  const key = `proto-options-${session}`
  let all: Record<string, Rec> = {}
  try { const v = JSON.parse(sessionStorage.getItem(key) ?? '{}'); if (v && typeof v === 'object') all = v } catch { /* none kept */ }
  const recOf = (route: string): Rec => { const r = all[route]; return r && Array.isArray(r.asks) && Array.isArray(r.fresh) ? r : { asks: [], fresh: [] } }
  let state: OptState = { stage: null, route: '', open: null, askEl: null, tab: 0, cover: null, sending: false, error: '', rec: { asks: [], fresh: [] }, roundOk: false, round: null, cur: null, back: false, veiled: false }
  const subs = new Set<() => void>()
  const tell = () => { for (const f of [...subs]) f() }
  return {
    get: () => state,
    set(patch: Partial<OptState>) { state = { ...state, ...patch }; tell() },
    /** Change what is kept for the variant on the stage. */
    keep(f: (r: Rec) => Rec, route = state.route) {
      if (!route) return
      const next = f(route === state.route ? state.rec : recOf(route))
      all[route] = next
      try { sessionStorage.setItem(key, JSON.stringify(all)) } catch { /* lasts until a reload */ }
      if (route !== state.route) return
      state = { ...state, rec: next }
      tell()
    },
    recOf,
    subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } },
  }
}
export type OptStore = ReturnType<typeof createOptionsStore>

type Phase = 'idle' | 'sent' | 'applied'
// A new property or set of alternatives on an old spot is a new review.
const alternativesOf = (spot: Spot) => JSON.stringify(spot.facets.map(f => f.options.map(o => o.value).sort()))

const batchState = (store: Store, id: string) => store.get().inbox?.batches.find(b => b.id === id)?.state

export function createOptionsActions(os: OptStore, host: Host, comments: Store) {
  const get = os.get
  const stage = () => get().stage
  const send = (list: { text: string; action: 'copy' | 'option' | 'more-options' | 'to-prototype' | 'ask-options'; target?: Target }[]) =>
    host.send({ theme: host.dark() ? 'dark' : 'light', viewport: { w: innerWidth, h: innerHeight, phone: innerWidth < 640 }, comments: list.map(c => ({ route: get().route, ...c })) })
  const targetOf = (sp: Spot) => { const st = stage(), el = sp.els[0]; return st && el ? describe(st, el) : undefined }
  const act = {
    spots: () => spotsOf(stage()),
    reviewed(spot: Spot) {
      return spot.facets.every(f => f.settled) || get().rec.reviewed?.[spot.key] === alternativesOf(spot)
    },
    markerOverride(spot: Spot) {
      const entry = get().rec.markers?.[spot.key]
      return entry?.alternatives === alternativesOf(spot) ? entry.shown : undefined
    },
    visible(spot: Spot, quiet = false) {
      const override = act.markerOverride(spot)
      if (override !== undefined) return override
      if (quiet) return false
      const s = get()
      return (s.round === 'browse' && !s.rec.round?.hidden) || s.rec.fresh.includes(spot.key) || !act.reviewed(spot)
    },
    markersForTweaks(quiet: boolean) {
      const markers = new Map<string, boolean>()
      for (const spot of act.spots()) {
        const shown = act.visible(spot, quiet)
        for (const facet of spot.facets) {
          const id = inspectorId(facet)
          markers.set(id, shown || markers.get(id) === true)
        }
      }
      return markers
    },
    setTweakMarker(id: string, shown: boolean) {
      const spots = act.spots().filter(sp => sp.facets.some(f => inspectorId(f) === id))
      if (!spots.length) return
      if (!shown && spots.some(sp => sp.key === get().open)) act.close()
      os.keep(r => {
        const markers = { ...r.markers }
        for (const spot of spots) markers[spot.key] = { shown, alternatives: alternativesOf(spot) }
        return { ...r, markers }
      })
    },
    review(spot: Spot, pickedWords = false) {
      const signature = alternativesOf(spot)
      const r = get().rec
      const hideAgain = pickedWords && act.markerOverride(spot) === true
      if (!hideAgain && r.reviewed?.[spot.key] === signature && !r.fresh.includes(spot.key)) return
      os.keep(r => {
        const markers = { ...r.markers }
        if (hideAgain) delete markers[spot.key]
        return { ...r, markers, fresh: r.fresh.filter(k => k !== spot.key), reviewed: { ...r.reviewed, [spot.key]: signature } }
      })
    },
    reviewCopy(st: Element, id: string) {
      if (st !== stage()) return
      for (const spot of act.spots()) {
        if (spot.facets.some(f => f.from === 'copy' && f.id === id)) act.review(spot, true)
      }
    },
    /** Close a phone's sheet with the current choices for that area. */
    keepChoices() {
      const spot = act.spots().find(sp => sp.key === get().open)
      if (spot) act.review(spot)
      act.close()
    },
    /** The page moved or redrew: the design the dots are on now, and whether a round may show on it. */
    setStage(st: HTMLElement | null, route: string, roundOk = true) {
      const s = get()
      if (st === s.stage && route === s.route && roundOk === s.roundOk) return
      if (s.stage && s.stage !== st) { stopDrawing(); options.release(s.stage); liftDesign(null, '', 0) }
      const same = route === s.route
      os.set({ stage: st, route, roundOk, ...(same ? {} : { open: null, askEl: null, tab: 0, error: '', rec: os.recOf(route), round: null, cur: null, back: false }), cover: null })
    },
    open(key: string, tab = 0) {
      const st = stage()
      if (!st) return
      if (get().open && get().open !== key) act.close()
      os.set({ open: key, askEl: null, tab })
      act.look(key)
      if (get().rec.fresh.includes(key)) os.keep(r => ({ ...r, fresh: r.fresh.filter(k => k !== key) }))
    },
    /** Options for any element of the design: its spot's panel, or asking for some when it has none. */
    openOn(el: HTMLElement) {
      const st = stage()
      if (!st || !st.contains(el)) return
      const m = el.closest<HTMLElement>(MARKED)
      const sp = m && spotsOf(st).find(s => s.els.includes(m))
      if (sp) return act.open(sp.key)
      os.set({ open: ASK, askEl: el, tab: 0 })
    },
    close() {
      const st = stage()
      stopDrawing()
      if (st) options.preview(st, null)
      os.set({ open: null, askEl: null, cover: null })
    },
    escape(): boolean { if (!get().open) return false; act.close(); return true },
    /** A spot the user has looked at (its panel opened, its step shown): it no longer counts toward offering a round. */
    look(key: string) { if (!get().rec.looked?.includes(key)) os.keep(r => ({ ...r, looked: [...(r.looked ?? []), key] })) },
    setTab(tab: number) { const st = stage(); if (st) options.preview(st, null); os.set({ tab }) },
    /** The tray and the inspector share the same current values and send receipts. */
    changes(inspector = false) {
      const st = stage()
      if (!st) return []
      const { sent, prior } = get().rec, phase = act.phase()
      return choiceSpotsOf(st, inspector).flatMap(spot => spot.facets.filter(f => isChanged(st, f)).map(facet => {
        const last = phase !== 'idle' ? sent?.items.find(i => i.facet === facet.key) : undefined
        const was = last?.choice ?? prior?.[facet.key]
        const sentAs = facet.from === 'copy' ? copy.sentOf(get().route)?.texts[facet.id] ?? was : was
        return { spot, facet, sent: sentAs === nameOf(st, facet) }
      }))
    },
    pending() { return act.changes().filter(c => !c.sent) },
    phase(): Phase {
      const sent = get().rec.sent
      if (!sent || get().rec.dismissed === sent.batch) return 'idle'
      // Until the inbox has loaded nothing says the agent is done: it reads as sent.
      if (!comments.get().inbox) return 'sent'
      const b = batchState(comments, sent.batch)
      return b === 'done' || (b === undefined && sent.listed) ? 'applied' : 'sent'
    },
    async send(only?: Tweak) {
      const st = stage(), s = get()
      if (!st || s.sending) return
      // Re-read on click. A repaint, a preview or another control must never change the
      // value the reviewer agreed to send. One field can have more than one spot.
      const list = only ? act.changes(true).filter(({ facet, sent }) =>
        !sent && inspectorId(facet) === only.id && choiceOf(st, facet) === only.value
      ).slice(0, 1) : act.pending()
      if (!list.length) return
      const items: SentItem[] = []
      const words: Record<string, string> = {}
      const comments = list.map(({ spot, facet: f }) => {
        const i = chosen(st, f), n = f.options.length, name = nameOf(st, f), target = targetOf(spot)
        items.push({ key: spot.key, facet: f.key, label: spot.facets.length < 2 || f.label.toLowerCase().startsWith(spot.label.toLowerCase()) ? (spot.facets.length < 2 ? spot.label : f.label) : `${spot.label}, ${f.kind === 'words' ? 'words' : f.label}`, choice: name, from: f.options[f.today]?.name ?? '', target, action: f.from === 'copy' ? 'copy' : 'option' })
        if (f.from === 'copy') {
          words[f.id] = name
          const which = i < 0 ? 'my own words' : i === 0 ? `back to today's words (option 1 of ${n})` : `option ${i + 1} of ${n}`
          return { text: `${f.label} (${f.id}): “${name}”, ${which}`, action: 'copy' as const, ...(target ? { target } : {}) }
        }
        const v = choiceOf(st, f)
        const shown = i >= 0 && (f.kind === 'color' || f.kind === 'toggle') ? `${name} (${v})` : name
        const which = i < 0 ? '' : `, option ${i + 1} of ${n}`
        const alternatives = n < 2 ? '' : ` Options: ${f.options.map(o => o.name).join(', ')}`
        return {
          text: `${f.label} (useTweaks ${f.id}): “${shown}”${which}; today “${f.options[f.today]?.name}”.${alternatives}`,
          action: 'option' as const, ...(target ? { target } : {}),
        }
      })
      os.set({ sending: true, error: '' })
      try {
        const { id } = await send(comments)
        if (Object.keys(words).length) copy.sent(s.route, id, words)
        os.keep(r => {
          // Sending a single field must not make previously sent changes pending again.
          // The tray's status and Undo still refer to the latest batch alone.
          const prior = { ...r.prior }
          if (r.sent && r.dismissed !== r.sent.batch) for (const i of r.sent.items) prior[i.facet] = i.choice
          for (const i of items) delete prior[i.facet]
          return { ...r, prior, sent: { batch: id, items }, dismissed: undefined }
        }, s.route)
        os.set({ sending: false })
        if (get().route === s.route) act.close()
      } catch (e) {
        os.set({ sending: false, error: get().route !== s.route ? '' : e instanceof Error ? e.message : t('Could not send') })
      }
    },
    /** Applied by the agent, then taken back: asks it to put each value back as it was. */
    async undo() {
      const sent = get().rec.sent
      if (!sent || get().sending) return
      os.set({ sending: true, error: '' })
      try {
        // Each goes back as what it went as: words as a copy comment, a value as an option.
        const { id } = await send(sent.items.map(i => ({
          text: `${i.label}: undo the choice “${i.choice}”, put back “${i.from}” as it was before`, action: i.action ?? (i.facet.startsWith('copy:') ? 'copy' as const : 'option' as const), ...(i.target ? { target: i.target } : {}),
        })))
        os.keep(r => ({ ...r, sent: { batch: id, items: sent.items.map(i => ({ ...i, choice: i.from, from: i.choice })), undo: true }, dismissed: undefined }))
        os.set({ sending: false })
      } catch (e) { os.set({ sending: false, error: e instanceof Error ? e.message : t('Could not send') }) }
    },
    dismiss() { const b = get().rec.sent?.batch; if (b) os.keep(r => ({ ...r, dismissed: b })) },
    /** A request about one facet, or one element: sent at once, waited for on the element. */
    async ask(kind: AskKind, about: { spot?: Spot; facet?: Facet; el?: HTMLElement; kinds?: string[]; note?: string }) {
      const st = stage()
      if (!st || get().sending) return
      const { spot, facet: f, el, kinds } = about
      const note = about.note?.trim()
      const target = spot ? targetOf(spot) : el ? describe(st, el) : undefined
      const label = spot ? spot.label : (el?.innerText?.trim().split('\n')[0].slice(0, 40) || el?.tagName.toLowerCase() || '')
      const names = f ? f.options.map(o => o.name).join(', ') : ''
      const text = kind === 'more' && f
        ? `${f.label} (${f.from === 'copy' ? `useCopy ${f.id}` : `useTweaks ${f.id}`}): add 3 more options, different from these: ${names}${note ? `. The user asks: “${note}”` : ''}`
        : kind === 'promote' && f
          ? `${f.label} (${f.from === 'copy' ? `useCopy ${f.id}` : `useTweaks ${f.id}`}): make its options a prototype, one variant per option, Current first: ${names}`
          : `Options for this element: ${(kinds ?? []).join(', ') || 'color'}`
      os.set({ sending: true, error: '' })
      try {
        const { id } = await send([{ text, action: kind === 'more' ? 'more-options' : kind === 'promote' ? 'to-prototype' : 'ask-options', ...(target ? { target } : {}) }])
        // Keyed by its spot, or (an element with none) by where the element is, so asking on a second
        // element keeps the first one waiting.
        const key = spot?.key ?? `ask:${target?.selector ?? id}`
        os.keep(r => ({ ...r, asks: [...r.asks.filter(a => !(a.kind === kind && a.key === key)), { kind, key, label, batch: id, target }] }))
        os.set({ sending: false })
      } catch (e) { os.set({ sending: false, error: e instanceof Error ? e.message : t('Could not send') }) }
    },
    /** Requests the agent finished: their element's dot pulses until it is opened. */
    settle() {
      const st = stage(), r = get().rec
      if (!st || !comments.get().inbox) return
      const listed = (id: string) => batchState(comments, id) !== undefined
      if ((r.sent && !r.sent.listed && listed(r.sent.batch)) || r.asks.some(a => !a.listed && listed(a.batch))) {
        os.keep(x => ({ ...x, ...(x.sent ? { sent: { ...x.sent, listed: x.sent.listed || listed(x.sent.batch) } } : {}), asks: x.asks.map(a => a.listed || !listed(a.batch) ? a : { ...a, listed: true }) }))
      }
      const done = get().rec.asks.filter(a => !a.seen && (batchState(comments, a.batch) === 'done' || (batchState(comments, a.batch) === undefined && a.listed)))
      if (!done.length) return
      const fresh = done.flatMap(a => {
        if (a.kind === 'promote') return []
        if (a.kind !== 'ask' && a.key) return [a.key]
        const el = a.target ? find(st, a.target) : null
        const sp = el ? spotsOf(st).find(s => s.els.some(x => x === el || x.contains(el) || el.contains(x))) : null
        return sp ? [sp.key] : []
      })
      os.keep(x => ({ ...x, asks: x.asks.filter(a => !done.includes(a) || (a.kind === 'promote' && !a.seen)).map(a => done.includes(a) && a.kind === 'promote' ? { ...a, seen: true } : a), fresh: [...new Set([...x.fresh, ...fresh])] }))
    },
    asking: (kind: AskKind, key: string) => get().rec.asks.find(a => a.kind === kind && a.key === key && !a.seen) ?? null,
    promoted: (key: string) => get().rec.asks.find(a => a.kind === 'promote' && a.key === key && a.seen) ?? null,
  }
  return act
}
export type OptActions = ReturnType<typeof createOptionsActions>

// ---------- moving the design out of the way ----------
// Decision rounds can lift the design above the spotlight card or below the browse bar.
/** How the design's layer moves, written whole by everyone who moves it (the lifts here, the copy
 *  sheet's transform), so one writing it never cuts the other's motion short. */
export const LAYER_MOVE = 'translate 450ms cubic-bezier(0.32, 0.72, 0, 1), transform 450ms cubic-bezier(0.32, 0.72, 0, 1)'
const lifts = new Map<string, number>()
let lifted: HTMLElement | null = null
/** The stage's layer: from the design, or (in a device view) from the frame it is drawn in. */
const layerOf = (stage: HTMLElement | null) => stage ? ((frameOf(stage) ?? stage).closest<HTMLElement>('[data-layers] > *') ?? null) : null
/** How far the design shows moved now, mid-transition too (its layer's computed translate, in px). */
export const liftShown = (stage: HTMLElement | null) => { const l = layerOf(stage); if (!l) return 0; const v = getComputedStyle(l).translate; const y = v && v !== 'none' ? parseFloat(v.split(/\s+/)[1] ?? '0') : 0; return Number.isFinite(y) ? y : 0 }
export function liftDesign(stage: HTMLElement | null, who: string, by: number) {
  const layer = layerOf(stage)
  if (lifted && lifted !== layer) {
    const was = lifted.style.translate
    lifted.style.translate = ''
    lifts.clear()
    if (was) notifyLayoutBurst(lifted, 550)
  }
  lifted = layer
  if (!layer || !who) return
  if (Math.round(by)) lifts.set(who, Math.round(by)); else lifts.delete(who)
  const y = [...lifts.values()].reduce((a, b) => a + b, 0)
  const next = y ? `0px ${y}px` : ''
  if (layer.style.translate === next) return
  layer.style.transition = LAYER_MOVE
  layer.style.translate = next
  notifyLayoutBurst(layer, 550)
}

// ---------- measuring ----------
const styleOf = (el: Element) => (el.ownerDocument.defaultView ?? window).getComputedStyle(el)
function drawn(el: Element, r: DOMRect) {
  const f = frameOf(el)
  if (!f) return r
  const o = f.getBoundingClientRect(), s = scaleOf(el)
  return new DOMRect(o.left + r.left * s, o.top + r.top * s, r.width * s, r.height * s)
}
/** An element's box over the layer, in the layer's px. */
export function boxIn(el: Element, layer: HTMLElement): Box {
  const r = drawn(el, el.getBoundingClientRect()), o = layer.getBoundingClientRect()
  return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }
}
const filled = (c: string) => c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c)
/** Whether an element is a line of words (no background or border of its own, no picture in it). */
function wordy(el: HTMLElement) {
  const cs = styleOf(el)
  if (el.scrollWidth > el.clientWidth && ['auto', 'scroll'].includes(cs.overflowX)) return false
  return !(filled(cs.backgroundColor) || cs.backgroundImage !== 'none' || parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0 || !el.textContent?.trim() || el.querySelector('svg, img, video, canvas'))
}
/** Where an element shows: a line of text (no background or border of its own) by its words, so its dot
 *  sits at the end of the words rather than at the far end of a wide block; anything else by its box. */
function shapeIn(el: HTMLElement, layer: HTMLElement, words = wordy(el)): Box {
  const box = boxIn(el, layer)
  if (!words) return box
  const range = el.ownerDocument.createRange()
  range.selectNodeContents(el)
  const r = drawn(el, range.getBoundingClientRect()), o = layer.getBoundingClientRect()
  return r.width ? { x: r.left - o.left, y: box.y, w: r.width, h: box.h } : box
}
type Mark = { key: string; n: number; box: Box; rtl: boolean }
/** Where the design's own box starts over the layer, and its scale (a device view's zoom). */
type Origin = { x: number; y: number; k: number }
/** A box measured when the design was at `from`, where it is now that the design is at `to`. */
const carried = (b: Box, from: Origin, to: Origin): Box => {
  const q = to.k / (from.k || 1)
  return { x: to.x + (b.x - from.x) * q, y: to.y + (b.y - from.y) * q, w: b.w * q, h: b.h * q }
}
const shownOn = (b: Box, W: number, H: number) => b.x + b.w > -4 && b.y + b.h > -4 && b.x < W + 4 && b.y < H + 4
/** Where a spot's dot sits: its top end corner; a small element's (a hairline, a badge) just past its
 *  end on its middle line, beside it rather than on it. */
export function dotAt(m: Pick<Mark, 'box' | 'rtl'>) {
  const { x, y, w, h } = m.box
  const end = m.rtl ? x : x + w
  if (h < 16 || w < 16) return { x: m.rtl ? end - 10 : end + 10, y: y + h / 2 }
  return { x: m.rtl ? end + 1 : end - 1, y: y + 1 }
}

/** Dots that would sit on one another (a badge just inside a picture's corner) are moved apart, each
 *  later one stepped inward along its element's top edge (or down, where it has no room), until every
 *  dot has its own hit area. */
export function apart(list: { key: string; at: { x: number; y: number }; rtl: boolean }[], hit: number) {
  const out: { key: string; at: { x: number; y: number } }[] = []
  const near = (p: { x: number; y: number }) => out.some(o => Math.abs(o.at.x - p.x) < hit && Math.abs(o.at.y - p.y) < hit)
  for (const d of list) {
    let p = d.at
    for (let i = 1; near(p) && i <= 6; i++) p = { x: d.at.x + (d.rtl ? hit : -hit) * i, y: d.at.y }
    if (near(p)) p = { x: d.at.x, y: d.at.y + hit }
    out.push({ key: d.key, at: p })
  }
  return out
}
const placed = (list: { key: string; at: { x: number; y: number } }[], key: string) => list.find(d => d.key === key)?.at

// ---------- shared hooks ----------
export const useNarrow = () => useSyncExternalStore(f => { const m = matchMedia('(max-width: 639px)'); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, () => matchMedia('(max-width: 639px)').matches)
export const useOptState = (os: OptStore) => useSyncExternalStore(os.subscribe, os.get)
/** Re-renders on any change to the design's values (tweaks, copy, what shows for now) or its pictures. */
export function useValues() {
  const [, set] = useState(0)
  useEffect(() => {
    const bump = () => set(n => n + 1)
    const offs = [tweaks.subscribe(bump), copy.subscribe(bump), options.subscribe(bump), pictureStore.subscribe(bump)]
    return () => offs.forEach(f => f())
  }, [])
}
export function usePhase() {
  const { store, optAct } = useCtx()
  return useSyncExternalStore(store.subscribe, () => optAct.phase())
}

// ---------- a tile ----------
export const still = (p: Picture | undefined): p is Still => !!p && typeof p === 'object'
/** One scale for all of a facet's pictures, so a size reads as bigger or smaller: as big as the biggest
 *  fits its tile (a small element up to 2.2 times). Words are fitted by their height and cut at the
 *  tile's edge, so their size still shows. */
export function fitOf(pics: (Picture | undefined)[], w: number, h: number) {
  const ps = pics.filter(still)
  if (!ps.length) return 1
  if (ps.every(p => p.text)) return Math.min(1.1, ...ps.map(p => (h - 14) / p.h))
  const solid = ps.filter(p => p.h > 4 && p.w > 4)
  return solid.length ? Math.min(2.2, ...solid.map(p => Math.min((w - 12) / p.w, (h - 10) / p.h))) : 1
}
/** The picture of an option, at the facet's scale. */
export function Pic({ pic, w, k }: { pic: Picture | undefined; w: number; k: number }) {
  if (!pic || pic === 'failed') return null
  if (pic === 'empty') return <span className="size-6 rounded-md border border-dashed border-zinc-400/70" />
  // A hairline: as long as the tile allows, a few px thick, so the line shows at all.
  if (pic.h <= 4 || pic.w <= 4) {
    const across = pic.h <= 4, kx = across ? (w - 16) / pic.w : Math.max(k, 3 / pic.w), ky = across ? Math.max(k, 3 / pic.h) : (w - 16) / pic.h
    return <span aria-hidden dir={pic.rtl ? 'rtl' : 'ltr'} className="pointer-events-none relative block shrink-0 overflow-hidden" style={{ width: pic.w * kx, height: pic.h * ky }}>
      <span className={`absolute top-0 block ${pic.rtl ? 'right-0 origin-top-right' : 'left-0 origin-top-left'}`} style={{ width: pic.w, height: pic.h, transform: `scale(${kx}, ${ky})` }} dangerouslySetInnerHTML={{ __html: pic.html }} />
    </span>
  }
  const cut = pic.w * k > w - 8
  return (
    // Laid out in the element's own direction (not the shell's): a cut keeps where its words start.
    <span aria-hidden dir={pic.rtl ? 'rtl' : 'ltr'} className={`pointer-events-none relative block shrink-0 overflow-hidden ${cut ? (pic.rtl ? '[mask-image:linear-gradient(to_left,#000_80%,transparent)]' : '[mask-image:linear-gradient(to_right,#000_80%,transparent)]') : ''}`} style={{ width: Math.min(pic.w * k, w - 8), height: pic.h * k }}>
      <span className={`absolute top-0 block ${pic.rtl ? 'right-0 origin-top-right' : 'left-0 origin-top-left'}`} style={{ width: pic.w, height: pic.h, transform: `scale(${k})` }} dangerouslySetInnerHTML={{ __html: pic.html }} />
    </span>
  )
}

/** One option's tile. `num`: its number for the digit keys (a round's step), shown at its corner. */
export function Tile({ f, i, pic, k, bg, big, drawing, chosenNow, previewed, num, disabled, onPick, onPreview }: {
  f: Facet; i: number; pic: Picture | undefined; k: number; bg: string; big?: boolean; drawing: boolean; chosenNow: boolean; previewed: boolean; num?: number; disabled?: boolean; onPick(): void; onPreview(on: boolean): void
}) {
  const o = f.options[i], today = f.today === i
  const ring = chosenNow ? 'ring-2 ring-proto-primary' : previewed ? 'ring-[1.5px] ring-zinc-400/80' : 'ring-1 ring-black/[.08] dark:ring-white/10'
  // On every move, not only on entering: a tile entered while the pictures were still being drawn shows once they are.
  const enter = (e: React.PointerEvent) => { if (e.pointerType === 'mouse' && !previewed && !chosenNow) onPreview(true) }
  if (f.kind === 'words') return (
    <button type="button" data-option-tile={i} aria-pressed={chosenNow} disabled={disabled}
      onPointerMove={enter} onFocus={() => onPreview(true)} onBlur={() => onPreview(false)} onClick={onPick}
      className={`flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1 text-start disabled:opacity-50 ${previewed ? 'bg-zinc-900/[.05] dark:bg-white/[.07]' : 'hover:bg-zinc-900/[.04] dark:hover:bg-white/[.05]'}`}>
      {num !== undefined && <span className="w-3 shrink-0 text-center text-[11px] font-medium tabular-nums text-zinc-400">{num}</span>}
      <span className={`flex min-w-0 flex-1 items-center rounded-lg bg-white px-3 dark:bg-zinc-800 ${ring} ${big ? 'min-h-12 py-2 text-[16px]' : 'min-h-11 py-1.5 text-[15px]'}`}>
        <span dir="auto" className="line-clamp-2 min-w-0 flex-1 font-semibold leading-snug text-zinc-900 dark:text-zinc-100">{o.name}</span>
        {today && <span className={`ms-2 shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium leading-4 text-zinc-500 ring-1 ring-current dark:text-zinc-400`}>{t('Now')}</span>}
      </span>
    </button>
  )
  const swatch = f.kind === 'color' && (!pic || pic === 'failed') && typeof o.value === 'string'
  return (
    <button type="button" data-option-tile={i} aria-pressed={chosenNow} aria-label={o.name} disabled={disabled}
      onPointerMove={enter} onFocus={() => onPreview(true)} onBlur={() => onPreview(false)} onClick={onPick}
      className={`group relative flex shrink-0 flex-col items-center gap-1 rounded-2xl p-1 pb-1.5 disabled:opacity-50 ${big ? 'w-full' : 'w-[78px]'} ${previewed ? 'bg-zinc-900/[.05] dark:bg-white/[.07]' : 'hover:bg-zinc-900/[.04] dark:hover:bg-white/[.05]'}`}>
      <span data-option-picture={pic && typeof pic === 'object' && !(f.kind === 'toggle' && o.value === false) ? '' : undefined} className={`relative grid w-full place-items-center overflow-hidden rounded-xl ${ring} ${big ? 'h-[68px]' : 'h-[58px]'}`} style={{ background: bg }}>
        {drawing && !pic ? <span className="size-full animate-pulse bg-zinc-900/[.04] dark:bg-white/[.05]" />
          : swatch ? <span className="size-7 rounded-full ring-1 ring-black/10" style={{ background: o.value as string }} />
          : f.kind === 'toggle' && o.value === false ? <Pic pic="empty" w={0} k={1} />
          : pic && pic !== 'failed' ? <Pic pic={pic} w={big ? 84 : 70} k={k} />
          : <span dir="auto" className="line-clamp-2 px-1 text-center text-[11px] font-medium text-zinc-700 dark:text-zinc-200">{o.name}</span>}
        {chosenNow && <span className="absolute end-1 top-1 grid size-4 place-items-center rounded-full bg-proto-primary text-white shadow-[0_0_0_2px_white] dark:shadow-[0_0_0_2px_#18181b]"><Icon name="check" className="size-2.5" /></span>}
        {num !== undefined && <span className="absolute start-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-white/90 px-1 text-[10px] font-medium tabular-nums text-zinc-500 shadow-[0_0_0_1px_rgb(0_0_0/.06)] dark:bg-zinc-900/85 dark:text-zinc-400">{num}</span>}
      </span>
      <span dir="auto" className={`max-w-full truncate text-[12px] leading-4 ${chosenNow ? 'font-semibold text-zinc-900 dark:text-white' : 'text-zinc-600 dark:text-zinc-300'}`}>{o.name}</span>
      <span className="h-3 text-[10px] leading-3 text-zinc-400">{today ? t('Now') : previewed && !chosenNow ? t('Showing') : ''}</span>
    </button>
  )
}

/** Tiles in one row that scrolls sideways once they no longer fit, with a fade and an arrow on the side that has more. */
export function Strip({ children, pick, big }: { children: ReactNode; pick: number; big?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ start: true, end: true })
  const read = useCallback(() => {
    const el = ref.current
    if (!el) return
    const x = Math.abs(el.scrollLeft)
    setEdge({ start: x < 2, end: x + el.clientWidth >= el.scrollWidth - 2 })
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const tile = el.querySelectorAll<HTMLElement>('[data-option-tile]')[pick]
    // Centred on the chosen one, measured on the screen so it holds in either direction.
    if (tile) { const t = tile.getBoundingClientRect(), r = el.getBoundingClientRect(); el.scrollLeft += (t.left + t.width / 2) - (r.left + r.width / 2) }
    read()
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      const max = el.scrollWidth - el.clientWidth, x = Math.abs(el.scrollLeft)
      if ((e.deltaY > 0 && x >= max - 1) || (e.deltaY < 0 && x <= 1)) return
      e.preventDefault()
      el.scrollBy({ left: rtl ? -e.deltaY : e.deltaY })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [read]) // eslint-disable-line react-hooks/exhaustive-deps
  // A tile chosen from afar (a digit key, a step opened again) is brought into view.
  useEffect(() => {
    const el = ref.current, tile = el?.querySelectorAll<HTMLElement>('[data-option-tile]')[pick]
    if (!el || !tile) return
    const t = tile.getBoundingClientRect(), r = el.getBoundingClientRect()
    if (t.left < r.left || t.right > r.right) el.scrollBy({ left: t.left < r.left ? t.left - r.left - 8 : t.right - r.right + 8, behavior: 'smooth' })
  }, [pick])
  const step = (dir: 1 | -1) => { const el = ref.current; if (el) el.scrollBy({ left: (rtl ? -dir : dir) * el.clientWidth * 0.8, behavior: 'smooth' }) }
  const ARROW = `absolute ${big ? 'top-[34px]' : 'top-[20px]'} grid size-7 place-items-center rounded-full bg-white text-zinc-700 shadow-md ring-1 ring-black/10 hover:bg-zinc-100 hover:text-zinc-900 dark:bg-zinc-700 dark:text-zinc-100 dark:ring-white/15 dark:hover:bg-zinc-600`
  return (
    <div className="relative" data-base-ui-swipe-ignore="">
      <div ref={ref} data-option-strip="" onScroll={read} className={`relative flex snap-x snap-mandatory gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${big ? 'gap-1.5' : ''}`}>
        {children}
      </div>
      <span aria-hidden className={`pointer-events-none absolute inset-y-0 end-0 w-10 bg-gradient-to-l from-white to-transparent transition-opacity rtl:bg-gradient-to-r dark:from-zinc-900 ${edge.end ? 'opacity-0' : 'opacity-100'}`} />
      <span aria-hidden className={`pointer-events-none absolute inset-y-0 start-0 w-10 bg-gradient-to-r from-white to-transparent transition-opacity rtl:bg-gradient-to-l dark:from-zinc-900 ${edge.start ? 'opacity-0' : 'opacity-100'}`} />
      {!edge.end && <button type="button" data-option-next="" aria-label={t('More options')} onClick={() => step(1)} className={`${ARROW} end-0`}><Icon name="right" className="size-3.5" /></button>}
      {!edge.start && <button type="button" data-option-prev="" aria-label={t('Earlier options')} onClick={() => step(-1)} className={`${ARROW} start-0`}><Icon name="left" className="size-3.5" /></button>}
    </div>
  )
}

/** Press and hold to see the design as it was (every changed element at today's value). */
export function HoldOriginal({ compact = false, big = false }: { compact?: boolean; big?: boolean }) {
  const { optStore } = useCtx()
  const st = useOptState(optStore).stage
  useValues()
  const on = !!st && options.comparing() === st
  // Held by this button: let go when it goes (the panel closes, the tray empties) while still held,
  // so the original never sticks.
  const mine = useRef<Element | null>(null)
  const hold = (v: boolean) => { if (!st) return; if (v) mine.current = st; else if (mine.current !== st) return; else mine.current = null; options.compare(st, v) }
  useEffect(() => () => { const was = mine.current; mine.current = null; if (was && options.comparing() === was) options.compare(was, false) }, [])
  useEffect(() => { if (!on) mine.current = null }, [on])
  return (
    <button type="button" data-option-original="" data-base-ui-swipe-ignore="" aria-pressed={on} title={`${t('Hold to see the original')} · \\`}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); hold(true) }}
      onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onLostPointerCapture={() => hold(false)}
      onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hold(true) } }} onKeyUp={() => hold(false)} onBlur={() => hold(false)}
      onContextMenu={e => e.preventDefault()}
      className={`flex shrink-0 touch-none select-none items-center gap-1.5 rounded-full font-medium ${big ? 'h-9 px-3 text-[12px]' : 'h-8 px-2.5 text-[12px]'} ${on ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10'}`}>
      <Icon name="original" className="size-3.5" />{!compact && (on ? t('This is the original') : t('Original'))}
    </button>
  )
}

/** Move between properties of the same element. Each property keeps its own selected value. */
function FacetStepper({ facet, index, count, changed, big, onStep }: {
  facet: Facet; index: number; count: number; changed: boolean; big?: boolean; onStep: (index: number) => void
}) {
  const step = (offset: number) => {
    const next = index + offset
    if (next >= 0 && next < count) onStep(next)
  }
  const button = `grid shrink-0 place-items-center rounded-xl text-zinc-600 hover:bg-black/5 aria-disabled:opacity-30 aria-disabled:hover:bg-transparent dark:text-zinc-300 dark:hover:bg-white/10 dark:aria-disabled:hover:bg-transparent ${big ? 'size-11' : 'size-9'}`
  return (
    <div role="group" aria-label={t('Option properties')} data-option-facet-stepper="" data-base-ui-swipe-ignore=""
      className="flex items-center rounded-xl bg-zinc-900/[.05] dark:bg-white/[.07]"
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        e.stopPropagation()
        step((e.key === 'ArrowLeft') === rtl ? 1 : -1)
      }}>
      <button type="button" data-option-facet-prev="" aria-label={t('Previous property')} aria-disabled={index === 0}
        onClick={() => step(-1)} className={button}><Icon name="left" /></button>
      <div aria-live="polite" aria-atomic="true" className="min-w-0 flex-1 px-1 text-center leading-tight">
        <div className="flex items-center justify-center gap-1.5 font-semibold">
          <bdi className="truncate">{facet.kind === 'words' ? t('Words') : facet.label}</bdi>
          {changed && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-proto-primary" />}
        </div>
        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
          {t('{current} of {total}', { current: index + 1, total: count })}
        </div>
      </div>
      <button type="button" data-option-facet-next="" aria-label={t('Next property')} aria-disabled={index === count - 1}
        onClick={() => step(1)} className={button}><Icon name="right" /></button>
    </div>
  )
}

/** The panel's body, for the popover and the sheet: the property switcher, tiles, and footer. */
export function OptionsBody({ spot, big }: { spot: Spot; big?: boolean }) {
  const { optStore, optAct } = useCtx()
  const s = useOptState(optStore)
  useValues()
  const phase = usePhase()
  const st = s.stage!
  const tab = Math.min(s.tab, spot.facets.length - 1)
  const f = spot.facets[tab]
  const el = spot.els[0]
  const n = f.options.length
  const words = f.kind === 'words'
  const pv = options.previewed()
  const now = chosen(st, f)
  const bg = el ? backdropOf(el) : 'transparent'
  const narrow = useNarrow()
  const { key, pics, drawing } = useFacetPictures(spot, f)
  const preview = (i: number) => (on: boolean) => {
    if (phase === 'sent' || narrow || drawing) return
    if (on) options.preview(st, f, i)
    else { const now = options.previewed(); if (now?.key === f.key && now.index === i) options.preview(st, null) }
  }
  // Pictures done while the pointer rests on a tile: that tile shows now, without another move.
  useEffect(() => {
    if (drawing || narrow || phase === 'sent') return
    const over = document.querySelector<HTMLElement>('[data-options-pop] [data-option-tile]:hover') ?? document.activeElement?.closest<HTMLElement>('[data-options-pop] [data-option-tile]')
    if (over) options.preview(st, f, Number(over.dataset.optionTile))
  }, [drawing]) // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (i: number) => () => {
    options.choose(st, f, i)
    options.preview(st, null)
    if (f.from === 'copy') optAct.reviewCopy(st, f.id)
    else optAct.review(spot)
  }
  const k = fitOf(pics, big ? 84 : 70, big ? 68 : 58)
  const tiles = f.options.map((_, i) => (
    <Tile key={`${f.key}-${i}`} f={f} i={i} pic={pics[i]} k={k} bg={bg} big={big} drawing={drawing}
      chosenNow={now === i} previewed={pv?.key === f.key && pv.index === i && now !== i}
      onPreview={preview(i)} onPick={pick(i)} />
  ))
  return (
    <div className="flex min-h-0 flex-col gap-2">
      {spot.facets.length > 1 && (
        <FacetStepper facet={f} index={tab} count={spot.facets.length} changed={isChanged(st, f)} big={big} onStep={optAct.setTab} />
      )}
      <div className={big && words ? 'min-h-14 overflow-y-auto overscroll-contain' : undefined}
        onPointerLeave={() => { if (pv?.key === f.key) options.preview(st, null) }}>
        {words
          ? <div className="flex flex-col gap-0.5">{tiles}</div>
          : n > 4 && !big
            ? <div className="max-w-[332px]"><Strip pick={Math.max(0, now)}>{tiles}</Strip></div>
            : big && n > 4
              ? <Strip pick={Math.max(0, now)} big>{f.options.map((_, i) => <div key={i} className="w-[88px] shrink-0 snap-start">{tiles[i]}</div>)}</Strip>
              : <div className={big ? 'grid gap-1.5' : 'flex gap-1'} style={big ? { gridTemplateColumns: `repeat(${Math.max(3, n)}, minmax(0,1fr))` } : undefined}>{tiles}</div>}
      </div>
      {spot.els.length > 1 && <p className="px-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">{tn(spot.els.length, 'Changes all {n} of them together', 'Changes all {n} of them together')}</p>}
      <OptionsFooter key={f.key} spot={spot} facet={f} big={big} />
    </div>
  )
}

/** Keep both rows in place while their heights and opacity trade off. Only the active row accepts input. */
function OptionsFooter({ spot, facet, big }: { spot: Spot; facet: Facet; big?: boolean }) {
  const { optAct, optStore } = useCtx()
  const { sending } = useOptState(optStore)
  const phase = usePhase()
  const more = optAct.asking('more', spot.key)
  const [note, setNote] = useState<string | null>(null)
  const composing = note !== null && !more
  const box = useRef<HTMLTextAreaElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  const noteId = useId()
  useLayoutEffect(() => {
    if (composing) box.current?.focus({ preventScroll: true })
    if (!composing && returnFocus.current) {
      returnFocus.current = false
      trigger.current?.focus({ preventScroll: true })
    }
  }, [composing])
  const cancel = () => {
    returnFocus.current = true
    setNote(null)
  }
  const send = () => {
    if (note === null || sending) return
    void optAct.ask('more', { spot, facet, note }).then(() => setNote(null))
  }
  const h = big ? 'h-9 text-[12px]' : 'h-8 text-[12px]'
  const row = (on: boolean) => `grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none ${on ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`
  const prompt = t('What should the new options try? (optional)')
  return (
    <div className={`border-t border-black/[.06] pt-1.5 dark:border-white/[.08] ${big ? '-mx-1' : '-mx-0.5'}`}>
      <div className={row(!composing)} inert={composing}>
        <div className="min-h-0 overflow-clip">
          <div className="flex items-center gap-1">
            {more
              ? <span data-option-asking="more" className={`flex min-w-0 flex-1 items-center gap-1.5 px-2 text-zinc-500 ${h}`}><Icon name="spinner" className="size-3.5 shrink-0 animate-spin text-proto-primary" /><span className="truncate"><AgentSays say={a => t('{agent} is adding options', { agent: a })} /></span></span>
              : <button ref={trigger} type="button" data-option-more="" aria-controls={noteId} aria-expanded={composing} disabled={phase === 'sent' || sending} onClick={() => setNote('')}
                  className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-medium text-zinc-600 hover:bg-zinc-900/5 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-white/10 ${h}`}>
                  <Icon name="sparkle" className="size-3.5 text-proto-primary" />{t('More options')}
                </button>}
            {!more && <span className="flex-1" />}
            <HoldOriginal big={big} />
          </div>
        </div>
      </div>
      <div id={noteId} data-option-more-box="" className={row(composing)} inert={!composing}>
        <div className="min-h-0 overflow-clip">
          <div className="flex flex-col gap-1.5 pt-0.5">
            {/* WebKit can paint a native RTL placeholder past the edge of the focused textarea. */}
            <div className={`relative ${big ? 'text-[16px]' : 'text-[12px]'}`}>
              <textarea ref={box} data-option-more-note="" rows={2} value={note ?? ''} dir={rtl && !note ? 'rtl' : 'auto'} maxLength={1000} aria-label={prompt}
                onChange={e => setNote(e.target.value)}
                onKeyDown={e => {
                  e.stopPropagation()
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Escape') { e.preventDefault(); cancel() }
                  else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
                }}
                className="block w-full resize-none rounded-xl bg-zinc-900/[.05] px-3 py-2 text-zinc-900 outline-none focus-visible:shadow-[inset_0_0_0_1.5px_var(--proto-focus)] dark:bg-white/[.07] dark:text-zinc-100" />
              {!note && <span data-option-more-hint="" aria-hidden="true" className="pointer-events-none absolute inset-0 text-balance px-3 py-2 text-zinc-500 dark:text-zinc-400">{prompt}</span>}
            </div>
            <div className="flex items-center justify-end gap-1">
              <button type="button" data-option-more-cancel="" onClick={cancel} className={`rounded-full px-3 font-medium text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10 ${h}`}>{t('Cancel')}</button>
              <button type="button" data-option-more-send="" disabled={sending} onClick={send} className={`${PRIMARY} flex items-center gap-1.5 rounded-full px-3.5 font-semibold disabled:opacity-40 ${h}`}>
                <Icon name="sparkle" className="size-3.5" /><AgentSays say={a => t('Ask {agent} for options', { agent: a })} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * The pictures of a facet's options, drawn once per option (pictures.ts) and kept until the design
 * changes around them. The key they are kept under is frozen while they are drawn (the element shows
 * each option meanwhile), and drawing waits `delay` ms (a round's spotlight moving into place first).
 */
export function useFacetPictures(spot: Spot, f: Facet, { on = true, delay = 30 }: { on?: boolean; delay?: number } = {}) {
  const { host, optStore } = useCtx()
  const s = useOptState(optStore)
  const st = s.stage!
  const drawing = !!s.cover
  const live = keyOf(st, spot, f)
  const frozen = useRef(live)
  if (!drawing) frozen.current = live
  const key = frozen.current
  useEffect(() => {
    if (!on || f.kind === 'words' || !spot.els[0]) return
    let alive = true
    const tm = setTimeout(() => {
      if (!alive) return
      const find = () => spotsOf(st).find(x => x.key === spot.key)?.els[0] ?? null
      void drawFacet(st, f, key, find, cover => {
        const e = find()
        if (cover && e) { const still = stillOf(e); optStore.set({ cover: still ? { ...still, box: boxIn(e, host.layer) } : null }) }
        else optStore.set({ cover: null })
      })
    }, delay)
    return () => { alive = false; clearTimeout(tm) }
  }, [key, f.key, on]) // eslint-disable-line react-hooks/exhaustive-deps
  return { key, pics: f.options.map((_, i) => pictureOf(key, i)), drawing }
}

export function AgentSays({ say }: { say: (agent: string) => string }) {
  const agent = useAgentName()
  return <>{say(agent)}</>
}

const KINDS = ['Color', 'Size', 'Weight', 'Words'] as const
/** For an element with no options yet: which kinds to try, then wait for the agent's. */
export function AskBody({ el, big }: { el: HTMLElement; big?: boolean }) {
  const { optAct, optStore } = useCtx()
  const s = useOptState(optStore)
  const [kinds, setKinds] = useState<string[]>(['Color'])
  const name = (k: string) => k === 'Color' ? t('Color') : k === 'Size' ? t('Size') : k === 'Weight' ? t('Weight') : t('Words')
  return (
    <div className="flex flex-col gap-2">
      <p className={`text-zinc-500 dark:text-zinc-400 ${big ? 'text-[14px]' : 'text-[12px]'}`}>{t('This element has no options yet. What should change?')}</p>
      <div className="flex flex-wrap gap-1">
        {KINDS.map(k => (
          <button key={k} type="button" data-option-kind={k} aria-pressed={kinds.includes(k)} onClick={() => setKinds(x => x.includes(k) ? x.filter(y => y !== k) : [...x, k])}
            className={`rounded-full px-3 font-medium ${big ? 'h-9 text-[12px]' : 'h-7 text-[12px]'} ${kinds.includes(k) ? 'bg-proto-primary-soft text-proto-primary-soft-fg ring-1 ring-proto-primary/40' : 'bg-zinc-900/[.05] text-zinc-600 dark:bg-white/[.07] dark:text-zinc-300'}`}>{name(k)}</button>
        ))}
      </div>
      <button type="button" data-option-ask="" disabled={!kinds.length || s.sending} onClick={() => { void optAct.ask('ask', { el, kinds: kinds.map(k => k.toLowerCase()) }).then(() => optAct.close()) }}
        className={`flex items-center justify-center gap-1.5 rounded-xl font-semibold disabled:opacity-40 ${PRIMARY} ${big ? 'h-10 text-[12px]' : 'h-9 text-[12px]'}`}>
        <Icon name="sparkle" className="size-3.5" /><AgentSays say={a => t('Ask {agent} for options', { agent: a })} />
      </button>
    </div>
  )
}

// ---------- colors read off the design ----------
let paint: CanvasRenderingContext2D | null = null
const alphaOf = (color: string) => {
  paint ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!paint) return 1
  paint.clearRect(0, 0, 1, 1); paint.fillStyle = '#000'; paint.fillStyle = color; paint.fillRect(0, 0, 1, 1)
  return paint.getImageData(0, 0, 1, 1).data[3] / 255
}
/** What is behind an element on the design: the nearest background that isn't see-through. */
export function backdropOf(el: Element | null) {
  for (let e = el?.parentElement ?? null; e; e = e.parentElement) {
    const cs = styleOf(e), bg = cs.backgroundColor
    // A gradient behind it (a hero's banner) is its backdrop as it is.
    if (/gradient\(/.test(cs.backgroundImage)) return `${cs.backgroundImage}${bg !== 'transparent' ? `, ${bg}` : ''}`
    if (bg !== 'transparent' && alphaOf(bg) > 0.05) return bg
  }
  return el && (el.ownerDocument.documentElement.classList.contains('dark')) ? '#09090b' : '#ffffff'
}

// ---------- over the stage: the dots, the outline of what is pointed at, the panel ----------
/** Whether something of the shell's own is open over the page (settings, Share, a menu, the Tweaks
 *  panel, a dialog): its keys, Esc first, are its own. The options panel and sheet, the round's card,
 *  the island and the design itself are not. */
export function shellBusy() {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open], [data-pop], [role="menu"], [role="listbox"]')]
    .some(d => !d.closest('[data-options-pop], [data-options-sheet], [data-round-layer], [data-island], [data-mount], [hidden], [inert]') && d.getClientRects().length > 0)
}
/** What is a control of its own on the design: a click on it (or in it) stays its own. */
export const INTERACTIVE = 'a[href], button, input, select, textarea, label, summary, [role="button"], [role="link"], [contenteditable]:not([contenteditable="false"])'
export const CARD = 'bg-white text-zinc-900 ring-1 ring-black/[.08] shadow-[0_18px_44px_-14px_rgb(0_0_0/.35)] dark:bg-zinc-900 dark:text-zinc-100 dark:ring-white/10'

export function OptionsLayer() {
  const { host, store, copyStore, optStore, optAct, roundAct } = useCtx()
  const s = useOptState(optStore)
  const mode = useSyncExternalStore(store.subscribe, () => store.get().mode.kind)
  const copying = useSyncExternalStore(copyStore.subscribe, () => copyStore.get().on)
  const inbox = useSyncExternalStore(store.subscribe, () => store.get().inbox)
  const phase = usePhase()
  const narrow = useNarrow()
  useValues()
  const st = s.stage
  const on = !!st && (mode === 'idle' || mode === 'time') && !copying
  const [marks, setMarks] = useState<Mark[]>([])
  const [hover, setHover] = useState<{ key: string; n: number } | null>(null)
  // The box the open panel and its dot stay on: where the element was when it opened, moved only by a
  // scroll or a resize, never by an option that changes the element's size.
  // Kept relative to the design's own box and scale, so the design moving (a sheet lifting it, a zoom)
  // carries it along.
  const pin = useRef<{ key: string; box: Box; at: Origin } | null>(null)
  const moved = useRef(true)

  useEffect(() => { optAct.settle() }, [inbox, optAct])
  useEffect(() => {
    if (on) return
    if (s.open) optAct.close()
    // Options turned off (comment mode, copy mode) while the original was held: let it go.
    if (st && options.comparing() === st) options.compare(st, false)
  }, [on]) // eslint-disable-line react-hooks/exhaustive-deps

  // Measured on layout, scroll, resize, DOM mutation, zoom, and active transitions (layout-watch.ts):
  // stays locked to phone sheets, lifts, device-view zooms, and design motion while doing zero work
  // when idle. Which elements and how each is shaped are read again only when the design changes.
  const [origin, setOrigin] = useState<Origin>({ x: 0, y: 0, k: 1 })
  const [askBox, setAskBox] = useState<Box | null>(null)
  const quiet = !!st && on && roundAct.up()
  // A panel opened while the dots wait (from the right-click menu) is placed by its element's mark.
  const resting = quiet && !s.open && !Object.values(s.rec.markers ?? {}).some(m => m.shown)
  useEffect(() => {
    if (!st || !on) { setMarks([]); setAskBox(null); return }
    if (resting) return
    const layer = host.layer
    const clickable = new Set<HTMLElement>()
    let last = '', dirty = true, list: Spot[] = [], words = new WeakMap<HTMLElement, boolean>(), dirs = new WeakMap<HTMLElement, boolean>(), W = layer.clientWidth, H = layer.clientHeight
    const measure = () => {
      if (dirty || list.some(sp => sp.els.some(el => !el.isConnected))) {
        dirty = false
        const spots = spotsOf(st)
        const shown = spots.filter(spot => optAct.visible(spot, quiet))
        const waiting = phase === 'sent' && !quiet ? new Set(s.rec.sent?.items.map(i => i.key)) : null
        const measured = new Set([...shown.map(sp => sp.key), s.open])
        list = spots.filter(sp => measured.has(sp.key) || waiting?.has(sp.key))
        words = new WeakMap()
        dirs = new WeakMap()
        const next = new Set(shown.flatMap(sp => sp.els))
        for (const el of clickable) if (!next.has(el)) el.removeAttribute('data-options-clickable')
        for (const el of next) if (!clickable.has(el)) el.setAttribute('data-options-clickable', '')
        clickable.clear()
        for (const el of next) clickable.add(el)
      }
      const askTarget = s.open === ASK && s.askEl?.isConnected ? s.askEl : null
      if (!list.length && !askTarget) {
        if (last !== '[]') { last = '[]'; setMarks([]); setAskBox(null) }
        return
      }
      if (layer.clientWidth !== W || layer.clientHeight !== H) { W = layer.clientWidth; H = layer.clientHeight; moved.current = true }
      const next: Mark[] = []
      const r = (n2: number) => Math.round(n2 * 2) / 2
      for (const sp of list) sp.els.forEach((el, n) => {
        if (!el.isConnected) return
        let wd = words.get(el)
        if (wd === undefined) { wd = wordy(el); words.set(el, wd) }
        let isRtl = dirs.get(el)
        if (isRtl === undefined) { isRtl = styleOf(el).direction === 'rtl'; dirs.set(el, isRtl) }
        const box = shapeIn(el, layer, wd)
        if ((!box.w && !box.h && !el.dataset.tweak) || !shownOn(box, W, H)) return
        next.push({ key: sp.key, n, box: { x: r(box.x), y: r(box.y), w: r(box.w), h: r(box.h) }, rtl: isRtl })
      })
      const askRaw = askTarget ? boxIn(askTarget, layer) : null
      const askNext = askRaw ? { x: r(askRaw.x), y: r(askRaw.y), w: r(askRaw.w), h: r(askRaw.h) } : null
      const o = boxIn(st, layer), k = scaleOf(st)
      const at = { x: r(o.x), y: r(o.y), k: Math.round(k * 1000) / 1000 }
      const sig = JSON.stringify([next, at, askNext])
      if (sig !== last) { last = sig; setMarks(next); setAskBox(askNext); setOrigin(was => was.x === at.x && was.y === at.y && was.k === at.k ? was : at) }
    }
    const watch = watchLayout({
      stage: st,
      layer,
      measure,
      onMutate: () => { dirty = true },
      onScrollOrResize: () => { moved.current = true },
      observeDynamic: () => [...list.flatMap(sp => sp.els), s.open === ASK ? s.askEl : null],
      subscribe: trigger => {
        const changed = () => { dirty = true; trigger() }
        return [tweaks.subscribe(changed), copy.subscribe(changed), options.subscribe(changed)]
      },
    })
    return () => {
      watch.stop()
      for (const el of clickable) el.removeAttribute('data-options-clickable')
    }
  }, [st, on, host, resting, optAct, phase, quiet, s.rec, s.round, s.open, s.askEl])

  // Pointing at an element with options outlines it and names it.
  useEffect(() => {
    if (!st || !on || narrow) { setHover(null); return }
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const m = (e.target as Element | null)?.closest?.<HTMLElement>(MARKED)
      const sp = m && st.contains(m) ? spotsOf(st).find(x => x.els.includes(m)) : null
      setHover(h => sp && optAct.visible(sp, roundAct.up()) ? (h?.key === sp.key && h.n === sp.els.indexOf(m!) ? h : { key: sp.key, n: sp.els.indexOf(m!) }) : null)
    }
    const out = () => setHover(null)
    st.addEventListener('pointerover', over)
    st.addEventListener('pointerleave', out)
    return () => { st.removeEventListener('pointerover', over); st.removeEventListener('pointerleave', out) }
  }, [st, on, narrow, optAct, roundAct])

  // A click on an element with options opens its panel, as its dot does, when the
  // element is not a control of its own (a link, a button, a field) nor inside one: those keep their
  // click and open from the dot. Only at rest: never while commenting, in copy mode or anywhere
  // options are off.
  useEffect(() => {
    if (!st || !on || mode !== 'idle') return
    const doc = st.ownerDocument
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      // The end of selecting words (a drag, a double-click) is no click on the element.
      if (doc.getSelection?.()?.isCollapsed === false) return
      const t = e.target as Element | null
      const m = t?.closest?.<HTMLElement>(MARKED)
      if (!m || !st.contains(m)) return
      const own = t!.closest(INTERACTIVE)
      if (own && (st.contains(own) || own === st)) return
      const sp = spotsOf(st).find(x => x.els.includes(m))
      if (!sp || !optAct.visible(sp)) return
      if (optAct.markerOverride(sp) !== true && roundAct.clickSpot(sp.key)) return
      if (optStore.get().open !== sp.key) optAct.open(sp.key)
      else if (!narrow) optAct.close()
    }
    st.addEventListener('click', click)
    // It says so: a pointer over the elements a click opens.
    if (!doc.getElementById('proto-options-click')) {
      const css = doc.createElement('style')
      css.id = 'proto-options-click'
      css.textContent = `[data-options-clickable]:not(${INTERACTIVE}) { cursor: pointer }`
      doc.head.append(css)
    }
    return () => {
      st.removeEventListener('click', click)
    }
  }, [st, on, mode, narrow, optAct, optStore, roundAct])

  // Keys while a panel is open or something changed, in the page and in a device view's frame: Esc
  // closes the panel, and \ held shows the original.
  useEffect(() => {
    if (!st || !on) return
    const docs = [...new Set([document, st.ownerDocument])]
    const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"], [contenteditable=""]')
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !typing(e) && !e.defaultPrevented && !shellBusy()) {
        // The panel closes first. A round's card goes back to its row from the shell's own Esc (after
        // the comments, menus and dialogs over it); only a device view's frame, whose keys never reach
        // the shell, has it here.
        const framed = e.currentTarget !== document
        const c = store.get()
        if (optStore.get().open ? (optAct.close(), true) : framed && !c.sheet && !c.island && !c.active && roundAct.escape()) { e.preventDefault(); e.stopImmediatePropagation(); return }
      }
      if (back(e) && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e) && choiceSpotsOf(st).some(sp => sp.facets.some(f => isChanged(st, f)))) { e.preventDefault(); options.compare(st, true) }
    }
    // By the key's place as well as its character: on a keyboard in another language \\ types something else.
    const back = (e: KeyboardEvent) => e.code === 'Backslash' || e.key === '\\'
    const up = (e: KeyboardEvent) => { if (back(e) && options.comparing() === st) options.compare(st, false) }
    const blur = () => { if (options.comparing() === st) options.compare(st, false) }
    for (const d of docs) { listen(d, 'keydown', down, true); d.addEventListener('keyup', up, true) }
    addEventListener('blur', blur)
    return () => { for (const d of docs) { d.removeEventListener('keydown', down, true); d.removeEventListener('keyup', up, true) }; removeEventListener('blur', blur) }
  }, [st, on, optStore, optAct, roundAct, store])

  // A click outside the panel, its dot and its element closes it, in a device view's frame too.
  useEffect(() => {
    if (!s.open || narrow || !st) return
    const out = (e: MouseEvent) => {
      const el = e.target as Element
      if (el.closest?.('[data-options-pop], [data-option-dot], [data-ctx], [data-island]')) return
      const m = el.closest?.<HTMLElement>(MARKED)
      if (m && st.contains(m) && spotsOf(st).some(x => x.key === s.open && x.els.includes(m))) return
      optAct.close()
    }
    const inner = st.ownerDocument !== document ? st.ownerDocument : null
    listen(document, 'pointerdown', out, true)
    inner?.addEventListener('pointerdown', out, true)
    return () => { document.removeEventListener('pointerdown', out, true); inner?.removeEventListener('pointerdown', out, true) }
  }, [s.open, narrow, st, optAct])

  // A panel whose element went away (Claude took the control out, the tab inside the design closed) closes.
  const spots = st && on ? spotsOf(st) : []
  const openSpot = s.open && s.open !== ASK ? spots.find(x => x.key === s.open) ?? null : null
  useEffect(() => { if (s.open && s.open !== ASK && !openSpot && marks.length) optAct.close() }, [s.open, !!openSpot, marks.length]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!st || !on) return null
  // A round's card on show (at rest, a step, the summary) has the design to itself: no dots, no outline.
  const markOf = (key: string, n = 0) => marks.find(m => m.key === key && m.n === n) ?? marks.find(m => m.key === key)
  // Pinned while open.
  const openMark = openSpot ? markOf(openSpot.key) : undefined
  if (!s.open) pin.current = null
  else if (openMark && (!pin.current || pin.current.key !== s.open || moved.current)) { pin.current = { key: s.open, box: openMark.box, at: origin }; moved.current = false }
  const pinned = s.open && pin.current?.key === s.open ? carried(pin.current.box, pin.current.at, origin) : undefined
  const askShown = s.open === ASK && s.askEl ? (askBox ?? boxIn(s.askEl, host.layer)) : undefined
  const sent = phase === 'sent' ? s.rec.sent : undefined
  const sentKeys = new Set(sent?.items.map(i => i.key) ?? [])
  const applied = phase === 'applied' ? s.rec.sent : undefined
  const hoverSpot = hover && hover.key !== s.open ? spots.find(x => x.key === hover.key && optAct.visible(x, quiet)) : undefined
  const hoverMark = hover && hoverSpot ? markOf(hover.key, hover.n) : undefined
  const optionCount = (sp: Spot) => sp.facets.reduce((n, f) => n + f.options.length, 0)
  const asking = s.rec.asks.filter(a => a.kind === 'ask' && !a.seen)
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" data-options-layer="">
      {hoverSpot && hoverMark && (
        <div className="absolute" style={{ left: hoverMark.box.x - 4, top: hoverMark.box.y - 4, width: hoverMark.box.w + 8, height: hoverMark.box.h + 8 }}>
          <div className="absolute inset-0 rounded-[8px] border border-dashed border-proto-primary/50" />
          <span data-option-name="" className={`absolute -top-6 whitespace-nowrap rounded-full bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white shadow dark:bg-white dark:text-zinc-900 ${hoverMark.rtl ? 'start-0' : 'end-0'}`} dir="auto">
            {hoverSpot.label} · {tn(optionCount(hoverSpot), '{n} option', '{n} options')}
          </span>
        </div>
      )}
      {openSpot && pinned && (() => {
        // A big element (a card) is outlined inside its edge, where nothing around it (the card it is
        // in, the stage's edge) can cut the line off.
        const inside = pinned.w * pinned.h > 160 * 120 || pinned.x < 6 || pinned.y < 6 || pinned.x + pinned.w > host.layer.clientWidth - 6
        const g = inside ? -2 : 4
        return <div aria-hidden data-option-outline={inside ? 'inside' : 'outside'} className="absolute rounded-[8px] ring-[1.5px] ring-proto-primary" style={{ left: pinned.x - g, top: pinned.y - g, width: pinned.w + g * 2, height: pinned.h + g * 2 }} />
      })()}
      {askShown && <div aria-hidden className="absolute rounded-[8px] border-[1.5px] border-dashed border-proto-primary" style={{ left: askShown.x - 4, top: askShown.y - 4, width: askShown.w + 8, height: askShown.h + 8 }} />}
      {s.cover && (() => {
        const k = s.cover.box.w / (s.cover.w || 1)
        return <div aria-hidden data-option-cover="" className="absolute overflow-hidden" style={{ left: s.cover.box.x, top: s.cover.box.y, width: s.cover.box.w, height: s.cover.box.h }}>
          <div className="origin-top-left" style={{ width: s.cover.w, height: s.cover.h, transform: `scale(${k})` }} dangerouslySetInnerHTML={{ __html: s.cover.html }} />
        </div>
      })()}
      {(() => {
        const visible = spots.filter(sp => optAct.visible(sp, quiet) || (!quiet && sentKeys.has(sp.key)))
        const dots = apart(visible.flatMap(sp => {
          const m = sp.key === s.open && pinned ? { ...markOf(sp.key)!, box: pinned } : markOf(sp.key)
          return m ? [{ key: sp.key, at: dotAt(m), rtl: m.rtl }] : []
        }), narrow ? 34 : 22)
        return visible.map(sp => {
          const at = placed(dots, sp.key)
          if (!at) return null
          if (sentKeys.has(sp.key)) return <span key={sp.key} data-option-waiting={sp.key} className="absolute grid size-4 place-items-center rounded-full bg-amber-500 text-white shadow-[0_0_0_2px_white] dark:shadow-[0_0_0_2px_#18181b]" style={{ left: at.x - 8, top: at.y - 8 }}><Icon name="spinner" className="size-2.5 animate-spin" /></span>
          return <Dot key={sp.key} spot={sp} at={at} open={s.open === sp.key} hover={hover?.key === sp.key} fresh={s.rec.fresh.includes(sp.key)} phone={narrow}
            onHover={v => setHover(v ? { key: sp.key, n: 0 } : null)} />
        })
      })()}
      {/* Sent items whose element no longer has options (the agent is writing them in): found by where they were. */}
      {sent?.items.filter(i => !spots.some(sp => sp.key === i.key) && i.target).map(i => {
        const el = find(st, i.target!)
        if (!el) return null
        const b = shapeIn(el, host.layer), at = dotAt({ box: b, rtl: styleOf(el).direction === 'rtl' })
        return <span key={`w-${i.facet}`} className="absolute grid size-4 place-items-center rounded-full bg-amber-500 text-white shadow-[0_0_0_2px_white] dark:shadow-[0_0_0_2px_#18181b]" style={{ left: at.x - 8, top: at.y - 8 }}><Icon name="spinner" className="size-2.5 animate-spin" /></span>
      })}
      {applied && applied.items.map(i => {
        const spot = spots.find(sp => sp.key === i.key)
        if (spot && !optAct.visible(spot)) return null
        const el = i.target ? find(st, i.target) : null
        if (!el) return null
        const b = shapeIn(el, host.layer), at = dotAt({ box: b, rtl: styleOf(el).direction === 'rtl' })
        return <span key={`a-${i.facet}`} data-option-applied="" className="absolute z-20 grid size-4 place-items-center rounded-full bg-emerald-500 text-white shadow-[0_0_0_2px_white] dark:shadow-[0_0_0_2px_#18181b]" style={{ left: at.x - 8, top: at.y - 8 }}><Icon name="check" className="size-2.5" /></span>
      })}
      {asking.map(a => {
        const el = a.target ? find(st, a.target) : null
        if (!el) return null
        const b = boxIn(el, host.layer)
        return <div key={a.batch} data-option-asking="ask" className="absolute" style={{ left: b.x - 4, top: b.y - 4, width: b.w + 8, height: b.h + 8 }}>
          <div className="absolute inset-0 animate-pulse rounded-[8px] border-[1.5px] border-dashed border-proto-primary/70" />
          <span className="absolute start-0 top-full mt-1 flex items-center gap-1 whitespace-nowrap rounded-full bg-proto-primary px-2 py-0.5 text-[11px] font-medium text-white shadow"><Icon name="spinner" className="size-2.5 animate-spin" /><AgentSays say={a => t('{agent} is preparing options', { agent: a })} /></span>
        </div>
      })}
      {!narrow && openSpot && pinned && <Popover spot={openSpot} box={pinned} design={boxIn(st, host.layer)} />}
      {!narrow && s.open === ASK && s.askEl && askShown && <Popover el={s.askEl} box={askShown} />}
    </div>
  )
}

function Dot({ spot, at, open, hover, fresh, phone, onHover }: { spot: Spot; at: { x: number; y: number }; open: boolean; hover: boolean; fresh: boolean; phone: boolean; onHover(on: boolean): void }) {
  const { optStore, optAct } = useCtx()
  const st = optStore.get().stage!
  const changed = spot.facets.some(f => isChanged(st, f))
  const comparing = options.comparing() === st
  const hit = phone ? 34 : 22
  const big = open || hover
  const step = (by: number) => {
    const f = spot.facets.find(x => x.kind !== 'words') ?? spot.facets[0]
    options.step(st, f, by)
    if (f.from === 'copy') optAct.reviewCopy(st, f.id)
  }
  return (
    <button type="button" data-option-dot={spot.key} aria-expanded={open} aria-haspopup="dialog"
      aria-label={changed ? tn(spot.facets.reduce((n, f) => n + f.options.length, 0), '{label}: {n} option, changed', '{label}: {n} options, changed', { label: spot.label }) : tn(spot.facets.reduce((n, f) => n + f.options.length, 0), '{label}: {n} option', '{label}: {n} options', { label: spot.label })}
      aria-description={t('Shift-click for the next option')}
      onPointerEnter={e => { if (e.pointerType === 'mouse') onHover(true) }} onPointerLeave={e => { if (e.pointerType === 'mouse') onHover(false) }}
      onClick={e => { if (e.shiftKey) { step(1); return } if (open) optAct.close(); else optAct.open(spot.key) }}
      onKeyDown={e => {
        const fwd = rtl ? 'ArrowLeft' : 'ArrowRight', back = rtl ? 'ArrowRight' : 'ArrowLeft'
        if (e.key === fwd || e.key === back) { e.preventDefault(); step(e.key === fwd ? 1 : -1) }
      }}
      className="pointer-events-auto absolute z-10 grid place-items-center rounded-full"
      style={{ left: at.x - hit / 2, top: at.y - hit / 2, width: hit, height: hit }}>
      <span className={`block rounded-full transition-[width,height,background-color,box-shadow,opacity] duration-150 ${fresh ? 'animate-[proto-option-pulse_1.6s_ease-in-out_infinite]' : ''} ${comparing
        ? 'size-1.5 bg-transparent opacity-70 shadow-[inset_0_0_0_1.5px_var(--color-proto-primary,#4f46e5)]'
        // A white ring and a soft dark edge: it shows on a light design and on a dark one alike.
        : changed
          ? `bg-proto-primary shadow-[0_0_0_2px_white,0_0_0_4px_var(--color-proto-primary,#4f46e5),0_1px_6px_1px_rgb(0_0_0/.45)] ${big ? 'size-3.5' : 'size-3'}`
          : `bg-proto-primary shadow-[0_0_0_2px_white,0_0_0_3.5px_rgb(0_0_0/.28),0_1px_5px_rgb(0_0_0/.35)] ${big ? 'size-3.5' : 'size-2.5'}`}`} />
    </button>
  )
}

/** The card an element sits in on the design (the nearest box around it with a fill, a border or a
 *  shadow of its own, bigger than it), over the layer. */
function cardOf(el: Element | null, stage: HTMLElement | null, layer: HTMLElement): Box | null {
  if (!el || !stage) return null
  const own = el.getBoundingClientRect()
  for (let e = el.parentElement; e && e !== stage && stage.contains(e); e = e.parentElement) {
    const cs = styleOf(e), r = e.getBoundingClientRect()
    if (r.height <= own.height + 4) continue
    if (filled(cs.backgroundColor) || cs.backgroundImage !== 'none' || parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== 'none') return boxIn(e, layer)
  }
  return null
}

/** The panel on a wide page: beside the element, never over it. Below it when there is room above the
 *  island, else above it, else beside it; inside the stage, never hanging past its edge. Where it goes
 *  is decided when it opens, so trying an option that resizes the element never moves it. */
function Popover({ spot, el, box, design }: { spot?: Spot; el?: HTMLElement; box: Box; design?: Box }) {
  const { host, optAct, optStore } = useCtx()
  const s = useOptState(optStore)
  const ref = useRef<HTMLDivElement>(null)
  const side = useRef<{ key: string; where: 'below' | 'above' | 'end' | 'start' | 'd-end' | 'd-start' | 'under'; at?: number } | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const id = spot?.key ?? ASK
  const place = useCallback(() => {
    const p = ref.current
    if (!p) return
    const W = host.layer.clientWidth, H = host.layer.clientHeight
    // The island's top, when it sits along the bottom: nothing goes under it.
    const isl = document.querySelector<HTMLElement>('[data-island]')?.getBoundingClientRect(), lr = host.layer.getBoundingClientRect()
    const foot = isl && isl.height && isl.top - lr.top > H / 2 ? Math.max(16, lr.bottom - isl.top + 8) : 16
    const pw = p.offsetWidth, ph = p.offsetHeight, gap = 12
    // A big element (a card, a picture): beside the whole design when there is room there, so the panel
    // covers neither the element nor what is around it.
    const big = box.h > 80 && box.w * box.h > 200 * 100
    const d = design ?? box
    if (!side.current || side.current.key !== id) {
      const below = box.y + box.h + gap + ph <= H - foot, above = box.y - gap - ph >= 8
      const endRoom = rtl ? box.x - gap - pw >= 8 : box.x + box.w + gap + pw <= W - 8
      const startRoom = rtl ? box.x + box.w + gap + pw <= W - 8 : box.x - gap - pw >= 8
      const dEnd = rtl ? d.x - gap - pw >= 8 : d.x + d.w + gap + pw <= W - 8
      const dStart = rtl ? d.x + d.w + gap + pw <= W - 8 : d.x - gap - pw >= 8
      const tall = box.h > 160
      // With no room beside the design, a big element's panel goes above it when that fits, else under
      // the whole card the element is in, so the card's own title and buttons stay in view.
      const card = big ? cardOf(spot?.els[0] ?? el ?? null, s.stage, host.layer) : null
      const under = card && card.y + card.h + gap + ph <= H - 8 ? card.y + card.h + gap : null
      if (big && !dEnd && !dStart && !above && under !== null) { side.current = { key: id, where: 'under', at: under }; }
      else side.current = { key: id, where: big && dEnd ? 'd-end' : big && dStart ? 'd-start' : big && above ? 'above' : tall && endRoom ? 'end' : tall && startRoom ? 'start' : below ? 'below' : above ? 'above' : endRoom ? 'end' : startRoom ? 'start' : box.y + box.h / 2 < H / 2 ? 'below' : 'above' }
    }
    const w = side.current.where
    const clampX = (x: number) => Math.max(8, Math.min(W - pw - 8, x))
    const clampY = (y: number) => Math.max(8, Math.min(H - ph - foot, y))
    const right = (w === 'end' || w === 'd-end') !== rtl
    const next = w === 'below' ? { left: clampX(box.x + box.w / 2 - pw / 2), top: Math.max(8, Math.min(H - ph - 8, box.y + box.h + gap)) }
      : w === 'above' ? { left: clampX(box.x + box.w / 2 - pw / 2), top: clampY(box.y - gap - ph) }
      : w === 'd-end' || w === 'd-start' ? { left: clampX(right ? d.x + d.w + gap : d.x - gap - pw), top: clampY(box.y) }
      : w === 'under' ? { left: clampX(box.x + box.w / 2 - pw / 2), top: side.current.at ?? box.y + box.h + gap }
      : { left: clampX(right ? box.x + box.w + gap : box.x - gap - pw), top: clampY(box.y) }
    setPos(was => was && Math.abs(was.left - next.left) < 0.5 && Math.abs(was.top - next.top) < 0.5 ? was : next)
  }, [box, design, el, host.layer, id, s.stage, spot])
  useLayoutEffect(() => {
    const p = ref.current
    if (!p) return
    place()
    // The footer can grow between renders. Keep the popover anchored throughout the transition.
    const resize = new ResizeObserver(place)
    resize.observe(p)
    return () => resize.disconnect()
  }, [place])
  useEffect(() => { ref.current?.focus({ preventScroll: true }) }, [id])
  const st = s.stage!
  const f = spot ? spot.facets[Math.min(s.tab, spot.facets.length - 1)] : undefined
  const onKey = (e: RKeyboardEvent) => {
    const tiles = [...ref.current?.querySelectorAll<HTMLButtonElement>('[data-option-tile]') ?? []]
    if (!tiles.length || !f) return
    const vertical = f.kind === 'words'
    const fwd = vertical ? 'ArrowDown' : rtl ? 'ArrowLeft' : 'ArrowRight', back = vertical ? 'ArrowUp' : rtl ? 'ArrowRight' : 'ArrowLeft'
    if (e.key !== fwd && e.key !== back) return
    e.preventDefault()
    const cur = tiles.indexOf(document.activeElement as HTMLButtonElement)
    const from = cur >= 0 ? cur : Math.max(0, chosen(st, f))
    const next = tiles[(from + (e.key === fwd ? 1 : -1) + tiles.length) % tiles.length]
    next.focus()
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const nOpts = f ? f.options.length : 0
  const title = spot && spot.facets.length === 1 ? spot.label : t('Options for this element')
  return (
    <div ref={ref} data-options-pop="" tabIndex={-1} role="dialog" aria-label={spot ? title : t('Ask for options')} onKeyDown={onKey}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, minWidth: 248, ...(pos ? {} : { opacity: 0 }) } as CSSProperties}
      className={`pointer-events-auto absolute z-20 max-w-[calc(100%-1rem)] rounded-[20px] p-2 text-[13px] outline-none transition-opacity duration-150 starting:opacity-0 ${CARD}`}>
      <div className="flex items-center gap-1.5 pb-2 ps-1.5">
        <span dir="auto" className="min-w-0 truncate font-semibold">{title}</span>
        {spot && <span className="shrink-0 text-[12px] text-zinc-400">· {spot.facets.length > 1 ? tn(spot.facets.length, '{n} property', '{n} properties') : tn(nOpts, '{n} option', '{n} options')}</span>}
        <button type="button" aria-label={t('Close')} onClick={() => optAct.close()} className={`${IB} -my-1 ms-auto !h-8 !min-w-8 rounded-full`}><Icon name="x" className="size-3.5" /></button>
      </div>
      {spot ? <OptionsBody spot={spot} /> : el ? <AskBody el={el} /> : null}
      {spot && <div className="px-1.5 pt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">{t('Arrows to move · Enter to keep · Esc to close')}</div>}
      {s.error && <p role="alert" className="mt-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-700 dark:text-rose-300">{s.error}</p>}
    </div>
  )
}

// ---------- the panel on a phone: a sheet over the stage ----------
const DRAWER = 'pointer-events-auto w-full rounded-t-3xl bg-white pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-2 text-[13px] text-zinc-900 shadow-2xl shadow-black/20 outline-none ring-1 ring-black/[.06] [transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:select-none data-ending-style:[transform:translateY(100%)] data-starting-style:[transform:translateY(100%)] data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] dark:bg-zinc-900 dark:text-zinc-100 dark:ring-white/10'

export function OptionsSheet({ container }: { container: HTMLElement }) {
  const { optStore, optAct } = useCtx()
  const s = useOptState(optStore)
  const narrow = useNarrow()
  useValues()
  // Kept while the sheet slides away.
  const [shown, setShown] = useState<{ key: string; el: HTMLElement | null } | null>(null)
  const spot = s.stage && s.open && s.open !== ASK ? spotsOf(s.stage).find(x => x.key === s.open) ?? null : null
  const open = narrow && !!s.stage && (!!spot || (s.open === ASK && !!s.askEl))
  useEffect(() => { if (open) setShown({ key: s.open!, el: s.askEl }) }, [open, s.open, s.askEl])
  const el = spot?.els[0] ?? (s.open === ASK ? s.askEl : null)
  useEffect(() => { if (open && el) return revealDrawerTarget(el) }, [open, el])
  const keep = spot ?? (shown && s.stage ? spotsOf(s.stage).find(x => x.key === shown.key) ?? null : null)
  const askEl = s.open === ASK ? s.askEl : shown?.key === ASK ? shown.el : null
  if (!keep && !askEl) return null
  const facet = keep?.facets[Math.min(s.tab, keep.facets.length - 1)]
  const n = facet?.options.length ?? 0
  const words = facet?.kind === 'words'
  // A tap keeps an option at once: once the element differs from its original, the way out says so.
  const changed = !!keep && !!s.stage && keep.facets.some(f => isChanged(s.stage!, f))
  return (
    <Drawer.Root open={open} onOpenChange={(o, details) => { if (!o) dismissPreviewDrawer(details, optAct.close) }} modal={false} disablePointerDismissal>
      <Drawer.Portal container={container}>
        <Drawer.Viewport className="pointer-events-none absolute inset-0 flex items-end">
          <Drawer.Popup data-preview-drawer={open ? 'sheet' : undefined} data-options-sheet="" initialFocus={false} finalFocus={false} className={words ? `${DRAWER} flex max-h-[50%] flex-col` : DRAWER}>
            <div className="mx-auto mb-1 h-1 w-10 shrink-0 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <Drawer.Content className={words ? 'flex min-h-0 flex-col overflow-y-auto overscroll-contain px-3 [@media(max-height:480px)]:block' : 'px-3'}>
              <div className="flex items-center gap-1.5 pb-2 ps-1.5">
                <Drawer.Title className="min-w-0 truncate text-[15px] font-semibold">{keep && keep.facets.length === 1 ? keep.label : t('Options for this element')}</Drawer.Title>
                {keep && <span className="shrink-0 text-xs text-zinc-400 dark:text-zinc-500">{keep.facets.length > 1 ? tn(keep.facets.length, '{n} property', '{n} properties') : tn(n, '{n} option', '{n} options')}</span>}
                {changed
                  ? <button type="button" data-options-keep="" onClick={optAct.keepChoices} className={`${PRIMARY} ms-auto flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[12px] font-semibold`}><Icon name="check" className="size-4" />{t('Keep')}</button>
                  : <Drawer.Close aria-label={t('Close')} className="ms-auto grid size-9 place-items-center rounded-full text-zinc-500 active:bg-zinc-900/5 dark:active:bg-white/10"><Icon name="x" /></Drawer.Close>}
              </div>
              {keep ? <OptionsBody spot={keep} big /> : askEl ? <AskBody el={askEl} big /> : null}
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
}

// ---------- the changes, in the comments island ----------
/** Color value of a changed color facet on this element, if any. */
function swatchOf(st: HTMLElement, spot: Spot): string | null {
  const f = spot.facets.find(x => isChanged(st, x) && x.kind === 'color')
  const v = f ? choiceOf(st, f) : null
  return typeof v === 'string' ? v : null
}

/** Whether the tray has anything to show, for the island's width. */
export function useOptionsTray() {
  const { optStore, optAct, roundAct } = useCtx()
  useOptState(optStore)
  useValues()
  const phase = usePhase()
  return !!optStore.get().stage && ((optAct.pending().length > 0 && !roundCard(roundAct)) || phase !== 'idle' || optStore.get().rec.asks.some(a => !a.seen))
}
/** A round's card with its own Send on show (a step, the summary, see-all): the tray's changes wait under it. */
const roundCard = (ra: { info(): { offered: boolean; hidden: boolean; mode: RoundMode | null } }) => { const i = ra.info(); return i.offered && !i.hidden && (i.mode === 'step' || i.mode === 'summary' || i.mode === 'browse') }

/** Keep the pending actions within reach on a phone, with the list available on demand. */
function PhoneChanges({ count, actions, children }: { count: number; actions: ReactNode; children: ReactNode }) {
  const id = useId()
  const list = useRef<HTMLUListElement>(null)
  const drag = useRef<{ id: number; y: number; height: number; saved: number | null } | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [height, setHeight] = useState<number | null>(null)
  const start = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, y: e.clientY, height: list.current?.offsetHeight ?? 0, saved: height }
  }
  const resize = (amount: number, saved: number | null) => {
    const open = amount >= 24
    setExpanded(open)
    setHeight(open ? Math.max(40, amount) : saved)
  }
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const from = drag.current
    if (from?.id !== e.pointerId || Math.abs(from.y - e.clientY) < 4) return
    resize(from.height + from.y - e.clientY, from.saved)
  }
  const end = (e: RPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null
  }
  return (
    <>
      <div data-options-tray-grip role="separator" aria-orientation="horizontal" aria-label={t('Resize changes')} tabIndex={0}
        onPointerDown={start} onPointerMove={move} onLostPointerCapture={end}
        onKeyDown={e => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          e.preventDefault()
          resize((list.current?.offsetHeight ?? 0) + (e.key === 'ArrowUp' ? 24 : -24), height)
        }}
        className="flex h-3 cursor-row-resize touch-none items-center justify-center">
        <span className="pointer-events-none h-1 w-9 rounded-full bg-zinc-300 dark:bg-zinc-700" />
      </div>
      <div className="flex min-h-10 items-center gap-1 px-2 pb-1">
        <button type="button" data-options-tray-toggle aria-controls={id} aria-expanded={expanded}
          onClick={() => setExpanded(v => !v)} className="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-full px-2 text-start text-[12px] font-medium text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10">
          <Icon name="chev" className={`size-3 shrink-0 ${expanded ? 'rotate-180' : ''}`} />
          <span className="truncate">{tn(count, '{n} change', '{n} changes')}</span>
        </button>
        {actions}
      </div>
      <ul ref={list} id={id} data-options-tray-list hidden={!expanded} className="overflow-y-auto overscroll-contain px-2"
        style={{ maxHeight: height == null ? 'min(22dvh, 120px)' : `min(32dvh, ${height}px)` }}>
        {children}
      </ul>
    </>
  )
}

export function OptionsTray({ phone = false }: { phone?: boolean }) {
  const { optStore, optAct, roundAct } = useCtx()
  const s = useOptState(optStore)
  useValues()
  const agent = useAgentName()
  const phase = usePhase()
  const st = s.stage
  if (!st) return null
  const pending = roundCard(roundAct) ? [] : optAct.pending()
  const asks = s.rec.asks.filter(a => !a.seen)
  if (!pending.length && phase === 'idle' && !asks.length) return null
  const changedSpots = [...new Set(pending.map(p => p.spot))]
  const h = phone ? 'h-8 text-[12px]' : 'h-7 text-[12px]'
  const row = `flex items-center gap-1 px-2 ${phone ? 'overflow-x-auto py-2 [scrollbar-width:none]' : 'flex-wrap py-1.5'}`
  const compact = !phone && changedSpots.every(sp => sp.els.length && !optAct.visible(sp))
  const actions = <><HoldOriginal big={phone} compact={phone} /><SendButton n={pending.length} sending={s.sending} phone={phone} onSend={() => void optAct.send()} /></>
  const changes = changedSpots.map(sp => {
    const swatch = swatchOf(st, sp)
    const rowClass = `flex w-full items-center gap-2 rounded-lg px-2 text-start ${phone ? 'h-10 text-[13px]' : 'h-8 text-[12px]'}`
    const detail = <>
      <span className="min-w-0 flex-1 truncate text-zinc-500 dark:text-zinc-400"><bdi>{sp.label}</bdi></span>
      {swatch && <span className="size-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15" style={{ background: swatch }} />}
      <span className="max-w-[55%] shrink-0 truncate font-semibold"><bdi>{sp.facets.filter(f => isChanged(st, f)).map(f => nameOf(st, f)).join(' · ')}</bdi></span>
    </>
    if (!sp.els.length) return <li key={sp.key} className={rowClass}>{detail}</li>
    return (
      <li key={sp.key}>
        <button type="button" data-options-chip={sp.key} onClick={() => optAct.open(sp.key, Math.max(0, sp.facets.findIndex(f => isChanged(st, f))))}
          className={`${rowClass} hover:bg-zinc-900/[.05] active:bg-zinc-900/[.05] dark:hover:bg-white/[.07] dark:active:bg-white/[.07]`}>
          {detail}
          <Icon name="right" className="size-3.5 shrink-0 text-zinc-400" />
        </button>
      </li>
    )
  })
  return (
    <div data-options-tray="" className="border-b border-black/[.06] dark:border-white/[.08]">
      {phase === 'sent' && s.rec.sent && (
        <div className={row}>
          <span className={`shrink-0 px-1 font-medium text-zinc-500 ${phone ? 'text-[12px]' : 'text-[11px]'}`}>{t('Sent:')}</span>
          {s.rec.sent.items.map(i => (
            <span key={i.facet} className={`flex shrink-0 items-center gap-1.5 rounded-full bg-zinc-900/[.05] pe-2.5 ps-1 opacity-80 dark:bg-white/[.07] ${h}`}>
              <span className={`grid shrink-0 place-items-center rounded-full ring-1 ring-black/[.08] dark:ring-white/10 ${phone ? 'size-6' : 'size-5'}`}><Icon name="spinner" className="size-3 animate-spin text-amber-600" /></span>
              <span dir="auto" className="text-zinc-500">{i.label}</span><span dir="auto" className="font-medium">{i.choice}</span>
            </span>
          ))}
          <span data-options-sending="" className={`ms-auto flex shrink-0 items-center gap-1.5 rounded-full bg-amber-500/10 px-3 font-medium text-amber-700 dark:text-amber-300 ${h}`}>
            <Icon name="spinner" className="size-3.5 animate-spin" />{s.rec.sent.undo ? t('{agent} is putting them back', { agent }) : t('{agent} is setting your choices', { agent })}
          </span>
        </div>
      )}
      {phase === 'applied' && !pending.length && s.rec.sent && (
        <div className={`flex items-center gap-1.5 px-3 text-[12px] text-emerald-700 dark:text-emerald-300 ${phone ? 'py-2' : 'py-1.5'}`}>
          <Icon name="check" className="size-3.5 shrink-0" />
          <span className="shrink-0 font-medium">{s.rec.sent.undo ? t('Put back:') : t('Set in the design:')}</span>
          <span dir="auto" className="min-w-0 flex-1 truncate text-zinc-600 dark:text-zinc-300">{[...new Set(s.rec.sent.items.map(i => i.label))].join(' · ')}</span>
          {!s.rec.sent.undo && <button type="button" data-options-undo="" disabled={s.sending} onClick={() => void optAct.undo()} className="shrink-0 rounded-full px-2 py-1 font-medium text-zinc-600 hover:bg-black/5 dark:text-zinc-300 dark:hover:bg-white/10">{t('Undo')}</button>}
          <button type="button" data-options-dismiss="" aria-label={t('Close')} onClick={optAct.dismiss} className="grid size-6 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"><Icon name="x" className="size-3" /></button>
        </div>
      )}
      {asks.length > 0 && (
        <div className={`flex items-center gap-1.5 px-3 text-[12px] text-zinc-500 dark:text-zinc-400 ${phone ? 'py-2' : 'py-1.5'}`}>
          <Icon name="spinner" className="size-3.5 shrink-0 animate-spin text-proto-primary" />
          <span dir="auto" className="min-w-0 truncate">{asks.map(a => a.kind === 'more' ? t('More options for {label}', { label: a.label }) : a.kind === 'promote' ? t('A prototype of {label}', { label: a.label }) : t('Options for {label}', { label: a.label })).join(' · ')}</span>
        </div>
      )}
      {pending.length > 0 && (phone ? (
        <PhoneChanges count={changedSpots.length} actions={actions}>{changes}</PhoneChanges>
      ) : compact ? (
        <div className="flex flex-wrap items-center justify-end gap-1 px-2 py-1.5">
          <span className="me-auto px-1 text-xs font-medium text-zinc-500">{tn(changedSpots.length, '{n} change', '{n} changes')}</span>
          {actions}
        </div>
      ) : (
        <>
          <p className="px-3 pt-2.5 text-[11px] font-medium text-zinc-500">{tn(changedSpots.length, '{n} change', '{n} changes')}</p>
          <ul className="mb-1.5 max-h-36 overflow-y-auto px-2 pt-0.5">{changes}</ul>
          <div className="flex items-center justify-end gap-1 px-2 pb-2">{actions}</div>
        </>
      ))}
      {s.error && !s.open && <p role="alert" className="mx-2 mb-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-700 dark:text-rose-300">{s.error}</p>}
    </div>
  )
}

export function SendButton({ n, sending, phone = false, onSend }: { n: number; sending: boolean; phone?: boolean; onSend(): void }) {
  const agent = useAgentName()
  return (
    <button type="button" data-options-send="" disabled={sending} onClick={onSend}
      className={`flex shrink-0 items-center gap-1.5 rounded-full font-semibold disabled:opacity-60 ${PRIMARY} ${phone ? 'h-9 px-3.5 text-[12px]' : 'h-8 px-3 text-[12px]'}`}>
      <Icon name="send" className="size-3.5" />{sending ? t('Sending…') : tn(n, 'Send {n} choice', 'Send {n} choices', { agent })}
    </button>
  )
}

/** For the shell: ids an element carries, to tell whether a right-clicked element already has options. */
export const markedIds = idsOf
