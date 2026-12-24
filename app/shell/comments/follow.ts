// Keeps what the comment layer draws over the design (pins, outlines) in step with it, without
// looking at it every frame. Something has to say the design may have moved: a scroll, a change to
// the page, a size, a load, the pointer or the focus reaching something (a :hover style). Then
// everything followed is measured once, in the next frame, which for a scroll is the same one the
// design moves in. While an animation is moving it, it is measured every frame until that ends.
//
// What no event tells (a script starting an animation on nothing else's account, a rule put in a
// stylesheet, the frame of a device view loading another page) is caught by a look every SLOW_MS.
import type { Host } from './ctx'
import { frameOf, measured } from './dom'
import { listen } from '../quiet'

/** `measure` reads where things are now and says whether anything moved; `on` is the elements it read. */
export type Follower = { measure: () => boolean; on: () => Element[] }

const SLOW_MS = 1000
/** With no design there yet (a frame still loading), as often as the view itself looks (view/frame.ts). */
const WAITING_MS = 250
/** An animation with longer than this to go is only kept up with while it moves what is followed. */
const LONG_MS = 3000
/** Frames with nothing moved before that is taken as it not doing so. */
const CALM = 20

const EVENTS = ['scroll', 'load', 'toggle', 'input', 'change', 'focusin', 'focusout', 'pointerover', 'pointerout', 'pointerdown', 'pointerup', 'pointercancel', 'fullscreenchange',
  'transitionrun', 'transitionstart', 'transitionend', 'transitioncancel', 'animationstart', 'animationend', 'animationcancel']

// What an animation can move, from the properties in it: nothing (a colour), its own element and
// what is in it (a transform), or anything on the page (a height).
const PAINT = /color|shadow|filter|radius|^background|^outline|^stroke|^fill|^mask|^zIndex|^cursor|^willChange/i
const OWN = /^(transform|translate|rotate|scale|opacity|visibility|perspective|offset[A-Z]|clipPath)/
type Reach = 'none' | 'fade' | 'own' | 'all'
const reaches = new WeakMap<KeyframeEffect, Reach>()
function reachOf(e: KeyframeEffect): Reach {
  let r = reaches.get(e)
  if (!r) {
    const props = new Set(e.getKeyframes().flatMap(k => Object.keys(k)).filter(k => !['offset', 'computedOffset', 'easing', 'composite'].includes(k) && !PAINT.test(k)))
    r = !props.size ? 'none' : [...props].every(p => OWN.test(p)) ? (props.size === 1 && props.has('opacity') ? 'fade' : 'own') : 'all'
    reaches.set(e, r)
  }
  return r
}

type Engine = { add: (f: Follower) => void; drop: (f: Follower) => void; wake: () => void }
type MeasurementHost = Pick<Host, 'layer' | 'mount'>
const engines = new WeakMap<MeasurementHost, Engine>()

