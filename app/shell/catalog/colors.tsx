import { portaled } from '../portals'
import type { Token } from './data'

// Let the browser resolve hex, rgb, hsl and wide gamut colors to the same sRGB bytes.
const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
const cache = new Map<string, string>()
export function colorValue(value: string) {
  if (cache.has(value)) return cache.get(value)!
  if (!paint || !CSS.supports('color', value) || value.includes('var(')) return value
  paint.clearRect(0, 0, 1, 1)
  paint.fillStyle = value
  paint.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data
  const hex = '#' + [r, g, b, ...(a === 255 ? [] : [a])].map(n => n.toString(16).padStart(2, '0')).join('')
  cache.set(value, hex)
  return hex
}

export function palette(host: HTMLElement, tokens: Token[], prior: Set<Element>) {
  const values = new Set<string>(), metrics = new Set<string>()
  const app = host.querySelector('.app')
  const roots = [app, ...[...document.body.children].filter(el => !prior.has(el) && portaled(el) && !el.matches('script,style,link,vite-error-overlay'))]
  let visible = false
  for (const root of roots) for (const el of root ? [root, ...root.querySelectorAll('*')] : []) {
    const s = getComputedStyle(el)
    if (!el.getClientRects().length || s.visibility === 'hidden' || s.opacity === '0') continue
    const text = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent?.trim())
    if ((el !== app || text) && el.getBoundingClientRect().height > 0) visible = true
    for (const radius of [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomLeftRadius, s.borderBottomRightRadius]) metrics.add('radius:' + radius)
    for (const length of [s.rowGap, s.columnGap, s.marginTop, s.marginRight, s.marginBottom, s.marginLeft, s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft]) metrics.add('spacing:' + length)
    if (text) { metrics.add('font:' + s.fontFamily); metrics.add('text:' + s.fontSize) }
    values.add(s.backgroundColor)
    if (text) values.add(s.color)
    if (parseFloat(s.borderTopWidth)) values.add(s.borderTopColor)
    if (el instanceof SVGElement) { values.add(s.fill); values.add(s.stroke) }
  }
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const matches = tokens.filter(t => {
    const v = /^[\d.]+rem$/.test(t.value) ? parseFloat(t.value) * rem + 'px' : t.value
    return t.kind !== 'color' && parseFloat(v) !== 0 && metrics.has(t.kind + ':' + v)
  })
  const colors = [...new Set([...values].filter(v => v && v !== 'none').map(colorValue))].filter(v => v !== '#00000000')
  return { visible, colors, matches }
}

export function Swatch({ value, tokens }: { value: string; tokens: Token[] }) {
  const hex = colorValue(value)
  const match = tokens.filter(t => t.kind === 'color' && colorValue(t.value) === hex)
  const token = match.find(t => !!t.dark === document.documentElement.classList.contains('dark')) ?? match[0]
  return <span dir="ltr" className="flex min-w-0 items-center gap-2 text-left text-xs tabular-nums">
    <span className="size-4 shrink-0 rounded-[5px] border border-zinc-500/25" style={{ backgroundColor: value }} />
    <span className="flex min-w-0 flex-wrap gap-x-1.5">{token && <span className="break-all font-medium">{token.name}</span>}<span className="whitespace-nowrap text-zinc-500">{hex}</span></span>
  </span>
}
