// Pictures of an element as it looks with each of its options, for the options panel's tiles
// (options.tsx). The design gives no picture per option, so each is drawn from the design itself: the
// option is shown on the element through the same way a hover preview shows it (shell/options.ts),
// once the design has rendered it the element is copied with only the computed styles that differ
// from the shell's per-tag defaults or inherited parent values (from the element's own window, so a
// device view's frame works too), and the copy is kept as HTML.
// While that runs the element is covered by a still copy of itself (the panel draws it), so the user
// does not see it cycle. Pictures are kept per option until the design changes around them: the
// other facets' choices, the theme and the design's width are part of their key (never the element's
// own width, which its own options change).
import { options, choiceOf, spotsOf, type Facet, type Spot } from '../options'
import { tweaks } from '../tweaks'

/** A copy of the element, 'empty' when the option hides it, 'failed' when it could not be copied. */
export type Picture = Still | 'empty' | 'failed'
/** `text`: a line of words (no box of its own), drawn as wide as its words. `rtl`: the element reads
 *  right to left (a picture cut at its tile's edge keeps where its words start, whatever the shell's direction). */
export type Still = { html: string; w: number; h: number; text?: boolean; rtl?: boolean }

const pictures = new Map<string, Picture>()
const subs = new Set<() => void>()
let version = 0
const bump = () => { version++; for (const f of [...subs]) f() }
export const pictureStore = {
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } },
  version: () => version,
}

/** What a facet's pictures depend on besides its own option: the other choices, the theme, and the
 *  design's width (the element's own width changes with its options, so it is no part of it). */
export function keyOf(host: Element, spot: Spot, f: Facet) {
  const others = spotsOf(host).flatMap(s => s.facets).filter(x => x.key !== f.key).map(x => [x.key, choiceOf(host, x)])
  const dark = host.ownerDocument.documentElement.classList.contains('dark') || document.documentElement.classList.contains('dark')
  return JSON.stringify([spot.key, f.key, others, dark, Math.round(sizeOf(host).w)])
}
// The last picture of each option whatever the rest of the design was, shown until one is drawn again.
const latest = new Map<string, Picture>()
const looseOf = (key: string, i: number) => { try { const [spot, facet] = JSON.parse(key); return `${spot}\n${facet}#${i}` } catch { return '' } }
export const pictureOf = (key: string, i: number) => pictures.get(`${key}#${i}`) ?? latest.get(looseOf(key, i))

/** An element's own size in its layout px (a transform or the frame's scale left out). */
export function sizeOf(el: Element) {
  if (el instanceof (el.ownerDocument.defaultView ?? window).HTMLElement) return { w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight }
  const r = el.getBoundingClientRect()
  return { w: r.width, h: r.height }
}

const MAX_NODES = 600
let copies = 0
// Attributes that would make a copy act as a part of the page: a field's name or form, a label's for,
// autofocus. Ids go too (a copy's own SVG ids are renamed instead).
const STRIP_ATTRS = new Set(['class', 'style', 'data-tweak', 'data-copy', 'name', 'form', 'for', 'autofocus', 'id', 'popover', 'popovertarget', 'commandfor', 'accesskey'])
const DROP_TAGS = new Set(['SCRIPT', 'NOSCRIPT', 'TEMPLATE', 'STYLE', 'style', 'LINK'])
const NO_PROBE_TAGS = new Set(['IFRAME', 'OBJECT', 'EMBED'])
const SVG_NS = 'http://www.w3.org/2000/svg'
const SVG_CONTAINER_ONLY = new Set(['defs', 'linearGradient', 'radialGradient', 'clipPath', 'mask', 'pattern', 'title', 'desc', 'metadata'])
const REPLACED_TAGS = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE'])
const LIST_TAGS = new Set(['UL', 'OL', 'LI', 'MENU'])
const TABLE_TAGS = new Set(['TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD'])
const FORM_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'])

// Inherited typography/text properties. Always emitted on the root when they differ from shell-safe
// defaults (and unconditionally for properties the shell/tile container overrides); on descendants
// only emitted when they differ from the parent or when the tag itself overrides inheritance.
type PropSpec = readonly [css: string, prop: keyof CSSStyleDeclaration]

// Properties the shell container ([data-options-pop], body, button tile) can override on the root.
const ROOT_INHERITED_ALWAYS: readonly PropSpec[] = [
  ['color', 'color'],
  ['font-family', 'fontFamily'],
  ['font-size', 'fontSize'],
  ['font-weight', 'fontWeight'],
  ['font-style', 'fontStyle'],
  ['line-height', 'lineHeight'],
  ['letter-spacing', 'letterSpacing'],
  ['text-align', 'textAlign'],
  ['white-space', 'whiteSpace'],
  ['direction', 'direction'],
  ['-webkit-font-smoothing', 'webkitFontSmoothing' as keyof CSSStyleDeclaration],
]
const ROOT_INHERITED_OPTIONAL: readonly [css: string, prop: keyof CSSStyleDeclaration, init: string][] = [
  ['visibility', 'visibility', 'visible'],
  ['text-transform', 'textTransform', 'none'],
  ['text-wrap-style', 'textWrapStyle' as keyof CSSStyleDeclaration, 'auto'],
  ['font-variant-numeric', 'fontVariantNumeric', 'normal'],
  ['font-variant-caps', 'fontVariantCaps', 'normal'],
  ['font-stretch', 'fontStretch', '100%'],
  ['font-feature-settings', 'fontFeatureSettings', 'normal'],
  ['font-variation-settings', 'fontVariationSettings', 'normal'],
  ['font-kerning', 'fontKerning', 'auto'],
  ['font-optical-sizing', 'fontOpticalSizing', 'auto'],
  ['text-rendering', 'textRendering', 'auto'],
  ['word-spacing', 'wordSpacing', '0px'],
  ['text-indent', 'textIndent', '0px'],
  ['text-shadow', 'textShadow', 'none'],
  ['overflow-wrap', 'overflowWrap', 'normal'],
  ['word-break', 'wordBreak', 'normal'],
  ['hyphens', 'hyphens', 'manual'],
  ['writing-mode', 'writingMode', 'horizontal-tb'],
  ['color-scheme', 'colorScheme', 'normal'],
]
const ALL_INHERITED: readonly PropSpec[] = [
  ...ROOT_INHERITED_ALWAYS,
  ...ROOT_INHERITED_OPTIONAL.map(([css, prop]) => [css, prop] as const),
]

