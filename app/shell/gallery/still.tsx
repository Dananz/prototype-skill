// A design's page as a picture, for a gallery card.
import { useEffect, useState } from 'react'
import type { Variant } from '../shell'
import { remoteImage, wakeLazy } from '../remote-image'

type Mount = (el: HTMLElement, component: unknown) => () => void
// A gallery card shows its page as a still, once its entrance settled, instead of the live page: a page
// full of live designs loads every one of them and keeps them all animating. The dev server takes them
// in headless Chrome (app/stills.mjs), at the screen's own size and 2x, with a small one for a card, and
// keeps them on disk until its prototype's files change. Where the server can't (no Chrome) the page
// takes them itself, one at a time, in a hidden box of the card's frame.
type Shot = { url: string; thumb?: string }
// A still asked for again while it waits follows the latest asker: whether it's still wanted.
type Ask = { job: Promise<Shot | null>; wanted: () => boolean }
const stills = new Map<string, Shot>(), latest = new Map<string, Shot>(), asked = new Map<string, Ask>()
type Served = { url?: string; thumb?: string; error?: string }
// Different edit stamps can share one server capture. Each request still has its own deadline.
type Waiter = (result: Served) => void
const heard = new Map<string, Set<Waiter>>()
if (import.meta.hot) import.meta.hot.on('proto:still', (d: Served & { hash: string }) => heard.get(d.hash)?.forEach(finish => finish(d)))
let noServer = !import.meta.hot
/** The server's still of a route, once it's taken; null where the server takes none. */
async function served(route: string, w: number, h: number, theme: string): Promise<Served | null> {
  if (noServer) return null
  try {
    const r = await fetch('/__proto/still', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ route, w: Math.round(w), h: Math.round(h), theme }) })
    if (!r.ok) { if (r.status === 404 || r.status === 405) noServer = true; return null }
    const d = await r.json() as Served & { hash: string; pending?: boolean; unavailable?: boolean }
    if (d.unavailable) { noServer = true; return null }
    if (!d.pending) return d
    return await new Promise<Served>(ok => {
      const waiters = heard.get(d.hash) ?? new Set<Waiter>()
      const finish: Waiter = result => {
        if (!waiters.delete(finish)) return
        clearTimeout(timer)
        if (!waiters.size) heard.delete(d.hash)
        ok(result)
      }
      const timer = setTimeout(() => finish({ error: 'took too long' }), 30_000)
      waiters.add(finish)
      heard.set(d.hash, waiters)
    })
  } catch { return null }
}
// The stills waiting: up to three in flight at once (three server tabs, or three in-tab loads/settles
// with rasterization serialized so static shares stay responsive without stalling sequentially).
const CONCURRENCY = 3
const waiting: { run: () => Promise<void> }[] = []
let taking = 0
async function pump() {
  if (taking >= CONCURRENCY) return
  taking++
  try {
    while (waiting.length) await waiting.shift()!.run()
  } finally { taking-- }
}
const SETTLE_GRACE = 250, SETTLE_QUIET = 60, SETTLE_MAX = 3000
/** A still the page takes itself is given up after this, so a design that hangs holds up none behind it. */
const TAKE_MS = 20_000, CAPTURE_MS = 12_000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const frame = () => new Promise<void>(r => requestAnimationFrame(() => r()))
/** At most `ms` of waiting on `p`. */
const most = (p: Promise<unknown>, ms = 2000) => Promise.race([p, sleep(ms)])
// Serialize domToCanvas on the main thread so parallel in-tab loads/settles never spike canvas memory
// or compete for main-thread rasterization. Each capture gets its own timeout after acquiring the slot,
// so one hung card never exhausts the deadline of healthy cards waiting behind it.
let captureTail: Promise<unknown> = Promise.resolve()
function serializeCapture<T>(fn: () => Promise<T>): Promise<T> {
  const prev = captureTail
  let release!: () => void
  captureTail = new Promise<void>(r => { release = r })
  const run = prev.then(fn)
  run.finally(() => release()).catch(() => {})
  return run
}
/** Smart settle for in-tab capture: observes DOM mutations across the full box subtree, waits for mount,
 *  stylesheets, fonts and decoded images in parallel, a brief grace floor for delayed reveals, and until
 *  finite CSS/WAAPI animations and script-driven mutations stay quiet for SETTLE_QUIET ms. */
