// Finding and measuring targets inside the mounted design. A design is whatever the
// shell mounted for the variant (`[data-mount]`); every selector is rooted there, and every
// position sent to the agent is from the variant root's top left in CSS px, with a phone frame's
// zoom taken out, so it means the same on any screen.
import type { Box, Target, Use } from './types'

/** Resolve a target inside its own variant, even when both panes use identical selectors. */
export function targetMount(mount: HTMLElement | null, t?: Pick<Target, 'source'>): HTMLElement | null {
  if (!mount) return null
  const source = t?.source
  const matches = (m: HTMLElement) => !source || (m.dataset.route === `${source.proto}/${source.variant}` && (m.dataset.commentState ?? '') === (source.state ?? ''))
  if (!mount.hasAttribute('data-comment-compare')) return matches(mount) ? mount : null
  const route = source ? `${source.proto}/${source.variant}` : mount.dataset.commentCurrent
  return [...mount.querySelectorAll<HTMLElement>('[data-mount]')].find(m => m.dataset.route === route && matches(m)) ?? null
}
function elementMount(mount: HTMLElement, el: HTMLElement) {
  const inner = el.closest<HTMLElement>('[data-mount]')
  return mount.hasAttribute('data-comment-compare') && inner && mount.contains(inner) ? inner : mount
}
const squash = (s: string) => s.replace(/\s+/g, ' ').trim()
// An SVG part has no innerText: its text is that of its <text>s (not its <title>, a tooltip).
const svgText = (e: Element): string => [...e.childNodes].map(n => n.nodeType === 3 ? n.textContent : n.nodeType === 1 && !['title', 'desc', 'style', 'script'].includes((n as Element).tagName.toLowerCase()) ? ` ${svgText(n as Element)} ` : '').join('')
const textOf = (el: HTMLElement) => squash(el.innerText ?? svgText(el))

/** The mount's origin: the variant's own root, which scrolls with the content. */
const originOf = (mount: HTMLElement) => (mount.firstElementChild as HTMLElement | null) ?? mount
/** A phone's frame is zoomed to fit the stage; rects read in screen px, the design lives in CSS px. */
export const zoomOf = (mount: HTMLElement) => (parseFloat(mount.closest<HTMLElement>('[data-phone]')?.style.zoom || '') || 1) * (parseFloat(mount.closest<HTMLElement>('[data-chosen-zoom]')?.style.zoom || '') || 1)

/** The frame a device view (view/) draws the page in, when el is in it. Nothing here is an
 *  instanceof check: an element in the frame belongs to another window, whose classes are its own. */
export const frameOf = (el: Element) => el.ownerDocument !== document ? el.ownerDocument.defaultView?.frameElement as HTMLElement | null ?? null : null
/** How much bigger el is drawn on the page than in its own px: a device view's frame is scaled. */
export const scaleOf = (el: Element) => { const f = frameOf(el); return f ? rectOf(f).width / (f.offsetWidth || 1) : 1 }

// Measuring every pin reads the same ancestors, frame and layer again for each of them. Within
// `measured` each element is read once. Nothing may be written to the page in it, and nothing is
// kept after it: outside, every read is live.
let pass: { rects: Map<Element, DOMRect>; clips: Map<Element, { x: boolean; y: boolean }> } | null = null
export function measured<T>(fn: () => T): T {
  if (pass) return fn()
  pass = { rects: new Map(), clips: new Map() }
  try { return fn() } finally { pass = null }
}
const rectOf = (el: Element): DOMRect => {
  let r = pass?.rects.get(el)
  if (!r) { r = el.getBoundingClientRect(); pass?.rects.set(el, r) }
  return r
}
/** Which ways an element clips what is in it. */
const clipOf = (el: Element) => {
  let c = pass?.clips.get(el)
  if (!c) {
    const cs = el.ownerDocument.defaultView!.getComputedStyle(el)
    c = { x: cs.overflowX !== 'visible', y: cs.overflowY !== 'visible' }
    pass?.clips.set(el, c)
  }
  return c
}

