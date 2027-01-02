import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../i18n'
import { Icon } from './ui'
import './feed.css'

export function FeedHeading({ label, count, tone, expanded, toggle, children, links }: {
  label: string; count?: ReactNode; tone: string; expanded: boolean; toggle: () => void; children?: ReactNode; links?: boolean
}) {
  return <h3 className={`pt-heading ${tone}`}>
    <button type="button" data-link-toggle={links || undefined} aria-expanded={expanded} onClick={toggle}>
      <Icon name="chev" className={`size-3.5 ${expanded ? '' : 'ltr:-rotate-90 rtl:rotate-90'}`} />
      {links && <Icon name="link-simple" className="size-3.5" />}
      <span>{label}</span>
      {count != null && <span className="pt-total">{count}</span>}
    </button>
    {children}
  </h3>
}

/** Fit the toolbar beside short messages, even after a resize or a font change.
 * Long messages get it on the top edge, away from the agent badge. */
export function HoverActions({ beside, children }: { beside?: boolean; children: ReactNode }) {
  const toolbar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!beside) return
    const bar = toolbar.current!, message = bar.parentElement!, line = message.parentElement!
    const align = () => bar.toggleAttribute('data-beside', line.clientWidth - message.offsetWidth >= bar.offsetWidth + 10)
    const observer = new ResizeObserver(align)
    for (const el of [bar, message, line]) observer.observe(el)
    align()
    return () => observer.disconnect()
  }, [beside])
  return <div ref={toolbar} role="group" aria-label={t('Comment options')} className="pt-toolbar pt-float">{children}</div>
}

// A tap opens one toolbar at a time. Keep it with the list so that taps
// handled by the drawer or a portal cannot leave a second toolbar pinned.
const ActiveRow = createContext<{
  row: HTMLDivElement | null
  set: (row: HTMLDivElement | null) => void
} | null>(null)

export function FeedActions({ children }: { children: ReactNode }) {
  const [row, set] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!row) return
    const outside = (e: PointerEvent) => { if (!row.contains(e.target as Node)) set(null) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') set(null) }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [row])
  return <ActiveRow.Provider value={{ row, set }}>{children}</ActiveRow.Provider>
}

export function useFeedActions() {
  const { row, set } = useContext(ActiveRow)!
  const ref = useRef<HTMLDivElement>(null)
  const open = !!row && row === ref.current
  return {
    ref, 'data-tools-open': open || undefined,
    onClick(e: React.MouseEvent<HTMLDivElement>) {
      if ((e.target as Element).closest('button,input,textarea,a,label,[role=link],[data-img]')) return
      if (!getSelection()?.toString()) set(open ? null : e.currentTarget)
    },
    onPointerLeave(e: React.PointerEvent) { if (open && e.pointerType === 'mouse') set(null) },
  }
}
