import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { rel, scaleOf, seeThrough, zoomOf } from '../comments/dom'
import { Glide } from '../comments/inspect'
import { follow } from '../comments/follow'
import type { Box } from '../comments/types'
import { portaled } from '../portals'
import { listen } from '../quiet'
import { Ph } from '../tree/row'
import { rtl, t } from '../i18n'
import { useCatalog, type Token } from './data'
import { propertyRow, usePanel } from './panel'
import { Swatch } from './colors'

const round = (n: number) => Math.round(n * 10) / 10
const sides = ['Top', 'Right', 'Bottom', 'Left']
const names = [t('Margin'), t('Border'), t('Padding'), t('Content')]
const fills = ['#efa65555', '#faca4977', '#46c88d55', '#3ea3fc44']
const chip = 'absolute rounded bg-rose-600 px-1 text-[10px] font-semibold leading-4 whitespace-nowrap text-white tabular-nums'
type Guide = { x: number; y: number; length: number; vertical: boolean }

// Coordinates are screen pixels. Labels are unscaled CSS pixels inside the design.
function guides(a: Box, b: Box): Guide[] {
  const out: Guide[] = []
  const axis = (lo: number, hi: number, start: number, end: number, other: number, vertical: boolean) => {
    const line = (u: number, v: number) => {
      if (Math.abs(v - u) < 0.5) return
      const at = Math.min(u, v)
      out.push({ x: vertical ? other : at, y: vertical ? at : other, length: Math.abs(v - u), vertical })
    }
    if (hi <= start) line(hi, start)
    else if (end <= lo) line(end, lo)
    else { line(lo, start); line(hi, end) }
  }
  axis(a.x, a.x + a.w, b.x, b.x + b.w, a.y + a.h / 2, false)
  axis(a.y, a.y + a.h, b.y, b.y + b.h, a.x + a.w / 2, true)
  return out
}

function measure(el: Element, other: Element | null, layer: HTMLElement) {
  const box = rel(el, layer), scale = scaleOf(el) * zoomOf(el as HTMLElement) || 1
  const style = el.ownerDocument.defaultView!.getComputedStyle(el)
  const edges = ['margin', 'border', 'padding'].map(key => sides.map(side => {
    const k = key + side + (key === 'border' ? 'Width' : '')
    return parseFloat(style[k as keyof CSSStyleDeclaration] as string) || 0
  }))
  const width = round(box.w / scale), height = round(box.h / scale)
  const sum = (i: number) => edges[1][i] + edges[2][i]
  const content = [Math.max(0, round(width - sum(1) - sum(3))), Math.max(0, round(height - sum(0) - sum(2)))]
  const target = other && other !== el ? other : el.parentElement
  const ref = target && rel(target, layer)
  const { display, gap, padding, margin, borderRadius, fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, color, backgroundColor } = style
  const border = [style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor].find((_, i) => edges[1][i] > 0)
  return { box, scale, edges, content, tag: el.tagName.toLowerCase(), width, height, ref, lines: ref ? guides(box, ref) : [],
    layout: [display, gap, padding, margin, borderRadius], type: [fontFamily, fontSize, fontWeight, lineHeight, letterSpacing],
    colors: [color, backgroundColor, border] }
}
type Reading = ReturnType<typeof measure>

