// Non-modal phone drawers reserve space in the preview's own scroller. Modal sheets don't register.
export function observePreviewDrawers(zone: HTMLElement, portals: HTMLElement, phone: MediaQueryList) {
  const selector = '[data-preview-drawer]'
  const roots = [zone, portals]
  const drawers = new Set<HTMLElement>()
  let frame = 0
  const measure = () => {
    frame = 0
    const bottom = zone.getBoundingClientRect().bottom
    let inset = 0
    for (const drawer of drawers) {
      const rect = drawer.getBoundingClientRect()
      if (!rect.height || !drawer.isConnected) continue
      // These sheets slide by transforming the popup. Use its resting edge, including while it opens.
      const top = drawer.dataset.previewDrawer === 'sheet'
        ? drawer.parentElement!.getBoundingClientRect().bottom - rect.height
        : rect.top
      inset = Math.max(inset, Math.ceil(bottom - top))
    }
    if (inset) zone.style.setProperty('--preview-drawer-inset', `${inset}px`)
    else zone.style.removeProperty('--preview-drawer-inset')
    zone.toggleAttribute('data-preview-drawer-open', inset > 0)
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
  const resize = new ResizeObserver(schedule)
  resize.observe(zone)
  const find = () => {
    const next = new Set(phone.matches ? roots.flatMap(root => [...root.querySelectorAll<HTMLElement>(selector)]) : [])
    for (const drawer of drawers) {
      if (next.has(drawer)) continue
      resize.unobserve(drawer)
      drawers.delete(drawer)
    }
    for (const drawer of next) {
      if (drawers.has(drawer)) continue
      drawers.add(drawer)
      resize.observe(drawer)
    }
    if (drawers.size || zone.hasAttribute('data-preview-drawer-open')) schedule()
  }
  const changes = new MutationObserver(records => {
    if (records.some(r => r.type === 'attributes' || [...r.addedNodes, ...r.removedNodes].some(n => n instanceof Element && (n.matches(selector) || n.querySelector(selector))))) find()
  })
  for (const root of roots) {
    changes.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-preview-drawer'] })
    root.addEventListener('animationend', e => { if (drawers.has(e.target as HTMLElement)) schedule() })
    root.addEventListener('transitionend', e => {
      if (e.propertyName === 'bottom' && [...drawers].some(drawer => drawer.parentElement === e.target)) schedule()
    })
  }
  window.visualViewport?.addEventListener('resize', schedule)
  phone.addEventListener('change', find)
  find()
}

/** Reveal a selected element once. Further movement belongs to the preview's normal scrolling. */
export function revealDrawerTarget(el: HTMLElement) {
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (el.isConnected) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  })
  return () => cancelAnimationFrame(frame)
}

/** A press on the preview can change focus, but only the drawer's own controls dismiss it. */
export function dismissPreviewDrawer(details: { reason: string; cancel(): void }, dismiss: () => void) {
  if (details.reason === 'outside-press' || details.reason === 'focus-out') details.cancel()
  else dismiss()
}