// Non-inherited HTML box & visual properties compared against the shell's cached bare-tag baseline.
const HTML_BASE: readonly PropSpec[] = [
  ['display', 'display'],
  ['z-index', 'zIndex'],
  ['min-width', 'minWidth'],
  ['min-height', 'minHeight'],
  ['max-width', 'maxWidth'],
  ['max-height', 'maxHeight'],
  ['aspect-ratio', 'aspectRatio'],
  ['background-color', 'backgroundColor'],
  ['background-image', 'backgroundImage'],
  ['box-shadow', 'boxShadow'],
  ['overflow-x', 'overflowX'],
  ['overflow-y', 'overflowY'],
  ['text-overflow', 'textOverflow'],
  ['vertical-align', 'verticalAlign'],
  ['float', 'cssFloat'],
  ['clear', 'clear'],
  ['text-decoration-line', 'textDecorationLine'],
  ['filter', 'filter'],
  ['backdrop-filter', 'backdropFilter'],
  ['mix-blend-mode', 'mixBlendMode'],
  ['isolation', 'isolation'],
  ['clip-path', 'clipPath'],
  ['mask-image', 'maskImage'],
  ['column-count', 'columnCount'],
  ['zoom', 'zoom' as keyof CSSStyleDeclaration],
]
// Non-inherited properties omitted on the root (which sets its own static/margin/transform/opacity/box-sizing).
const HTML_CHILD_ONLY: readonly PropSpec[] = [
  ['box-sizing', 'boxSizing'],
  ['position', 'position'],
  ['opacity', 'opacity'],
  ['transform', 'transform'],
  ['translate', 'translate'],
  ['rotate', 'rotate'],
  ['scale', 'scale'],
]
const POS_PROPS: readonly PropSpec[] = [
  ['top', 'top'], ['right', 'right'], ['bottom', 'bottom'], ['left', 'left'],
]
const BG_IMAGE_PROPS: readonly PropSpec[] = [
  ['background-size', 'backgroundSize'],
  ['background-position-x', 'backgroundPositionX'],
  ['background-position-y', 'backgroundPositionY'],
  ['background-repeat', 'backgroundRepeat'],
  ['background-origin', 'backgroundOrigin'],
  ['background-blend-mode', 'backgroundBlendMode'],
]
const BORDER_IMAGE_PROPS: readonly PropSpec[] = [
  ['border-image-source', 'borderImageSource'],
  ['border-image-slice', 'borderImageSlice'],
  ['border-image-width', 'borderImageWidth'],
  ['border-image-outset', 'borderImageOutset'],
  ['border-image-repeat', 'borderImageRepeat'],
]
const TEXT_DECO_PROPS: readonly PropSpec[] = [
  ['text-decoration-style', 'textDecorationStyle'],
  ['text-decoration-color', 'textDecorationColor'],
  ['text-decoration-thickness', 'textDecorationThickness'],
  ['text-underline-offset', 'textUnderlineOffset'],
]
const MASK_PROPS: readonly PropSpec[] = [
  ['mask-size', 'maskSize'],
  ['mask-position', 'maskPosition'],
  ['mask-repeat', 'maskRepeat'],
  ['mask-composite', 'maskComposite'],
  ['mask-mode', 'maskMode'],
  ['mask-origin', 'maskOrigin'],
  ['mask-clip', 'maskClip'],
]
const FLEX_PROPS: readonly PropSpec[] = [
  ['flex-direction', 'flexDirection'],
  ['flex-wrap', 'flexWrap'],
  ['justify-content', 'justifyContent'],
  ['align-items', 'alignItems'],
  ['align-content', 'alignContent'],
  ['row-gap', 'rowGap'],
  ['column-gap', 'columnGap'],
]
const GRID_PROPS: readonly PropSpec[] = [
  ['grid-template-columns', 'gridTemplateColumns'],
  ['grid-template-rows', 'gridTemplateRows'],
  ['grid-template-areas', 'gridTemplateAreas'],
  ['grid-auto-flow', 'gridAutoFlow'],
  ['grid-auto-columns', 'gridAutoColumns'],
  ['grid-auto-rows', 'gridAutoRows'],
  ['justify-content', 'justifyContent'],
  ['align-items', 'alignItems'],
  ['align-content', 'alignContent'],
  ['justify-items', 'justifyItems'],
  ['row-gap', 'rowGap'],
  ['column-gap', 'columnGap'],
]
const FLEX_GRID_CHILD_PROPS: readonly PropSpec[] = [
  ['flex-grow', 'flexGrow'],
  ['flex-shrink', 'flexShrink'],
  ['flex-basis', 'flexBasis'],
  ['order', 'order'],
  ['align-self', 'alignSelf'],
  ['justify-self', 'justifySelf'],
  ['grid-column-start', 'gridColumnStart'],
  ['grid-column-end', 'gridColumnEnd'],
  ['grid-row-start', 'gridRowStart'],
  ['grid-row-end', 'gridRowEnd'],
]
const REPLACED_PROPS: readonly PropSpec[] = [
  ['object-fit', 'objectFit'],
  ['object-position', 'objectPosition'],
  ['image-rendering', 'imageRendering'],
]
const LIST_PROPS: readonly PropSpec[] = [
  ['list-style-type', 'listStyleType'],
  ['list-style-position', 'listStylePosition'],
  ['list-style-image', 'listStyleImage'],
]
const TABLE_PROPS: readonly PropSpec[] = [
  ['border-collapse', 'borderCollapse'],
  ['border-spacing', 'borderSpacing'],
  ['table-layout', 'tableLayout'],
  ['empty-cells', 'emptyCells'],
  ['caption-side', 'captionSide'],
]
const FORM_PROPS: readonly PropSpec[] = [
  ['appearance', 'appearance'],
  ['accent-color', 'accentColor'],
]
// SVG inherited paint properties (checked on <svg> against defaults, on SVG descendants against parent).
const SVG_INHERITED: readonly PropSpec[] = [
  ['fill', 'fill'],
  ['fill-opacity', 'fillOpacity'],
  ['fill-rule', 'fillRule'],
  ['stroke', 'stroke'],
  ['stroke-opacity', 'strokeOpacity'],
  ['stroke-width', 'strokeWidth'],
  ['stroke-linecap', 'strokeLinecap'],
  ['stroke-linejoin', 'strokeLinejoin'],
  ['stroke-dasharray', 'strokeDasharray'],
  ['stroke-dashoffset', 'strokeDashoffset'],
  ['stroke-miterlimit', 'strokeMiterlimit'],
  ['clip-rule', 'clipRule'],
  ['paint-order', 'paintOrder'],
  ['shape-rendering', 'shapeRendering'],
  ['marker-start', 'markerStart'],
  ['marker-mid', 'markerMid'],
  ['marker-end', 'markerEnd'],
]
const SVG_OWN: readonly PropSpec[] = [
  ['display', 'display'],
  ['opacity', 'opacity'],
  ['transform', 'transform'],
  ['clip-path', 'clipPath'],
  ['mask', 'mask'],
  ['filter', 'filter'],
  ['mix-blend-mode', 'mixBlendMode'],
  ['vector-effect', 'vectorEffect'],
]
const SVG_TEXT_PROPS: readonly PropSpec[] = [
  ['font-family', 'fontFamily'],
  ['font-size', 'fontSize'],
  ['font-weight', 'fontWeight'],
  ['font-style', 'fontStyle'],
  ['letter-spacing', 'letterSpacing'],
  ['text-anchor', 'textAnchor'],
  ['dominant-baseline', 'dominantBaseline'],
  ['white-space', 'whiteSpace'],
]