/** `box` of `el` within `host`, in screen px (for drawing over the design). An element in a device
 *  view's frame is where the frame draws it: its own box, scaled, from the frame's corner. */
export function rel(el: Element, host: Element): Box {
  const r = rectOf(el), h = rectOf(host), f = frameOf(el)
  if (!f) return { x: r.left - h.left, y: r.top - h.top, w: r.width, h: r.height }
  const o = rectOf(f), s = o.width / (f.offsetWidth || 1)
  return { x: o.left + r.left * s - h.left, y: o.top + r.top * s - h.top, w: r.width * s, h: r.height * s }
}

/** A rect read in `doc` (the page's own, or a device view's frame), as `rel` draws an element's: from `host`'s corner, scaled. */
export function rectIn(r: DOMRect, doc: Document, host: Element): Box {
  const h = host.getBoundingClientRect(), f = doc !== document ? doc.defaultView?.frameElement as HTMLElement | null : null
  if (!f) return { x: r.left - h.left, y: r.top - h.top, w: r.width, h: r.height }
  const o = f.getBoundingClientRect(), s = o.width / (f.offsetWidth || 1)
  return { x: o.left + r.left * s - h.left, y: o.top + r.top * s - h.top, w: r.width * s, h: r.height * s }
}

/** The part of a device view's frame that shows, within host (its area scrolls around it when zoomed in). */
function frameShown(el: Element, host: Element): Box | null {
  const f = frameOf(el)
  if (!f) return null
  const r = rectOf(f), h = rectOf(host)
  let [l, t, rt, b] = [r.left, r.top, r.right, r.bottom]
  for (let p = f.parentElement; p && p !== document.body; p = p.parentElement) {
    const clip = clipOf(p)
    if (!clip.x && !clip.y) continue
    const c = rectOf(p)
    l = Math.max(l, c.left); t = Math.max(t, c.top); rt = Math.min(rt, c.right); b = Math.min(b, c.bottom)
  }
  return { x: l - h.left, y: t - h.top, w: rt - l, h: b - t }
}

const cut = (a: Box, b: Box): Box | null => {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y)
  const w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

/**
 * Keep the design's own clipping, and hide targets outside the visible scroll viewports.
 * Shell viewport edges only decide visibility: a partially visible target keeps its outline
 * dimensions instead of gaining a false edge at the sidebar. The mount's layout height is
 * not a viewport: desktop content can overflow it into the parent's scroller.
 */
export function seen(el: Element, mount: Element, host: Element): Box | null {
  let b: Box | null = rel(el, host)
  let outline: Box | null = null
  // Shell edges decide visibility, but must not become an element's outline edge.
  // Keep the box clipped by the design itself before crossing into shell ancestors.
  if (el === mount) outline = b
  for (let p = el.parentElement; b && p; p = p.parentElement) {
    const clip = clipOf(p)
    if (clip.x || clip.y) {
      const r = rel(p, host)
      b = cut(b, { x: clip.x ? r.x : b.x, y: clip.y ? r.y : b.y, w: clip.x ? r.w : b.w, h: clip.y ? r.h : b.h })
    }
    if (p === mount) outline = b
  }
  b = b && cut(b, { x: 0, y: 0, w: host.clientWidth, h: host.clientHeight })
  const f = frameShown(mount, host)
  if (b && f) b = cut(b, f)
  return b ? outline ?? b : null
}

/** From the mount down, one `tag:nth-child(n)` per level. */
function pathOf(mount: HTMLElement, el: HTMLElement) {
  const parts: string[] = []
  for (let e: HTMLElement | null = el; e && e !== mount; e = e.parentElement) {
    const i = [...(e.parentElement?.children ?? [])].indexOf(e) + 1
    parts.unshift(`${e.tagName.toLowerCase()}:nth-child(${i})`)
  }
  return `:scope > ${parts.join(' > ')}`
}