function Overlay({ data, highlight }: { data: Reading; highlight: number }) {
  const { edges, scale, lines, ref } = data
  const zone = (i: 0 | 1 | 3) => {
    const e = (edges[i] ?? []).map(n => n * scale)
    const inset = i ? edges[i - 1].map(n => n * scale) : e.map(n => -n)
    return <div className="absolute" style={{
      inset: (i === 1 ? [0, 0, 0, 0] : inset).map(n => n + 'px').join(' '),
      borderStyle: 'solid', borderWidth: e.map(n => Math.max(n, 0) + 'px').join(' ') || 0,
      borderColor: fills[i], background: i === 3 ? fills[i] : undefined,
      outline: highlight === i ? '2px solid #0284c7' : undefined,
    }} />
  }
  return <>
    {ref && <div className="absolute border border-dashed border-rose-500/65" style={{ left: ref.x, top: ref.y, width: ref.w, height: ref.h }} />}
    <Glide item={data} pad={0} className="outline outline-sky-500">{() => <>
      {zone(0)}{zone(1)}
      <div data-inspect-box className="absolute" style={{ inset: edges[1].map(n => n * scale + 'px').join(' ') }}>
        <div className="absolute inset-0 border-solid" style={{ borderWidth: edges[2].map(n => n * scale + 'px').join(' '), borderColor: fills[2], outline: highlight === 2 ? '2px solid #059669' : undefined }} />
        {zone(3)}
        {edges[2].map((n, i) => n * scale >= 10 && <span key={i} className="absolute -translate-x-1/2 -translate-y-1/2 rounded-sm bg-emerald-950/85 px-0.5 text-[9px] leading-3 text-white" style={{
          left: i === 1 ? 'calc(100% - ' + n * scale / 2 + 'px)' : i === 3 ? n * scale / 2 : '50%',
          top: i === 2 ? 'calc(100% - ' + n * scale / 2 + 'px)' : i === 0 ? n * scale / 2 : '50%',
        }}>{round(n)}</span>)}
      </div>
      <span className="absolute bottom-full left-0 mb-1 rounded bg-sky-700 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-white">{data.width} × {data.height}</span>
    </>}</Glide>
    {lines.map(({ x, y, vertical, length }, i) => <div key={i} data-guide className="absolute bg-rose-500" style={{ left: x, top: y, width: vertical ? 1 : length, height: vertical ? length : 1 }}>
      <span className={chip} style={{ left: vertical ? 5 : '50%', top: vertical ? '50%' : 10, transform: vertical ? 'translateY(-50%)' : 'translateX(-50%)' }}>{round(length / scale)} px</span>
    </div>)}
  </>
}

function Readout({ data, tokens, highlight }: { data: Reading; tokens: Token[]; highlight(i: number): void }) {
  const rows = (labels: string[], values: string[]) => labels.map((label, i) => <div key={label} dir="ltr" className={propertyRow}>
    <span className="shrink-0 text-zinc-500">{label}</span><span dir="ltr" className="min-w-0 truncate font-medium" title={values[i]}>{values[i]}</span>
  </div>)
  const diagram = (i: number) => <div key={i} dir="ltr" className="relative rounded-md p-[18px] text-center text-[10px] tabular-nums outline-1 outline-black/10 hover:outline-sky-600"
    style={{ background: ['#fae2c6', '#faeebd', '#c5eeda', '#c8e5fd'][i], color: '#263448' }}
    onPointerOver={e => { e.stopPropagation(); highlight(i) }}>
    <button aria-label={names[i]} onClick={() => highlight(i)} onFocus={() => highlight(i)} className="absolute start-1.5 top-0.5 rounded px-0.5 font-medium">{names[i]}</button>
    {data.edges[i]?.map((n, j) => <span key={j} className={'absolute ' + ['top-0.5 left-1/2 -translate-x-1/2', 'right-1 top-1/2 -translate-y-1/2', 'bottom-0.5 left-1/2 -translate-x-1/2', 'left-1 top-1/2 -translate-y-1/2'][j]}>{round(n)}</span>)}
    {i < 3 ? diagram(i + 1) : <b className="text-xs">{data.content.join(' × ')}</b>}
  </div>
  return <div className="divide-y divide-zinc-500/15 text-xs [&>section]:space-y-1.5 [&>section]:px-4 [&>section]:py-3 [&_h3]:mb-2 [&_h3]:text-start [&_h3]:font-semibold">
    <section onPointerLeave={() => highlight(-1)} onBlur={() => highlight(-1)}><h3>{t('Box model')}</h3>{diagram(0)}</section>
    <section><h3>{t('Layout and spacing')}</h3>
      {rows([t('Size'), t('Display'), t('Gap'), t('Padding'), t('Margin'), t('Radius')], [data.width + ' × ' + data.height, ...data.layout])}
    </section>
    <section><h3>{t('Typography')}</h3>{rows([t('Font'), t('Font size'), t('Font weight'), t('Line height'), t('Letter spacing')], data.type)}</section>
    <section><h3>{t('Colors and tokens')}</h3>{[t('Text'), t('Background'), t('Border')].map((label, i) => {
      const value = data.colors[i]
      return value && <div key={label} dir="ltr" className={propertyRow}><span className="text-zinc-500">{label}</span><Swatch value={value} tokens={tokens} /></div>
    })}</section>
  </div>
}

