// The Share link sheet: the phone's bottom drawer and the wide page's dialog, opened from a variant's
// menu and the page's menus. What it shows is the panel it shares with the bar's popover (share-panel.tsx).
import { useEffect, useState } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Drawer } from '@base-ui/react/drawer'
import { uiBox } from './portals'
import { t } from './i18n'
import { Icon } from './comments/ui'
import { SharePanel, shareClosed } from './share-panel'
import type { P } from './share-parts'

export type LinkProps = {
  protos: P[]
  /** The prototype and variant the sheet was opened on. */
  proto: string
  variant: string
  dark: boolean
  pathOf: (proto: string, variant: string) => string
  onClose: () => void
  returnFocus: () => HTMLElement | null
}

const BACKDROP = '[--backdrop-opacity:0.3] [--bleed:3rem] dark:[--backdrop-opacity:0.6] fixed inset-0 z-[300] min-h-dvh bg-black opacity-[calc(var(--backdrop-opacity)*(1-var(--drawer-swipe-progress)))] transition-opacity duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:duration-0 data-ending-style:opacity-0 data-starting-style:opacity-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] motion-reduce:transition-none supports-[-webkit-touch-callout:none]:absolute'
const POPUP = '-mb-[3rem] flex w-full max-h-[calc(90dvh+3rem)] flex-col overflow-hidden rounded-t-3xl bg-white pb-[calc(0.75rem+env(safe-area-inset-bottom,0px)+3rem)] pt-2 text-[13px] text-zinc-900 shadow-2xl shadow-black/20 outline-none touch-auto [transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:select-none data-ending-style:[transform:translateY(calc(100%-3rem+2px))] data-starting-style:[transform:translateY(calc(100%-3rem+2px))] data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] motion-reduce:transition-none dark:bg-zinc-900 dark:text-zinc-100'

const CLOSE = 'grid size-10 shrink-0 place-items-center rounded-xl text-zinc-600 hover:bg-zinc-900/5 active:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10 dark:active:bg-white/10'

/** A link being made or updated goes on when this closes, and is there when Share opens again. */
export function LinkSheet(p: LinkProps) {
  const [phone] = useState(() => matchMedia('(max-width: 639px)').matches)
  const [open, setOpen] = useState(true)
  useEffect(() => shareClosed, [])
  const done = (o: boolean) => { if (!o) p.onClose() }
  const x = <Icon name="x-simple" className="size-[18px]" />
  const panel = { protos: p.protos, proto: p.proto, variant: p.variant, dark: p.dark, pathOf: p.pathOf, onClose: () => setOpen(false) }
  if (phone) return (
    <Drawer.Root open={open} onOpenChange={setOpen} onOpenChangeComplete={done}>
      <Drawer.Portal container={uiBox()}>
        <Drawer.Backdrop className={BACKDROP} />
        <Drawer.Viewport className="fixed inset-0 z-[300] flex items-end justify-center">
          <Drawer.Popup data-share-link="" data-phone="" finalFocus={p.returnFocus} className={POPUP}>
            <div className="mx-auto mb-1 h-1 w-10 shrink-0 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <Drawer.Content className="flex min-h-0 flex-1 flex-col">
              <SharePanel {...panel} max="calc(90dvh - 6rem - env(safe-area-inset-bottom, 0px))" title={(words, className) => <Drawer.Title className={className}>{words}</Drawer.Title>} close={<Drawer.Close aria-label={t('Close')} className={CLOSE}>{x}</Drawer.Close>} />
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
  return (
    <Dialog.Root open={open} onOpenChange={setOpen} onOpenChangeComplete={done}>
      <Dialog.Portal container={uiBox()}>
        <Dialog.Backdrop className="fixed inset-0 z-[300] bg-black/30 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none dark:bg-black/60" />
        <Dialog.Popup data-share-link="" finalFocus={p.returnFocus}
          className="fixed inset-x-0 top-[7vh] z-[301] mx-auto flex max-h-[86vh] w-[min(26rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white text-[13px] text-zinc-900 shadow-2xl shadow-black/20 transition-[opacity,scale] duration-200 ease-out data-ending-style:scale-[.98] data-ending-style:opacity-0 data-starting-style:scale-[.98] data-starting-style:opacity-0 motion-reduce:transition-none dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100">
          <SharePanel {...panel} max="calc(86vh - 4.5rem)" title={(words, className) => <Dialog.Title className={className}>{words}</Dialog.Title>} close={<Dialog.Close aria-label={t('Close')} className={CLOSE}>{x}</Dialog.Close>} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