// All properties sampled when building a bare-tag baseline for the destination document.
const HTML_BASELINE_PROPS: readonly PropSpec[] = [
  ...HTML_BASE, ...HTML_CHILD_ONLY, ...POS_PROPS, ...BG_IMAGE_PROPS, ...BORDER_IMAGE_PROPS,
  ...TEXT_DECO_PROPS, ...MASK_PROPS, ...FLEX_PROPS, ...GRID_PROPS, ...FLEX_GRID_CHILD_PROPS,
  ...REPLACED_PROPS, ...LIST_PROPS, ...TABLE_PROPS, ...FORM_PROPS,
  ['margin-top', 'marginTop'], ['margin-right', 'marginRight'], ['margin-bottom', 'marginBottom'], ['margin-left', 'marginLeft'],
  ['padding-top', 'paddingTop'], ['padding-right', 'paddingRight'], ['padding-bottom', 'paddingBottom'], ['padding-left', 'paddingLeft'],
  ['border-top-width', 'borderTopWidth'], ['border-right-width', 'borderRightWidth'], ['border-bottom-width', 'borderBottomWidth'], ['border-left-width', 'borderLeftWidth'],
  ['border-top-style', 'borderTopStyle'], ['border-right-style', 'borderRightStyle'], ['border-bottom-style', 'borderBottomStyle'], ['border-left-style', 'borderLeftStyle'],
  ['border-top-left-radius', 'borderTopLeftRadius'], ['border-top-right-radius', 'borderTopRightRadius'], ['border-bottom-right-radius', 'borderBottomRightRadius'], ['border-bottom-left-radius', 'borderBottomLeftRadius'],
  ['background-clip', 'backgroundClip'],
  ['transform-origin', 'transformOrigin'], ['transform-style', 'transformStyle'], ['perspective', 'perspective'], ['backface-visibility', 'backfaceVisibility'],
]
const SVG_BASELINE_PROPS: readonly PropSpec[] = [
  ...SVG_INHERITED, ...SVG_OWN, ...SVG_TEXT_PROPS,
  ['transform-origin', 'transformOrigin'], ['transform-box', 'transformBox' as keyof CSSStyleDeclaration],
  ['stop-color', 'stopColor'], ['stop-opacity', 'stopOpacity'],
]

type TagBaseline = {
  vals: Record<string, string>
  overrideInherited: Set<string>
}
type DocCache = {
  host: HTMLDivElement
  dark: boolean
  hostInherited: Record<string, string>
  tags: Map<string, TagBaseline>
}
const docCaches = new WeakMap<Document, DocCache>()

