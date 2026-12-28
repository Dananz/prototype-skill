// Screenshots: the design captured around an element, and the editor to mark it up
// (Pinpoint's draw modal, cut to the tools that matter: box, arrow, pen, text, numbers).
import { useCallback, useEffect, useRef, useState } from 'react'
import { find, zoomOf, targetMount } from './dom'
import { Icon, MOD, PRIMARY } from './ui'
import type { Target } from './types'
import { listen } from '../quiet'
import { t } from '../i18n'
import { remoteImage, wakeLazy } from '../remote-image'

/** The variant, drawn as it is and cropped to a margin around `target` (to exactly its region, for a dragged-out one), as a PNG data URL. Null when it can't be found. */
export async function capture(mount: HTMLElement | null, target: Target, dark: boolean) {
  mount = targetMount(mount, target)
  const root = (mount?.firstElementChild as HTMLElement | null) ?? mount, el = find(mount, target)
  if (!mount || !root || !el) return null
  const z = zoomOf(mount)
  const r = el.getBoundingClientRect(), o = root.getBoundingClientRect()
  // A root sized to the view (h-full) lets the rest of the design overflow it, scrolled by the shell's frame around
  // the mount: the design reaches as far as the root's scroll size. Drawn only to the root's own box, an element
  // scrolled below the first screen fell outside the picture and came back cut off or as other content.
  const ow = Math.max(o.width / z, root.scrollWidth), oh = Math.max(o.height / z, root.scrollHeight)
  // Twice the pixels, unless that passes what a canvas can hold (about 16k a side in Chrome, less in Safari).
  const scale = Math.min(2, 16000 / Math.max(ow, oh))
  // A region is kept where it is in its element, which may have moved since it was dragged out.
  const g = target.region
  const ex = (r.left - o.left) / z, ey = (r.top - o.top) / z
  const m = g ? 0 : 48
  const x = Math.max(0, g ? ex + g.x - target.rect.x : ex - m), y = Math.max(0, g ? ey + g.y - target.rect.y : ey - m)
  const w = Math.min(ow - x, g ? g.w : r.width / z + m * 2), h = Math.min(oh - y, g ? g.h : r.height / z + m * 2)
  if (w <= 0 || h <= 0) return null
  // Only what falls in the picture is copied: an element wholly outside it, inside a parent also wholly outside it,
  // is left out of the copy. Its parent stays, with its own size (the copy keeps every element's computed size), so
  // nothing that is drawn moves. Copying a whole long page cost most of the time: 1.5-2 s for a page of 56 covers,
  // about 0.45 s this way, the same pixels in the picture.
  const l = o.left + x * z, t = o.top + y * z, rr = l + w * z, b = t + h * z
  const outside = (e: Element) => {
    const q = e.getBoundingClientRect()
    return q.width + q.height > 0 && (q.bottom <= t || q.top >= b || q.right <= l || q.left >= rr)
  }
  const keep = (n: Node) => {
    if (n.nodeType !== 1) return true
    const p = n.parentElement
    return !(p && p !== root && outside(p) && outside(n as Element))
  }
  // Sized explicitly: left to measure the root, it takes its zoomed screen size and draws only that much of the design.
  // Safari and Firefox redraw once per image to fill in images left blank; without a wait between redraws, not 100ms each.
  // Scrolled boxes are drawn scrolled as they are: the crop below uses where things are now, so a box drawn back at its top would put other content under it.
  const { domToCanvas } = await import('modern-screenshot')
  // Every lazy image is woken, not only those in the picture: the library waits for all images under the root to load
  // (before the copy is filtered), and one never started holds it for its whole timeout.
  const sleep = wakeLazy(root)
  const full = await domToCanvas(root, { scale, width: ow, height: oh, backgroundColor: dark ? '#09090b' : '#ffffff', drawImageInterval: 0, fetchFn: remoteImage, filter: keep, timeout: 8000, features: { restoreScrollPosition: true } }).finally(sleep)
  const c = document.createElement('canvas')
  c.width = Math.round(w * scale); c.height = Math.round(h * scale)
  c.getContext('2d')!.drawImage(full, x * scale, y * scale, w * scale, h * scale, 0, 0, c.width, c.height)
  return c.toDataURL('image/png')
}