export function describe(mount: HTMLElement, el: HTMLElement): Target {
  mount = elementMount(mount, el)
  const r = el.getBoundingClientRect(), o = originOf(mount).getBoundingClientRect(), z = zoomOf(mount)
  const text = textOf(el)
  // Where it is written: its own place in the prototype's files, else that of the nearest element
  // around it they wrote (a part a library or an @project component draws has none of its own).
  const code = el.closest<HTMLElement>('[data-proto-src]')
  const at = code && mount.contains(code) ? code : null
  return {
    label: 'Element',
    ...(mount.closest('[data-comment-compare]') && mount.dataset.route ? { source: { proto: mount.dataset.route.split('/')[0], variant: mount.dataset.route.split('/')[1], ...(mount.dataset.commentState ? { state: mount.dataset.commentState } : {}) } } : {}),
    selector: pathOf(mount, el),
    ...(el.dataset.shoot ? { shoot: el.dataset.shoot } : (() => {
      const w = el.parentElement?.closest<HTMLElement>('[data-shoot]')
      return w && mount.contains(w) ? { within: w.dataset.shoot } : {}
    })()),
    ...(at ? { src: at.dataset.protoSrc, ...(at.dataset.protoComponent ? { component: at.dataset.protoComponent } : {}) } : {}),
    ...(() => { const u = usesOf(el); return u.length ? { uses: u } : {} })(),
    ...(() => { const r = routeOf(mount, el); return r.length ? { route: r } : {} })(),
    tag: el.tagName.toLowerCase(),
    text: text.slice(0, 80),
    rect: { x: Math.round((r.left - o.left) / z), y: Math.round((r.top - o.top) / z), w: Math.round(r.width / z), h: Math.round(r.height / z) },
    // The stage the design is mounted in, in page px: a design that fits its stage is drawn at the
    // scale this sets, so `proto shoot --pin` sizes its window until its stage is this one.
    ...(() => { const s = mount.getBoundingClientRect(); return s.width >= 1 && s.height >= 1 ? { stage: { w: Math.round(s.width), h: Math.round(s.height) } } : {} })(),
  }
}

/**
 * The design's own saved settings (its localStorage, the page's own `proto-` keys left out), sent
 * with a batch so `proto shoot --pin` can open the design as the user had it (a panel they resized,
 * a range they chose). Nothing when it is more than 64 KB, or storage is blocked.
 */
export function designStorage(): Record<string, string> | undefined {
  try {
    const out: Record<string, string> = {}
    let size = 0
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || k.startsWith('proto-')) continue
      const v = localStorage.getItem(k) ?? ''
      size += k.length + v.length
      if (size > 64 * 1024) return undefined
      out[k] = v
    }
    return Object.keys(out).length ? out : undefined
  } catch { return undefined }
}

/** The variant as a whole, as a target: its root element, with the variant's name in place of the root's text. */
export function wholeTarget(mount: HTMLElement, name = ''): Target {
  mount = targetMount(mount) ?? mount
  const t = describe(mount, originOf(mount))
  return { ...t, label: 'Variant', whole: true, text: name.slice(0, 80) }
}

/**
 * Where the components around `el` are used, innermost first, up to four: going up React's fibers
 * from the element, each component whose props jsx.ts saw used in the prototype's files (see there).
 * Empty outside React, or for a part no prototype file wrote.
 */
