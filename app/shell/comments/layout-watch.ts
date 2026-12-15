// Event-driven layout tracking for shell overlays (options, round, copy, selection): replaces
// continuous 60-120 Hz rAF polling with observers and listeners on both the outer shell and a
// device view's iframe, plus bounded rAF bursts while layout-affecting transitions or animations
// are actively moving the design. Idle cost when nothing moves: zero frames per second.
import { frameOf } from './dom'

export type LayoutWatchOptions = {
  /** The design root (`[data-mount]`), in this document or a device-view iframe. */
  stage: HTMLElement
  /** The overlay layer (`host.layer`) that boxes are measured relative to. */
  layer: HTMLElement
  /** Measures and publishes overlay geometry. Called synchronously on start and on each layout event. */
  measure: () => void
  /** Called when DOM, style, or content inside the stage (or document root/head) mutates. */
  onMutate?: () => void
  /** Called on scroll, viewport/layer resize, or device-view zoom. */
  onScrollOrResize?: () => void
  /** Extra outer-document containers whose mutations/transitions affect placement (e.g. `[data-island-host]`). */
  extraRoots?: (HTMLElement | null | undefined)[]
  /** Dynamic elements whose own box resizes should be observed (re-synced on each measurement). */
  observeDynamic?: () => (HTMLElement | null | undefined)[]
  /** External store subscriptions that should trigger a remeasure (e.g. tweaks, copy, options). */
  subscribe?: (trigger: () => void) => (() => void)[]
}

export type LayoutWatch = {
  /** Coalesce a single remeasurement onto the next animation frame. */
  schedule: () => void
  /** Track frames during an active motion, bounded to at most 1500 ms. */
  burst: (durationMs?: number) => void
  /** Disconnect all observers, remove listeners, and cancel pending frames. */
  stop: () => void
}

const MAX_BURST_MS = 1500
const MAX_TRANSITION_MS = 10_000
const SHELL_STAGE_ATTRS = new Set(['data-options-clickable', 'data-copy-on'])
const ROOT_ATTRS = ['class', 'style', 'dir']
const ANCESTOR_ATTRS = ['style', 'class', 'hidden']
const EXTRA_ATTRS = ['style', 'class', 'hidden', 'data-open', 'data-edge-side']
const KEYFRAME_META = new Set(['offset', 'computedOffset', 'easing', 'composite'])

/** CSS properties that only change paint and never move or resize an element's box. */
const NON_LAYOUT_PROPS = new Set([
  'color', 'background-color', 'background-position', 'background-size',
  'border-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'outline-color', 'text-decoration-color', 'column-rule-color',
  'opacity', 'box-shadow', 'text-shadow', 'fill', 'stroke', 'stop-color',
  'caret-color', 'accent-color', 'filter', 'backdrop-filter', 'visibility', 'z-index',
  'backgroundColor', 'backgroundPosition', 'backgroundSize',
  'borderColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor',
  'outlineColor', 'textDecorationColor', 'columnRuleColor',
  'boxShadow', 'textShadow', 'stopColor', 'caretColor', 'accentColor', 'backdropFilter', 'zIndex',
])

const burstListeners = new Set<(el: HTMLElement | null, durationMs: number) => void>()

/** Notify active watchers that an ancestor layer started moving (e.g. liftDesign). */
export function notifyLayoutBurst(el: HTMLElement | null, durationMs = 550) {
  for (const fn of burstListeners) fn(el, durationMs)
}

function isEl(x: unknown): x is HTMLElement {
  return !!x && typeof x === 'object' && (x as Node).nodeType === 1
}

function parseTimeList(value: string): number[] {
  return value.split(',').map(part => {
    const s = part.trim()
    if (s.endsWith('ms')) return parseFloat(s) || 0
    if (s.endsWith('s')) return (parseFloat(s) || 0) * 1000
    return 0
  })
}

function transitionLimitMs(el: Element): number {
  const cs = (el.ownerDocument.defaultView ?? window).getComputedStyle(el)
  const durs = parseTimeList(cs.transitionDuration)
  const delays = parseTimeList(cs.transitionDelay)
  let max = 0
  for (let i = 0; i < Math.max(durs.length, delays.length); i++) {
    const dur = durs[i % durs.length] ?? 0
    const delay = Math.max(0, delays[i % delays.length] ?? 0)
    max = Math.max(max, dur + delay)
  }
  return Math.min(MAX_TRANSITION_MS, Math.max(120, max + 100))
}