function getDocCache(doc: Document): DocCache {
  const dark = doc.documentElement.classList.contains('dark')
  let cache = docCaches.get(doc)
  if (cache && cache.host.isConnected) {
    if (cache.dark !== dark) {
      cache.dark = dark
      cache.tags.clear()
      const hcs = (doc.defaultView ?? window).getComputedStyle(cache.host)
      for (const [, prop] of ALL_INHERITED) cache.hostInherited[prop as string] = String(hcs[prop] ?? '')
    }
    return cache
  }
  const host = doc.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  // Marked as shell UI so the motion player and portal scanners never treat it as design content.
  host.setAttribute('data-proto-ui', '')
  host.style.cssText = 'display:none!important;position:fixed!important;pointer-events:none!important;contain:strict!important'
  ;(doc.body ?? doc.documentElement).appendChild(host)
  const win = doc.defaultView ?? window
  const hcs = win.getComputedStyle(host)
  const hostInherited: Record<string, string> = {}
  for (const [, prop] of ALL_INHERITED) hostInherited[prop as string] = String(hcs[prop] ?? '')
  cache = { host, dark, hostInherited, tags: new Map() }
  docCaches.set(doc, cache)
  return cache
}

function baselineFor(doc: Document, el: Element, svg: boolean): TagBaseline {
  const cache = getDocCache(doc)
  const rawTag = el.tagName
  // Never instantiate custom elements or embedded browsing contexts in the live shell document;
  // fall back to a bare inline SPAN baseline so every differing style is emitted explicitly.
  const tag = !svg && (rawTag.includes('-') || NO_PROBE_TAGS.has(rawTag)) ? 'SPAN' : rawTag
  const key = svg
    ? `svg:${tag}`
    : tag === 'INPUT'
      ? `INPUT:${(el as HTMLInputElement).type || 'text'}`
      : tag === 'A' && el.hasAttribute('href')
        ? 'A:href'
        : tag
  const hit = cache.tags.get(key)
  if (hit) return hit
  const win = doc.defaultView ?? window
  let wrapper: Element
  let probe: Element
  if (svg) {
    if (tag === 'svg' || tag === 'SVG') {
      wrapper = probe = doc.createElementNS(SVG_NS, 'svg')
    } else {
      wrapper = doc.createElementNS(SVG_NS, 'svg')
      probe = doc.createElementNS(SVG_NS, tag)
      wrapper.appendChild(probe)
    }
  } else {
    wrapper = probe = doc.createElement(tag)
    if (tag === 'INPUT') (probe as HTMLInputElement).type = (el as HTMLInputElement).type || 'text'
    else if (tag === 'A' && el.hasAttribute('href')) probe.setAttribute('href', '#')
  }
  cache.host.appendChild(wrapper)
  const pcs = win.getComputedStyle(probe)
  const vals: Record<string, string> = {}
  const overrideInherited = new Set<string>()
  const list = svg && tag !== 'svg' && tag !== 'SVG'
    ? SVG_BASELINE_PROPS
    : svg
      ? [...HTML_BASELINE_PROPS, ...SVG_BASELINE_PROPS]
      : HTML_BASELINE_PROPS
  for (const [, prop] of list) vals[prop as string] = String(pcs[prop] ?? '')
  if (!svg || tag === 'svg' || tag === 'SVG') {
    for (const [, prop] of ALL_INHERITED) {
      const v = String(pcs[prop] ?? '')
      if (v !== cache.hostInherited[prop as string]) overrideInherited.add(prop as string)
    }
  }
  wrapper.remove()
  const out: TagBaseline = { vals, overrideInherited }
  cache.tags.set(key, out)
  return out
}

function emitFour(
  name: string,
  t: string, r: string, b: string, l: string,
  dt: string, dr: string, db: string, dl: string,
): string {
  const ct = t !== dt, cr = r !== dr, cb = b !== db, cl = l !== dl
  const n = (ct ? 1 : 0) + (cr ? 1 : 0) + (cb ? 1 : 0) + (cl ? 1 : 0)
  if (n === 0) return ''
  if (n === 1) {
    if (ct) return `${name}-top:${t};`
    if (cr) return `${name}-right:${r};`
    if (cb) return `${name}-bottom:${b};`
    return `${name}-left:${l};`
  }
  if (t === r && r === b && b === l) return `${name}:${t};`
  if (t === b && r === l) return `${name}:${t} ${r};`
  if (r === l) return `${name}:${t} ${r} ${b};`
  return `${name}:${t} ${r} ${b} ${l};`
}

function emitRadius(cs: CSSStyleDeclaration, def: Record<string, string>): string {
  const tl = cs.borderTopLeftRadius, tr = cs.borderTopRightRadius, br = cs.borderBottomRightRadius, bl = cs.borderBottomLeftRadius
  const ctl = tl !== def.borderTopLeftRadius, ctr = tr !== def.borderTopRightRadius, cbr = br !== def.borderBottomRightRadius, cbl = bl !== def.borderBottomLeftRadius
  const n = (ctl ? 1 : 0) + (ctr ? 1 : 0) + (cbr ? 1 : 0) + (cbl ? 1 : 0)
  if (n === 0) return ''
  if (n === 1 || tl.includes(' ') || tr.includes(' ') || br.includes(' ') || bl.includes(' ')) {
    let out = ''
    if (ctl) out += `border-top-left-radius:${tl};`
    if (ctr) out += `border-top-right-radius:${tr};`
    if (cbr) out += `border-bottom-right-radius:${br};`
    if (cbl) out += `border-bottom-left-radius:${bl};`
    return out
  }
  if (tl === tr && tr === br && br === bl) return `border-radius:${tl};`
  if (tl === br && tr === bl) return `border-radius:${tl} ${tr};`
  if (tr === bl) return `border-radius:${tl} ${tr} ${br};`
  return `border-radius:${tl} ${tr} ${br} ${bl};`
}

