import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { rtl } from '../i18n'

const WIDTH = 264
const GAP = 4
const EDGE = 8

// Pick a side before showing the panel. On touch and when neither side fits, drill in.
function sideOf(menu: HTMLElement) {
  if (matchMedia('(pointer: coarse)').matches) return null
  const { left, right } = menu.getBoundingClientRect()
  const before = left >= WIDTH + GAP + EDGE, after = innerWidth - right >= WIDTH + GAP + EDGE
  if (before && (rtl || !after)) return 'left'
  return after ? 'right' : null
}

const enabled = 'button:not(:disabled)'
export function useVariantSubmenu(sheet: boolean, paused: boolean) {
  const menu = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState('')
  const [side, setSide] = useState<'left' | 'right' | null>(null)
  const inline = !!active && !side
  const forward = side ? side === 'right' : !rtl
  const timer = useRef<number | undefined>(undefined)
  const focus = useRef<'panel' | 'trigger' | null>(null)
  const trigger = (id: string) => menu.current?.querySelector<HTMLButtonElement>(`[data-group="${id}"]`)
  const cancel = () => window.clearTimeout(timer.current)
  const open = (id: string) => {
    cancel()
    if (id === active) panel.current?.querySelector<HTMLButtonElement>(enabled)?.focus()
    else { focus.current = 'panel'; setActive(id) }
  }
  const reset = () => { cancel(); setActive('') }
  const back = () => { focus.current = 'trigger'; reset() }

  // A fixed descendant stays inside the menu for outside-click handling, but escapes
  // its scrolling box. Track the row when the menu moves or a request label wraps.
  useLayoutEffect(() => {
    const root = menu.current
    if (!root || paused || sheet) return
    const box = root.closest<HTMLElement>('[data-pop]') ?? root
    const flyout = panel.current
    const place = () => {
      const next = sideOf(box)
      setSide(next)
      if (!flyout || !next) return
      const row = trigger(active)?.getBoundingClientRect()
      if (!row) return
      const bounds = box.getBoundingClientRect()
      const left = next === 'right' ? bounds.right + GAP : bounds.left - WIDTH - GAP
      const top = Math.max(EDGE, Math.min(row.top - 5, innerHeight - EDGE - flyout.offsetHeight))
      Object.assign(flyout.style, { left: `${left}px`, top: `${top}px` })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(box)
    if (flyout) observer.observe(flyout)
    window.addEventListener('resize', place)
    box.addEventListener('scroll', place)
    return () => {
      cancel()
      observer.disconnect()
      window.removeEventListener('resize', place)
      box.removeEventListener('scroll', place)
    }
  }, [active, paused, sheet, inline])

  const previous = useRef('')
  useLayoutEffect(() => {
    if (focus.current === 'panel') panel.current?.querySelector<HTMLButtonElement>(enabled)?.focus()
    if (focus.current === 'trigger') trigger(previous.current)?.focus()
    previous.current = active
    focus.current = null
  }, [active])

  // Give the pointer time to cross a neighbouring row on its way into the flyout.
  const hover = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !side) return
    cancel()
    const target = e.target as Element
    if (panel.current?.contains(target)) return
    const id = target.closest<HTMLElement>('[data-group]')?.dataset.group ?? ''
    if (id === active) return
    timer.current = window.setTimeout(() => {
      if (panel.current?.contains(document.activeElement)) trigger(id || active)?.focus({ preventScroll: true })
      setActive(id)
    }, active ? 220 : 110)
  }
  const key = (e: KeyboardEvent) => {
    cancel()
    const target = e.target as HTMLElement
    const inside = panel.current?.contains(target)
    const group = target.closest<HTMLElement>('[data-group]')?.dataset.group
    if (active && (e.key === 'Escape' || ((inside || group === active) && e.key === (forward ? 'ArrowLeft' : 'ArrowRight')))) {
      e.preventDefault()
      e.stopPropagation()
      back()
      return true
    }
    if (group && e.key === (forward ? 'ArrowRight' : 'ArrowLeft')) {
      e.preventDefault()
      open(group)
      return true
    }
    if (!inside && active && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) setActive('')
    return false
  }
  return {
    menu, panel, panelId, active, inline, forward, open, back, reset, key,
    panelStyle: inline ? undefined : { width: WIDTH, maxHeight: `calc(100dvh - ${EDGE * 2}px)` },
    pointer: {
      onPointerOver: hover,
      onPointerLeave: () => {
        cancel()
        if (active && side && !panel.current?.contains(document.activeElement)) timer.current = window.setTimeout(() => setActive(''), 240)
      },
      onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
        cancel()
        if (!(e.target as Element).closest('[data-group], [data-submenu]')) setActive('')
      },
    },
  }
}
