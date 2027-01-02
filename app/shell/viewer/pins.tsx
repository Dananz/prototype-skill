// Pins: a comment on a spot of a design, numbered, drawn over the design wherever it shows (a
// preview on the desk, the full view's frame, a phone's one design), and pin mode, where the next
// click on the design places one and opens the composer at it (the design never gets that click).
//
// A pin is kept as the host keeps it (comments.tsx Target): the element's `data-proto-src` and
// `data-proto-component` stamps, its CSS path inside the design's mount, the point within it (% of
// its box) and the view it was made in. It is found again, on any device size and after a reload:
// by the path, when the element there still carries the same stamp; else by the first element that
// shows with that stamp. When neither is there the spot changed: the pin is drawn dimmed in the
// design's top corner, and its card says so.
//
// The layer is in the viewer's own page, over the design: in the full view inside the device's
// zoomed screen, next to the frame, so the frame's own px are the layer's (the zoom applies to
// both). Pin mode listens in the design's document (the frame's window, same origin; a phone's
// document) before the design does, on the design and on what it puts on the page's body (its menus
// and dialogs), and stops what a press, a tap or a key would do there. A frame that can't be reached (a
// share opened from disk) gets no pins and no pin mode.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { ofDesign, useTalk, type Note, type Placing, type Target } from './comments'
import { Icon } from './ui'

/** From the mount down, one `tag:nth-child(n)` per level. */
export function pathOf(mount: Element, el: Element) {
  const parts: string[] = []
  for (let e: Element | null = el; e && e !== mount; e = e.parentElement) {
    const i = [...(e.parentElement?.children ?? [])].indexOf(e) + 1
    parts.unshift(`${e.tagName.toLowerCase()}:nth-child(${i})`)
  }
  return parts.length ? `:scope > ${parts.join(' > ')}` : ''
}
const shows = (el: Element | null): el is Element => { if (!el?.isConnected) return false; const r = el.getBoundingClientRect(); return r.width >= 1 && r.height >= 1 }
const stamp = (mount: Element, el: Element) => { const s = el.closest('[data-proto-src]'); return s && mount.contains(s) ? s : null }
/** The design's own root in its mount. */
const rootOf = (mount: Element) => mount.firstElementChild ?? mount

/** The element a pin is on now, or null when it is gone (the spot changed). */
export function anchorOf(mount: Element, t: Target): Element | null {
  if (t.path) {
    let el: Element | null = null
    try { el = mount.querySelector(t.path) } catch { /* not a selector any more */ }
    if (shows(el) && (!t.src || stamp(mount, el)?.getAttribute('data-proto-src') === t.src)) return el
  }
  if (t.src) {
    const same = [...mount.querySelectorAll('[data-proto-src]')].find(e => e.getAttribute('data-proto-src') === t.src && (!t.component || e.getAttribute('data-proto-component') === t.component) && shows(e))
    if (same) return same
  }
  return null
}

const round = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 10) / 10
/** A pin on el at the point (cx, cy) of its own document's view, made in `view`. */
export function targetOf(mount: Element, el: Element, cx: number, cy: number, view: Target['view']): Target {
  // Something the design put on the body (a menu, a dialog) has no path from the mount: its stamps find it.
  const r = el.getBoundingClientRect(), s = mount.contains(el) ? stamp(mount, el) : el.closest('[data-proto-src]'), path = mount.contains(el) ? pathOf(mount, el) : ''
  const src = s?.getAttribute('data-proto-src'), component = s?.getAttribute('data-proto-component')
  return {
    ...(src && src.length <= 300 ? { src } : {}),
    ...(component && component.length <= 100 ? { component } : {}),
    ...(path && path.length <= 1000 ? { path } : {}),
    kind: 'element', label: labelOf(el),
    x: round(((cx - r.left) / (r.width || 1)) * 100), y: round(((cy - r.top) / (r.height || 1)) * 100), view,
  }
}

/** A point of el (x, y in % of its box) in the layer's own px. An element in a frame is in the
 *  frame's own px, which are the layer's: it lies over the frame, at the same zoom. */