function emitBorders(cs: CSSStyleDeclaration, def: Record<string, string>): string {
  const tw = cs.borderTopWidth, rw = cs.borderRightWidth, bw = cs.borderBottomWidth, lw = cs.borderLeftWidth
  const dtw = def.borderTopWidth, drw = def.borderRightWidth, dbw = def.borderBottomWidth, dlw = def.borderLeftWidth
  const anyVisible = tw !== '0px' || rw !== '0px' || bw !== '0px' || lw !== '0px'
  const anyChanged = tw !== dtw || rw !== drw || bw !== dbw || lw !== dlw
  if (!anyVisible && !anyChanged) return ''
  const ts = cs.borderTopStyle, rs = cs.borderRightStyle, bs = cs.borderBottomStyle, ls = cs.borderLeftStyle
  if (tw === rw && rw === bw && bw === lw && tw !== '0px' && ts === rs && rs === bs && bs === ls && ts !== 'none') {
    const tc = cs.borderTopColor, rc = cs.borderRightColor, bc = cs.borderBottomColor, lc = cs.borderLeftColor
    if (tc === rc && rc === bc && bc === lc) return `border:${tw} ${ts} ${tc};`
  }
  let out = ''
  if (tw !== dtw) out += `border-top-width:${tw};`
  if (rw !== drw) out += `border-right-width:${rw};`
  if (bw !== dbw) out += `border-bottom-width:${bw};`
  if (lw !== dlw) out += `border-left-width:${lw};`
  if (tw !== '0px') {
    if (ts !== def.borderTopStyle) out += `border-top-style:${ts};`
    if (ts !== 'none') out += `border-top-color:${cs.borderTopColor};`
  }
  if (rw !== '0px') {
    if (rs !== def.borderRightStyle) out += `border-right-style:${rs};`
    if (rs !== 'none') out += `border-right-color:${cs.borderRightColor};`
  }
  if (bw !== '0px') {
    if (bs !== def.borderBottomStyle) out += `border-bottom-style:${bs};`
    if (bs !== 'none') out += `border-bottom-color:${cs.borderBottomColor};`
  }
  if (lw !== '0px') {
    if (ls !== def.borderLeftStyle) out += `border-left-style:${ls};`
    if (ls !== 'none') out += `border-left-color:${cs.borderLeftColor};`
  }
  return out
}

function emitList(cs: CSSStyleDeclaration, def: Record<string, string>, list: readonly PropSpec[]): string {
  let out = ''
  for (let i = 0; i < list.length; i++) {
    const [css, prop] = list[i]
    const v = String(cs[prop] ?? '')
    if (v && v !== def[prop as string]) out += `${css}:${v};`
  }
  return out
}