export function usesOf(el: HTMLElement): Use[] {
  const map = (el.ownerDocument.defaultView as unknown as { __protoUses?: WeakMap<object, string> } | null)?.__protoUses
  const k = map && Object.keys(el).find(n => n.startsWith('__reactFiber$'))
  type Fiber = { type: unknown; key: string | null; memoizedProps: unknown; return: Fiber | null }
  const out: Use[] = []
  for (let f = k ? (el as unknown as Record<string, Fiber>)[k] : null, n = 0; f && n < 300 && out.length < 4; f = f.return, n++) {
    if (typeof f.type === 'string' || !f.memoizedProps || typeof f.memoizedProps !== 'object') continue
    const at = map!.get(f.memoizedProps)
    if (!at || out.at(-1)?.at === at) continue
    const t = f.type as { displayName?: string; name?: string; type?: { name?: string }; render?: { name?: string } } | null
    const component = t?.displayName || t?.name || t?.type?.name || t?.render?.name || '?'
    // Up to three short text or number props, which name this use (`shoot="phase-menu"`).
    const props = Object.entries(f.memoizedProps as Record<string, unknown>)
      .filter(([k, v]) => !['children', 'className', 'style'].includes(k) && (typeof v === 'string' || typeof v === 'number') && String(v).length <= 60)
      .slice(0, 3).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
    out.push({ component, at, ...(f.key != null ? { key: String(f.key) } : {}), ...(props ? { props } : {}) })
  }
  return out
}

/**
 * How to reach `el` when it is in something that opens: going out from it, the `data-opened-by` of
 * each part it is in (a menu, a popup, a tab's panel: the selector of the control that opens that
 * part), outermost first.
 */
export function routeOf(mount: HTMLElement, el: HTMLElement): string[] {
  mount = elementMount(mount, el)
  const out: string[] = []
  for (let p: HTMLElement | null = el; p && p !== mount && mount.contains(p); p = p.parentElement) {
    const by = p.getAttribute('data-opened-by')
    if (by) out.unshift(by)
  }
  return out
}

const q = (mount: HTMLElement, sel: string) => { try { return mount.querySelector<HTMLElement>(sel) } catch { return null } }
/**
 * Whether an element shows: some size, and not hidden or transparent. A part can stay on the page
 * while closed (a strip collapsed to nothing, a column faded out); that is closed, not open.
 */
export function shows(el: HTMLElement | null): el is HTMLElement {
  if (!el?.isConnected) return false
  const r = rectOf(el)
  if (r.width < 1 || r.height < 1) return false
  const c = el as HTMLElement & { checkVisibility?: (o: object) => boolean }
  return c.checkVisibility ? c.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : el.ownerDocument.defaultView?.getComputedStyle(el).visibility !== 'hidden'
}
const partOpenedBy = (mount: HTMLElement, by: string) => [...mount.querySelectorAll<HTMLElement>('[data-opened-by]')].find(e => e.getAttribute('data-opened-by') === by && shows(e)) ?? null

/** What opens a hidden element: the innermost control on its route that is on the page now. */
export function openerOf(mount: HTMLElement, t: Pick<Target, 'route' | 'source'>): HTMLElement | null {
  mount = targetMount(mount, t)!
  if (!mount) return null
  for (let i = (t.route?.length ?? 0) - 1; i >= 0; i--) { const o = q(mount, t.route![i]); if (shows(o)) return o }
  return null
}

/** Set while reveal presses an opener: the comment layer lets those presses reach the design. */
export const passing = { on: false }

/**
 * A press the design takes as the user's. `full` is what a mouse sends (pointer and mouse down and
 * up, then a click); a control that acts on both its down and its click would open and close at
 * once, so `click` sends the click alone and `down` the down and up alone.
 */
type Press = 'full' | 'click' | 'down'
function pressOn(el: HTMLElement, how: Press) {
  const w = el.ownerDocument.defaultView as (Window & typeof globalThis) | null
  if (!w) return
  const r = el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 }
  passing.on = true
  try {
    if (how !== 'click') {
      el.dispatchEvent(new w.PointerEvent('pointerdown', { ...at, pointerType: 'mouse', isPrimary: true }))
      el.dispatchEvent(new w.MouseEvent('mousedown', at))
      el.dispatchEvent(new w.PointerEvent('pointerup', { ...at, pointerType: 'mouse', isPrimary: true }))
      el.dispatchEvent(new w.MouseEvent('mouseup', at))
    }
    if (how !== 'down') el.click()
  } finally { passing.on = false }
}

const until = async (f: () => boolean, ms = 1500) => { for (const end = performance.now() + ms; performance.now() < end; await new Promise(r => setTimeout(r, 40))) if (f()) return true; return f() }

