// Looking at the design without using it: the outline that follows the pointer (or a finger),
// the guard that keeps every press from reaching the design while commenting, and the live boxes
// pins and outlines are drawn from.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { climb, whole, describe, find, frameOf, inFrame, region, regionAt, seen, spot, spotAt, openerOf, passing, shows, routeOf, seeThrough } from './dom'
import { Icon } from './ui'
import type { Box, Target } from './types'
import { useCtx } from './ctx'
import { follow } from './follow'
import { listen } from '../quiet'
import { t } from '../i18n'

export const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
export const GLIDE_MS = 110
export const FADE_MS = 90
/** How long a finger holds still on the design to pin a comment to that spot. */
export const HOLD_MS = 500
/** How far a held mouse moves before it is dragging out a region, and the least a region is on each side. */
const DRAG_PX = 6
export const MIN_REGION = 8
/** What on the stage keeps its own press while commenting: a region never starts on it. */
const STAGE_CONTROLS = 'button, a[href], input, textarea, select, summary, [contenteditable], [role="button"], [role="menu"], [role="menuitem"], [role="listbox"], [role="option"], [role="slider"], [role="tab"], [role="dialog"], [data-inspect-ui], [data-proto-comment-control]'

/**
 * One box that follows whatever it is told to point at: it glides between targets with a long
 * ease-out, fades in where it first appears (landing in place, never sliding in from where it
 * last was) and fades out when it has nothing to point at. The comment outlines share this motion.
 */
export function Glide<T extends { box: Box }>({ item, pad, className = '', style, children }: { item: T | null; pad: number; className?: string; style?: CSSProperties; children: (item: T) => ReactNode }) {
  const last = useRef<T | null>(null)
  if (item) last.current = item
  const h = item ?? last.current
  const [snap, setSnap] = useState(false)
  const on = !!item
  useLayoutEffect(() => {
    if (!on) return
    setSnap(true)
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setSnap(false)))
    return () => cancelAnimationFrame(id)
  }, [on])
  if (!h) return null
  const { box } = h
  const fade = `opacity ${FADE_MS}ms ease-out`
  const glide = ['left', 'top', 'width', 'height'].map(k => `${k} ${GLIDE_MS}ms ${EASE}`).join(', ')
  return (
    <div className={`pointer-events-none absolute z-20 ${className}`}
      style={{ left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2, opacity: on ? 1 : 0, transition: snap ? fade : `${glide}, ${fade}`, ...style }}>
      {children(h)}
    </div>
  )
}