function engineOf(host: MeasurementHost): Engine {
  const had = engines.get(host)
  if (had) return had
  const followers = new Set<Follower>()
  /** The documents listened to (this page's, and a device view's frame's), each with its undoing. */
  const docs = new Map<Document, { size: (els: Set<Element>) => void; stop: () => void }>()
  let raf = 0, slow = 0, calm = 0
  let followed: Element[] = []

  const wake = () => { if (!raf && followers.size) raf = requestAnimationFrame(frame) }
  // What the layer draws is drawn from here: its own changes are never news.
  const ours = (t: EventTarget | null) => !!t && (t as Node).nodeType !== undefined && host.layer.contains(t as Node)

  function open(d: Document) {
    const w = d.defaultView as (Window & typeof globalThis) | null
    if (!w) return
    const changed = new w.MutationObserver(recs => { if (recs.some(r => !ours(r.target))) wake() })
    const all = { childList: true, subtree: true, attributes: true, characterData: true }
    if (d === document) {
      // Of this page, the stage, and what restyles it. The rest only moves the design by moving the layer.
      changed.observe(host.layer.parentElement!, all)
      changed.observe(d.documentElement, { attributes: true })
      changed.observe(d.head, all)
    } else changed.observe(d, all)
    const sized = new w.ResizeObserver(wake), sizes = new Set<Element>()
    const on = (e: Event) => {
      if (ours(e.target)) return
      // A new one has yet to show whether it moves anything.
      if (e.type === 'animationstart' || e.type === 'transitionrun' || e.type === 'transitionstart') calm = 0
      wake()
    }
    for (const t of EVENTS) listen(d, t, on, { capture: true, passive: true })
    w.addEventListener('resize', wake)
    d.fonts?.addEventListener('loadingdone', wake)
    docs.set(d, {
      size(els) {
        for (const el of sizes) if (!els.has(el)) { sized.unobserve(el); sizes.delete(el) }
        for (const el of els) if (el.ownerDocument === d && !sizes.has(el)) { sized.observe(el); sizes.add(el) }
      },
      stop() {
        changed.disconnect(); sized.disconnect()
        for (const t of EVENTS) d.removeEventListener(t, on, true)
        w.removeEventListener('resize', wake)
        d.fonts?.removeEventListener('loadingdone', wake)
      },
    })
  }

  /** Measures everything once, then listens to where it now is. */
  function look() {
    let moved = false
    const mount = host.mount()
    measured(() => { for (const f of [...followers]) if (f.measure()) moved = true })
    if (!followers.size) return
    calm = moved ? 0 : calm + 1
    followed = [...followers].flatMap(f => f.on())
    const want = new Set<Document>([document])
    if (mount) want.add(mount.ownerDocument)
    for (const [d, o] of docs) if (!want.has(d)) { o.stop(); docs.delete(d) }
    for (const d of want) if (!docs.has(d)) open(d)
    // A size changing anywhere around a target can move it: a part beside it that grew.
    const els = new Set<Element>([host.layer])
    const around = (el: Element | null) => { for (let e = el; e && !els.has(e); e = e.parentElement) els.add(e) }
    for (const el of mount ? [...followed, mount] : followed) { around(el); around(frameOf(el)) }
    for (const o of docs.values()) o.size(els)
    clearTimeout(slow)
    slow = window.setTimeout(wake, mount ? SLOW_MS : WAITING_MS)
  }

  /** Whether an animation is moving, or may be moving, something followed. */
  function moving() {
    if (!followed.length) return false
    const inside = new Set(followed.flatMap(el => [el, frameOf(el)]).filter((e): e is Element => !!e))
    const holds = (t: Element) => { for (const e of inside) if (t.contains(e)) return true; return false }
    for (const d of docs.keys()) for (const a of d.getAnimations()) {
      const e = a.effect as KeyframeEffect | null, t = e?.target
      // One on a scroll's timeline runs for as long as it is there, and moves only with a scroll.
      if (a.playState !== 'running' || !a.playbackRate || a.timeline !== d.timeline || !e || !t || ours(t)) continue
      const reach = reachOf(e)
      if (reach === 'none') continue
      const mine = !e.pseudoElement && holds(t)
      if (reach !== 'all' && !mine) continue
      const time = e.getComputedTiming(), left = Number(time.endTime) - Number(time.localTime ?? 0)
      if (left <= LONG_MS) return true
      // One that goes on (a spinner, a pulse, a ticker): only for as long as it moves something.
      if (reach !== 'fade' && (mine || calm < CALM)) return true
    }
    return false
  }

  function frame() {
    raf = 0
    look()
    if (moving()) wake()
  }

  const engine: Engine = {
    wake,
    add(f) { followers.add(f); calm = 0; look(); wake() },
    drop(f) {
      followers.delete(f)
      if (followers.size) return
      cancelAnimationFrame(raf); clearTimeout(slow)
      raf = 0; followed = []
      for (const o of docs.values()) o.stop()
      docs.clear()
    },
  }
  engines.set(host, engine)
  return engine
}

/** Measures `f` now, and again whenever the design may have moved, until `stop`. `wake` measures in the next frame. */
export function follow(host: MeasurementHost, f: Follower) {
  const e = engineOf(host)
  e.add(f)
  return { wake: e.wake, stop: () => e.drop(f) }
}