/**
 * Opens the way to a comment's element: each part on its route that is not open yet is opened by
 * pressing its control, outermost first, waiting for it to show. A part already open is left as it
 * is (pressing its control again would close it). Resolves to the element, or null.
 */
export async function reveal(mount: HTMLElement | null, t: Target, current: () => boolean = () => true): Promise<HTMLElement | null> {
  mount = targetMount(mount, t)
  if (!mount || !current()) return null
  const have = find(mount, t)
  if (shows(have) || !t.route?.length) return shows(have) ? have : null
  for (const by of t.route) {
    if (!current() || !mount.isConnected) return null
    if (partOpenedBy(mount, by)) continue
    // The usual press first; if the part did not show (it opened and closed again, or the control
    // listens to only one of them), the click alone, then the down alone.
    let open = false
    for (const how of ['full', 'click', 'down'] as const) {
      if (!current() || !mount.isConnected) return null
      const opener = q(mount, by)
      if (!shows(opener)) break
      pressOn(opener, how)
      if ((open = await until(() => !current() || !!partOpenedBy(mount, by), 700))) break
    }
    if (!open) break
  }
  await until(() => !current() || shows(find(mount, t)), 800)
  const el = find(mount, t)
  return current() && shows(el) ? el : null
}

/** A spot pinned with a long press, at screen point (cx, cy), with the element under it. */
export function spot(mount: HTMLElement, el: HTMLElement, cx: number, cy: number): Target {
  mount = elementMount(mount, el)
  const t = describe(mount, el), o = originOf(mount).getBoundingClientRect(), z = zoomOf(mount)
  return { ...t, label: 'Spot', point: { x: Math.round((cx - o.left) / z), y: Math.round((cy - o.top) / z) } }
}

/**
 * A region dragged out with the mouse, from screen point (ax, ay) to (bx, by), on the smallest
 * element around all of it: the one the drag started on, or the nearest one around it that holds
 * the whole box (the design's root when none does).
 */
export function region(mount: HTMLElement, el: HTMLElement, ax: number, ay: number, bx: number, by: number): Target {
  mount = elementMount(mount, el)
  let l = Math.min(ax, bx), t = Math.min(ay, by), r = Math.max(ax, bx), b = Math.max(ay, by)
  const holds = (e: HTMLElement) => { const x = e.getBoundingClientRect(); return x.left <= l + 1 && x.top <= t + 1 && x.right >= r - 1 && x.bottom >= b - 1 }
  const o = originOf(mount).getBoundingClientRect(), z = zoomOf(mount)
  // Only what is on the design: a drag that runs off its edge stops there.
  l = Math.max(l, o.left); t = Math.max(t, o.top); r = Math.min(r, o.right); b = Math.min(b, o.bottom)
  let on: HTMLElement | null = el
  while (on && !holds(on)) on = climb(mount, on)
  return { ...describe(mount, on ?? originOf(mount)), label: 'Region', region: { x: Math.round((l - o.left) / z), y: Math.round((t - o.top) / z), w: Math.round((r - l) / z), h: Math.round((b - t) / z) } }
}

/** A point of this page in the px of the frame `el` is in (a device view's), or as it is when it is in no frame. */
export function inFrame(el: Element, x: number, y: number): [number, number] {
  const f = frameOf(el)
  if (!f) return [x, y]
  const r = f.getBoundingClientRect(), s = r.width / (f.offsetWidth || 1)
  return [(x - r.left) / s, (y - r.top) / s]
}

/** Where a dragged-out region is now: its element's live box plus where in it the region was, cut to what shows of the design. Null when none of it does. */
export function regionAt(t: Target, el: Element, mount: HTMLElement, host: Element): Box | null {
  mount = targetMount(mount, t) ?? mount
  if (!t.region) return null
  const b = rel(el, host), z = zoomOf(mount) * scaleOf(el)
  const box = { x: b.x + (t.region.x - t.rect.x) * z, y: b.y + (t.region.y - t.rect.y) * z, w: t.region.w * z, h: t.region.h * z }
  const shown = seen(mount, mount, host)
  return shown ? cut(box, shown) : null
}