/** The element as HTML that looks the same anywhere: minimal computed styles written inline. */
export function stillOf(el: HTMLElement): Still | null {
  const srcDoc = el.ownerDocument
  const win = srcDoc.defaultView
  if (!win) return null
  const allSrc = el.getElementsByTagName('*')
  if (allSrc.length + 1 > MAX_NODES) return null
  const copy = el.cloneNode(true) as Element
  if (copy.getElementsByTagName('*').length !== allSrc.length) return null
  const dstDoc = typeof document !== 'undefined' ? document : srcDoc

  // An SVG's ids (its gradients, masks and clips) are renamed for this copy, and what points at them
  // with it, so several copies on the page never point at each other's (or the design's).
  const hasSvg = el instanceof win.SVGElement || el.getElementsByTagName('svg').length > 0
  let ids: Set<string> | null = null
  if (hasSvg) {
    if (el instanceof win.SVGElement && el.id) (ids ??= new Set()).add(el.id)
    for (let i = 0; i < allSrc.length; i++) {
      const s = allSrc[i]
      if (s instanceof win.SVGElement && s.id) (ids ??= new Set()).add(s.id)
    }
  }
  const tag = ids ? `pc${++copies}-` : ''
  const esc = (id: string) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const point = ids ? new RegExp(`url\\((['"]?)#(${[...ids].map(esc).join('|')})\\1\\)`, 'g') : null
  const repoint = (v: string) => point && v.includes('url(') ? v.replace(point, (_m, q, id) => `url(${q}#${tag}${id}${q})`) : v

  let rootCs: CSSStyleDeclaration | null = null
  const cleanAttrs = (s: Element, d: Element, isSvg: boolean) => {
    const svgId = isSvg && ids && s.id && ids.has(s.id) ? s.id : ''
    const attrs = d.attributes
    for (let j = attrs.length - 1; j >= 0; j--) {
      const a = attrs[j]
      const n = a.name
      if (n === 'id') {
        if (svgId) d.setAttribute('id', tag + svgId)
        else d.removeAttribute('id')
      } else if (STRIP_ATTRS.has(n) || n.startsWith('on')) {
        d.removeAttribute(n)
      } else if (ids) {
        if ((n === 'href' || n === 'xlink:href') && a.value.startsWith('#') && ids.has(a.value.slice(1))) {
          d.setAttribute(n, `#${tag}${a.value.slice(1)}`)
        } else if (a.value.includes('url(')) {
          d.setAttribute(n, repoint(a.value))
        }
      }
    }
  }

  const walk = (s: Element, d: Element, parentCs: CSSStyleDeclaration | null, parentFlexGrid: boolean) => {
    const isRoot = parentCs === null
    const tagName = s.tagName
    // Drop non-visual / style-leaking descendants (<style>, <script>, <template>, <noscript>):
    // every visual rule they contributed is already resolved in getComputedStyle().
    if (!isRoot && DROP_TAGS.has(tagName)) {
      d.remove()
      return
    }
    const isSvg = s instanceof win.SVGElement
    const isSvgChild = isSvg && tagName !== 'svg' && tagName !== 'SVG'
    const cs = win.getComputedStyle(s)
    if (isRoot) rootCs = cs

    cleanAttrs(s, d, isSvg)

    let css = ''
    if (isSvgChild && parentCs) {
      if (tagName === 'stop') {
        const sc = cs.stopColor, so = cs.stopOpacity
        if (sc && sc !== 'rgb(0, 0, 0)') css += `stop-color:${sc};`
        if (so && so !== '1') css += `stop-opacity:${so};`
      } else if (SVG_CONTAINER_ONLY.has(tagName)) {
        if (cs.color !== parentCs.color) css += `color:${cs.color};`
      } else {
        const base = baselineFor(dstDoc, s, true)
        const def = base.vals
        if (cs.color !== parentCs.color) css += `color:${cs.color};`
        if (cs.visibility !== parentCs.visibility) css += `visibility:${cs.visibility};`
        for (let i = 0; i < SVG_INHERITED.length; i++) {
          const [name, prop] = SVG_INHERITED[i]
          const v = String(cs[prop] ?? '')
          if (v !== String(parentCs[prop] ?? '')) css += `${name}:${v};`
        }
        css += emitList(cs, def, SVG_OWN)
        if (cs.transform !== 'none') {
          if (cs.transformOrigin !== def.transformOrigin) css += `transform-origin:${cs.transformOrigin};`
          const tb = String((cs as CSSStyleDeclaration & { transformBox?: string }).transformBox ?? '')
          if (tb && tb !== def.transformBox) css += `transform-box:${tb};`
        }
        if (tagName === 'path' && !s.hasAttribute('d')) {
          const dProp = (cs as CSSStyleDeclaration & { d?: string }).d
          if (dProp && dProp !== 'none') css += `d:${dProp};`
        }
        if (tagName === 'text' || tagName === 'tspan') {
          for (let i = 0; i < SVG_TEXT_PROPS.length; i++) {
            const [name, prop] = SVG_TEXT_PROPS[i]
            const v = String(cs[prop] ?? '')
            if (v !== String(parentCs[prop] ?? '')) css += `${name}:${v};`
          }
        }
      }
    } else {
      const display = cs.display
      // Fast path for non-root hidden HTML subtrees (checked before probing baselines): clear
      // invisible descendants so no ids or form attributes leak, emit display:none, and stop.
      if (!isRoot && !isSvg && display === 'none' && !ids) {
        d.replaceChildren()
        d.setAttribute('style', 'display:none;')
        return
      }

      const base = baselineFor(dstDoc, s, isSvg)
      const def = base.vals

      if (isRoot) {
        for (let i = 0; i < ROOT_INHERITED_ALWAYS.length; i++) {
          const [name, prop] = ROOT_INHERITED_ALWAYS[i]
          const v = String(cs[prop] ?? '')
          if (v) css += `${name}:${v};`
        }
        for (let i = 0; i < ROOT_INHERITED_OPTIONAL.length; i++) {
          const [name, prop, init] = ROOT_INHERITED_OPTIONAL[i]
          const v = String(cs[prop] ?? '')
          if (v && v !== init) css += `${name}:${v};`
        }
      } else {
        const ov = base.overrideInherited
        // shell.css targets [dir="auto"] outside [data-mount] with text-align/direction rules;
        // always inline both when an element carries `dir` so shell rules cannot override it.
        const hasDir = s.hasAttribute('dir')
        for (let i = 0; i < ALL_INHERITED.length; i++) {
          const [name, prop] = ALL_INHERITED[i]
          const v = String(cs[prop] ?? '')
          if (ov.has(prop as string) || (hasDir && (prop === 'textAlign' || prop === 'direction')) || v !== String(parentCs[prop] ?? '')) {
            css += `${name}:${v};`
          }
        }
      }

      // -webkit-text-fill-color / -webkit-text-stroke (used for gradient text and outlined text).
      const tfc = (cs as CSSStyleDeclaration & { webkitTextFillColor?: string }).webkitTextFillColor
      if (tfc && tfc !== cs.color && (isRoot || tfc !== (parentCs as CSSStyleDeclaration & { webkitTextFillColor?: string }).webkitTextFillColor)) {
        css += `-webkit-text-fill-color:${tfc};`
      }
      const tsw = (cs as CSSStyleDeclaration & { webkitTextStrokeWidth?: string }).webkitTextStrokeWidth
      if (tsw && tsw !== '0px') {
        css += `-webkit-text-stroke-width:${tsw};-webkit-text-stroke-color:${(cs as CSSStyleDeclaration & { webkitTextStrokeColor?: string }).webkitTextStrokeColor ?? cs.color};`
      }

      // Core non-inherited HTML box & visual properties.
      for (let i = 0; i < HTML_BASE.length; i++) {
        const [name, prop] = HTML_BASE[i]
        const v = String(cs[prop] ?? '')
        if (!v) continue
        // Flex/grid children default to min-width/min-height: auto, not the non-flex probe's 0px.
        if (parentFlexGrid && (prop === 'minWidth' || prop === 'minHeight')) {
          if (v !== 'auto') css += `${name}:${v};`
        } else if (v !== def[prop as string]) {
          css += `${name}:${v};`
        }
      }

      if (!isRoot) {
        if (cs.width !== 'auto') css += `width:${cs.width};`
        if (cs.height !== 'auto') css += `height:${cs.height};`
        css += emitList(cs, def, HTML_CHILD_ONLY)
        css += emitFour('margin', cs.marginTop, cs.marginRight, cs.marginBottom, cs.marginLeft, def.marginTop, def.marginRight, def.marginBottom, def.marginLeft)
        if (cs.position !== 'static') css += emitList(cs, def, POS_PROPS)
        if (cs.transform !== 'none' || cs.translate !== 'none' || cs.rotate !== 'none' || cs.scale !== 'none') {
          if (cs.transformOrigin !== def.transformOrigin) css += `transform-origin:${cs.transformOrigin};`
          if (cs.transformStyle !== def.transformStyle) css += `transform-style:${cs.transformStyle};`
          if (cs.perspective !== def.perspective) css += `perspective:${cs.perspective};`
          if (cs.backfaceVisibility !== def.backfaceVisibility) css += `backface-visibility:${cs.backfaceVisibility};`
        }
      }

      css += emitFour('padding', cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft, def.paddingTop, def.paddingRight, def.paddingBottom, def.paddingLeft)
      css += emitBorders(cs, def)
      if (cs.borderImageSource && cs.borderImageSource !== 'none') css += emitList(cs, def, BORDER_IMAGE_PROPS)
      css += emitRadius(cs, def)

      if (cs.backgroundImage !== 'none') css += emitList(cs, def, BG_IMAGE_PROPS)
      if (cs.backgroundClip !== def.backgroundClip) css += `background-clip:${cs.backgroundClip};-webkit-background-clip:${cs.backgroundClip};`
      if (cs.textDecorationLine !== 'none') css += emitList(cs, def, TEXT_DECO_PROPS)
      if (cs.maskImage && cs.maskImage !== 'none') {
        css += `-webkit-mask-image:${cs.maskImage};`
        css += emitList(cs, def, MASK_PROPS)
      }

      const isFlex = display === 'flex' || display === 'inline-flex'
      const isGrid = display === 'grid' || display === 'inline-grid'
      if (isFlex) css += emitList(cs, def, FLEX_PROPS)
      else if (isGrid) css += emitList(cs, def, GRID_PROPS)
      if (cs.columnCount && cs.columnCount !== 'auto' && cs.columnGap !== def.columnGap && !isFlex && !isGrid) {
        css += `column-gap:${cs.columnGap};`
      }
      const clamp = (cs as CSSStyleDeclaration & { webkitLineClamp?: string }).webkitLineClamp
      if (clamp && clamp !== 'none') {
        const orient = (cs as CSSStyleDeclaration & { webkitBoxOrient?: string }).webkitBoxOrient
        css += `-webkit-line-clamp:${clamp};`
        if (orient) css += `-webkit-box-orient:${orient};`
      } else if (display === '-webkit-box') {
        const orient = (cs as CSSStyleDeclaration & { webkitBoxOrient?: string }).webkitBoxOrient
        if (orient) css += `-webkit-box-orient:${orient};`
      }
      if (!isRoot && parentFlexGrid) css += emitList(cs, def, FLEX_GRID_CHILD_PROPS)
      if (REPLACED_TAGS.has(tagName) || isSvg) css += emitList(cs, def, REPLACED_PROPS)
      if (LIST_TAGS.has(tagName) || display === 'list-item') css += emitList(cs, def, LIST_PROPS)
      if (TABLE_TAGS.has(tagName) || display.startsWith('table')) css += emitList(cs, def, TABLE_PROPS)
      if (FORM_TAGS.has(tagName)) css += emitList(cs, def, FORM_PROPS)
      if (isSvg) css += emitList(cs, def, SVG_INHERITED)
    }

    if (css) d.setAttribute('style', repoint(css))

    if (DROP_TAGS.has(tagName)) return
    const nextFlexGrid = !isSvg && (cs.display === 'contents' ? parentFlexGrid : cs.display === 'flex' || cs.display === 'inline-flex' || cs.display === 'grid' || cs.display === 'inline-grid')
    let sc = s.firstElementChild, dc = d.firstElementChild
    while (sc && dc) {
      const nextSc = sc.nextElementSibling, nextDc = dc.nextElementSibling
      walk(sc, dc, cs, nextFlexGrid)
      sc = nextSc
      dc = nextDc
    }
  }

  walk(el, copy, null, false)

  let { w, h } = sizeOf(el)
  // A line of words in a wider block: as wide as its words.
  const cs = rootCs ?? win.getComputedStyle(el)
  const text = !el.querySelector('svg, img, video, canvas, picture') && !!el.textContent?.trim() && (cs.backgroundColor === 'transparent' || /,\s*0\)$/.test(cs.backgroundColor)) && cs.backgroundImage === 'none' && !parseFloat(cs.borderTopWidth) && !parseFloat(cs.borderBottomWidth)
  if (text) {
    const range = srcDoc.createRange()
    range.selectNodeContents(el)
    const rw = range.getBoundingClientRect().width / ((el.getBoundingClientRect().width || 1) / (w || 1))
    if (rw > 0 && rw < w) w = Math.ceil(rw) + 2
  }
  const root = copy as HTMLElement
  const rootExtra = `position:static;margin:0;inset:auto;transform:none;translate:none;rotate:none;scale:none;opacity:1;width:${w}px;height:${h}px;box-sizing:border-box;flex:none;${text ? 'white-space:nowrap;padding-inline:0;' : ''}`
  root.setAttribute('style', (root.getAttribute('style') ?? '') + rootExtra)
  root.setAttribute('aria-hidden', 'true')
  // A still: nothing in it takes focus, a click or a form's submit.
  root.setAttribute('inert', '')
  if (root.tagName === 'BUTTON' || root.tagName === 'A' || root.tagName === 'INPUT') root.setAttribute('tabindex', '-1')
  const rtl = cs.direction === 'rtl'
  return { html: root.outerHTML, w, h, ...(text ? { text: true } : {}), ...(rtl ? { rtl: true } : {}) }
}