type Mark = { tool: 'box' | 'arrow' | 'pen' | 'text' | 'num'; color: string; pts: [number, number][]; text?: string; n?: number }
const COLORS = ['#ef4444', '#f59e0b', '#4f46e5', '#18181b']
const TOOLS: { id: Mark['tool']; icon: string; name: string }[] = [
  { id: 'box', icon: 'box', name: t('Box') }, { id: 'arrow', icon: 'arrow', name: t('Arrow') }, { id: 'pen', icon: 'pen', name: t('Pen') },
  { id: 'text', icon: 'text', name: t('Text') }, { id: 'num', icon: 'hash', name: t('Number') },
]
function draw(ctx: CanvasRenderingContext2D, m: Mark, k: number) {
  ctx.strokeStyle = ctx.fillStyle = m.color
  ctx.lineWidth = 3 * k; ctx.lineCap = ctx.lineJoin = 'round'
  const [a, b = a] = [m.pts[0], m.pts.at(-1)!]
  if (m.tool === 'box') { ctx.beginPath(); ctx.roundRect(a[0], a[1], b[0] - a[0], b[1] - a[1], 4 * k); ctx.stroke() }
  if (m.tool === 'pen') { ctx.beginPath(); m.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke() }
  if (m.tool === 'arrow') {
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), h = 14 * k
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(b[0] - h * Math.cos(ang - 0.45), b[1] - h * Math.sin(ang - 0.45)); ctx.lineTo(b[0] - h * Math.cos(ang + 0.45), b[1] - h * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill()
  }
  if (m.tool === 'text' && m.text) {
    ctx.font = `600 ${15 * k}px system-ui, sans-serif`
    const w = ctx.measureText(m.text).width
    ctx.beginPath(); ctx.roundRect(a[0] - 6 * k, a[1] - 15 * k, w + 12 * k, 22 * k, 5 * k); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.fillText(m.text, a[0], a[1] + 1 * k)
  }
  if (m.tool === 'num') {
    ctx.beginPath(); ctx.arc(a[0], a[1], 12 * k, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.font = `700 ${13 * k}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(String(m.n), a[0], a[1] + 0.5 * k); ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'
  }
}

export function ShotEditor({ src, onCancel, onDone }: { src: string; onCancel: () => void; onDone: (url: string) => void }) {
  const cv = useRef<HTMLCanvasElement>(null)
  const img = useRef<HTMLImageElement | null>(null)
  const [marks, setMarks] = useState<Mark[]>([])
  const [tool, setTool] = useState<Mark['tool']>('box')
  const [color, setColor] = useState(COLORS[0])
  const [typing, setTyping] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null)
  const live = useRef<Mark | null>(null)
  const [, force] = useState(0)

  const paint = useCallback(() => {
    const c = cv.current, i = img.current
    if (!c || !i) return
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(i, 0, 0)
    const k = c.width / c.clientWidth
    for (const m of [...marks, ...(live.current ? [live.current] : [])]) draw(ctx, m, k)
  }, [marks])
  useEffect(() => {
    const i = new Image()
    i.onload = () => { img.current = i; const c = cv.current!; c.width = i.naturalWidth; c.height = i.naturalHeight; force(x => x + 1) }
    i.src = src
  }, [src])
  useEffect(paint)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !typing) { e.preventDefault(); e.stopPropagation(); onCancel() }
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); e.stopPropagation(); setMarks(m => m.slice(0, -1)) }
    }
    listen(document, 'keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [onCancel, typing])

  const at = (e: React.PointerEvent): [number, number] => {
    const c = cv.current!, r = c.getBoundingClientRect(), k = c.width / r.width
    return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]
  }
  const down = (e: React.PointerEvent) => {
    const p = at(e)
    if (tool === 'num') { setMarks(m => [...m, { tool, color, pts: [p], n: m.filter(x => x.tool === 'num').length + 1 }]); return }
    if (tool === 'text') { const r = cv.current!.getBoundingClientRect(); setTyping({ x: e.clientX - r.left, y: e.clientY - r.top, cx: p[0], cy: p[1] }); return }
    cv.current!.setPointerCapture(e.pointerId)
    live.current = { tool, color, pts: [p] }
  }
  const move = (e: React.PointerEvent) => { if (!live.current) return; const p = at(e); live.current.pts = tool === 'pen' ? [...live.current.pts, p] : [live.current.pts[0], p]; paint() }
  const up = () => { if (live.current && live.current.pts.length > 1) { const m = live.current; setMarks(x => [...x, m]) } live.current = null }
  const done = () => {
    const c = document.createElement('canvas'), i = img.current!
    c.width = i.naturalWidth; c.height = i.naturalHeight
    const ctx = c.getContext('2d')!; ctx.drawImage(i, 0, 0)
    const k = cv.current!.width / cv.current!.clientWidth
    marks.forEach(m => draw(ctx, m, k))
    onDone(c.toDataURL('image/png'))
  }
  return (
    <div className="pointer-events-auto fixed inset-0 z-[300] grid place-items-center bg-zinc-950/70 p-4" onPointerDown={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-zinc-900 text-white shadow-2xl ring-1 ring-white/10">
        <div className="flex flex-wrap items-center gap-1 border-b border-white/10 p-2">
          {TOOLS.map(t => <button key={t.id} onClick={() => setTool(t.id)} aria-label={t.name} aria-pressed={tool === t.id} className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs ${tool === t.id ? 'bg-white text-zinc-900' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}><Icon name={t.icon} className="size-3.5" /><span className="hidden sm:inline">{t.name}</span></button>)}
          <span className="mx-1 h-5 w-px bg-white/15" />
          {COLORS.map(c => <button key={c} onClick={() => setColor(c)} aria-label={t('Color {c}', { c })} className={`grid size-8 place-items-center rounded-lg ${color === c ? 'bg-white/15' : 'hover:bg-white/10'}`}><span className="size-4 rounded-full ring-1 ring-white/30" style={{ background: c }} /></button>)}
          <button onClick={() => setMarks(m => m.slice(0, -1))} disabled={!marks.length} title={t('Undo · {mod} Z', { mod: MOD })} aria-label={t('Undo')} className="ms-auto grid size-8 place-items-center rounded-lg text-white/70 hover:bg-white/10 disabled:opacity-30"><Icon name="undo" className="size-4" /></button>
        </div>
        <div className="relative min-h-0 flex-1 overflow-auto bg-zinc-800 p-4">
          <div className="relative mx-auto w-fit">
            <canvas ref={cv} onPointerDown={down} onPointerMove={move} onPointerUp={up} className={`block max-h-[52vh] max-w-full touch-none rounded-lg shadow-lg ${tool === 'text' ? 'cursor-text' : 'cursor-crosshair'}`} />
            {typing && <input autoFocus placeholder={t('Type, then Enter')} className="absolute h-7 rounded-md bg-white px-2 text-[13px] [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:text-base text-zinc-900 shadow outline-none ring-2 ring-proto-primary-ring" style={{ left: typing.x, top: typing.y - 14 }}
              onKeyDown={e => { if (e.key === 'Enter') { const v = e.currentTarget.value.trim(); if (v) setMarks(m => [...m, { tool: 'text', color, pts: [[typing.cx, typing.cy]], text: v }]); setTyping(null) } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setTyping(null) } }}
              onBlur={() => setTyping(null)} />}
          </div>
        </div>
        <div className="flex items-center gap-2 border-t border-white/10 p-2 text-xs text-white/50">
          <span className="px-1">{t('Draw on what should change. {mod} Z undoes.', { mod: MOD })}</span>
          <button onClick={onCancel} className="ms-auto h-8 rounded-lg px-3 font-medium text-white/80 hover:bg-white/10">{t('Cancel')}</button>
          <button onClick={done} className={`h-8 rounded-lg px-3 font-semibold ${PRIMARY}`}>{t('Attach')}</button>
        </div>
      </div>
    </div>
  )
}