/** Live boxes (from the layer's corner) for each element, or an empty box on a pinned spot, kept in step with scrolling, resizing and reloads. */
export function useBoxes(list: { id: string; t: Target }[]) {
  const { host, store } = useCtx()
  const [boxes, setBoxes] = useState<Record<string, Box>>({})
  // A route a comment learns (below) is part of the key, so its pin can then go on the opener.
  const key = list.map(x => x.id + JSON.stringify(x.t.source) + x.t.selector + (x.t.route?.join('>') ?? '') + (x.t.region ? JSON.stringify(x.t.region) : '')).join('|')
  useEffect(() => {
    if (!list.length) { setBoxes({}); return }
    let last = '', on: Element[] = []
    const learned = new Set<string>()
    const measure = () => {
      const mount = host.mount()
      on = []
      const next: Record<string, Box> = {}
      if (mount) for (const x of list) {
        const el = find(mount, x.t), b = shows(el) && (x.t.point ? spotAt(x.t, el, mount, host.layer) : x.t.region ? regionAt(x.t, el, mount, host.layer) : seen(el, mount, host.layer))
        if (el) on.push(el)
        // A comment kept without a way there (written before designs marked what opens what, or
        // before the design did) learns it the first time its element is on the page.
        if (el && !x.t.route && x.id !== '__new' && !learned.has(x.id)) {
          const route = routeOf(mount, el)
          if (route.length) {
            learned.add(x.id)
            // Told once everything is measured: who hears it may write to the page.
            queueMicrotask(() => store.set(s => ({ items: s.items.map(i => i.id === x.id && i.target && !i.target.route ? { ...i, target: { ...i.target, route } } : i) })))
          }
        }
        if (b) { next[x.id] = b; continue }
        // Hidden in a closed menu, tab or popup (gone, or still there but not showing): its pin
        // goes on what opens it.
        const o = !shows(el) && x.t.route ? openerOf(mount, x.t) : null, ob = o && seen(o, mount, host.layer)
        if (o) on.push(o)
        if (ob) next[x.id] = { ...ob, via: true }
      }
      const s = JSON.stringify(next)
      if (s === last) return false
      last = s
      setBoxes(next)
      return true
    }
    return follow(host, { measure, on: () => on }).stop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return boxes
}

export type Inspect = { box: Box; touch: boolean; parent: boolean; down: boolean } | null

/**
 * While commenting, the design is only looked at, never used: no press, tap or key reaches it.
 * A mouse inspects by hovering and acts on click. A finger inspects with the first tap and acts
 * with a second tap on the same element (a drag still scrolls), or holds still for HOLD_MS to act
 * on that exact spot, for when no element fits. A mouse held down and dragged across the design
 * draws a region instead, and acts on that box. `on` is picking (the act starts a comment, or a
 * tag); `guard` is a comment being written: then nothing is inspected or picked, so the comment
 * stays on what it was started on, and a press on an element only calls `onGuard`. `hold` is a
 * finger holding, from the layer's corner; `drag` the region being dragged out, from there too.
 */
export function usePick(on: boolean, guard: boolean, handlers: { onPick: (t: Target, trail?: Target[]) => void; onCancel: () => void; onGuard: (el?: HTMLElement) => void }) {
  const { host } = useCtx()
  const [hover, setHover] = useState<Inspect>(null)
  const [hold, setHold] = useState<{ x: number; y: number } | null>(null)
  const [drag, setDrag] = useState<Box | null>(null)
  const hoverRef = useRef<Inspect>(null)
  hoverRef.current = hover
  const cb = useRef(handlers)
  cb.current = handlers
  const cur = useRef<HTMLElement | null>(null)
  // Set once the outline was moved up to a parent: a click then means that parent, not what is under the pointer.
  const raised = useRef(false)
  // When a long press last pinned. Pinning opens the composer, which sets these listeners up
  // again, so the lift of that same finger, and the click it makes, are known here instead.
  const pinnedAt = useRef(0)
  const act = useRef<(el: HTMLElement) => void>(() => {})
  const raise = useRef<() => void>(() => {})
  const lower = useRef<() => void>(() => {})
  // The elements Parent climbed from, the last one nearest: the way back down.
  const trail = useRef<HTMLElement[]>([])
  useEffect(() => {
    cur.current = null
    setHover(null)
    setHold(null)
    setDrag(null)
    raised.current = false
    if (!on && !guard) return
    // An SVG part (an icon, a chart) stands for the nearest HTML element around it. Asked of the
    // node itself, not by instanceof: in a device view the design is another window's.
    const inDesign = (t: EventTarget | null) => {
      let el = t && (t as Node).nodeType === 1 ? t as Element : null
      if (el?.closest('[data-proto-comment-control]')) return null
      while (el && el.namespaceURI !== 'http://www.w3.org/1999/xhtml') el = el.parentElement
      const m = host.mount()
      if (m?.hasAttribute('data-comment-compare') && !el?.closest('[data-mount]')) return null
      return m && el && m.contains(el) ? el as HTMLElement : null
    }
    // A device view (view/) covers its frame with a layer while commenting: what a press there is on
    // is what is under it in the frame, and where (in the frame's px, for a spot). The layer is the
    // view's own, so a press on it is never stopped: its two-finger zoom and its drag still work.
    const viewAt = (e: Event) => {
      if (!(e.target as Element | null)?.closest?.('[data-view-pick]')) return null
      const te = e as TouchEvent, p = te.touches ? te.touches[0] ?? te.changedTouches[0] : e as MouseEvent
      const h = p && host.view?.()?.at(p.clientX, p.clientY)
      return { el: h?.el ?? null, x: h?.x ?? 0, y: h?.y ?? 0 }
    }
    // A mouse on this page: what is under it, parts the pointer passes through included (dom.ts seeThrough).
    const targetOf = (e: Event) => {
      const v = viewAt(e)
      if (v) return v.el
      const m = e as MouseEvent
      return typeof m.clientX === 'number' && !(e as TouchEvent).touches && inDesign(e.target) ? seeThrough(document, m.clientX, m.clientY, e.target as Element) : e.target
    }
    // What is picked carries the layout it was picked on, in a device view.
    const onView = (t: Target): Target => { const v = host.view?.(); return v?.size ? { ...t, view: { size: v.size, w: v.w!, h: v.h! } } : t }
    const part = (t: EventTarget | null) => { const el = inDesign(t), m = host.mount(); return el && m && el !== m && !whole(m, el) ? el : null }
    const parentOf = (el: HTMLElement) => { const m = host.mount(); return m ? climb(m, el) : null }
    let touching = false
    /** The box last drawn, so the same one is not drawn again. */
    let last = ''
    const show = (el: HTMLElement | null, touch: boolean, keep = false) => {
      touching = touch
      cur.current = el
      raised.current = false
      if (!keep) trail.current = []
      const up = el && parentOf(el)
      const box = el && seen(el, host.mount()!, host.layer)
      last = JSON.stringify(box)
      setHover(el && box ? { box, touch, parent: !!up, down: trail.current.length > 0 } : null)
      following.wake()
    }
    // Skips to the parent of what is outlined, as often as there is one, and back down the same way.
    raise.current = () => {
      const up = cur.current && parentOf(cur.current)
      if (!up) return
      trail.current.push(cur.current!)
      show(up, !!hoverRef.current?.touch, true)
      raised.current = true
    }
    lower.current = () => {
      const el = trail.current.pop()
      if (!el) return
      show(el, !!hoverRef.current?.touch, true)
      raised.current = trail.current.length > 0
    }
    act.current = el => {
      // Picked after Parent, the comment keeps the way back down (Climb, layer.tsx).
      const from = el === cur.current ? trail.current.map(e => onView(describe(host.mount()!, e))) : []
      show(null, false)
      cb.current.onPick(onView(describe(host.mount()!, el)), from)
    }
    // Moving between elements is debounced: the outline waits for the pointer to settle, so
    // sweeping across the design doesn't make it flicker through everything on the way.
    let timer = 0, pending: HTMLElement | null | undefined
    const settle = () => { clearTimeout(timer); pending = undefined }
    // A mouse held down on the design: where, and on what. Once it has moved DRAG_PX it is
    // dragging out a region, and the outline stops following it.
    let held: { x: number; y: number; el: HTMLElement | null; dragging: boolean } | null = null
    const move = (e: PointerEvent) => {
      if (!on || e.pointerType !== 'mouse' || held?.dragging) return
      if ((e.target as Element).closest?.('[data-inspect-ui]')) return settle()
      const el = part(targetOf(e))
      if (el === cur.current) return settle()
      if (el === pending) return
      clearTimeout(timer)
      pending = el
      // Quick to show the first outline, steady when switching, slow to let go on leaving.
      timer = window.setTimeout(() => { pending = undefined; show(el, false) }, el ? (cur.current ? 20 : 0) : 60)
    }
    // Presses never reach the design's own handlers; the default is kept off only for a mouse,
    // so a finger can still scroll the page.
    const press = (e: Event) => { if (passing.on || !inDesign(e.target)) return; e.stopPropagation(); if (!(e instanceof PointerEvent) || e.pointerType === 'mouse') e.preventDefault() }
    let start: { x: number; y: number } | null = null
    // A finger that stays put for HOLD_MS pins the comment where it is; moving lets it scroll.
    let holdTimer = 0
    const letGo = () => { clearTimeout(holdTimer); setHold(null) }
    // Never pinned is 0, which isn't "just" in a page's first moments either.
    const justPinned = () => pinnedAt.current > 0 && performance.now() - pinnedAt.current < 1500
    const pin = (el: HTMLElement, x: number, y: number) => {
      pinnedAt.current = performance.now()
      setHold(null)
      show(null, true)
      navigator.vibrate?.(10)
      cb.current.onPick(onView(spot(host.mount()!, el, x, y)))
    }
    const touchStart = (e: TouchEvent) => {
      const v = viewAt(e)
      if (!inDesign(v ? v.el : e.target)) return
      if (!v) e.stopPropagation()
      letGo()
      pinnedAt.current = 0
      if (e.touches.length > 1) { start = null; return }
      const t = e.touches[0], el = part(v ? v.el : e.target)
      start = { x: t.clientX, y: t.clientY }
      if (!el || !on) return
      const L = host.layer.getBoundingClientRect()
      setHold({ x: t.clientX - L.left, y: t.clientY - L.top })
      // A spot is in the design's own px: the frame's, in a device view.
      const [x, y] = v ? [v.x, v.y] : [t.clientX, t.clientY]
      holdTimer = window.setTimeout(() => pin(el, x, y), HOLD_MS)
    }
    const touchMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (start && t && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) letGo()
    }
    const touchCancel = () => { letGo(); start = null }
    const touchEnd = (e: TouchEvent) => {
      letGo()
      const over = !!(e.target as Element | null)?.closest?.('[data-view-pick]')
      if (justPinned()) { start = null; e.preventDefault(); if (!over) e.stopPropagation(); return }
      const target = targetOf(e)
      if (!inDesign(target) || !start) return
      if (!over) e.stopPropagation()
      const t = e.changedTouches[0], moved = Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10
      start = null
      if (moved) return
      // A tap: no click follows it, so nothing in the design fires.
      e.preventDefault()
      const el = part(target)
      if (!on) { if (el) cb.current.onGuard(el); return }
      if (!el) return show(null, true)
      if (cur.current === el) act.current(el)
      else show(el, true)
    }
    const click = (e: MouseEvent) => {
      if (passing.on) return
      const target = targetOf(e)
      if (!inDesign(target)) return
      e.preventDefault(); e.stopPropagation()
      if (justPinned()) return
      settle()
      const el = part(target)
      if (el && !on) cb.current.onGuard(el)
      else if (el) act.current(raised.current && cur.current?.contains(el) ? cur.current : el)
    }
    const dragStart = (e: PointerEvent) => {
      held = null
      if (!on || e.pointerType !== 'mouse' || e.button !== 0 || passing.on) return
      const el = part(targetOf(e))
      // Space held over a device view drags the view (gestures.ts turns its frame's pointer off meanwhile).
      if (el && frameOf(el)?.style.pointerEvents === 'none') return
      if (el) { held = { x: e.clientX, y: e.clientY, el, dragging: false }; return }
      // Off the design (the space around a device, its bezel, the stage): a region can start here
      // too, and is on what of the design it ends up covering. Controls on the stage keep their press.
      const t = e.target as Element | null
      if (!t?.closest?.('[data-layers], [data-view]') || t.closest(STAGE_CONTROLS)) return
      if (document.querySelector<HTMLElement>('[data-view] iframe')?.style.pointerEvents === 'none') return
      const L = host.layer.getBoundingClientRect()
      if (e.clientX < L.left || e.clientX > L.right || e.clientY < L.top || e.clientY > L.bottom) return
      e.preventDefault()
      // The device view's own drag on that space (gestures.ts) would move the device instead.
      if (t.closest('[data-view]')) e.stopPropagation()
      held = { x: e.clientX, y: e.clientY, el: null, dragging: false }
    }
    // A region dragged from off the design: the box cut to what shows of the design (the variant it
    // covers most, in Compare), on the element at its middle. Null when it covers none of it.
    const offRegion = (ax: number, ay: number, bx: number, by: number): Target | null => {
      const m = host.mount()
      if (!m) return null
      const L = host.layer.getBoundingClientRect()
      const mounts = m.hasAttribute('data-comment-compare') ? [...m.querySelectorAll<HTMLElement>('[data-mount]')] : [m]
      let best: { mount: HTMLElement; l: number; t: number; r: number; b: number } | null = null, most = 0
      for (const mm of mounts) {
        const s = seen(mm, mm, host.layer)
        if (!s) continue
        const l = Math.max(Math.min(ax, bx), L.left + s.x), t = Math.max(Math.min(ay, by), L.top + s.y)
        const r = Math.min(Math.max(ax, bx), L.left + s.x + s.w), b = Math.min(Math.max(ay, by), L.top + s.y + s.h)
        if (r - l < MIN_REGION || b - t < MIN_REGION || (r - l) * (b - t) <= most) continue
        most = (r - l) * (b - t)
        best = { mount: mm, l, t, r, b }
      }
      if (!best) return null
      const { l, t, r, b } = best, cx = (l + r) / 2, cy = (t + b) / 2
      const v = host.view?.()
      const hit = v ? v.at(cx, cy)?.el ?? null : seeThrough(document, cx, cy, document.elementFromPoint(cx, cy))
      const el = (hit && best.mount.contains(hit) ? part(hit) : null) ?? (best.mount.firstElementChild as HTMLElement | null) ?? best.mount
      return region(m, el, ...inFrame(el, l, t), ...inFrame(el, r, b))
    }
    const dragMove = (e: PointerEvent) => {
      if (!held) return
      if (!held.dragging) {
        if (Math.hypot(e.clientX - held.x, e.clientY - held.y) < DRAG_PX) return
        held.dragging = true
        settle()
        show(null, false)
      }
      const L = host.layer.getBoundingClientRect()
      setDrag({ x: Math.min(held.x, e.clientX) - L.left, y: Math.min(held.y, e.clientY) - L.top, w: Math.abs(e.clientX - held.x), h: Math.abs(e.clientY - held.y) })
    }
    const dragEnd = (e: PointerEvent) => {
      const h = held
      held = null
      if (!h?.dragging) return
      setDrag(null)
      const mount = host.mount()
      // A sliver is a slip of the hand: the click it ends in picks the element as always.
      if (!mount || e.type !== 'pointerup' || Math.abs(e.clientX - h.x) < MIN_REGION || Math.abs(e.clientY - h.y) < MIN_REGION) return
      // Begun off the design and covering none of it: nothing to comment on, so nothing happens.
      const picked = h.el ? region(mount, h.el, ...inFrame(h.el, h.x, h.y), ...inFrame(h.el, e.clientX, e.clientY)) : offRegion(h.x, h.y, e.clientX, e.clientY)
      if (!picked) return
      // The click this press ends in is not a pick of its own.
      pinnedAt.current = performance.now()
      // In a device view the region is measured in the frame's px, as its design is laid out.
      cb.current.onPick(onView(picked))
    }
    const dragDrop = () => { held = null; setDrag(null) }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && on) { e.preventDefault(); e.stopPropagation(); cb.current.onCancel() }
      else if (e.key === 'ArrowUp' && cur.current && !(e.target as Element).closest?.('[contenteditable], input, textarea')) { e.preventDefault(); e.stopPropagation(); raise.current() }
      // Enter or Space on something focused in the design would use it too.
      else if ((e.key === 'Enter' || e.key === ' ') && inDesign(e.target)) { e.preventDefault(); e.stopPropagation() }
    }
    // The outline follows its element however it moves: scrolling, the phone's scale, a reflow.
    const following = follow(host, {
      measure() {
        const m = host.mount(), el = cur.current
        if (!el) return false
        // Gone, or in a page that is: a frame loading again leaves its old document whole, with no window.
        if (!el.isConnected || !el.ownerDocument.defaultView || (m && !m.contains(el))) { show(null, false); return true }
        const box = m && seen(el, m, host.layer), key = JSON.stringify(box)
        if (key === last) return false
        last = key
        setHover(box ? { box, touch: touching, parent: !!parentOf(el), down: trail.current.length > 0 } : null)
        return true
      },
      on: () => cur.current ? [cur.current] : [],
    })
    const opts = { capture: true, passive: false } as const
    const stage = host.layer.parentElement!
    // On a touch screen a held finger selects text and opens the callout; commenting holds on purpose.
    const designs = matchMedia('(pointer: coarse)').matches ? stage.querySelector<HTMLElement>('[data-layers]') : null
    designs?.style.setProperty('user-select', 'none')
    designs?.style.setProperty('-webkit-user-select', 'none')
    designs?.style.setProperty('-webkit-touch-callout', 'none')
    const noMenu = (e: Event) => { if (!(e as MouseEvent).shiftKey && inDesign(e.target)) e.preventDefault() }
    // In the capture phase: the design's hover gate (hover.ts) sits on the mount, below the stage.
    stage.addEventListener('pointermove', move, true)
    for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'contextmenu']) listen(document, t, press, true)
    listen(document, 'pointerdown', dragStart, true)
    listen(document, 'pointermove', dragMove, true)
    listen(document, 'pointerup', dragEnd, true)
    listen(document, 'pointercancel', dragEnd, true)
    listen(window, 'blur', dragDrop)
    listen(document, 'touchstart', touchStart, opts)
    listen(document, 'touchend', touchEnd, opts)
    listen(document, 'touchmove', touchMove, opts)
    listen(document, 'touchcancel', touchCancel, opts)
    listen(document, 'contextmenu', noMenu, true)
    listen(document, 'selectstart', noMenu, true)
    listen(document, 'click', click, true)
    listen(document, 'keydown', key, true)
    return () => {
      settle()
      letGo()
      for (const k of ['user-select', '-webkit-user-select', '-webkit-touch-callout']) designs?.style.removeProperty(k)
      following.stop()
      stage.removeEventListener('pointermove', move, true)
      for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'contextmenu']) document.removeEventListener(t, press, true)
      document.removeEventListener('pointerdown', dragStart, true)
      document.removeEventListener('pointermove', dragMove, true)
      document.removeEventListener('pointerup', dragEnd, true)
      document.removeEventListener('pointercancel', dragEnd, true)
      window.removeEventListener('blur', dragDrop)
      document.removeEventListener('touchstart', touchStart, opts)
      document.removeEventListener('touchend', touchEnd, opts)
      document.removeEventListener('touchmove', touchMove, opts)
      document.removeEventListener('touchcancel', touchCancel, opts)
      document.removeEventListener('contextmenu', noMenu, true)
      document.removeEventListener('selectstart', noMenu, true)
      document.removeEventListener('click', click, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [on, guard, host])
  /** Acts on what a finger inspected, from the outline's own button or the island bar. */
  const confirm = useCallback(() => { if (cur.current) act.current(cur.current) }, [])
  return { hover, hold, drag, confirm, up: () => raise.current(), down: () => lower.current() }
}