// While pictures are drawn, the design's transitions and animations are off, so each option is
// copied as it ends up, not halfway there.
const STILL = '[data-options-drawing], [data-options-drawing] * { transition: none !important; animation-duration: 0s !important; animation-delay: 0s !important }'
function still(host: HTMLElement, on: boolean) {
  const doc = host.ownerDocument
  if (on && !doc.getElementById('proto-options-still')) {
    const st = doc.createElement('style')
    st.id = 'proto-options-still'
    st.textContent = STILL
    doc.head.append(st)
  }
  host.toggleAttribute('data-options-drawing', on)
}

const frame = (win: Window) => new Promise<void>(r => win.requestAnimationFrame(() => r()))

/** Waits until `options.shows(host, f, i)` is true via tweak updates (falling back to a timeout),
 *  waking immediately if cancelled. */
function waitShows(host: HTMLElement, f: Facet, i: number, isStopped: () => boolean, onCancel: (fn: (() => void) | null) => void) {
  if (options.shows(host, f, i) || isStopped()) return Promise.resolve()
  return new Promise<void>(resolve => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(tm)
      off()
      onCancel(null)
      resolve()
    }
    const check = () => { if (isStopped() || options.shows(host, f, i)) finish() }
    const off = tweaks.subscribe(check)
    const tm = setTimeout(finish, 700)
    onCancel(finish)
    check()
  })
}