function hasLayoutKeyframes(anim: Animation): boolean {
  const keyframes = (anim.effect as KeyframeEffect | null)?.getKeyframes?.()
  if (!keyframes || !keyframes.length) return true
  return keyframes.some(frame =>
    Object.keys(frame).some(k => !KEYFRAME_META.has(k) && !NON_LAYOUT_PROPS.has(k))
  )
}

function animationLimitMs(el: Element, name: string): number {
  const win = el.ownerDocument.defaultView ?? window
  const anims = typeof el.getAnimations === 'function' ? el.getAnimations() : []
  const matched = anims.filter(a => (a as CSSAnimation).animationName === name)
  if (matched.length > 0) {
    let max = 0
    let anyLayout = false
    for (const anim of matched) {
      const timing = anim.effect?.getComputedTiming?.()
      if (!timing || timing.iterations === Infinity) return 0
      if (!hasLayoutKeyframes(anim)) continue
      anyLayout = true
      const end = typeof timing.endTime === 'number' && Number.isFinite(timing.endTime) ? timing.endTime : 0
      max = Math.max(max, end)
    }
    if (!anyLayout) return 0
    return Math.min(MAX_TRANSITION_MS, Math.max(120, max + 100))
  }
  // Fallback when getAnimations() doesn't expose the CSSAnimation yet.
  const cs = win.getComputedStyle(el)
  const counts = cs.animationIterationCount.split(',').map(s => s.trim())
  if (counts.some(c => c === 'infinite')) return 0
  const durs = parseTimeList(cs.animationDuration)
  const delays = parseTimeList(cs.animationDelay)
  let max = 0
  for (let i = 0; i < Math.max(durs.length, delays.length); i++) {
    const count = Math.max(1, parseFloat(counts[i % counts.length] ?? '1') || 1)
    const dur = durs[i % durs.length] ?? 0
    const delay = Math.max(0, delays[i % delays.length] ?? 0)
    max = Math.max(max, dur * count + delay)
  }
  return max > 0 ? Math.min(MAX_TRANSITION_MS, max + 100) : 0
}

function ancestorsOf(start: HTMLElement): HTMLElement[] {
  const list: HTMLElement[] = []
  for (let el = start.parentElement; el && el !== el.ownerDocument.body; el = el.parentElement) {
    list.push(el)
    if (el.hasAttribute('data-zone')) break
  }
  return list
}

