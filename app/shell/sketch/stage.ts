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
import type { Box, El, Item, Recolor, Sketch } from './model'

const HIDDEN = 'data-sketch-hidden'
const LAYER = 'data-sketch-layer'
const SHEET = 'data-sketch-sheet'
/** Properties a picture never copies: they would hide it, or place it as the original was placed. */
// Not copied into a picture: what would hide it or play again in it.
const SKIP = new Set(['visibility', 'pointer-events'])
// Not copied for the pictured element itself: where it sits in the page (the picture places it).
// Its parts keep theirs, or a title's margin is lost and what is under it draws higher.
const PLACE = new Set(['position', 'inset', 'top', 'left', 'right', 'bottom', 'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'margin-block-start', 'margin-block-end', 'margin-inline-start', 'margin-inline-end', 'translate', 'scale', 'rotate', 'transform', 'transform-origin', 'z-index'])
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

type R = { left: number; top: number; right: number; bottom: number; width: number; height: number }
const SVG = 'http://www.w3.org/2000/svg'
/** An element drawn inside an <svg> (a shape, a group, its text), not the <svg> box itself. */
const inSvg = (e: Element) => e.namespaceURI === SVG && e.parentElement?.namespaceURI === SVG
/** The outermost <svg> an element is drawn in: the one that lays out as a box in the page. */
export const outerSvg = (e: Element) => { let s = e; while (s.parentElement?.namespaceURI === SVG) s = s.parentElement; return s }
/**
 * What a double-click picks in a drawing: the outermost thing around `e` inside `within` (its <svg>,
 * or a part picked in it) that is a part of it (a dot, a handle and its label), not a background or
 * curve as big as half of it. Nothing but `within` itself when `e` is only that.
 */
export function svgPart(e: Element, within: Element = outerSvg(e)): HTMLElement {
  // In the <svg>, a part is under half of it (a background or a curve is not); in a part, anything
  // smaller than all of it is one (its own background is not).
  const top = within, r = top.getBoundingClientRect(), whole = r.width * r.height * (top === outerSvg(top) ? 0.5 : 0.9)
  let part: Element = top
  for (let n: Element | null = e; n && n !== top; n = n.parentElement) {
    if (['defs', 'clippath', 'mask', 'pattern', 'marker', 'symbol', 'lineargradient', 'radialgradient', 'filter'].includes(n.tagName.toLowerCase())) return top as HTMLElement
    const q = n.getBoundingClientRect()
    if (q.width >= 1 && q.height >= 1 && q.width * q.height < whole) part = n
  }
  return part as HTMLElement
}
const SHAPES = new Set(['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path'])
/** Whether a shape of a drawing shows nothing (no fill and no stroke): a hit area, not a part. */
export function unseenShape(e: Element): boolean {
  if (e.namespaceURI !== SVG || !SHAPES.has(e.tagName.toLowerCase())) return false
  const cs = e.ownerDocument.defaultView!.getComputedStyle(e), zero = (v: string) => parseFloat(v) === 0
  const fill = seen(cs.fill) && cs.fill !== 'none' && !zero(cs.fillOpacity)
  const stroke = seen(cs.stroke) && cs.stroke !== 'none' && !zero(cs.strokeOpacity) && !zero(cs.strokeWidth)
  return zero(cs.opacity) || (!fill && !stroke)
}
const REPLACED = new Set(['img', 'svg', 'canvas', 'video', 'input', 'textarea', 'select', 'button', 'iframe', 'hr', 'picture', 'object', 'embed'])
// A color that shows: not transparent, and not fully see-through (rgba(…, 0) or color(… / 0)).
const seen = (c: string) => !!c && c !== 'transparent' && !/,\s*0\)$/.test(c) && !/\/\s*0\)$/.test(c)
/** Whether an element paints its own box: a fill, border, shadow or outline, or it is a control or an image. */
export function drawsBox(e: Element): boolean {
  if (REPLACED.has(e.tagName.toLowerCase())) return true
  const cs = e.ownerDocument.defaultView!.getComputedStyle(e)
  if (seen(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none') return true
  if (['Top', 'Right', 'Bottom', 'Left'].some(s => parseFloat(cs[`border${s}Width` as 'borderTopWidth']) > 0 && seen(cs[`border${s}Color` as 'borderTopColor']))) return true
  return parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== 'none' && seen(cs.outlineColor)
}
const union = (a: R | null, b: R | null): R | null => !a ? b : !b ? a : (() => {
  const left = Math.min(a.left, b.left), top = Math.min(a.top, b.top), right = Math.max(a.right, b.right), bottom = Math.max(a.bottom, b.bottom)
  return { left, top, right, bottom, width: right - left, height: bottom - top }
})()
/**
 * The box of what an element visibly draws, in its document's px: its own box when it paints one,
 * else the union of what its children and its text draw. A row that only lays out two panels is as
 * wide as the two panels, not as the page.
 */
export function inkRect(e: Element, shown = false): R | null {
  const own = e.getBoundingClientRect()
  if (!own.width && !own.height) return null
  // A part of a drawing draws its whole box (a line, a curve, a dot).
  if (inSvg(e)) return own
  if (drawsBox(e)) return own
  let ink: R | null = null
  for (const n of e.childNodes) {
    if (n.nodeType === 3 && n.textContent!.trim()) {
      const range = e.ownerDocument.createRange(); range.selectNodeContents(n)
      const r = range.getBoundingClientRect()
      if (r.width && r.height) ink = union(ink, r)
    // `shown`: what the sketch hides or lifted draws nothing here.
    } else if (n.nodeType === 1 && !(shown && (n as Element).hasAttribute(HIDDEN))) ink = union(ink, inkRect(n as Element, shown))
  }
  // Clipped contents show only inside the box.
  if (ink && e.ownerDocument.defaultView!.getComputedStyle(e).overflow !== 'visible') {
    const left = Math.max(ink.left, own.left), top = Math.max(ink.top, own.top), right = Math.min(ink.right, own.right), bottom = Math.min(ink.bottom, own.bottom)
    ink = right > left && bottom > top ? { left, top, right, bottom, width: right - left, height: bottom - top } : null
  }
  return ink
}

/** An element of the design, as an item's element: what it is and where it is written, and the box of what it draws. */
export function elOf(mount: HTMLElement, el: HTMLElement): El | null {
  const b = el.getBoundingClientRect()
  if (!b.width || !b.height) return null
  const t = describe(mount, el)
  // Its text as the design shows it: what the sketch hides (a lifted part, all of a moved group) has
  // no innerText, and a draft restored with nothing hidden would no longer match it.
  if (el.closest(`[${HIDDEN}]`) || el.querySelector(`[${HIDDEN}]`)) {
    const off = [...mount.querySelectorAll<HTMLElement>(`[${HIDDEN}]`)]
    for (const n of off) n.removeAttribute(HIDDEN)
    try { t.text = describe(mount, el).text } finally { for (const n of off) n.setAttribute(HIDDEN, '') }
  }
  // The described box is the element's own; the item's box is what it draws, in the same px.
  const ink = inkRect(el), k = 1 / zoomOf(mount)
  const rect = ink ? { x: Math.round(t.rect.x + (ink.left - b.left) * k), y: Math.round(t.rect.y + (ink.top - b.top) * k), w: Math.max(1, Math.round(ink.width * k)), h: Math.max(1, Math.round(ink.height * k)) } : t.rect
  if (rect.w < 1 || rect.h < 1 || rect.w > 20000 || rect.h > 20000 || Math.abs(rect.x) > 20000 || Math.abs(rect.y) > 20000) return null
  return { selector: t.selector, ...(t.src ? { src: t.src } : {}), ...(t.component ? { component: t.component } : {}), tag: t.tag, text: t.text, rect, ...(t.shoot ? { shoot: t.shoot } : {}), ...(t.within ? { within: t.within } : {}) }
}
export const findEl = (mount: HTMLElement, el: El) => find(mount, el)

function ensure(mount: HTMLElement) {
  const d = mount.ownerDocument
  let sheet = d.head.querySelector<HTMLStyleElement>(`style[${SHEET}]`)
  if (!sheet) {
    sheet = d.createElement('style')
    sheet.setAttribute(SHEET, '')
    sheet.textContent = `[${HIDDEN}]{visibility:hidden!important}[${LAYER}]{position:absolute;pointer-events:none;overflow:visible;z-index:2147483000}[${LAYER}]>*{position:absolute;margin:0;box-sizing:border-box}[${LAYER}][data-sketch-still] *{animation-play-state:paused!important}`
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

// Any other color a computed style can hold (Tailwind 4's palette is oklch): drawn on one pixel and
// read back as sRGB. Remembered, since the same few colors come up again and again.
let probe: CanvasRenderingContext2D | null | undefined
const drawn = new Map<string, string | null>()
const viaPixel = (v: string): string | null => {
  if (drawn.has(v)) return drawn.get(v)!
  let hex: string | null = null
  if (typeof CSS !== 'undefined' && CSS.supports('color', v)) {
    probe ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    if (probe) {
      probe.clearRect(0, 0, 1, 1)
      probe.fillStyle = v
      probe.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
      hex = a ? `#${[r, g, b].map(n => n.toString(16).padStart(2, '0')).join('')}` : null
    }
  }
  drawn.set(v, hex)
  return hex
}
const toHex = (v: string): string | null => {
  const m = v.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)$/)
  if (!m) return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : /^[a-z-]+\(/.test(v) ? viaPixel(v) : null
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null
  return `#${[m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('')}`
}

/**
 * An element's computed style, inline. Where the element itself is placed is the picture's to say
 * (`root`), transitions would lag behind it as it follows the design, and an animation plays only
 * when it loops (a spinner, a pulse): one that plays once has played out.
 */
function styleOf(o: Element, root: boolean): string {
  const cs = o.ownerDocument.defaultView!.getComputedStyle(o)
  const loops = cs.animationName !== 'none' && cs.animationIterationCount.includes('infinite')
  let css = ''
  for (let i = 0; i < cs.length; i++) {
    const p = cs[i]
    if (SKIP.has(p) || (root && PLACE.has(p)) || p.startsWith('transition') || (!loops && p.startsWith('animation'))) continue
    css += `${p}:${cs.getPropertyValue(p)};`
  }
  return css
}

/** A picture of `el`: a deep copy with every node's computed style inline, and canvases drawn. */
function picture(el: HTMLElement): HTMLElement {
  const win = el.ownerDocument.defaultView!
  const copy = el.cloneNode(true) as HTMLElement
  // A part of a drawing is placed by the drawing (its transform is where it is in it).
  const own = !inSvg(el)
  const walk = (o: Element, c: Element) => {
    ;(c as HTMLElement).style.cssText = styleOf(o, own && o === el)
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

// A color in a computed value: rgb() mostly, the newer spaces as Chrome keeps them.
const RGB = /(?:rgba?|oklch|oklab|lab|lch|hwb|color)\([^)]*\)/g
/** Every color written in a computed value (a gradient or a shadow can hold several), as hex. */
const hexesIn = (v: string) => (v.match(RGB) ?? []).map(toHex).filter(Boolean) as string[]
const rgbOf = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const hexOf = (c: number[]) => `#${c.map(n => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')).join('')}`

/**
 * A native control's own color (a slider, checkbox, radio, progress or meter): its accent color.
 * 'auto' is the browser's own, which the page cannot read; Chrome's is about #0075ff, and #99c8ff
 * in a dark color scheme. The swatch only has to stand for it: recoloring sets accent-color.
 */
function accentOf(e: Element, cs: CSSStyleDeclaration): string | null {
  const tag = e.tagName.toLowerCase(), type = tag === 'input' ? (e as HTMLInputElement).type : ''
  if (!['range', 'checkbox', 'radio'].includes(type) && tag !== 'progress' && tag !== 'meter') return null
  return toHex(cs.accentColor) ?? (cs.colorScheme.includes('dark') ? '#99c8ff' : '#0075ff')
}

// Parts an element draws outside its own box model: ::before and ::after, and the parts of a
// slider or a progress bar that a stylesheet styles (its thumb and track).
const PART = /::(-webkit-slider-thumb|-webkit-slider-runnable-track|-moz-range-thumb|-moz-range-track|-moz-range-progress|-webkit-progress-bar|-webkit-progress-value|-moz-progress-bar|-webkit-meter-optimum-value|-webkit-meter-bar)$/
const PART_PROPS = ['background-color', 'background-image', 'color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'box-shadow', 'outline-color', 'fill', 'stroke']
/** The colored declarations of an element's parts: [pseudo-element, [property, value][]]. */
function partsOf(e: Element): [string, [string, string][]][] {
  const out: [string, [string, string][]][] = []
  const win = e.ownerDocument.defaultView!
  for (const ps of ['::before', '::after']) {
    const cs = win.getComputedStyle(e, ps)
    if (cs.content === 'none' || cs.content === 'normal') continue
    // Only what it shows: its text color only with text, borders with a width, an outline that is
    // drawn; never fill or stroke (it is not an SVG shape).
    const text = /^["'].+["']$/.test(cs.content)
    const shows = (p: string) => p === 'fill' || p === 'stroke' ? false
      : p === 'color' ? text
      : p.startsWith('border') ? parseFloat(cs.getPropertyValue(p.replace('color', 'width'))) > 0
      : p === 'outline-color' ? cs.outlineStyle !== 'none' : true
    const props = PART_PROPS.filter(shows).map(p => [p, cs.getPropertyValue(p)] as [string, string]).filter(([, v]) => hexesIn(v).length)
    if (props.length) out.push([ps, props])
  }
  for (const [ps, , r] of matchingParts(e)) {
    const props = PART_PROPS.map(p => [p, r.style.getPropertyValue(p)] as [string, string]).filter(([, v]) => hexesIn(v).length)
    if (props.length) out.push([ps, props])
  }
  return out
}

/** The stylesheet rules that draw a slider's or progress bar's parts on \`e\`: [part, rule, CSSStyleRule]. */
function matchingParts(e: Element): [string, string, CSSStyleRule][] {
  if (!['input', 'progress', 'meter'].includes(e.tagName.toLowerCase())) return []
  const rules: CSSStyleRule[] = [], out: [string, string, CSSStyleRule][] = []
  const collect = (list: CSSRuleList) => { for (const r of list) { if ('selectorText' in r) rules.push(r as CSSStyleRule); else if ('cssRules' in r) collect((r as CSSGroupingRule).cssRules) } }
  for (const sheet of e.ownerDocument.styleSheets) { try { collect(sheet.cssRules) } catch { /* another origin's sheet */ } }
  for (const r of rules) for (const sel of r.selectorText.split(',')) {
    const m = sel.trim().match(PART)
    if (!m) continue
    const base = sel.trim().slice(0, -m[0].length)
    try { if (base && !e.matches(base)) continue } catch { continue }
    out.push([m[0], r.style.cssText, r])
  }
  return out
}
/** Those rules as [part, declarations], in stylesheet order (a picture's recolor comes last). */
const partRules = (e: Element): [string, string][] => matchingParts(e).map(([ps, text]) => [ps, text])

/** A canvas's main colors (what it draws, in a few buckets), for recoloring by tint. */
function canvasColors(c: HTMLCanvasElement): string[] {
  try {
    const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data
    if (!d) return []
    const buckets = new Map<number, number[]>(), step = Math.max(4, Math.floor(d.length / 4 / 4000)) * 4
    let n = 0
    for (let i = 0; i < d.length; i += step) {
      if (d[i + 3] < 128) continue
      n++
      const k = (d[i] >> 5) << 6 | (d[i + 1] >> 5) << 3 | d[i + 2] >> 5, b = buckets.get(k) ?? [0, 0, 0, 0]
      b[0] += d[i]; b[1] += d[i + 1]; b[2] += d[i + 2]; b[3]++
      buckets.set(k, b)
    }
    return [...buckets.values()].filter(b => b[3] >= n * 0.03).sort((a, b) => b[3] - a[3]).slice(0, 6).map(b => hexOf([b[0] / b[3], b[1] / b[3], b[2] / b[3]]))
  } catch { return [] } // a tainted or WebGL canvas
}

/**
 * Moves a canvas's pixels near each \`from\` color toward its \`to\`, more the nearer they are, so a
 * gradient drawn in it changes as a whole.
 */
function tint(cv: HTMLCanvasElement, colors: Recolor[]) {
  try {
    const ctx = cv.getContext('2d')
    if (!ctx || !cv.width || !cv.height) return
    const img = ctx.getImageData(0, 0, cv.width, cv.height), d = img.data
    const pairs = colors.map(c => [rgbOf(c.from), rgbOf(c.to)])
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue
      const o = [d[i], d[i + 1], d[i + 2]], n = [...o]
      for (const [f, t] of pairs) {
        const w = Math.max(0, 1 - Math.hypot(o[0] - f[0], o[1] - f[1], o[2] - f[2]) / 110)
        if (w) for (let j = 0; j < 3; j++) n[j] += w * (t[j] - f[j])
      }
      for (let j = 0; j < 3; j++) d[i + j] = Math.max(0, Math.min(255, n[j]))
    }
    ctx.putImageData(img, 0, 0)
  } catch { /* a tainted canvas keeps its pixels */ }
}

/**
 * The colors an element is drawn in, for the color well: each distinct one it shows, most used
 * first. Gradients, shadows, ::before/::after, a slider's or checkbox's own color and what a canvas
 * draws all count; a color an element has but never shows (the text color of a box with no text,
 * the border color of a border with no width) does not.
 */
export function colorsOf(mount: HTMLElement, el: El): string[] {
  const node = findEl(mount, el)
  if (!node) return []
  const win = node.ownerDocument.defaultView!, count = new Map<string, number>()
  const put = (hex: string | null, n = 1) => { if (hex) count.set(hex, (count.get(hex) ?? 0) + n) }
  const add = (e: Element) => {
    const cs = win.getComputedStyle(e)
    // Text color counts only where there is text: every element has one, most never show it.
    const text = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())
    const svg = e.namespaceURI === 'http://www.w3.org/2000/svg', tag = e.tagName.toLowerCase()
    for (const p of COLOR_PROPS) {
      if (p === 'color' && !text) continue
      // Fill and stroke draw only SVG shapes: a container's (or a line's fill) is never seen.
      if ((p === 'fill' || p === 'stroke') && (!svg || tag === 'svg' || tag === 'g')) continue
      if (p === 'fill' && (tag === 'line' || tag === 'polyline')) continue
      if (p.startsWith('border') && parseFloat(cs.getPropertyValue(p.replace('color', 'width'))) === 0) continue
      if (p === 'outline-color' && cs.outlineStyle === 'none') continue
      put(toHex(cs.getPropertyValue(p).trim()))
    }
    for (const p of ['background-image', 'box-shadow', ...(text ? ['text-shadow'] : [])]) for (const h of hexesIn(cs.getPropertyValue(p))) put(h)
    if (text && cs.textDecorationLine !== 'none') put(toHex(cs.textDecorationColor))
    put(accentOf(e, cs), 2)
    for (const [, props] of partsOf(e)) for (const [, v] of props) for (const h of hexesIn(v)) put(h)
    if (tag === 'canvas') for (const h of canvasColors(e as HTMLCanvasElement)) put(h)
    for (const c of e.children) add(c)
  }
  add(node)
  return [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 24)
}

type Memo = Map<Element, { acc: string | null; accent: string; parts: ReturnType<typeof partsOf>; colored: [string, string][] }>

/**
 * Recolors a picture in place: every color in every inline (computed) style, gradients and shadows
 * included; the accent of native controls; ::before/::after and slider parts, by a rule scoped to
 * the picture; and canvases, by tint. `orig` is the element the picture was made from, `pristine`
 * the picture as it was made. Each color is set from the value the picture was made with, so a new
 * palette replaces the last one without copying the picture again (a big one costs a frame).
 */
function paint(clone: HTMLElement, orig: Element, pristine: HTMLElement, colors: Recolor[], scope: string, memo: Memo) {
  if (!colors.length && !memo.size) return
  const map = new Map(colors.map(c => [c.from, c.to]))
  const swap = (v: string) => map.size ? v.replace(RGB, m => { const h = toHex(m); return h && map.has(h) ? map.get(h)! : m }) : v
  const win = orig.ownerDocument.defaultView!
  let n = 0, css = ''
  clone.querySelector(':scope > style[data-sketch-parts]')?.remove()
  const walk = (o: Element, c: Element, p: Element) => {
    const st = (c as HTMLElement).style
    // What the design element has does not change while it is recolored: read once per picture,
    // with the few of its copied styles that hold a color (a picture copies hundreds per element).
    let got = memo.get(o)
    if (!got) {
      const colored: [string, string][] = []
      for (let i = 0; i < st.length; i++) { const q = st[i], v = st.getPropertyValue(q); RGB.lastIndex = 0; if (RGB.test(v)) colored.push([q, v]) }
      memo.set(o, got = { acc: accentOf(o, win.getComputedStyle(o)), accent: st.getPropertyValue('accent-color'), parts: partsOf(o), colored })
    }
    for (const [q, v] of got.colored) { const next = swap(v); if (st.getPropertyValue(q) !== next) st.setProperty(q, next) }
    const acc = got.acc
    if (acc && map.has(acc)) st.setProperty('accent-color', map.get(acc)!)
    else if (acc && st.getPropertyValue('accent-color') !== got.accent) st.setProperty('accent-color', got.accent)
    c.removeAttribute('data-sketch-part')
    const parts = got.parts.map(([ps, props]) => [ps, props.map(([q, v]) => [q, swap(v)]).filter(([, v], i) => v !== props[i][1])] as const).filter(([, props]) => props.length)
    if (parts.length) {
      const id = `${scope}-${n++}`
      c.setAttribute('data-sketch-part', id)
      for (const [ps, props] of parts) css += `[data-sketch-part="${id}"]${ps}{${props.map(([q, v]) => `${q}:${v} !important`).join(';')}}`
    }
    if (o.tagName.toLowerCase() === 'canvas') {
      // A canvas is tinted from the pixels the picture was made with.
      const cc = c as HTMLCanvasElement, ctx = cc.getContext('2d')
      try { if (ctx) { ctx.clearRect(0, 0, cc.width, cc.height); ctx.drawImage(p as HTMLCanvasElement, 0, 0) } } catch { /* no drawable pixels */ }
      if (colors.length) tint(cc, colors)
    }
    for (let i = 0; i < o.children.length; i++) if (c.children[i] && p.children[i]) walk(o.children[i], c.children[i], p.children[i])
  }
  walk(orig, clone, pristine)
  // After the copy's own children, so the paths into it (twin) stay as they are.
  if (css) { const el = clone.ownerDocument.createElement('style'); el.setAttribute('data-sketch-parts', ''); el.textContent = css; clone.appendChild(el) }
}

/** Clone the cached styles and canvas pixels before applying a different palette. */
function copyPicture(source: HTMLElement): HTMLElement {
  const copy = source.cloneNode(true) as HTMLElement
  const canvases = (root: HTMLElement) => root.tagName === 'CANVAS' ? [root as HTMLCanvasElement] : [...root.querySelectorAll('canvas')]
  const originals = canvases(source)
  canvases(copy).forEach((canvas, i) => {
    try { canvas.getContext('2d')?.drawImage(originals[i], 0, 0) } catch { /* a canvas with no drawable pixels */ }
  })
  return copy
}

type Entry = {
  id: string; node: HTMLElement; pic: HTMLElement; pristine: HTMLElement; memo: Memo; clone: HTMLElement; colors: string; recolor: Recolor[]; kind: Item['kind']
  // A part of a drawing is drawn in an <svg> like its own (`wrap`); the picture goes in `holder`.
  wrap: HTMLElement | null; holder: Element
  // What it leaves empty (`holes`), and the nodes of the picture left empty for them.
  holes: Element[]; blank: HTMLElement[]
  at: { dx: number; dy: number; fw: number; fh: number; iw: number }
  // The element as it changes: what changed since the last frame, or that it changed shape (`stale`).
  watch: MutationObserver; changed: Map<Element, Set<string>>; stale: boolean
}
const KEEP_OUT = new Set(['style', 'id', 'inert', 'aria-hidden', 'data-shoot', HIDDEN, 'data-sketch-shot'])
const strip = (e: Element) => { e.removeAttribute('id'); e.removeAttribute(HIDDEN); e.removeAttribute('data-shoot') }
const canvasesIn = (e: Element) => e.tagName.toLowerCase() === 'canvas' ? [e as HTMLCanvasElement] : [...e.querySelectorAll('canvas')]

/**
 * Shows a sketch on the design: hides what it lifted or took away and draws its pictures. Pictures
 * are made once per item and element and kept while their element stays the same node; only their
 * box, order and colors change as the user edits. Once the sketch is done (`live`), a picture
 * follows its element as the design runs (a meter, a curve, a readout): what changes in the element
 * changes in the picture the next frame, and its canvases are drawn again every frame. While it is
 * edited, pictures stand still, their animations paused, so dragging stays smooth.
 */
export function createStage() {
  const cache = new Map<string, Entry>()
  let hidden = new Set<HTMLElement>()
  // The mount drawn on last: a device view or another state of the variant is another mount.
  let at: HTMLElement | null = null
  let last: Sketch | null = null, raf = 0, live = false
  const off = (mount: HTMLElement | null) => {
    if (!mount) return
    mount.querySelector(`:scope > [${LAYER}]`)?.remove()
    if (mount.dataset.sketchPosition !== undefined) { mount.style.position = mount.dataset.sketchPosition; delete mount.dataset.sketchPosition }
    mount.ownerDocument.head.querySelector(`style[${SHEET}]`)?.remove()
  }
  const drop = (c: Entry) => { c.watch.disconnect(); c.pic.remove() }
  const blankOut = (c: Entry) => {
    for (const b of c.blank) b.style.visibility = ''
    c.blank = []
    for (const n of c.holes) {
      const b = twin(c.node, c.clone, n)
      if (b) { b.style.visibility = 'hidden'; c.blank.push(b) }
    }
  }
  const schedule = () => { if (live && !raf && at && cache.size) raf = at.ownerDocument.defaultView!.requestAnimationFrame(tick) }
  // What changed in an element, in its picture: attributes and text copied, its style read again.
  const patch = (c: Entry, o: Element, what: Set<string>, restyled: Element[]) => {
    const root = o === c.node && !inSvg(c.node)
    for (const pic of c.clone === c.pristine ? [c.pristine] : [c.pristine, c.clone]) {
      const t = o === c.node ? pic : twin(c.node, pic, o)
      if (!t || t.tagName !== o.tagName) throw new Error('changed shape')
      let attrs = false
      for (const name of what) {
        if (name === '#all-text') {
          // Its text set whole (textContent): an element with nothing but text.
          if (o.childElementCount || t.childElementCount) throw new Error('changed shape')
          if (t.textContent !== o.textContent) t.textContent = o.textContent
          continue
        }
        if (name === '#text') {
          const on = o.childNodes, tn = t.childNodes
          for (let i = 0; i < on.length; i++) if (on[i].nodeType === 3) {
            if (tn[i]?.nodeType !== 3) throw new Error('changed shape')
            if (tn[i].nodeValue !== on[i].nodeValue) tn[i].nodeValue = on[i].nodeValue
          }
          continue
        }
        attrs = true
        if (KEEP_OUT.has(name)) continue
        const v = o.getAttribute(name)
        if (v === null) t.removeAttribute(name); else t.setAttribute(name, v)
      }
      if (!attrs) continue
      // A drawing's attribute (a curve's d, a dot's cx, a fill) is a style of the same name: only
      // that one is read again (a frame of a moving curve; all of them cost over ten times more).
      // (Not on a group: what is in it inherits the attribute, a fill or a font size.)
      const cs = o.namespaceURI === SVG && !o.childElementCount && !what.has('class') && !what.has('style') ? o.ownerDocument.defaultView!.getComputedStyle(o) : null
      if (cs && [...what].every(n => n[0] === '#' || KEEP_OUT.has(n) || cs.getPropertyValue(n) !== '')) {
        for (const n of what) if (n[0] !== '#' && !KEEP_OUT.has(n)) (t as HTMLElement).style.setProperty(n, cs.getPropertyValue(n))
        if (pic === c.pristine) restyled.push(o)
        continue
      }
      // A class or style can change how what is in it looks too.
      const deep = true
      const restyle = (a: Element, b: Element, top: boolean) => {
        ;(b as HTMLElement).style.cssText = styleOf(a, top)
        if (pic === c.pristine) restyled.push(a)
        if (deep) for (let i = 0; i < a.children.length; i++) if (b.children[i]) restyle(a.children[i], b.children[i], false)
      }
      restyle(o, t, root)
      if (o.tagName.toLowerCase() === 'input') (t as HTMLInputElement).value = (o as HTMLInputElement).value
    }
  }
  const tick = () => {
    raf = 0
    if (!live) return
    let again = false, rebuild = false
    for (const c of cache.values()) {
      if (c.stale) { rebuild = true; continue }
      if (c.changed.size) {
        const restyled: Element[] = []
        try { for (const [o, what] of c.changed) if (c.node.contains(o)) patch(c, o, what, restyled) } catch { c.stale = true; rebuild = true }
        c.changed.clear()
        if (c.stale) continue
        // Recolored again where its style was read again; then what it leaves empty, again.
        if (c.recolor.length && restyled.length) { for (const o of restyled) c.memo.delete(o); paint(c.clone, c.node, c.pristine, c.recolor, c.id, c.memo) }
        blankOut(c)
      }
      const live = canvasesIn(c.node)
      if (!live.length) continue
      again = true
      const made = canvasesIn(c.pristine), shown = c.clone === c.pristine ? [] : canvasesIn(c.clone)
      live.forEach((o, i) => {
        for (const cv of [made[i], shown[i]]) {
          if (!cv) continue
          if (cv.width !== o.width || cv.height !== o.height) { cv.width = o.width; cv.height = o.height }
          const ctx = cv.getContext('2d')
          try { if (ctx) { ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(o, 0, 0) } } catch { /* no drawable pixels */ }
          if (cv === shown[i] && c.recolor.length) tint(cv, c.recolor)
        }
      })
    }
    if (rebuild && at && last) stage.show(at, last, live)
    if (again) schedule()
  }
  const stage = {
    show(mount: HTMLElement, s: Sketch, running = false) {
      if (at && at !== mount) off(at)
      at = mount
      last = s
      const layer = ensure(mount)
      // Running again (done): each picture is taken again as its element is now, then followed.
      if (running !== live) {
        live = running
        for (const c of cache.values()) if (live) c.stale = true; else { c.watch.disconnect(); c.changed.clear() }
      }
      layer.toggleAttribute('data-sketch-still', !live)
      const nowHidden = new Set<HTMLElement>()
      const keep = new Set<string>()
      // The nodes of the parts put back in each group: the group's copies draw them apart, too.
      const partsIn = new Map<string, HTMLElement[]>()
      for (const it of s.items) { const n = it.in && it.kind !== 'hide' ? findEl(mount, it.el) : null; if (n) partsIn.set(it.in!, [...partsIn.get(it.in!) ?? [], n]) }
      // A copy's parts taken out of it stay empty in it, wherever they went.
      for (const it of s.items) if (it.kind === 'copy') for (const h of it.holes ?? []) { const n = findEl(mount, h); if (n) partsIn.set(it.id, [...partsIn.get(it.id) ?? [], n]) }
      for (const it of [...s.items].sort((a, b) => a.z - b.z)) {
        const node = findEl(mount, it.el)
        if (!node) continue
        if (it.kind !== 'copy') nowHidden.add(node)
        if (it.kind === 'hide') continue
        keep.add(it.id)
        const colors = JSON.stringify(it.colors ?? [])
        let c = cache.get(it.id)
        if (!c || c.node !== node || c.stale) {
          // A picture is taken of the element as it shows, not hidden.
          const was = node.hasAttribute(HIDDEN)
          if (was) node.removeAttribute(HIDDEN)
          const pristine = picture(node)
          if (was) node.setAttribute(HIDDEN, '')
          // The picture is the box of what the element draws; the element sits in it at its offset.
          const pic = mount.ownerDocument.createElement('div')
          if (c) drop(c)
          // Where the element sits in the box of what it draws: measured once, with the picture. A
          // part of a drawing sits in a copy of its <svg> (and of the groups it is in), as it does
          // in the drawing.
          const ink = inkRect(node) ?? node.getBoundingClientRect()
          let full = node.getBoundingClientRect(), wrap: HTMLElement | null = null, holder: Element = pic
          if (inSvg(node)) {
            const top = outerSvg(node), win = mount.ownerDocument.defaultView!
            full = top.getBoundingClientRect()
            wrap = top.cloneNode(false) as HTMLElement
            strip(wrap)
            wrap.style.cssText = 'display:block;overflow:visible'
            pic.appendChild(wrap)
            holder = wrap
            const around: Element[] = []
            for (let n = node.parentElement; n && n !== top; n = n.parentElement) around.unshift(n)
            for (const n of around) {
              const g = n.cloneNode(false) as HTMLElement, cs = win.getComputedStyle(n)
              strip(g)
              g.style.cssText = ['transform', 'transform-origin', 'transform-box', 'opacity', 'filter', 'clip-path', 'mask'].map(p => `${p}:${cs.getPropertyValue(p)}`).join(';')
              holder.appendChild(g)
              holder = g
            }
          }
          const id = it.id
          const fresh: Entry = {
            id, node, pic, pristine, memo: new Map(), clone: pristine, colors: '', recolor: [], kind: it.kind, wrap, holder, holes: [], blank: [],
            at: { dx: full.left - ink.left, dy: full.top - ink.top, fw: full.width, fh: full.height, iw: ink.width },
            changed: new Map(), stale: false,
            watch: new (mount.ownerDocument.defaultView as typeof window).MutationObserver(recs => {
              for (const r of recs) {
                // Text set whole is text changed; anything else added or taken away changes its shape.
                if (r.type === 'childList') {
                  const text = (n: Node) => n.nodeType === 3
                  if (![...r.addedNodes].every(text) || ![...r.removedNodes].every(text)) { fresh.stale = true; break }
                  const el = r.target as Element
                  fresh.changed.set(el, (fresh.changed.get(el) ?? new Set()).add('#all-text'))
                  continue
                }
                const [el, what] = r.type === 'attributes' ? [r.target as Element, r.attributeName!] : [r.target.parentElement, '#text']
                if (!el || what === HIDDEN || what === 'data-sketch-shot') continue
                fresh.changed.set(el, (fresh.changed.get(el) ?? new Set()).add(what))
              }
              if (fresh.stale || fresh.changed.size) schedule()
            }),
          }
          if (live) fresh.watch.observe(node, { subtree: true, attributes: true, characterData: true, childList: true })
          c = fresh
          cache.set(id, c)
        }
        if (c.colors !== colors) {
          // Copied once from the picture as it was made; recolored in place after that.
          if (c.clone === c.pristine) { c.clone = copyPicture(c.pristine); c.holder.replaceChildren(c.clone); c.blank = [] }
          c.recolor = it.colors ?? []
          paint(c.clone, node, c.pristine, c.recolor, it.id, c.memo)
          c.colors = colors
        }
        const b = it.to!, r = it.el.rect
        const a = c.at, k = a.iw ? r.w / a.iw : 1
        Object.assign((c.wrap ?? c.clone).style, { position: 'absolute', margin: '0', left: `${a.dx * k}px`, top: `${a.dy * k}px`, width: `${a.fw * k}px`, height: `${a.fh * k}px`, boxSizing: 'border-box' })
        Object.assign(c.pic.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${r.w}px`, height: `${r.h}px`, boxSizing: 'border-box', transformOrigin: '0 0', transform: `scale(${b.w / r.w}, ${b.h / r.h})` })
        c.pic.dataset.sketchItem = it.id
        layer.appendChild(c.pic)
      }
      for (const [id, c] of cache) if (!keep.has(id)) { drop(c); cache.delete(id) }
      // A part taken out of a moved group, or hidden in it, leaves its spot in the group's picture
      // empty. A copy is a picture of the element as it was, so it keeps its parts, except those put
      // back in it: they are drawn apart, where the copy carries them.
      for (const [id, c] of cache) {
        c.holes = [...c.kind === 'move' ? nowHidden : partsIn.get(id) ?? []].filter(n => n !== c.node && c.node.contains(n))
        blankOut(c)
      }
      for (const n of hidden) if (!nowHidden.has(n)) n.removeAttribute(HIDDEN)
      for (const n of nowHidden) n.setAttribute(HIDDEN, '')
      hidden = nowHidden
      schedule()
    },
    /** Takes all of it off the design: the variant is as it was. */
    clear(mount: HTMLElement | null) {
      for (const n of hidden) n.removeAttribute(HIDDEN)
      hidden = new Set()
      for (const c of cache.values()) drop(c)
      cache.clear()
      if (raf && at) at.ownerDocument.defaultView!.cancelAnimationFrame(raf)
      raf = 0
      live = false
      last = null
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
  return stage
}
export type Stage = ReturnType<typeof createStage>

/** The variant drawn as it shows now (with the sketch on it), at 1x, as a PNG data URL. */
export async function capture(mount: HTMLElement, dark: boolean): Promise<string | null> {
  const root = rootOf(mount), z = zoomOf(mount)
  const r = root.getBoundingClientRect(), w = r.width / z, h = r.height / z
  if (w < 1 || h < 1) return null
  const { domToCanvas } = await import('modern-screenshot')
  // The screenshot inlines computed styles, and a slider's thumb or a progress bar's value has none
  // to read: its stylesheet rules (the design's, and a picture's recolor) go in with the copy, on
  // the elements they match, marked for the time of the shot.
  let css = '', n = 0
  const marked: Element[] = []
  for (const e of mount.querySelectorAll('input, progress, meter')) {
    const rules = partRules(e)
    if (!rules.length) continue
    const id = String(n++)
    e.setAttribute('data-sketch-shot', id)
    marked.push(e)
    for (const [ps, text] of rules) css += `[data-sketch-shot="${id}"]${ps}{${text}}`
  }
  try {
    // The mount, so the sketch layer is drawn too; sized to the root, from its corner.
    const c = await domToCanvas(mount, {
      scale: 1, width: w, height: h, backgroundColor: dark ? '#09090b' : '#ffffff', drawImageInterval: 0, features: { restoreScrollPosition: true },
      onCloneNode: css ? root => { const s = mount.ownerDocument.createElement('style'); s.textContent = css; (root as Element).appendChild(s) } : null,
    })
    return c.toDataURL('image/png')
  } finally {
    for (const e of marked) e.removeAttribute('data-sketch-shot')
  }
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
 * whose box, as the group's picture draws it, holds the point. A drawing (an <svg>) and its parts
 * are gone into one at a time, from `sel`, the part picked now: `deeper` (a double-click) picks the
 * next one in it, else `sel` stays picked while the point is on it.
 */
export function partAt(mount: HTMLElement, group: Item, x: number, y: number, skip: Set<Element> = new Set(), sel: Element | null = null, deeper = false): HTMLElement | null {
  const node = findEl(mount, group.el)
  if (!node || !group.to) return null
  const b = toPage(mount, group.to), r = inkRect(node) ?? node.getBoundingClientRect()
  // The point as a point on the group's own element, where it is in the design.
  const px = r.left + (x - b.x) / b.w * r.width, py = r.top + (y - b.y) / b.h * r.height
  const on = (h: Element) => { const q = inkRect(h) ?? h.getBoundingClientRect(); return !!q.width && !!q.height && px >= q.left && px <= q.right && py >= q.top && py <= q.bottom }
  // Parts already taken out (or hidden) are holes in the group's picture; the group itself is not.
  // Only what was taken out of this group counts: a lifted group around it holds every part of it.
  const holed = (h: Element) => [...skip].some(s => s !== node && node.contains(s) && s.contains(h))
  const found = new Set<HTMLElement>()
  for (const e of node.querySelectorAll('*')) {
    // In a drawing, its parts (svgPart: within the group, when the group is a drawing or a part of
    // one) and the drawing itself; elsewhere, what a click picks.
    const h: HTMLElement | null = e.namespaceURI === SVG ? svgPart(e, node.namespaceURI === SVG ? node : outerSvg(e)) : designAt(mount, e)
    if (!h || h === node || found.has(h) || !node.contains(h) || holed(h) || unseenShape(h)) continue
    if (on(h)) found.add(h)
  }
  const all = [...found]
  // A part picked deeper in a drawing than a click reaches is still under the point, if it is there.
  const picked = sel && sel !== node && node.contains(sel) && (found.has(sel as HTMLElement) || (sel.namespaceURI === SVG && on(sel))) ? sel as HTMLElement : null
  if (picked && !deeper) return picked
  // One level in (from the part picked, or from a group that is a drawing or a part of one, where
  // nothing is what a click picks): of what is in it there, the outermost, and of those the one drawn
  // on top. In a drawing, its own parts (svgPart, within it).
  const at = picked ?? (deeper && node.namespaceURI === SVG ? node : null)
  if (at) {
    const inner = at.namespaceURI === SVG
      ? [...new Set([...at.querySelectorAll('*')].map(e => svgPart(e, at)))].filter(h => h !== at && on(h) && !holed(h) && !unseenShape(h))
      : all.filter(h => h !== at && at.contains(h))
    const top = inner.filter(h => !inner.some(o => o !== h && o.contains(h))).at(-1)
    if (top || picked) return top ?? picked
  }
  return all.filter(h => h.namespaceURI !== SVG).at(-1) ?? all[0] ?? null
}

/**
 * What a copy draws empty: its parts taken out (`holes`) and those put back in it, which are drawn
 * apart. A copy is a picture of the element as it was, so what was lifted off the design is still in it.
 */
export function holesOf(items: Item[], mount: HTMLElement, copy: Item): Set<Element> {
  const els = [...copy.holes ?? [], ...items.filter(i => i.in === copy.id && i.kind !== 'hide').map(i => i.el)]
  return new Set(els.map(e => findEl(mount, e)).filter(Boolean) as Element[])
}

/**
 * The boxes a dragged picture lines up with (guides.ts), in the variant's px: the variant itself and
 * what the design shows that draws a box, has text of its own or is a component. What the sketch
 * hides or lifted is not shown, so it is left out, as is `skip` with all it holds.
 */
export function targetsOf(mount: HTMLElement, skip: Set<Element>): Box[] {
  const root = rootOf(mount), o = root.getBoundingClientRect(), z = zoomOf(mount)
  const out: Box[] = [{ x: 0, y: 0, w: o.width / z, h: o.height / z }]
  const win = mount.ownerDocument.defaultView!
  // Bounded on a big page: at most 600 boxes, from at most 4000 elements looked at.
  let seen = 0
  const walk = (e: Element) => {
    for (const c of e.children) {
      if (out.length > 600 || ++seen > 4000) return
      if (c.hasAttribute(LAYER) || c.hasAttribute(HIDDEN) || skip.has(c)) continue
      const html = c.namespaceURI === 'http://www.w3.org/1999/xhtml'
      if (!html && c.tagName.toLowerCase() !== 'svg') continue
      // What the design does not show (a closed menu, a faded layer) is nothing to line up with.
      const cs = win.getComputedStyle(c)
      if (cs.display === 'none' || cs.visibility !== 'visible' || cs.opacity === '0') continue
      const own = drawsBox(c) || (c as HTMLElement).dataset?.protoComponent !== undefined || [...c.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())
      const r = own ? inkRect(c, true) : null
      if (r && r.width >= 4 && r.height >= 4) out.push({ x: (r.left - o.left) / z, y: (r.top - o.top) / z, w: r.width / z, h: r.height / z })
      if (html) walk(c)
    }
  }
  walk(root)
  return out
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

/** Whether an element paints at a point of its document: its own box, its text, or a child's (not one in `skip`). */
function paintsAt(e: Element, px: number, py: number, skip: Set<Element>): boolean {
  if (skip.has(e)) return false
  const r = e.getBoundingClientRect(), on = px >= r.left && px <= r.right && py >= r.top && py <= r.bottom
  if (inSvg(e)) return on
  if (on && drawsBox(e)) return true
  for (const n of e.childNodes) {
    if (n.nodeType === 3 && n.textContent!.trim()) {
      const range = e.ownerDocument.createRange(); range.selectNodeContents(n)
      for (const q of range.getClientRects()) if (px >= q.left && px <= q.right && py >= q.top && py <= q.bottom) return true
    } else if (n.nodeType === 1 && paintsAt(n as Element, px, py, skip)) return true
  }
  return false
}

/**
 * The picture under a page point: the topmost one that draws something there. A big picture with
 * empty space does not hide the ones under it; a part taken out of a group leaves a hole in it.
 */
export const itemAtPoint = (items: Item[], mount: HTMLElement, x: number, y: number): Item | null => {
  const shown = items.filter(i => i.kind !== 'hide').sort((a, b) => b.z - a.z)
  const taken = new Set(items.filter(i => i.kind !== 'copy').map(i => findEl(mount, i.el)).filter(Boolean) as Element[])
  for (const it of shown) {
    const b = toPage(mount, it.to!)
    if (!(x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)) continue
    const node = findEl(mount, it.el)
    if (!node) return it
    const ink = inkRect(node) ?? node.getBoundingClientRect()
    const px = ink.left + (x - b.x) / b.w * ink.width, py = ink.top + (y - b.y) / b.h * ink.height
    const skip = it.kind === 'copy' ? holesOf(items, mount, it) : new Set([...taken].filter(n => n !== node))
    if (paintsAt(node, px, py, skip)) return it
  }
  return null
}
