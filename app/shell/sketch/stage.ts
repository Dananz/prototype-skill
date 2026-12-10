// Sketch mode on the design itself: hides the elements that were lifted or taken away, and draws
// each moved or copied item as a picture of its element, on a layer inside the variant's mount.
//
// Why pictures, and not the elements themselves moved with CSS: a design clips its panels
// (overflow: hidden) and stacks its parts in contexts of their own, so a knob moved out of its
// panel by `translate` disappears, and one moved over another panel can end up under it. A picture
// on a layer over the whole variant shows wherever it is put. It is a deep copy of the element with
// every node's computed style written inline (so it looks the same outside its own CSS), and a
// canvas's drawing copied over. The original is hidden with `visibility`, so the layout around it
// keeps its place, as in a picture with a part cut out.
//
// The layer and its stylesheet live in the mount, which the shell owns: the design never renders
// over them, and `capture` draws them with the variant. Nothing in the design's own DOM changes
// apart from one attribute on each hidden element.
import { describe, find, zoomOf } from '../comments/dom'
import type { Box, El, Item, Sketch } from './model'

const HIDDEN = 'data-sketch-hidden'
const LAYER = 'data-sketch-layer'
const SHEET = 'data-sketch-sheet'
/** Properties a picture never copies: they would hide it, or place it as the original was placed. */
const SKIP = new Set(['visibility', 'position', 'inset', 'top', 'left', 'right', 'bottom', 'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'margin-block-start', 'margin-block-end', 'margin-inline-start', 'margin-inline-end', 'translate', 'scale', 'rotate', 'transform', 'transform-origin', 'z-index', 'pointer-events', 'transition', 'animation', 'animation-name'])
const COLOR_PROPS = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'fill', 'stroke', 'outline-color'] as const

/** The variant's root: what every box is measured from. */
export const rootOf = (mount: HTMLElement) => (mount.firstElementChild?.hasAttribute(LAYER) ? null : mount.firstElementChild as HTMLElement | null) ?? mount

/** What one CSS px of the variant is in page px, on screen now (a device view's frame and a phone's zoom included). */
export function scaleOf(mount: HTMLElement) {
  const root = rootOf(mount), r = root.getBoundingClientRect()
  const frame = mount.ownerDocument !== document ? mount.ownerDocument.defaultView?.frameElement as HTMLElement | null : null
  const f = frame ? frame.getBoundingClientRect().width / (frame.offsetWidth || 1) : 1
  return { k: f * zoomOf(mount), root: r, frame }
}

/** A box in the variant's px, as a box in page px (for drawing over it). */
export function toPage(mount: HTMLElement, b: Box): Box {
  const { k, root, frame } = scaleOf(mount)
  const o = frame?.getBoundingClientRect(), f = o ? o.width / (frame!.offsetWidth || 1) : 1
  // The root's rect is read in the frame's own px; the frame draws them scaled from its corner.
  const fx = o ? o.left + root.left * f : root.left, fy = o ? o.top + root.top * f : root.top
  return { x: fx + b.x * k, y: fy + b.y * k, w: b.w * k, h: b.h * k }
}

/** An element of the design, as an item's element: what it is and where it is written, and its box. */
export function elOf(mount: HTMLElement, el: HTMLElement): El {
  const t = describe(mount, el)
  return { selector: t.selector, ...(t.src ? { src: t.src } : {}), ...(t.component ? { component: t.component } : {}), tag: t.tag, text: t.text, rect: t.rect, ...(t.shoot ? { shoot: t.shoot } : {}), ...(t.within ? { within: t.within } : {}) }
}
export const findEl = (mount: HTMLElement, el: El) => find(mount, el)

function ensure(mount: HTMLElement) {
  const d = mount.ownerDocument
  let sheet = d.head.querySelector<HTMLStyleElement>(`style[${SHEET}]`)
  if (!sheet) {
    sheet = d.createElement('style')
    sheet.setAttribute(SHEET, '')
    sheet.textContent = `[${HIDDEN}]{visibility:hidden!important}[${LAYER}]{position:absolute;pointer-events:none;overflow:visible;z-index:2147483000}[${LAYER}]>*{position:absolute;margin:0;box-sizing:border-box}`
    d.head.appendChild(sheet)
  }
  let layer = mount.querySelector<HTMLElement>(`:scope > [${LAYER}]`)
  if (!layer) {
    layer = d.createElement('div')
    layer.setAttribute(LAYER, '')
    mount.appendChild(layer)
  }
  // Over the root exactly, in the mount's own px. The mount's own position is put back on clear.
  if (getComputedStyle(mount).position === 'static') { mount.dataset.sketchPosition = mount.style.position; mount.style.position = 'relative' }
  const root = rootOf(mount)
  layer.style.left = `${root.offsetLeft}px`; layer.style.top = `${root.offsetTop}px`
  layer.style.width = `${root.offsetWidth}px`; layer.style.height = `${root.offsetHeight}px`
  return layer
}

const toHex = (v: string): string | null => {
  const m = v.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)$/)
  if (!m) return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null
  return `#${[m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('')}`
}