/** The region a held mouse is dragging out over the design. */
export function Marquee({ box }: { box: Box | null }) {
  if (!box) return null
  return <div className="pointer-events-none absolute z-30 rounded-sm border-2 border-proto-primary-ring bg-proto-primary/[.08]" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />
}

/** A ring that fills under a holding finger, so a long press shows it is counting. */
export function HoldRing({ at }: { at: { x: number; y: number } | null }) {
  const ring = useRef<SVGCircleElement>(null)
  useLayoutEffect(() => {
    if (!at || !ring.current) return
    // It waits a beat before showing, so a plain tap doesn't flash it.
    const a = ring.current.animate([{ strokeDashoffset: 120 }, { strokeDashoffset: 0 }], { duration: HOLD_MS - 120, delay: 120, easing: 'linear', fill: 'both' })
    return () => a.cancel()
  }, [at])
  if (!at) return null
  return (
    <svg className="pointer-events-none absolute z-30 size-14 -rotate-90 animate-[spot-fade_120ms_120ms_both]" style={{ left: at.x - 28, top: at.y - 28 }} viewBox="0 0 56 56">
      <circle cx="28" cy="28" r="19" className="fill-proto-primary/15 stroke-white/70" strokeWidth="5" />
      <circle ref={ring} cx="28" cy="28" r="19" fill="none" className="stroke-proto-primary-ring" strokeWidth="3" strokeLinecap="round" strokeDasharray="120" strokeDashoffset="120" />
    </svg>
  )
}