/**
 * Where a pinned spot is now (see `rel`), as an empty box: its element's live box plus where in
 * it the spot was, so it moves with the element. Null when the spot is scrolled out of view.
 */
export function spotAt(t: Target, el: Element, mount: HTMLElement, host: Element): Box | null {
  mount = targetMount(mount, t) ?? mount
  if (!t.point) return null
  const b = rel(el, host), m = rel(mount, host), z = zoomOf(mount) * scaleOf(el)
  const x = b.x + (t.point.x - t.rect.x) * z, y = b.y + (t.point.y - t.rect.y) * z
  return x >= m.x && x <= m.x + m.w && y >= m.y && y <= m.y + m.h ? { x, y, w: 0, h: 0 } : null
}

export function find(mount: HTMLElement | null, t: Pick<Target, 'selector' | 'shoot' | 'within' | 'source'>): HTMLElement | null {
  mount = targetMount(mount, t)
  let el: HTMLElement | null
  try { el = mount ? mount.querySelector<HTMLElement>(t.selector) : null } catch { return null }
  // One place in the page can hold another element later (the menu open now where another menu was
  // open when the comment was made). The comment stays on its own: the element's data-shoot, or the
  // nearest one around it, has to be the one it had.
  const name = t.shoot ?? t.within
  if (el && name && el.closest('[data-shoot]')?.getAttribute('data-shoot') !== name) return null
  return el
}

/**
 * The element a comment moves up to with Parent: the nearest one around `el`, inside the design,
 * that shows as a region of its own. Wrappers with no size (their children are positioned out of
 * them) or exactly `el`'s size would draw no outline, or the same one, so they are skipped.
 */
// The variant itself: its root (the mount's lone child, and its lone child in turn while each is
// as big as the one around it) or a layer as big as all of it. The whole variant has its own field
// in the comments bar, so picking never outlines it.
export function whole(mount: HTMLElement, el: HTMLElement) {
  let root: Element = elementMount(mount, el), b = root.getBoundingClientRect()
  for (let c = root.firstElementChild; root.childElementCount === 1 && c; c = root.firstElementChild) {
    const r = c.getBoundingClientRect()
    if (r.width < b.width - 1 || r.height < b.height - 1) break
    root = c; b = r
  }
  const a = el.getBoundingClientRect()
  return a.left <= b.left + 1 && a.top <= b.top + 1 && a.right >= b.right - 1 && a.bottom >= b.bottom - 1
}

export function climb(mount: HTMLElement, el: HTMLElement): HTMLElement | null {
  mount = elementMount(mount, el)
  if (whole(mount, el)) return null
  const a = el.getBoundingClientRect()
  for (let p = el.parentElement; p && p !== mount && mount.contains(p); p = p.parentElement) {
    const b = p.getBoundingClientRect()
    if (b.width < 1 || b.height < 1) continue
    if (Math.abs(b.left - a.left) < 1 && Math.abs(b.top - a.top) < 1 && Math.abs(b.width - a.width) < 1 && Math.abs(b.height - a.height) < 1) continue
    return whole(mount, p) ? null : p
  }
  return null
}

// What a comment is on, under a point, including parts the pointer passes through. A design often
// draws hover readouts, labels and badges with `pointer-events: none` so they never get in the way of
// what is under them; the browser's own hit test then skips them and they could not be commented on.
// The topmost of them over `plain` (what the plain hit test found) wins, unless it covers all of
// `plain`: a full-size overlay layer (a canvas, an SVG over the whole plot) is not what the pointer
// means.
//
// This runs on every move of the pointer, so it must not restyle the design (a rule switched on and
// off for all of it did, twice a move). Which parts are passed through is kept per document, and most
// moves are over none of them: their boxes say so, and `plain` is the answer. Over one, the browser
// still decides (stacking, clipping, round corners), with only the parts at that point made
// hit-testable for the length of one hit test.

