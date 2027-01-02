// The bar's Share popover: anchored under the bar's Share button as Decide's menu is, closed by Esc and
// a press outside (the shell does both, through st.open and data-pop). What it shows is the panel it
// shares with the sheet (share-panel.tsx). Closed, it is an empty hidden box: what goes on meanwhile (a
// link being made or updated) is kept by the panel, and is there when it opens again.
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { rtl, t } from './i18n'
import { Icon } from './comments/ui'
import { SharePanel, shareClosed } from './share-panel'
import type { P } from './share-parts'

export type PopProps = {
  open: boolean
  /** The bar's Share button, or null while it isn't drawn. */
  anchor: () => HTMLElement | null
  onClose: () => void
  protos: P[]
  /** The prototype on screen and its variant (the first one in its lobby). */
  proto: string
  variant: string
  dark: boolean
  pathOf: (proto: string, variant: string) => string
}

function SharePop(p: PopProps) {
  const [, redraw] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  // Opening brings the focus in, for the keyboard.
  useEffect(() => {
    if (!p.open) return
    requestAnimationFrame(() => { if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true }) })
    const f = () => redraw(n => n + 1)
    addEventListener('resize', f)
    return () => removeEventListener('resize', f)
  }, [p.open])
  // Closed with the focus in it, or lost with a page that went, the focus goes back to Share.
  const was = useRef(false)
  useEffect(() => {
    if (was.current && !p.open) {
      const a = document.activeElement
      if (!a || a === document.body || box.current?.contains(a)) p.anchor()?.focus({ preventScroll: true })
      shareClosed()
    }
    was.current = p.open
  }, [p.open])
  const at = p.open ? p.anchor()?.getBoundingClientRect() : null
  const shown = !!at
  const place = at ? (rtl ? { top: at.bottom + 6, left: Math.max(8, at.left) } : { top: at.bottom + 6, right: Math.max(8, innerWidth - at.right) }) : undefined
  return (
    <div ref={box} {...(shown ? { 'data-pop': '', 'data-pop-for': 'share' } : {})} data-share-pop={shown ? 'open' : 'closed'} role="dialog" aria-label={t('Share')} tabIndex={-1} hidden={!shown}
      onClick={e => e.stopPropagation()}
      className="fixed z-40 flex max-h-[min(48rem,calc(100dvh-5rem))] w-[min(26rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white text-[13px] text-zinc-900 shadow-xl shadow-black/10 outline-none dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
      style={place}>
      {shown && <SharePanel protos={p.protos} proto={p.proto} variant={p.variant} dark={p.dark} pathOf={p.pathOf} onClose={p.onClose} max="calc(min(48rem, 100dvh - 5rem) - 4.5rem)"
        title={(words, className) => <span className={className}>{words}</span>}
        close={<button type="button" data-pop-close aria-label={t('Close')} onClick={p.onClose} className="grid size-10 shrink-0 place-items-center rounded-xl text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10"><Icon name="x-simple" className="size-[18px]" /></button>} />}
    </div>
  )
}

/** Mounts the popover into el; each call draws it with new props (open or closed). */
export function mountSharePop(el: HTMLElement) {
  const root = createRoot(el)
  return (props: PopProps) => root.render(<SharePop {...props} />)
}