/** A picture of `el`: a deep copy with every node's computed style inline, and canvases drawn. */
function picture(el: HTMLElement): HTMLElement {
  const win = el.ownerDocument.defaultView!
  const copy = el.cloneNode(true) as HTMLElement
  const walk = (o: Element, c: Element) => {
    const cs = win.getComputedStyle(o)
    let css = ''
    for (let i = 0; i < cs.length; i++) {
      const p = cs[i]
      if (!SKIP.has(p)) css += `${p}:${cs.getPropertyValue(p)};`
    }
    ;(c as HTMLElement).style.cssText = css
    c.removeAttribute('id'); c.removeAttribute(HIDDEN); c.removeAttribute('data-shoot')
    if (o instanceof win.HTMLCanvasElement) {
      const cc = c as HTMLCanvasElement
      cc.width = o.width; cc.height = o.height
      try { cc.getContext('2d')?.drawImage(o, 0, 0) } catch { /* a tainted or WebGL canvas: its box stays */ }
    }
    if (o instanceof win.HTMLInputElement) (c as HTMLInputElement).value = o.value
    for (let i = 0; i < o.children.length; i++) walk(o.children[i], c.children[i])
  }
  walk(el, copy)
  copy.setAttribute('inert', '')
  copy.setAttribute('aria-hidden', 'true')
  return copy
}

/** The colors an element is drawn in, for the color well: each distinct one, most used first. */
export function colorsOf(mount: HTMLElement, el: El): string[] {
  const node = findEl(mount, el)
  if (!node) return []
  const win = node.ownerDocument.defaultView!, count = new Map<string, number>()
  const add = (e: Element) => {
    const cs = win.getComputedStyle(e)
    // Text color counts only where there is text: every element has one, most never show it.
    const text = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())
    for (const p of COLOR_PROPS) {
      if (p === 'color' && !text) continue
      // Fill and stroke draw only SVG shapes: a container's (or a line's fill) is never seen.
      const svg = e.namespaceURI === 'http://www.w3.org/2000/svg', tag = e.tagName.toLowerCase()
      if ((p === 'fill' || p === 'stroke') && (!svg || tag === 'svg' || tag === 'g')) continue
      if (p === 'fill' && (tag === 'line' || tag === 'polyline')) continue
      if (p.startsWith('border') && parseFloat(cs.getPropertyValue(p.replace('color', 'width'))) === 0) continue
      if (p === 'outline-color' && cs.outlineStyle === 'none') continue
      const hex = toHex(cs.getPropertyValue(p).trim())
      if (hex) count.set(hex, (count.get(hex) ?? 0) + 1)
    }
    for (const c of e.children) add(c)
  }
  add(node)
  return [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 8)
}

function paint(pic: HTMLElement, colors: { from: string; to: string }[]) {
  if (!colors.length) return
  const walk = (e: HTMLElement | SVGElement) => {
    for (const p of COLOR_PROPS) {
      const hex = toHex(e.style.getPropertyValue(p).trim())
      const c = hex && colors.find(x => x.from === hex)
      if (c) e.style.setProperty(p, c.to)
    }
    for (const c of e.children) walk(c as HTMLElement)
  }
  walk(pic)
}

/**
 * Shows a sketch on the design: hides what it lifted or took away and draws its pictures. Pictures
 * are made once per item and element and kept while their element stays the same node; only their
 * box, order and colors change as the user edits.
 */
