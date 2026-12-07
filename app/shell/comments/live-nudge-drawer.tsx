// The drawer that offers Send as I add (live-nudge.ts): Base UI's bottom Drawer, as the shell's other
// sheets, narrowed to a card on wide screens. A swipe down, the backdrop or Esc count as Not now.
import { Drawer } from '@base-ui/react/drawer'
import { uiBox } from '../portals'
import { ic } from '../ui'
import { t } from '../i18n'
import { useAgentName, useCtx } from './ctx'
import { liveNudge, useLiveNudgeOpen } from './live-nudge'
import { useStore } from './store'

const html = (s: string) => <span className="contents" dangerouslySetInnerHTML={{ __html: s }} />
const step = (label: string) => <span className="rounded-md bg-white px-1.5 py-0.5 font-medium text-zinc-900 shadow-sm ring-1 ring-black/[.06] dark:bg-zinc-800 dark:text-white dark:ring-white/10">{label}</span>

export function LiveNudgeDrawer() {
  const { act, store } = useCtx()
  // On a phone the comments sheet is a modal drawer too: the offer waits until it is put away.
  const asked = useLiveNudgeOpen(), sheet = useStore(store).sheet
  const open = asked && !sheet
  const agent = useAgentName()
  const turnOn = () => { act.setLive(true); liveNudge.accept() }
  return (
    <Drawer.Root open={open} onOpenChange={next => { if (!next && liveNudge.isOpen()) liveNudge.decline() }}>
      <Drawer.Portal container={uiBox()}>
        <Drawer.Backdrop className="[--backdrop-opacity:0.3] [--bleed:3rem] dark:[--backdrop-opacity:0.6] fixed inset-0 z-[200] min-h-dvh bg-black opacity-[calc(var(--backdrop-opacity)*(1-var(--drawer-swipe-progress)))] transition-opacity duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:duration-0 data-ending-style:opacity-0 data-starting-style:opacity-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] supports-[-webkit-touch-callout:none]:absolute" />
        <Drawer.Viewport className="fixed inset-0 z-[200] flex items-end justify-center">
          <Drawer.Popup data-shoot="live-nudge" className="-mb-[3rem] w-full max-w-[440px] rounded-t-3xl bg-white pb-[calc(1rem+env(safe-area-inset-bottom,0px)+3rem)] pt-2 text-[13px] text-zinc-900 shadow-2xl shadow-black/20 outline-none touch-auto [transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:select-none data-ending-style:[transform:translateY(calc(100%-3rem+2px))] data-starting-style:[transform:translateY(calc(100%-3rem+2px))] data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] dark:bg-zinc-900 dark:text-zinc-100">
            <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <Drawer.Content className="px-5 pt-3">
              <div className="mb-3 grid size-10 place-items-center rounded-full bg-proto-primary-soft text-proto-primary-soft-fg">{html(ic('send-plane', 'size-5'))}</div>
              <Drawer.Title className="text-[17px] font-semibold leading-6">{t('Send each comment as you add it?')}</Drawer.Title>
              <Drawer.Description className="mt-1.5 leading-5 text-zinc-600 dark:text-zinc-400">
                {t('Your last few comments went one at a time. Turn this on and each comment goes to {agent} as soon as you add it, without pressing Send.', { agent })}
              </Drawer.Description>
              <div className="mt-4 rounded-2xl bg-zinc-900/[.04] p-3 dark:bg-white/[.05]">
                <p className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">{t('You can turn it off any time in Settings:')}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
                  {html(ic('settings', 'size-3.5'))}{step(t('Settings'))}{html(ic('right', 'size-3'))}{step(t('Feedback'))}{html(ic('right', 'size-3'))}{step(t('Send each comment as you add it'))}
                </p>
              </div>
              <div className="mt-5 flex gap-2">
                <button type="button" onClick={() => liveNudge.decline()} className="h-11 flex-1 rounded-xl bg-zinc-900/[.05] text-[13px] font-medium text-zinc-700 hover:bg-zinc-900/10 dark:bg-white/[.08] dark:text-zinc-200 dark:hover:bg-white/15">{t('Not now')}</button>
                <button type="button" data-shoot="live-nudge-on" onClick={turnOn} className="h-11 flex-1 rounded-xl bg-proto-primary text-[13px] font-medium text-proto-primary-fg hover:opacity-90">{t('Turn on')}</button>
              </div>
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
}