export function watchLayout(opts: LayoutWatchOptions): LayoutWatch {
  const { stage, layer } = opts
  const doc = stage.ownerDocument
  const win = doc.defaultView ?? window
  const frame = frameOf(stage)
  const outerRoot = frame ?? stage
  const ancestors = ancestorsOf(outerRoot)
  const extras = (opts.extraRoots ?? []).filter((el): el is HTMLElement => !!el)

  let stopped = false
  let raf = 0
  let burstUntil = 0
  let finalFrame = false
  let checkAnims = true
  let lastLayerW = layer.clientWidth
  let lastLayerH = layer.clientHeight
  const activeMotions = new Map<string, number>()
  const trackedWebAnims = new WeakSet<Animation>()
  const ids = new WeakMap<EventTarget, number>()
  let nextId = 1
  const idOf = (t: EventTarget) => {
    let id = ids.get(t)
    if (!id) { id = nextId++; ids.set(t, id) }
    return id
  }

  // Separate ResizeObservers per document realm so iframe elements use their own window's observer.
  const outerObserved = new Set<HTMLElement>()
  const innerObserved = new Set<HTMLElement>()
  const onOuterResize: ResizeObserverCallback = entries => {
    if (entries.some(e => e.target === layer)) {
      const w = layer.clientWidth, h = layer.clientHeight
      if (w !== lastLayerW || h !== lastLayerH) {
        lastLayerW = w
        lastLayerH = h
        opts.onScrollOrResize?.()
      }
    }
    schedule()
  }
  const onInnerResize: ResizeObserverCallback = () => { schedule() }
  const outerRo = new ResizeObserver(onOuterResize)
  const innerRo = doc !== document && win.ResizeObserver ? new win.ResizeObserver(onInnerResize) : outerRo

  const observeEl = (el: HTMLElement | null | undefined, dynamic?: Set<HTMLElement>) => {
    if (!el || !el.isConnected) return
    const isInner = el.ownerDocument !== document
    const ro = isInner ? innerRo : outerRo
    const set = isInner ? innerObserved : outerObserved
    if (!set.has(el)) { set.add(el); ro.observe(el) }
    dynamic?.add(el)
  }

  const staticTargets = new Set<HTMLElement>()
  for (const el of [layer, stage, frame, frame?.parentElement]) {
    if (el) { staticTargets.add(el); observeEl(el) }
  }

  const syncDynamic = () => {
    const keep = new Set<HTMLElement>(staticTargets)
    if (isEl(stage.firstElementChild)) observeEl(stage.firstElementChild, keep)
    if (opts.observeDynamic) {
      for (const el of opts.observeDynamic()) observeEl(el, keep)
    }
    for (const [ro, set] of innerRo === outerRo ? [[outerRo, outerObserved] as const] : [[outerRo, outerObserved] as const, [innerRo, innerObserved] as const]) {
      for (const el of set) {
        if (!keep.has(el) || !el.isConnected) { ro.unobserve(el); set.delete(el) }
      }
    }
  }

  // Detect finite Web Animations (`element.animate()`) on the stage after interactions/mutations.
  const checkWebAnimations = () => {
    if (stopped || typeof stage.getAnimations !== 'function') return
    const anims = stage.getAnimations({ subtree: true })
    if (!anims.length) return
    const now = performance.now()
    for (const anim of anims) {
      if (trackedWebAnims.has(anim) || anim.playState !== 'running') continue
      // CSS transitions and animations already have dedicated lifecycle events.
      if ('transitionProperty' in anim || 'animationName' in anim) continue
      const timing = anim.effect?.getComputedTiming?.()
      if (!timing || timing.iterations === Infinity) continue
      const target = (anim.effect as KeyframeEffect | null)?.target
      if (target && layer.contains(target)) continue
      trackedWebAnims.add(anim)
      const layout = hasLayoutKeyframes(anim)
      const end = typeof timing.endTime === 'number' && Number.isFinite(timing.endTime) ? timing.endTime : 0
      const cur = typeof timing.localTime === 'number' && Number.isFinite(timing.localTime) ? timing.localTime : 0
      const remain = Math.min(MAX_TRANSITION_MS, Math.max(80, end - cur + 100))
      const key = `w:${idOf(anim)}`
      if (layout) {
        activeMotions.set(key, now + remain)
        schedule()
      }
      anim.finished?.then(() => {
        if (stopped) return
        if (activeMotions.delete(key)) finalFrame = true
        opts.onMutate?.()
        schedule()
      }, () => {
        if (stopped) return
        if (activeMotions.delete(key)) finalFrame = true
        schedule()
      })
    }
  }

  const run = () => {
    if (stopped) return
    raf = 0
    opts.measure()
    syncDynamic()
    if (checkAnims) {
      checkAnims = false
      checkWebAnimations()
    }
    const now = performance.now()
    for (const [k, exp] of activeMotions) {
      if (now >= exp) activeMotions.delete(k)
    }
    if (!raf && (activeMotions.size > 0 || now < burstUntil || finalFrame)) {
      finalFrame = false
      raf = requestAnimationFrame(run)
    }
  }

  const schedule = () => {
    if (stopped || raf) return
    raf = requestAnimationFrame(run)
  }

  const burst = (durationMs = 400) => {
    if (stopped) return
    const until = performance.now() + Math.min(MAX_BURST_MS, Math.max(80, durationMs))
    if (until > burstUntil) burstUntil = until
    schedule()
  }

  const onScroll = () => { opts.onScrollOrResize?.(); schedule() }
  const onResize = () => { opts.onScrollOrResize?.(); schedule() }
  const onStageMutate: MutationCallback = records => {
    if (records.every(r => r.type === 'attributes' && r.attributeName !== null && SHELL_STAGE_ATTRS.has(r.attributeName))) return
    opts.onMutate?.()
    checkAnims = true
    schedule()
  }
  const onHeadOrRootMutate = () => { opts.onMutate?.(); schedule() }
  const onStageInteract = () => { checkAnims = true; schedule() }
  const onAncestorMutate = () => { schedule() }
  const onExtraMutate = () => { schedule() }

  // Transition & finite animation tracking on the design, its ancestors, and extra roots.
  const makeMotionHandlers = (selfOnlyTarget: HTMLElement | null) => {
    const accepts = (e: Event): HTMLElement | null => {
      const t = e.target
      if (!isEl(t) || layer.contains(t)) return null
      if (selfOnlyTarget && t !== selfOnlyTarget) return null
      return t
    }
    const onTransitionStart = (e: Event) => {
      const t = accepts(e)
      if (!t) return
      const prop = (e as TransitionEvent).propertyName
      if (prop && NON_LAYOUT_PROPS.has(prop)) return
      activeMotions.set(`t:${idOf(t)}:${prop}`, performance.now() + transitionLimitMs(t))
      schedule()
    }
    const onTransitionEnd = (e: Event) => {
      const t = accepts(e)
      if (!t) return
      const prop = (e as TransitionEvent).propertyName
      const key = `t:${idOf(t)}:${prop}`
      if (activeMotions.delete(key)) finalFrame = true
      // Paint-only transitions still remeasure once on completion (e.g. CopyLayer badge colours, wordy backgrounds).
      if (prop && NON_LAYOUT_PROPS.has(prop)) opts.onMutate?.()
      schedule()
    }
    const onAnimationStart = (e: Event) => {
      const t = accepts(e)
      if (!t) return
      const name = (e as AnimationEvent).animationName
      const limit = animationLimitMs(t, name)
      if (!limit) return
      activeMotions.set(`a:${idOf(t)}:${name}`, performance.now() + limit)
      schedule()
    }
    const onAnimationEnd = (e: Event) => {
      const t = accepts(e)
      if (!t) return
      const name = (e as AnimationEvent).animationName
      if (activeMotions.delete(`a:${idOf(t)}:${name}`)) finalFrame = true
      opts.onMutate?.()
      schedule()
    }
    return { onTransitionStart, onTransitionEnd, onAnimationStart, onAnimationEnd }
  }

  const cleanups: (() => void)[] = []
  const bindMotion = (el: HTMLElement, selfOnly: boolean) => {
    const h = makeMotionHandlers(selfOnly ? el : null)
    const cap = !selfOnly
    el.addEventListener('transitionrun', h.onTransitionStart, cap)
    el.addEventListener('transitionstart', h.onTransitionStart, cap)
    el.addEventListener('transitionend', h.onTransitionEnd, cap)
    el.addEventListener('transitioncancel', h.onTransitionEnd, cap)
    el.addEventListener('animationstart', h.onAnimationStart, cap)
    el.addEventListener('animationend', h.onAnimationEnd, cap)
    el.addEventListener('animationcancel', h.onAnimationEnd, cap)
    cleanups.push(() => {
      el.removeEventListener('transitionrun', h.onTransitionStart, cap)
      el.removeEventListener('transitionstart', h.onTransitionStart, cap)
      el.removeEventListener('transitionend', h.onTransitionEnd, cap)
      el.removeEventListener('transitioncancel', h.onTransitionEnd, cap)
      el.removeEventListener('animationstart', h.onAnimationStart, cap)
      el.removeEventListener('animationend', h.onAnimationEnd, cap)
      el.removeEventListener('animationcancel', h.onAnimationEnd, cap)
    })
  }

  // Stage mutations (all attributes so Base UI / ARIA / SVG state changes are caught), stylesheet
  // swaps in <head>, image loads, form/input changes, and transitions/animations.
  const stageMo = new MutationObserver(onStageMutate)
  stageMo.observe(stage, { subtree: true, childList: true, attributes: true, characterData: true })
  const docMo = new MutationObserver(onHeadOrRootMutate)
  docMo.observe(doc.documentElement, { attributes: true, attributeFilter: ROOT_ATTRS })
  if (doc.head) {
    docMo.observe(doc.head, { subtree: true, childList: true, characterData: true })
    doc.head.addEventListener('load', onHeadOrRootMutate, true)
    cleanups.push(() => doc.head?.removeEventListener('load', onHeadOrRootMutate, true))
  }
  let outerDocMo: MutationObserver | null = null
  if (doc !== document) {
    outerDocMo = new MutationObserver(onHeadOrRootMutate)
    outerDocMo.observe(document.documentElement, { attributes: true, attributeFilter: ROOT_ATTRS })
  }
  bindMotion(stage, false)
  stage.addEventListener('load', schedule, true)
  stage.addEventListener('change', onStageInteract, true)
  stage.addEventListener('input', onStageInteract, true)
  stage.addEventListener('click', onStageInteract, true)
  cleanups.push(() => {
    stage.removeEventListener('load', schedule, true)
    stage.removeEventListener('change', onStageInteract, true)
    stage.removeEventListener('input', onStageInteract, true)
    stage.removeEventListener('click', onStageInteract, true)
  })

  // Ancestors (stageLayer lift, device-view iframe transform, bezel resize, padding slide).
  const ancestorMo = new MutationObserver(onAncestorMutate)
  if (frame) {
    ancestorMo.observe(frame, { attributes: true, attributeFilter: ANCESTOR_ATTRS })
    bindMotion(frame, true)
  }
  for (const a of ancestors) {
    ancestorMo.observe(a, { attributes: true, attributeFilter: ANCESTOR_ATTRS })
    bindMotion(a, true)
  }

  // Extra roots (e.g. [data-island-host] for RoundLayer).
  const extraMo = extras.length ? new MutationObserver(onExtraMutate) : null
  for (const root of extras) {
    extraMo!.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: EXTRA_ATTRS })
    bindMotion(root, false)
  }

  // Scroll & resize across both outer and iframe documents/windows + visualViewport + view zoom.
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true })
  if (doc !== document) document.addEventListener('scroll', onScroll, { capture: true, passive: true })
  win.addEventListener('resize', onResize, { passive: true })
  if (win !== window) window.addEventListener('resize', onResize, { passive: true })
  window.visualViewport?.addEventListener('resize', onResize, { passive: true })
  window.visualViewport?.addEventListener('scroll', onScroll, { passive: true })
  if (win.visualViewport && win.visualViewport !== window.visualViewport) {
    win.visualViewport.addEventListener('resize', onResize, { passive: true })
    win.visualViewport.addEventListener('scroll', onScroll, { passive: true })
  }
  window.addEventListener('proto:view-zoom', onResize)
  cleanups.push(() => {
    doc.removeEventListener('scroll', onScroll, true)
    if (doc !== document) document.removeEventListener('scroll', onScroll, true)
    win.removeEventListener('resize', onResize)
    if (win !== window) window.removeEventListener('resize', onResize)
    window.visualViewport?.removeEventListener('resize', onResize)
    window.visualViewport?.removeEventListener('scroll', onScroll)
    if (win.visualViewport && win.visualViewport !== window.visualViewport) {
      win.visualViewport.removeEventListener('resize', onResize)
      win.visualViewport.removeEventListener('scroll', onScroll)
    }
    window.removeEventListener('proto:view-zoom', onResize)
  })

  // Web fonts settling can shift text widths and wrapping.
  const fonts = doc.fonts
  if (fonts) {
    fonts.ready?.then(() => { if (!stopped) schedule() }).catch(() => {})
    fonts.addEventListener?.('loadingdone', schedule)
    cleanups.push(() => fonts.removeEventListener?.('loadingdone', schedule))
  }

  // Explicit burst notifications (e.g. liftDesign).
  const onBurst = (el: HTMLElement | null, ms: number) => {
    if (!el || el === stage || el === frame || ancestors.includes(el) || el.contains(outerRoot)) burst(ms)
  }
  burstListeners.add(onBurst)
  cleanups.push(() => { burstListeners.delete(onBurst) })

  // External store subscriptions.
  if (opts.subscribe) {
    for (const off of opts.subscribe(schedule)) cleanups.push(off)
  }

  // Synchronous first pass + one follow-up frame to catch sibling effects in the same commit.
  run()
  schedule()

  return {
    schedule,
    burst,
    stop() {
      if (stopped) return
      stopped = true
      cancelAnimationFrame(raf)
      raf = 0
      activeMotions.clear()
      outerRo.disconnect()
      if (innerRo !== outerRo) innerRo.disconnect()
      stageMo.disconnect()
      docMo.disconnect()
      outerDocMo?.disconnect()
      ancestorMo.disconnect()
      extraMo?.disconnect()
      for (const off of cleanups) off()
      cleanups.length = 0
    },
  }
}