export function createStage() {
  const cache = new Map<string, { node: HTMLElement; pic: HTMLElement; colors: string; kind: Item['kind']; blank: HTMLElement[] }>()
  let hidden = new Set<HTMLElement>()
  // The mount drawn on last: a device view or another state of the variant is another mount.
  let at: HTMLElement | null = null
  const off = (mount: HTMLElement | null) => {
    if (!mount) return
    mount.querySelector(`:scope > [${LAYER}]`)?.remove()
    if (mount.dataset.sketchPosition !== undefined) { mount.style.position = mount.dataset.sketchPosition; delete mount.dataset.sketchPosition }
    mount.ownerDocument.head.querySelector(`style[${SHEET}]`)?.remove()
  }
  return {
    show(mount: HTMLElement, s: Sketch) {
      if (at && at !== mount) off(at)
      at = mount
      const layer = ensure(mount)
      const nowHidden = new Set<HTMLElement>()
      const keep = new Set<string>()
      for (const it of [...s.items].sort((a, b) => a.z - b.z)) {
        const node = findEl(mount, it.el)
        if (!node) continue
        if (it.kind !== 'copy') nowHidden.add(node)
        if (it.kind === 'hide') continue
        keep.add(it.id)
        const colors = JSON.stringify(it.colors ?? [])
        let c = cache.get(it.id)
        if (!c || c.node !== node || c.colors !== colors) {
          // A picture is taken of the element as it shows, not hidden.
          const was = node.hasAttribute(HIDDEN)
          if (was) node.removeAttribute(HIDDEN)
          const pic = picture(node)
          if (was) node.setAttribute(HIDDEN, '')
          paint(pic, it.colors ?? [])
          c?.pic.remove()
          c = { node, pic, colors, kind: it.kind, blank: [] }
          cache.set(it.id, c)
        }
        const b = it.to!, r = it.el.rect
        Object.assign(c.pic.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${r.w}px`, height: `${r.h}px`, boxSizing: 'border-box', transformOrigin: '0 0', transform: `scale(${b.w / r.w}, ${b.h / r.h})` })
        c.pic.dataset.sketchItem = it.id
        layer.appendChild(c.pic)
      }
      for (const [id, c] of cache) if (!keep.has(id)) { c.pic.remove(); cache.delete(id) }
      // A part taken out of a moved group, or hidden in it, leaves its spot in the group's picture
      // empty. A copy is a picture of the element as it was, so it keeps all of its parts.
      for (const c of cache.values()) {
        for (const b of c.blank) b.style.visibility = ''
        c.blank = []
        if (c.kind !== 'move') continue
        for (const n of nowHidden) {
          if (n === c.node || !c.node.contains(n)) continue
          const b = twin(c.node, c.pic, n)
          if (b) { b.style.visibility = 'hidden'; c.blank.push(b) }
        }
      }
      for (const n of hidden) if (!nowHidden.has(n)) n.removeAttribute(HIDDEN)
      for (const n of nowHidden) n.setAttribute(HIDDEN, '')
      hidden = nowHidden
    },
    /** Takes all of it off the design: the variant is as it was. */
    clear(mount: HTMLElement | null) {
      for (const n of hidden) n.removeAttribute(HIDDEN)
      hidden = new Set()
      for (const c of cache.values()) c.pic.remove()
      cache.clear()
      off(mount)
      if (at !== mount) off(at)
      at = null
    },
    /** For a picture of the variant as it was: everything hidden shows again for a moment. */
    pause(on: boolean, mount: HTMLElement) {
      for (const n of hidden) on ? n.removeAttribute(HIDDEN) : n.setAttribute(HIDDEN, '')
      const layer = mount.querySelector<HTMLElement>(`:scope > [${LAYER}]`)
      if (layer) layer.style.display = on ? 'none' : ''
    },
  }
}
export type Stage = ReturnType<typeof createStage>

/** The variant drawn as it shows now (with the sketch on it), at 1x, as a PNG data URL. */
export async function capture(mount: HTMLElement, dark: boolean): Promise<string | null> {
  const root = rootOf(mount), z = zoomOf(mount)
  const r = root.getBoundingClientRect(), w = r.width / z, h = r.height / z
  if (w < 1 || h < 1) return null
  const { domToCanvas } = await import('modern-screenshot')
  // The mount, so the sketch layer is drawn too; sized to the root, from its corner.
  const c = await domToCanvas(mount, { scale: 1, width: w, height: h, backgroundColor: dark ? '#09090b' : '#ffffff', drawImageInterval: 0, features: { restoreScrollPosition: true } })
  return c.toDataURL('image/png')
}

/** The node in a picture that stands for `node` inside the picture's element (a clone has the same tree). */
function twin(from: Element, pic: Element, node: Element): HTMLElement | null {
  const path: number[] = []
  for (let n: Element | null = node; n && n !== from; n = n.parentElement) path.unshift(Array.prototype.indexOf.call(n.parentElement!.children, n))
  let c: Element | undefined = pic
  for (const i of path) c = c?.children[i]
  return (c as HTMLElement | undefined) ?? null
}

/**
 * The part of a moved group under a page point: the smallest element inside the group's element
 * whose box, as the group's picture draws it, holds the point.
 */
export function partAt(mount: HTMLElement, group: Item, x: number, y: number): HTMLElement | null {
  const node = findEl(mount, group.el)
  if (!node || !group.to) return null
  const b = toPage(mount, group.to), r = node.getBoundingClientRect()
  // The point as a point on the group's own element, where it is in the design.
  const px = r.left + (x - b.x) / b.w * r.width, py = r.top + (y - b.y) / b.h * r.height
  let best: HTMLElement | null = null
  for (const e of node.querySelectorAll('*')) {
    const h = designAt(mount, e)
    if (!h || h === node || !node.contains(h)) continue
    const q = h.getBoundingClientRect()
    if (q.width && q.height && px >= q.left && px <= q.right && py >= q.top && py <= q.bottom) best = h
  }
  return best
}

/** The element of the design under a page point (not a picture, not the root), if any. */
export function designAt(mount: HTMLElement, el: Element | null): HTMLElement | null {
  let e = el
  // An SVG part is picked as its whole drawing.
  while (e && e.namespaceURI !== 'http://www.w3.org/1999/xhtml') e = e.parentElement
  const h = e as HTMLElement | null
  if (!h || h === mount || !mount.contains(h) || h.closest(`[${LAYER}]`) || h === rootOf(mount)) return null
  return h
}

export const itemAtPoint = (items: Item[], mount: HTMLElement, x: number, y: number): Item | null => {
  const shown = items.filter(i => i.kind !== 'hide').sort((a, b) => b.z - a.z)
  for (const it of shown) {
    const b = toPage(mount, it.to!)
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return it
  }
  return null
}
