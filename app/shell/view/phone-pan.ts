// A single phone prototype is mounted directly on the stage. Move its unscaled wrapper so
// the placard travels with it and distances stay in screen pixels, including in RTL.
export function phonePan(layers: HTMLElement, enabled: () => boolean, scale: (percent: number) => void) {
  type Hold = { frame: HTMLElement; stage: HTMLElement; x: number; y: number; distance: number; zoom: number }
  let hold: Hold | null = null
  const point = ([a, b]: TouchList) => b
    ? { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }
    : { x: a.clientX, y: a.clientY, distance: 0 }
  const end = () => { hold = null }
  layers.addEventListener('touchstart', e => {
    end()
    if (!enabled() || e.touches.length > 2) return
    const target = e.target as Element
    const stage = target.closest<HTMLElement>('[data-phone-stage]')
    const phone = stage?.querySelector<HTMLElement>('[data-phone]')
    const frame = phone?.parentElement
    if (!stage || !phone || !frame) return
    // A single finger inside the design scrolls and taps it as usual.
    if (e.touches.length === 1 && target.closest('[data-mount], button')) return
    const { x, y, distance } = point(e.touches), r = frame.getBoundingClientRect()
    hold = { frame, stage, x: (x - r.left) / r.width, y: (y - r.top) / r.height, distance, zoom: Number(phone.style.zoom || 1) * 100 }
  }, { capture: true, passive: true })
  layers.addEventListener('touchmove', e => {
    if (!hold || !hold.frame.isConnected || e.touches.length !== (hold.distance ? 2 : 1)) return
    e.preventDefault()
    const { frame, stage, distance, zoom, x, y } = hold, p = point(e.touches)
    if (distance) scale(zoom * p.distance / distance)
    // Keep the same point under the fingers even as a pinch re-centres the flex layout.
    const r = frame.getBoundingClientRect(), room = stage.getBoundingClientRect()
    const left = Math.max(room.left + 48 - r.width, Math.min(room.right - 48, p.x - x * r.width))
    const top = Math.max(room.top + 48 - r.height, Math.min(room.bottom - 48, p.y - y * r.height))
    frame.style.left = `${(parseFloat(frame.style.left) || 0) + left - r.left}px`
    frame.style.top = `${(parseFloat(frame.style.top) || 0) + top - r.top}px`
  }, { capture: true, passive: false })
  layers.addEventListener('touchend', end, true)
  layers.addEventListener('touchcancel', end, true)
  return {
    pinching: () => !!hold?.distance,
    reset() {
      end()
      for (const stage of layers.querySelectorAll<HTMLElement>('[data-phone-stage]')) {
        const frame = stage.querySelector<HTMLElement>('[data-phone]')?.parentElement
        if (frame) frame.style.left = frame.style.top = ''
        stage.scrollLeft = stage.scrollTop = 0
      }
    },
  }
}
