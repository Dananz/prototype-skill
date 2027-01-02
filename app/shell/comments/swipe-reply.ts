import { useRef, type PointerEvent } from 'react'

const threshold = 56

/** Touch only. Leave vertical movement and picture strips to native scrolling.
 * Commit synchronously on release so the same focus path as the arrow can
 * open the phone keyboard. */
export function useSwipeReply(reply?: () => void) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null)
  if (!reply) return
  const reset = (e: PointerEvent<HTMLElement>) => {
    start.current = null
    delete e.currentTarget.dataset.swipe
    delete e.currentTarget.dataset.readyReply
    e.currentTarget.style.removeProperty('--swipe-x')
  }
  return {
    'data-swipe-reply': '',
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.pointerType !== 'touch') return
      if (!e.isPrimary) return reset(e)
      if ((e.target as Element).closest('a, [role=link], [data-img], [data-shoot=comment-pictures]')) return
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const p = start.current
      if (!p || p.id !== e.pointerId) return
      const dx = e.clientX - p.x, dy = e.clientY - p.y
      if (!e.currentTarget.dataset.swipe && Math.max(Math.abs(dx), Math.abs(dy)) < 8) return
      if (Math.abs(dy) * 1.5 > Math.abs(dx) || getSelection()?.toString()) return reset(e)
      const distance = Math.min(54, Math.abs(dx) * .75)
      e.currentTarget.style.setProperty('--swipe-x', Math.sign(dx) * distance + 'px')
      e.currentTarget.dataset.swipe = dx > 0 ? 'right' : 'left'
      e.currentTarget.toggleAttribute('data-ready-reply', Math.abs(dx) >= threshold)
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const p = start.current
      if (!p || p.id !== e.pointerId) return
      const dx = Math.abs(e.clientX - p.x)
      const commit = e.currentTarget.dataset.swipe && dx >= threshold && dx > Math.abs(e.clientY - p.y) * 1.5
      reset(e)
      if (commit) reply()
    },
    onPointerCancel: reset,
  }
}