function placeIn(layer: HTMLElement, el: Element, x: number, y: number) {
  const r = el.getBoundingClientRect()
  const px = r.left + r.width * x / 100, py = r.top + r.height * y / 100
  if (el.ownerDocument !== layer.ownerDocument) return { left: px, top: py }
  const L = layer.getBoundingClientRect(), s = L.width / (layer.offsetWidth || 1) || 1
  return { left: (px - L.left) / s, top: (py - L.top) / s }
}
function boxIn(layer: HTMLElement, el: Element) {
  const a = placeIn(layer, el, 0, 0), b = placeIn(layer, el, 100, 100)
  return { left: a.left, top: a.top, width: b.left - a.left, height: b.top - a.top }
}

/** Scrolls the nearest scroller around el (in its own document) so el is in the middle of it. */
function bringIn(el: Element) {
  const win = el.ownerDocument.defaultView
  for (let p = el.parentElement; p && win; p = p.parentElement) {
    const cs = win.getComputedStyle(p)
    if (!/(auto|scroll)/.test(cs.overflowY + cs.overflowX) || (p.scrollHeight <= p.clientHeight && p.scrollWidth <= p.clientWidth)) continue
    const a = el.getBoundingClientRect(), b = p.getBoundingClientRect()
    p.scrollTo({ top: p.scrollTop + a.top - b.top - (p.clientHeight - a.height) / 2, left: p.scrollLeft + a.left - b.left - (p.clientWidth - a.width) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    return
  }
}

// The design's own cursor gives way to a crosshair while pin mode is on.
const CURSOR = '[data-pinning] * { cursor: crosshair !important; }'
function cursorSheet(doc: Document) {
  if (doc.querySelector('style[data-proto-pinning]')) return
  const s = doc.createElement('style')
  s.setAttribute('data-proto-pinning', '')
  s.textContent = CURSOR
  doc.head.append(s)
}

type Pos = { box?: Box; left: number; top: number; lost?: boolean }
type Box = { left: number; top: number; width: number; height: number }

/**
 * The pins of one design, over it. mount: its `[data-mount]` (in this page or the frame's).
 * kind: desk (a preview: pins keep their size on screen at any zoom), full or phone.
 * pick: pin mode's wiring where pins are placed: where it listens (the frame's window, the
 * phone's scroller) and the view a new pin is made in.
 */
export function Pins({ variant, mount, kind, pick, ready = true, scale }: {
  variant: string; mount: () => HTMLElement | null; kind: 'desk' | 'full' | 'phone'; ready?: boolean
  /** The device's zoom undone for the pins (the full view, a phone prototype on a phone), so they keep their size on screen (the desk sets its own --pin). */
  scale?: number
  pick?: { on: boolean; at: () => EventTarget | null; view: () => Target['view'] }
}) {
  const talk = useTalk()
  useLayoutEffect(() => {
    if (!ready || !pick || kind === 'desk') return
    const ref = talk.design
    ref.current = { mount, where: kind, view: pick.view }
    return () => { ref.current = null }
  }, [ready, kind, mount, pick?.view])
  const layer = useRef<HTMLDivElement>(null)
  const { here, num } = ofDesign(talk.notes, variant)
  const pinned = here.filter(n => n.target)
  const placing = talk.placing?.variant === variant && talk.placing.where === kind ? talk.placing : null
  const [pos, setPos] = useState<Record<string, Pos | null>>({})
  const layerKey = `${kind}:${variant}`
  const [hover, setHover] = useState<Box | null>(null)
  const hovered = useRef<Element | null>(null)
  const now = useRef({ pinned, placing })
  now.current = { pinned, placing }
  const talkNow = useRef(talk)
  talkNow.current = talk

  // Where each pin is now: measured on scroll, resize and layout changes in the design's document,
  // and, while there are pins, twice a second besides (a design settles in its own time: fonts,
  // pictures, its first render). A pin whose element is gone sits dimmed in the design's top corner.
  useLayoutEffect(() => {
    if (!ready) return
    let frame = 0
    const measure = () => {
      frame = 0
      const l = layer.current, m = mount()
      if (!l) return
      const next: Record<string, Pos | null> = {}
      const all: [string, Target][] = now.current.pinned.map(n => [n.id, n.target!])
      if (now.current.placing) all.push(['placing', now.current.placing.target])
      if (talk.preview && kind !== 'desk') all.push(['preview', talk.preview])
      let k = 0
      for (const [id, tg] of all) {
        if (!m) { next[id] = null; continue }
        const el = anchorOf(m, tg)
        if (el) {
          const box = boxIn(l, el)
          if (tg.kind === 'region' && tg.rect) {
            const [x, y, w, h] = tg.rect
            box.left += box.width * x / 100; box.top += box.height * y / 100
            box.width *= w / 100; box.height *= h / 100
          }
          const element = tg.kind === 'element' || tg.kind === 'region'
          const pos = element ? { left: box.left + box.width, top: box.top } : placeIn(l, el, tg.x, tg.y)
          if (element) {
            const gap = 31 * (scale || (kind === 'desk' ? deskPin() : 1))
            pos.left = Math.max(gap / 2, Math.min(l.offsetWidth - gap / 2, pos.left))
            const start = pos.left
            for (let j = 0; j < all.length && Object.values(next).some(p => p && Math.abs(p.top - pos.top) < gap && Math.abs(p.left - pos.left) < gap); j++) {
              pos.left += start > l.offsetWidth / 2 ? -gap : gap
              if (pos.left < gap / 2 || pos.left > l.offsetWidth - gap / 2) { pos.left = start; pos.top += gap }
            }
          }
          next[id] = { ...pos, box: element ? box : undefined }
          continue
        }
        const corner = placeIn(l, rootOf(m), 0, 0)
        next[id] = { left: Math.max(0, corner.left) + 20 + 34 * k++, top: Math.max(0, corner.top) + 8, lost: true }
      }
      setPos(was => (JSON.stringify(was) === JSON.stringify(next) ? was : next))
      const lost = Object.entries(next).filter(([id, p]) => p?.lost && id !== 'placing' && id !== 'preview').map(([id]) => id)
      talkNow.current.setLost(layerKey, lost)
      const h = hovered.current
      setHover(h && h.isConnected ? boxIn(l, h) : null)
    }
    const soon = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    const every = now.current.pinned.length || now.current.placing ? setInterval(soon, 500) : 0
    let off = () => {}
    const bind = () => {
      const m = mount()
      if (!m) return false
      const doc = m.ownerDocument, win = doc.defaultView
      const ro = new ResizeObserver(soon)
      ro.observe(m)
      doc.addEventListener('scroll', soon, true)
      win?.addEventListener('resize', soon)
      off = () => { ro.disconnect(); doc.removeEventListener('scroll', soon, true); win?.removeEventListener('resize', soon) }
      return true
    }
    // The design mounts after this layer: bind once its mount is there.
    const waiting = bind() ? 0 : setInterval(() => { if (bind()) clearInterval(waiting) }, 200)
    window.addEventListener('resize', soon)
    return () => { cancelAnimationFrame(frame); clearInterval(every); clearInterval(waiting); off(); window.removeEventListener('resize', soon) }
  }, [ready, mount, pinned.length, placing, talk.notes, layerKey, scale, talk.preview])
  // Gone, this layer's pins are lost to no one.
  useEffect(() => () => talkNow.current.setLost(layerKey, []), [layerKey])

  // Pin mode: the element under the pointer is outlined; a click or a tap places a pin there and
  // opens the composer. The design gets none of it: no press, tap, click or key (Esc still leaves),
  // and a tap doesn't put the focus in its fields. A click the keyboard made places nothing.
  const pickNow = useRef(pick)
  pickNow.current = pick
  useEffect(() => {
    if (!pick?.on || !ready) { hovered.current = null; setHover(null); return }
    const at = pick.at(), m = mount()
    if (!at || !m) return
    const doc = m.ownerDocument
    cursorSheet(doc)
    // The crosshair: on the whole frame (all of it is the design), on a phone only over the design.
    const marked = kind === 'full' ? doc.body : m
    marked.setAttribute('data-pinning', '')
    // The design: its mount, and what it puts on the body. In a frame the whole body is the design's;
    // on a phone the viewer's own parts are not.
    const inside = (e: Event) => {
      const el = e.target as Element | null
      if (!el || typeof el.closest !== 'function' || el === m) return null
      if (m.contains(el)) return el
      if (el === doc.body || el.closest('[data-shot-editor], [data-image-view]') || !doc.body.contains(el)) return null
      return kind === 'full' || !el.closest('[data-viewer]') ? el : null
    }
    let start: { x: number; y: number } | undefined
    const move = (e: Event) => {
      const el = inside(e)
      if (start && layer.current && el) {
        const { clientX, clientY } = e as MouseEvent
        const a = rootOf(m).getBoundingClientRect()
        const b = boxIn(layer.current, rootOf(m))
        setHover({ left: b.left + (Math.min(start.x, clientX)-a.left) * b.width / a.width,
          top: b.top + (Math.min(start.y, clientY)-a.top) * b.height / a.height,
          width: Math.abs(clientX-start.x) * b.width / a.width, height: Math.abs(clientY-start.y) * b.height / a.height })
        return
      }
      if (el !== hovered.current) { hovered.current = el; const l = layer.current; setHover(el && l ? boxIn(l, el) : null) }
    }
    const leave = () => { hovered.current = null; setHover(null) }
    const place = (el: Element, x: number, y: number, point = false) => {
      const view = pickNow.current!.view()
      let target = targetOf(m, el, x, y, view)
      if (point) target.kind = 'point'
      if (start && Math.abs(x - start.x) > 8 && Math.abs(y - start.y) > 8) {
        const root = rootOf(m)
        const a = targetOf(m, root, Math.min(start.x, x), Math.min(start.y, y), view)
        const b = targetOf(m, root, Math.max(start.x, x), Math.max(start.y, y), view)
        target = { ...a, kind: 'region', label: t('Area'), rect: [a.x, a.y, b.x - a.x, b.y - a.y] }
      }
      start = undefined
      leave()
      talkNow.current.setPlacing({ variant, target, where: kind, tag: talkNow.current.pickTag })
    }
    const stop = (e: Event) => {
      if (!inside(e)) return
      e.stopPropagation()
      if ((e as PointerEvent).pointerType !== 'touch') e.preventDefault()
      if (e.type === 'mousedown') start = { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY }
    }
    const click = (e: Event) => {
      const el = inside(e)
      if (!el) return
      e.stopPropagation(); e.preventDefault()
      const p = e as MouseEvent
      if (p.detail === 0) return
      place(el, p.clientX, p.clientY)
    }
    // A tap: the scroll it may be stays the design's; a tap that didn't move pins, and its click and
    // focus never happen (the touchend is cancelled).
    let touch: { time: number; x: number; y: number; el: Element; moved: boolean } | null = null
    const tStart = (e: TouchEvent) => {
      const el = inside(e)
      if (!el) return
      e.stopPropagation()
      start = undefined
      touch = { time: Date.now(), x: e.touches[0].clientX, y: e.touches[0].clientY, el, moved: false }
    }
    const tMove = (e: TouchEvent) => {
      if (!touch) return
      e.stopPropagation()
      if (e.touches.length !== 1) { touch = null; return }
      if (Math.hypot(e.touches[0].clientX - touch.x, e.touches[0].clientY - touch.y) > 10) touch.moved = true
      if (touch.moved && Math.abs(e.touches[0].clientX - touch.x) > 10 && e.cancelable) e.preventDefault()
    }
    const tEnd = (e: TouchEvent) => {
      if (!touch) return
      e.stopPropagation()
      const t0 = touch
      touch = null
      if (t0.moved) {
        if (!e.cancelable || !e.changedTouches.length) return
        const end = e.changedTouches[0]
        if (Math.abs(end.clientX - t0.x) < 10 || Math.abs(end.clientY - t0.y) < 10) return
        start = t0
      }
      e.preventDefault()
      const c = e.changedTouches[0]
      place(t0.el, c?.clientX ?? t0.x, c?.clientY ?? t0.y, Date.now() - t0.time > 450)
    }
    // Keys in the design are not the design's while pins are placed; Esc goes on (it leaves pin mode),
    // Tab still moves, and C leaves too.
    const key = (e: KeyboardEvent) => {
      if (!inside(e) || e.key === 'Escape' || e.key === 'Tab') return
      e.stopPropagation(); e.preventDefault()
      if (e.type === 'keydown' && (e.key === 'c' || e.key === 'C') && !e.metaKey && !e.ctrlKey && !e.altKey) talk.setPinMode(false)
    }
    const kinds = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'contextmenu'] as const
    const keys = ['keydown', 'keyup', 'keypress'] as const
    const opts = { capture: true, passive: false }
    at.addEventListener('pointermove', move, true)
    at.addEventListener('pointerleave', leave, true)
    for (const k of kinds) at.addEventListener(k, stop, true)
    for (const k of keys) at.addEventListener(k, key as EventListener, true)
    at.addEventListener('click', click, true)
    at.addEventListener('touchstart', tStart as EventListener, { capture: true, passive: true })
    at.addEventListener('touchmove', tMove as EventListener, { capture: true, passive: true })
    at.addEventListener('touchend', tEnd as EventListener, opts)
    const tCancel = () => { touch = null }
    at.addEventListener('touchcancel', tCancel, true)
    return () => {
      marked.removeAttribute('data-pinning')
      at.removeEventListener('pointermove', move, true)
      at.removeEventListener('pointerleave', leave, true)
      for (const k of kinds) at.removeEventListener(k, stop, true)
      for (const k of keys) at.removeEventListener(k, key as EventListener, true)
      at.removeEventListener('click', click, true)
      at.removeEventListener('touchstart', tStart as EventListener, true)
      at.removeEventListener('touchmove', tMove as EventListener, true)
      at.removeEventListener('touchend', tEnd as EventListener, true)
      at.removeEventListener('touchcancel', tCancel, true)
      hovered.current = null; setHover(null)
    }
  }, [pick?.on, ready, mount, variant, kind])

  // A comment asked for from the list: its element is scrolled into the middle of the design.
  useEffect(() => {
    const s = talk.seek, m = mount()
    if (!s || kind === 'desk' || !m) return
    const n = pinned.find(x => x.id === s.id)
    const el = n && anchorOf(m, n.target!)
    if (el) bringIn(el)
  }, [talk.seek])

  useEffect(() => {
    const m = mount()
    if (!talk.preview || kind === 'desk' || !m) return
    const el = anchorOf(m, talk.preview)
    if (el) bringIn(el)
  }, [talk.preview])
  const selected = placing ? pos.placing : talk.preview ? pos.preview : talk.open && talk.active ? pos[talk.active] : null
  const desk = kind === 'desk'
  // Pins on the desk and in a device are drawn at a zoom; --pin keeps them their size on screen.
  const sized = kind !== 'phone' || !!scale
  return (
    <div ref={layer} data-pins={kind} data-pin-mode={pick?.on ? '' : undefined}
      style={scale ? { ['--pin' as string]: String(Math.max(1, scale)) } : undefined}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {!placing && hover && <div data-pin-outline className="selection-outline" style={hover} />}
      {selected?.box && <div data-pin-outline className="selection-outline" style={selected.box} />}
      {pinned.map(n => {
        const p = pos[n.id]
        if (!p) return null
        return <PinButton key={n.id} n={n} num={num.get(n.id)!} at={p} desk={desk} sized={sized} active={talk.active === n.id} onClick={() => talk.onPin(n)} />
      })}
      {placing && pos.placing && !pos.placing.box && (
        <span data-pin-new className={`absolute grid size-7 -translate-x-1/2 -translate-y-full place-items-center rounded-full rounded-bl-none bg-sky-500 text-white shadow-lg ring-2 ring-white ${sized ? 'origin-bottom [scale:var(--pin,1)]' : ''}`} style={{ left: pos.placing.left, top: pos.placing.top }}>
          <Icon name="plus" className="size-3.5" />
        </span>
      )}
      {placing && pos.placing && <TargetTools placing={placing} pos={pos.placing} layer={layer.current} />}
    </div>
  )
}

function PinButton({ n, num, at, desk, sized, active, onClick }: { n: Note; num: number; at: Pos; desk: boolean; sized: boolean; active: boolean; onClick: () => void }) {
  // No room above the point (the top of the design): the pin hangs below it instead.
  const below = at.lost || at.top < (desk ? 28 * deskPin() : 42)
  return (
    <button data-pin={n.id} data-pin-lost={at.lost ? '' : undefined} onClick={e => { e.stopPropagation(); onClick() }} onPointerDown={e => e.stopPropagation()}
      aria-label={at.lost ? `${t('Comment {n}', { n: num })}. ${t('The spot changed')}` : t('Comment {n}', { n: num })}
      title={at.lost ? `${t('The spot changed')} · ${n.body.slice(0, 80)}` : n.body.slice(0, 80)} style={{ left: at.left, top: at.top }}
      className={`pointer-events-auto absolute ${at.lost ? 'opacity-55 outline-dashed outline-1 outline-offset-2 outline-zinc-400' : ''} grid size-7 -translate-x-1/2 place-items-center rounded-full text-[11px] font-bold text-white shadow-lg ring-2 ring-white transition-[background-color] motion-reduce:transition-none dark:ring-zinc-900 ${below ? 'rounded-tl-none' : '-translate-y-full rounded-bl-none'} ${active ? 'z-10 bg-sky-500' : 'bg-zinc-900 hover:bg-zinc-700 dark:bg-zinc-700 dark:hover:bg-zinc-600'} ${sized ? `${below ? 'origin-top' : 'origin-bottom'} [scale:var(--pin,1)]` : active ? `scale-125 ${below ? 'origin-top' : 'origin-bottom'}` : ''}`}>
      {num}
    </button>
  )
}
/** How much a desk pin is scaled up to keep its size on screen (the desk's --pin). */
const deskPin = () => Number(getComputedStyle(document.querySelector('[data-world]') ?? document.body).getPropertyValue('--pin')) || 1

export function labelOf(el: Element) {
  return (el.getAttribute('aria-label') || el.getAttribute('data-label') || el.getAttribute('alt') || el.getAttribute('placeholder') ||
    el.textContent?.trim().replace(/\s+/g, ' ') || el.getAttribute('data-proto-component') || el.localName).slice(0, 64)
}

/** Keep the toolbar at screen scale even inside the scaled phone frame. */
export function TargetTools({ placing, pos, layer }: { placing: Placing; pos: Pos; layer: HTMLElement | null }) {
  const talk = useTalk()
  const { target, trail = [] } = placing
  const m = talk.design.current?.mount(), el = m && anchorOf(m, target)
  if (!el || !m || !layer) return null
  const group = el.parentElement?.closest('button, a, section, article, form, li, [role=button], [data-label]')
  const parent = group && m.contains(group) ? group : el.parentElement
  const point = target.kind === 'point'
  const zoom = layer.getBoundingClientRect().width / layer.offsetWidth || 1
  const b = pos.box ?? { ...pos, width: 0, height: 0 }
  const up = () => {
    if (!parent) return
    const r = el.getBoundingClientRect()
    talk.setPlacing({ ...placing, trail: [...trail, target], target: targetOf(m, parent, r.left + r.width * target.x / 100, r.top + r.height * target.y / 100, target.view) })
  }
  const mid = Math.min(126 / zoom, layer.offsetWidth / 2)
  const left = Math.max(mid, Math.min(layer.offsetWidth - mid, b.left + b.width / 2))
  // A whole-screen parent has neither an open top nor a visible bottom.
  // Keep Back and Comment inside the visible design, above the composing field.
  const frame = layer.getBoundingClientRect()
  const bottom = Math.min(frame.bottom, window.innerHeight, document.querySelector('[data-viewer-bar]')?.getBoundingClientRect().top ?? Infinity)
  const limit = (bottom - frame.top - 40) / zoom
  const below = b.top + b.height + 6 / zoom
  const wanted = b.top > 44 / zoom ? b.top - (point ? 65 : 38) / zoom : below <= limit ? below : 10 / zoom
  const top = Math.max(0, Math.min(limit, wanted))
  return <div data-target-tools className="target-tools" style={{ left, top, transform: 'translateX(-50%) scale(' + 1 / zoom + ')' }}>
    {parent && parent !== m && m.contains(parent) && <button data-parent onClick={up}><Icon name="parent" />{t('Expand')}</button>}
    {trail.length > 0 && <button data-child aria-label={t('Go back')} onClick={() => talk.setPlacing({ ...placing, target: trail[trail.length - 1], trail: trail.slice(0, -1) })}><Icon name="child" /></button>}
    {target.kind !== 'region' && <button data-to-pin onClick={() => talk.setPlacing({ ...placing, target: { ...target, kind: point ? 'element' : 'point' } })}>
      <Icon name={point ? 'selection' : 'pin'} />{point ? t('Element') : t('Pin')}
    </button>}
    <button onClick={() => document.querySelector<HTMLTextAreaElement>('[data-comment-field]')?.focus({ preventScroll: true })}><Icon name="chat-text" />{t('Comment')}</button>
  </div>
}