/**
 * The outline on what is being inspected. A finger gets two icon buttons (parent, comment); a
 * pointer gets the region alone, no words: a click starts the comment, and the comment's own
 * outline offers Parent (and back down) from there. ↑ still skips up while hovering.
 */
export function HoverBox({ hover, verb, onConfirm, onUp, onDown }: { hover: Inspect; verb: string; onConfirm: () => void; onUp: () => void; onDown: () => void }) {
  const { host } = useCtx()
  // A finger's buttons are a small tab on the outline, in its colour, the same as the composer's Parent tab:
  // on its top edge, else under its bottom edge, else just inside its visible top (an outline
  // taller than the screen has neither end in view). Offsets are from the outline's own corner,
  // past its padding and border.
  const TAB = 20
  const spot = (box: Box, w: number): { style: CSSProperties; side: 'above' | 'below' | 'inside' } => {
    const H = host.layer.clientHeight, W = host.layer.clientWidth
    const x = Math.min(Math.max(box.x + box.w / 2 - w / 2, 8), Math.max(8, W - w - 8)) - (box.x - 5)
    if (box.y - 5 - TAB >= 4) return { style: { left: x, bottom: '100%' }, side: 'above' }
    if (box.y + box.h + 5 + TAB <= H - 4) return { style: { left: x, top: '100%' }, side: 'below' }
    return { style: { left: x, top: Math.max(0, -(box.y - 5)) }, side: 'inside' }
  }
  const tap = (f: () => void) => ({ onClick: f, onTouchEnd: (e: { preventDefault(): void; stopPropagation(): void }) => { e.preventDefault(); e.stopPropagation(); f() } })
  return (
    <Glide item={hover} pad={3} className={`rounded-md border-2 border-proto-primary-ring ${hover?.touch ? 'bg-proto-primary/[.10]' : 'bg-proto-primary/[.06]'}`}>
      {h => {
        if (!h.touch) return null
        const at = spot(h.box, (h.parent ? 64 : 0) + (h.down ? 26 : 0) + 84)
        const round = at.side === 'above' ? 'rounded-t' : 'rounded-b'
        const sep = <span className="my-1 w-px bg-white/30" />
        return (
          <div data-inspect-ui style={at.style} className={`absolute flex h-5 items-stretch overflow-hidden whitespace-nowrap bg-proto-primary-ring text-[11px] font-semibold text-proto-primary-fg ${round} ${hover ? 'pointer-events-auto' : ''}`}>
            {h.parent && <><button data-shoot="pick-parent" aria-label={t('Select the parent')} {...tap(onUp)} className="inline-flex items-center gap-1 px-1.5 active:bg-white/15"><Icon name="up" className="size-3" />{t('Parent')}</button>{sep}</>}
            {h.down && <><button data-shoot="pick-down" aria-label={t('Back to the element inside')} title={t('Back to the element inside')} {...tap(onDown)} className="grid place-items-center px-1.5 active:bg-white/15"><Icon name="child" className="size-3" /></button>{sep}</>}
            <button data-shoot="pick-comment" {...tap(onConfirm)} className="inline-flex items-center gap-1 px-1.5 active:bg-white/15"><Icon name="comment" className="size-3" />{verb}</button>
          </div>
        )
      }}
    </Glide>
  )
}