/** What to know of a passed-through part besides its box.
 *  `loose`: something positioned in its ::before or ::after, whose place can't be read.
 *  `clips`: an <svg> that cuts off what is drawn outside it, so its parts are only where it is.
 *  `firm`: found to be `!important`, which an animation doesn't override (hitWith). */
type Passed = { loose: boolean; clips: boolean; firm?: boolean }
type Index = { parts: Map<Element, Passed>; mounts: Element[]; at: number; used: number; all: boolean; some: Set<Element>; hear: (recs: MutationRecord[]) => void; mo: MutationObserver }
const indexes = new WeakMap<Document, Index>()
/** A stylesheet can change what is passed through with no change to the page (:hover, a container's
 *  width), so the index is never older than this while it is used. */
const INDEX_MS = 500
/** Out of use this long, the index and its observer go at the next change to the page. */
const IDLE_MS = 2000
const XHTML = 'http://www.w3.org/1999/xhtml'
/** Attributes that draw an SVG part: a chart that animates them changes nothing the index holds. */
const DRAWN = new Set(['d', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points', 'transform', 'viewBox', 'offset', 'stroke-dasharray', 'stroke-dashoffset'])

const passedOf = (el: Element): Passed | null => {
  const w = el.ownerDocument.defaultView!, cs = w.getComputedStyle(el)
  if (cs.pointerEvents !== 'none') return null
  return {
    loose: el.namespaceURI === XHTML && ['::before', '::after'].some(k => { const c = w.getComputedStyle(el, k); return c.content !== 'none' && c.content !== 'normal' && (c.position !== 'static' || [c.transform, c.translate, c.rotate, c.scale].some(v => v !== 'none')) }),
    clips: el.localName === 'svg' && cs.overflowX !== 'visible' && cs.overflowY !== 'visible',
  }
}
/** Takes `root` and all in it into the index (or out of it). Inert parts are never hit. */
function indexIn(ix: Index, root: Element) {
  if (root.hasAttribute('inert')) return
  const p = passedOf(root)
  if (p) ix.parts.set(root, p); else ix.parts.delete(root)
  for (const c of root.children) indexIn(ix, c)
}
function indexOf(d: Document): Map<Element, Passed> {
  const now = performance.now()
  let ix = indexes.get(d)
  if (!ix) {
    const hear = (recs: MutationRecord[]) => {
      for (const r of recs) {
        if (ix!.all) return
        const t = r.target, el = t.nodeType === 1 ? t as Element : t.parentElement
        // The page's own chrome, when the design is drawn right in it.
        if (ix!.mounts.length && !d.head.contains(t) && ix!.mounts.every(m => m.isConnected && !m.contains(t) && !t.contains(m))) continue
        if (r.type === 'characterData') { if (el?.localName === 'style') ix!.all = true }
        else if (r.type === 'attributes' && r.attributeName === 'style') ix!.some.add(el!)
        else if (r.type !== 'attributes' || !DRAWN.has(r.attributeName!)) ix!.all = true
      }
    }
    const mo = new MutationObserver(recs => {
      if (performance.now() - ix!.used > IDLE_MS) { mo.disconnect(); indexes.delete(d) } else hear(recs)
    })
    mo.observe(d, { childList: true, subtree: true, attributes: true, characterData: true })
    ix = { parts: new Map(), mounts: [], at: 0, used: now, all: true, some: new Set(), hear, mo }
    indexes.set(d, ix)
  }
  ix.hear(ix.mo.takeRecords())
  ix.used = now
  // A style on something around the design (a modal turning the whole page off) is inherited by all of it.
  for (const el of ix.some) if (ix.mounts.some(m => el.contains(m))) ix.all = true
  if (ix.all || now - ix.at > INDEX_MS) {
    ix.parts.clear()
    ix.mounts = [...d.querySelectorAll('[data-mount]')].filter(m => !m.closest('[inert]') && !m.parentElement?.closest('[data-mount]'))
    for (const m of ix.mounts) for (const c of m.children) indexIn(ix, c)
    ix.at = now
  } else for (const el of ix.some) if (ix.mounts.some(m => m.contains(el)) && !el.closest('[inert]')) indexIn(ix, el)
  ix.all = false
  ix.some.clear()
  return ix.parts
}

/** An SVG part stands for the HTML element around it, as everywhere in comments. */
const htmlOf = (el: Element | null) => { while (el && el.namespaceURI !== XHTML) el = el.parentElement; return el }
/** Whether a part may be at a point: never no when it is there. A tilted part is hit a pixel outside
 *  its box, and a stroke is drawn outside an SVG part's. */
const reaches = (el: Element, p: Passed, x: number, y: number) => {
  if (p.loose) return true
  const r = el.getBoundingClientRect(), by = el.namespaceURI === XHTML ? 2 : 8
  return x >= r.left - by && x <= r.right + by && y >= r.top - by && y <= r.bottom + by
}

const seeSheets = new WeakMap<Document, CSSStyleSheet>()
const seeSheet = (d: Document) => {
  let s = seeSheets.get(d)
  if (!s) {
    const el = d.createElement('style')
    el.setAttribute('data-proto-see', '')
    el.textContent = '[data-mount] * { pointer-events: auto !important; }'
    d.head.appendChild(el)
    s = el.sheet!
    s.disabled = true
    seeSheets.set(d, s)
  }
  return s
}
/** What makes one part hit-testable while it is at 0: an animation on no timeline, so it never runs,
 *  kept for the part's next time. The design's elements and their attributes stay as they are, and
 *  nothing is dispatched. */
const lifts = new WeakMap<Element, Animation>()
const liftOf = (el: Element) => {
  let a = lifts.get(el)
  if (!a) {
    const w = el.ownerDocument.defaultView as Window & typeof globalThis
    a = new w.Animation(new w.KeyframeEffect(el, { pointerEvents: ['auto', 'auto'] }, { duration: 1, fill: 'both' }), null)
    lifts.set(el, a)
  }
  return a
}
/** Every element at a point, with `parts` hit-testable too. */
function hitWith(d: Document, parts: Map<Element, Passed>, x: number, y: number): Element[] {
  if (![...parts.values()].some(p => p.firm)) {
    const held = [...parts.keys()].map(liftOf)
    try {
      for (const a of held) a.currentTime = 0
      const all = d.elementsFromPoint(x, y)
      let firm = false
      for (const [el, p] of parts) if (d.defaultView!.getComputedStyle(el).pointerEvents === 'none') firm = p.firm = true
      if (!firm) return all
    } finally { for (const a of held) a.cancel() }
  }
  // Only over a part that is `pointer-events: none !important`: the rule for the whole design.
  const sheet = seeSheet(d)
  sheet.disabled = false
  try { return d.elementsFromPoint(x, y) } finally { sheet.disabled = true }
}

export function seeThrough(d: Document, x: number, y: number, plain: Element | null): Element | null {
  if (!plain) return plain
  const p = plain.getBoundingClientRect()
  const meant = (h: Element | null): h is Element => {
    if (!h || h.contains(plain) || !h.closest('[data-mount]')) return false
    const r = h.getBoundingClientRect()
    return !(r.left <= p.left && r.top <= p.top && r.right >= p.right && r.bottom >= p.bottom)
  }
  const there = new Map<Element, Passed>(), away = new Set<Element>()
  for (const [el, how] of indexOf(d)) {
    const svg = (el as SVGElement).ownerSVGElement, cutOff = !!svg && away.has(svg)
    if (cutOff || !reaches(el, how, x, y)) { if (cutOff || how.clips) away.add(el) }
    else if (meant(htmlOf(el))) there.set(el, how)
  }
  if (!there.size) return plain
  // Everything listed above `plain` is something the pointer passes through.
  for (const el of hitWith(d, there, x, y)) {
    if (el === plain) return plain
    const h = htmlOf(el)
    if (meant(h)) return h
  }
  return plain
}