async function settle(box: HTMLElement) {
  const t0 = performance.now()
  let lastChange = t0
  const obs = new MutationObserver(() => { lastChange = performance.now() })
  obs.observe(box, { subtree: true, childList: true, attributes: true, characterData: true })
  try {
    await frame()
    while (!box.firstElementChild && performance.now() - t0 < 500) await frame()
    await frame()
    wakeLazy(box)
    const pendingSheets = [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')].filter(l => !l.sheet)
    const waitFonts = (pendingSheets.length
      ? Promise.all(pendingSheets.map(l => new Promise<void>(r => { l.addEventListener('load', () => r(), { once: true }); l.addEventListener('error', () => r(), { once: true }); setTimeout(r, 2000) }))).then(frame)
      : Promise.resolve()
    ).then(() => most(document.fonts.ready))
    const waitImgs = most(Promise.all([...box.querySelectorAll('img')].map(i => i.decode().catch(() => {}))))
    await Promise.all([waitFonts, waitImgs])
    while (performance.now() - t0 < SETTLE_MAX) {
      const now = performance.now()
      const moving = box.getAnimations({ subtree: true }).some(a => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity)
      if (moving) lastChange = now
      if (now - t0 >= SETTLE_GRACE && now - lastChange >= SETTLE_QUIET) break
      await frame()
    }
    await frame()
  } finally { obs.disconnect() }
}
function stillOf(key: string, route: string, v: Variant, w: number, h: number, scale: number, mount: Mount, wanted: () => boolean): Promise<Shot | null> {
  const had = asked.get(key)
  if (had) { had.wanted = wanted; return had.job }
  let done: (u: Shot | null) => void = () => {}
  const job = new Promise<Shot | null>(r => { done = r })
  const take = async (): Promise<Shot | null> => {
    if (!ask.wanted()) { asked.delete(key); return null }
    const dark = document.documentElement.classList.contains('dark')
    const got = await served(route, w, h, dark ? 'dark' : 'light')
    if (got?.url) { const shot = { url: got.url, thumb: got.thumb }; stills.set(key, shot); latest.set(route, shot); return shot }
    if (got?.error && !ask.wanted()) { asked.delete(key); return null }
    const box = document.createElement('div')
    box.dataset.mount = ''; box.dataset.galleryCapture = ''; box.inert = true; box.dir = 'ltr'
    if (v.theme) box.dataset.protoTheme = v.theme
    box.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;overflow:hidden;opacity:0;pointer-events:none;contain:strict;z-index:-1`
    document.body.append(box)
    let off: (() => void) | null = null
    try {
      const prepLate = sleep(TAKE_MS).then((): never => { throw new Error('took too long') })
      prepLate.catch(() => {}) // a still taken in time leaves it unheard
      const screenshotMod = import('modern-screenshot')
      screenshotMod.catch(() => {})
      off = mount(box, await Promise.race([v.load(), prepLate]))
      await Promise.race([settle(box), prepLate])
      if (!ask.wanted()) { asked.delete(key); return null }
      const { domToCanvas } = await Promise.race([screenshotMod, prepLate])
      const canvas = await serializeCapture(async () => {
        if (!ask.wanted()) return null
        wakeLazy(box)
        const captureLate = sleep(CAPTURE_MS).then((): never => { throw new Error('capture took too long') })
        captureLate.catch(() => {})
        return await Promise.race([domToCanvas(box, {
          scale, width: w, height: h, backgroundColor: dark ? '#09090b' : '#ffffff',
          style: { opacity: '1', position: 'static', zIndex: 'auto' }, drawImageInterval: 0, timeout: 8000, fetchFn: remoteImage,
          filter: n => !(n.nodeType === 1 && (n as Element).matches('[data-proto-ui], vite-error-overlay')),
        }), captureLate])
      })
      if (!canvas) { asked.delete(key); return null }
      const blobLate = sleep(CAPTURE_MS).then((): never => { throw new Error('encode took too long') })
      blobLate.catch(() => {})
      const blob = await Promise.race([new Promise<Blob | null>(r => canvas.toBlob(r, 'image/webp', 0.9)), blobLate])
      if (!blob) throw new Error('no still')
      const shot = { url: URL.createObjectURL(blob) }
      stills.set(key, shot); latest.set(route, shot)
      return shot
    } catch { asked.delete(key); return null }
    finally { try { off?.() } catch { /* gone */ } box.remove() }
  }
  const ask: Ask = { job, wanted }
  waiting.push({ run: () => take().then(done, () => done(null)) })
  asked.set(key, ask)
  while (taking < CONCURRENCY && waiting.length) void pump()
  return job
}
export function Still({ v, route, w, h, size, want, stamp, mount }: { v: Variant | undefined; route: string; w: number; h: number; size: number; want: boolean; stamp: string; mount: Mount }) {
  // Taken in the tab: sharp at the card's size, on this screen.
  const scale = Math.round(Math.min(2, devicePixelRatio || 1) * size * 100) / 100
  const key = `${route}|${stamp}|${noServer ? scale : `${Math.round(w)}x${Math.round(h)}`}|${document.documentElement.classList.contains('dark') ? 'dark' : 'light'}`
  // The last still of this route shows while a new one is taken.
  const [shot, setShot] = useState<Shot | null>(() => stills.get(key) ?? latest.get(route) ?? null)
  useEffect(() => {
    const have = stills.get(key)
    if (have) { setShot(have); return }
    if (!want || !v) return
    let gone = false
    stillOf(key, route, v, w, h, scale, mount, () => !gone).then(u => { if (!gone && u) setShot(u) })
    return () => { gone = true }
  }, [key, want, v, mount]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!shot) return null
  return <img data-gallery-still src={shot.thumb ?? shot.url} alt="" draggable={false} decoding="async" className="pointer-events-none absolute inset-0 h-full w-full object-cover object-top" />
}
