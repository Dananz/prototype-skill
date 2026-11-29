// The thin line at the top of the screen while the page is away from the dev server: a short
// segment drifts across it, grey while the socket is gone and sky while the page catches up on
// what it missed (src/resume.ts). Once caught up, a full line grows out from the segment, rests
// a beat and fades. Only transform and opacity move, so a phone's compositor runs it without
// laying the page out mid-motion.
import { t } from './i18n'
import type { Sync } from '../src/resume'

const SEG = 0.35
const DRIFT_MS = 1600

export function createSyncBar() {
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.dataset.syncBar = ''
  box.className = 'pointer-events-none fixed inset-x-0 z-[2147483000] h-[2px] overflow-hidden'
  box.style.top = 'env(safe-area-inset-top)'
  box.style.opacity = '0'
  const seg = document.createElement('div')
  seg.className = 'absolute inset-y-0 rounded-full transition-colors duration-500 motion-reduce:transition-none'
  seg.style.cssText = `inset-inline-start: 0; width: ${SEG * 100}%; will-change: transform`
  const fill = document.createElement('div')
  fill.className = 'absolute inset-0 bg-sky-500'
  fill.style.cssText = 'opacity: 0; will-change: transform, opacity'
  box.append(seg, fill)
  const status = document.createElement('span')
  status.className = 'sr-only'
  status.setAttribute('role', 'status')
  document.body.append(box, status)

  let drift: Animation | null = null
  let state: Sync = 'live'
  let settle = 0
  const label = { offline: t('Reconnecting'), syncing: t('Catching up'), done: t('Up to date'), live: '' }
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  // Each fade starts from wherever the last one had the element.
  const fade = (node: HTMLElement, to: number, ms: number, easing = 'ease') => {
    const from = getComputedStyle(node).opacity
    node.getAnimations().filter(a => a.id === 'fade').forEach(a => a.cancel())
    const a = node.animate([{ opacity: from }, { opacity: to }], { duration: still() ? 0 : ms, easing, fill: 'both' })
    a.id = 'fade'
    return a
  }

  function set(next: Sync) {
    if (next === state) return
    state = next
    clearTimeout(settle)
    box.dataset.syncBar = next
    status.textContent = label[next]
    seg.classList.toggle('bg-zinc-400', next === 'offline')
    seg.classList.toggle('dark:bg-zinc-500', next === 'offline')
    seg.classList.toggle('bg-sky-500', next !== 'offline')

    if (next === 'offline' || next === 'syncing') {
      fade(box, 1, 300, 'ease-out')
      fill.getAnimations().forEach(a => a.cancel())
      fade(seg, 1, 200)
      if (still()) {
        drift?.cancel()
        drift = null
        seg.style.width = '100%'
        return
      }
      seg.style.width = `${SEG * 100}%`
      if (drift?.playState !== 'running') {
        // From the start side across and out the far side, mirrored for right to left.
        const dir = getComputedStyle(box).direction === 'rtl' ? 1 : -1
        drift = seg.animate(
          [{ transform: `translateX(${dir * 100}%)` }, { transform: `translateX(${-dir * (1 / SEG) * 100}%)` }],
          { duration: DRIFT_MS, iterations: Infinity, easing: 'cubic-bezier(.45,.05,.55,.95)' },
        )
      }
      return
    }

    if (next === 'done') {
      // The full line grows from the segment's middle, the segment dissolving into it.
      const w = box.clientWidth, r = box.getBoundingClientRect(), q = seg.getBoundingClientRect()
      const middle = Math.min(w, Math.max(0, q.left - r.left + q.width / 2))
      fill.style.transformOrigin = `${middle}px 50%`
      fill.animate(
        [{ transform: `scaleX(${SEG})`, opacity: 0 }, { transform: `scaleX(${SEG * 1.4})`, opacity: 1, offset: 0.15 }, { transform: 'scaleX(1)', opacity: 1 }],
        { duration: still() ? 0 : 750, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' },
      )
      fade(seg, 0, 220)
      // However short the catch-up was, the line comes up whole, rests, then fades.
      const from = getComputedStyle(box).opacity
      box.getAnimations().filter(a => a.id === 'fade').forEach(a => a.cancel())
      box.animate(still()
        ? [{ opacity: 1 }, { opacity: 1 }]
        : [{ opacity: from }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.63 }, { opacity: 0, easing: 'cubic-bezier(.4,0,.6,1)' }],
      { duration: 1500, fill: 'both' }).id = 'fade'
      settle = window.setTimeout(() => set('live'), 1550)
      return
    }

    // Live: fade what is left, then stop the drift once nothing shows.
    const hide = fade(box, 0, 250)
    hide.finished.then(() => {
      if (state !== 'live') return
      hide.cancel()
      drift = null
      seg.getAnimations().forEach(a => a.cancel())
      fill.getAnimations().forEach(a => a.cancel())
    }, () => {})
  }

  return { set }
}