let running: { cancel: () => void; done: Promise<void> } | null = null
// Each call's number: a call that is no longer the newest once the run before it ended gives way.
let calls = 0
/** Stops drawing now (the panel closed, another facet is on show). */
export function stopDrawing() { calls++; running?.cancel() }
// The element as it was when a facet's pictures were drawn, with the same choices: if it reads
// otherwise now, its source changed (a hot reload), so the pictures are drawn again.
const drawnFrom = new Map<string, string>()

/**
 * Draws the picture of every option of a facet not drawn yet. `el` finds the element again (a
 * render may replace it). Resolves once done or stopped; the facet shows its choice again either way.
 */
export async function drawFacet(host: HTMLElement, f: Facet, key: string, el: () => HTMLElement | null, onCover: (on: boolean) => void) {
  // One run at a time: the one stopped finishes (and puts the design back) before this one starts,
  // and of the calls waiting meanwhile only the newest goes on.
  const me = ++calls
  const waited = !!running
  while (running) { running.cancel(); await running.done }
  if (me !== calls) return
  const first = el()
  if (!first || f.kind === 'words') return
  const from = `${key}@${JSON.stringify(choiceOf(host, f))}`
  if (drawnFrom.has(from) && drawnFrom.get(from) !== first.outerHTML) for (let i = 0; i < f.options.length; i++) pictures.delete(`${key}#${i}`)
  drawnFrom.set(from, first.outerHTML)
  const todo = f.options.map((_, i) => i).filter(i => !pictures.has(`${key}#${i}`))
  if (!todo.length) return
  // Capture the currently displayed option first so it needs no state switch or frame wait,
  // unless we waited for a cancelled run (whose passive tweak effect may still be settling).
  const canReuseCurrent = !waited && !options.previewed() && options.comparing() !== host
  if (canReuseCurrent) {
    const curIdx = todo.findIndex(i => options.shows(host, f, i))
    if (curIdx > 0) todo.unshift(todo.splice(curIdx, 1)[0])
  }
  const win = host.ownerDocument.defaultView ?? window
  let stopped = false, finish = () => {}, wakeWait: (() => void) | null = null
  const mine = { cancel: () => { stopped = true; wakeWait?.() }, done: new Promise<void>(r => { finish = r }) }
  // Claimed before anything is awaited, so no other run starts beside it.
  running = mine
  onCover(true)
  still(host, true)
  let mutated = false
  try {
    for (const i of todo) {
      if (stopped) break
      const alreadyShown = canReuseCurrent && !mutated && options.shows(host, f, i)
      if (!alreadyShown) {
        mutated = true
        options.draw(host, f, i)
        await waitShows(host, f, i, () => stopped, fn => { wakeWait = fn })
        if (stopped) break
        await frame(win)
      }
      if (stopped) break
      const now = el()
      const pic = now && now.isConnected ? stillOf(now) : null
      const gone = !now || !now.isConnected || (pic && (!pic.w || !pic.h))
      const got: Picture = pic && !gone ? pic : gone && f.kind === 'toggle' ? 'empty' : 'failed'
      pictures.set(`${key}#${i}`, got)
      latest.set(looseOf(key, i), got)
      bump()
    }
  } finally {
    if (mutated) {
      options.draw(host, null)
      await frame(win)
    }
    still(host, false)
    onCover(false)
    if (running === mine) running = null
    finish()
  }
}