function Inspector({ open, exited, mount, layer, id, close }: { open: boolean; exited(): void; mount(): HTMLElement | null; layer: HTMLElement; id: string; close(): void }) {
  const ref = usePanel(open, exited)
  const [data, show] = useState<Reading | null>(null)
  const [highlight, mark] = useState(-1)
  const { apps } = useCatalog(true)
  const tokens = id ? apps?.find(a => a.entries.some(e => e.id === id))?.tokens : apps?.flatMap(a => a.tokens)
  useEffect(() => {
    if (!open) return
    let fixed: Element | null = null, hover: Element | null = null, last = '', doc: Document | undefined
    let controller = new AbortController()
    const event = (e: MouseEvent) => {
      const m = mount(), target = e.target as Element | null
      if (!m || !target?.closest || target.closest('[data-live-inspect]')) return
      if (target.ownerDocument !== m.ownerDocument || target.closest('script,style,link,vite-error-overlay') || (!m.contains(target) && !portaled(target))) {
        if (e.type === 'pointermove' && hover) { hover = null; follower.wake() }
        return
      }
      const el = seeThrough(target.ownerDocument, e.clientX, e.clientY, target) ?? target
      if (e.type !== 'pointermove') { e.preventDefault(); e.stopImmediatePropagation() }
      if (e.type === 'pointerdown') fixed = fixed === el ? null : el
      hover = el
      follower.wake()
    }
    const bind = (d?: Document) => {
      if (doc === d) return
      doc = d
      controller.abort()
      controller = new AbortController()
      for (const win of new Set([window, d?.defaultView])) if (win) {
        for (const k of ['pointermove', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu']) {
          listen(win, k, event as EventListener, { capture: true, signal: controller.signal })
        }
      }
    }
    const follower = follow({ mount, layer }, {
      on: () => [fixed, hover].filter((el): el is Element => !!el),
      measure: () => {
        bind(mount()?.ownerDocument)
        if (!fixed?.isConnected) fixed = null
        if (!hover?.isConnected) hover = null
        const el = fixed ?? hover
        const next = el && measure(el, hover, layer)
        const key = JSON.stringify(next)
        if (key === last) return false
        last = key; show(next); return true
      },
    })
    return () => { controller.abort(); follower.stop() }
  }, [mount, layer, open])
  const avoid = data && (rtl ? data.box.x < 330 : data.box.x + data.box.w > innerWidth - 330)
  const above = data && data.box.y > innerHeight / 2
  return <>
    {open && data && <div dir="ltr"><Overlay data={data} highlight={highlight} /></div>}
    <div data-catalog-shade inert={!open} className="absolute inset-0 bg-black/5 sm:hidden dark:bg-black/15" />
    <aside ref={ref} inert={!open} data-inspect-panel data-at-start={avoid || undefined} data-above={above || undefined} className={'pointer-events-auto absolute z-30 max-h-[calc(100dvh-102px)] w-[292px] overflow-auto overscroll-contain border-zinc-500/20 bg-[var(--desk-card)] text-zinc-900 shadow-xl dark:text-white max-sm:left-0 max-sm:w-full max-sm:max-h-[32dvh] sm:top-[76px] sm:rounded-2xl sm:border ' + (avoid ? 'sm:start-4 ' : 'sm:end-4 ') + (above ? 'max-sm:top-0 max-sm:rounded-b-2xl max-sm:border-b' : 'max-sm:bottom-0 max-sm:rounded-t-2xl max-sm:border-t')}>
      <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-zinc-500/15 bg-[var(--desk-card)] ps-4 pe-2 py-2">
        <h2 className="text-sm font-semibold">{t('Inspect')}</h2><bdi className="text-xs text-sky-600">{data?.tag}</bdi>
        <button onClick={close} title={t('Exit Inspect')} aria-label={t('Exit Inspect')} className="ms-auto grid size-7 place-items-center rounded-lg hover:bg-zinc-500/10"><Ph name="x" /></button>
      </div>
      {data ? <Readout data={data} tokens={tokens ?? []} highlight={mark} /> : <p className="p-4 text-xs text-zinc-500">{t('Select an element, then hover another to measure the distance.')}</p>}
    </aside>
  </>
}

// Keep the same root during exit so another toggle can reverse the slide.
// The zone supplies the live phone bar inset, including its folded height.
export function createInspector(zone: HTMLElement, mount: () => HTMLElement | null, close: () => void) {
  const layer = document.createElement('div')
  layer.dataset.liveInspect = ''
  layer.className = 'pointer-events-none fixed inset-0 z-[300] overflow-hidden max-sm:bottom-[var(--stage-inset)]'
  let root: ReturnType<typeof createRoot> | undefined
  let open = false
  const exited = () => {
    if (open) return
    root?.unmount()
    root = undefined
    layer.remove()
  }
  return (id: string | null) => {
    open = id !== null
    if (!root && !open) return
    if (!root) { zone.append(layer); root = createRoot(layer) }
    root.render(<Inspector open={open} exited={exited} mount={mount} layer={layer} id={id ?? ''} close={close} />)
  }
}
