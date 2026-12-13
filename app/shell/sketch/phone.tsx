import { useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Drawer } from '@base-ui/react/drawer'
import { Icon, PRIMARY } from '../comments/ui'
import { t } from '../i18n'
import { uiBox } from '../portals'
import type { SketchApi, SketchState } from './index'
import { countParts, type Box } from './model'
import { colorsOf } from './stage'

type Props = {
  api: SketchApi
  s: SketchState
  header: HTMLElement
  boxes?: Box[]
  bounds?: DOMRect
  dragging?: boolean
  multi?: boolean
  setMulti?: (on: boolean) => void
  children?: ReactNode
}

// Keep the four 44px targets together, including when the selection crosses the viewport edge.
function toolsAt(boxes: Box[], bounds: DOMRect) {
  const left = Math.min(...boxes.map(b => b.x)), right = Math.max(...boxes.map(b => b.x + b.w))
  const above = Math.min(...boxes.map(b => b.y)) - 58
  const below = Math.max(...boxes.map(b => b.y + b.h)) + 14
  return {
    left: Math.max(8, Math.min(bounds.width - 188, (left + right) / 2 - 90)),
    top: below + 56 <= bounds.height ? Math.max(8, below) : Math.max(8, Math.min(bounds.height - 52, above)),
  }
}

const presets = ['#226347', '#10aa86', '#3367e5', '#7643db', '#ed7955', '#f5bb50', '#ffffff']

export function PhoneBar({ api, s, header, boxes, bounds, dragging, multi, setMulti, children }: Props) {
  const [panel, setPanel] = useState<'more' | 'color' | null>(null)
  const [source, setSource] = useState('')
  const { sel, h } = s
  const many = sel && 'items' in sel
  const item = sel && 'item' in sel ? h.now.items.find(i => i.id === sel.item) : null
  const el = sel && 'el' in sel ? sel.el : item?.el
  const mount = api.mount()
  const colors = useMemo(() => el && mount ? colorsOf(mount, el) : [], [mount, el])
  const active = colors.includes(source) ? source : colors[0] ?? '#ffffff'
  const shown = (c: string) => item?.colors?.find(pair => pair.from === c)?.to ?? c
  const hidden = h.now.items.filter(i => i.kind === 'hide' && !h.now.items.some(g => g.kind === 'hide' && g.id === i.in))
  const pending = api.pending()
  const more = <button disabled={s.sent || s.sending} aria-label={t('More options')} onClick={() => setPanel('more')}><Icon name="dots" className="size-5" /></button>
  const tools = boxes?.length && bounds ? toolsAt(boxes, bounds) : null
  const action = (fn: () => void) => {
    setPanel(null)
    setMulti?.(false)
    fn()
  }
  const close = () => {
    if (s.sending) return
    if (s.asking) api.done()
    setPanel(null)
  }
  const title = s.asking ? t('Build from sketch') : panel === 'color' ? t('Choose a color to change') : t('Sketch tools')
  return <>
    {createPortal(
      <div data-sketch-phone className="flex h-full items-center gap-0.5 px-2">
        {s.kept ? <>
          <button data-sketch-original onClick={api.stop}>{t('Show original')}</button>
          <button data-sketch-edit aria-label={t('Edit sketch')} onClick={() => api.resume()}><Icon name="sketch" className="size-5" /></button>
          <button data-sketch-build className={`ms-auto px-3 ${PRIMARY}`} disabled={pending} onClick={() => api.resume(true)}>
            {pending ? t('Requested') : t('Build from sketch')}
          </button>
        </> : <>
          <span className="me-auto flex items-center gap-2 ps-1 text-base font-semibold"><Icon name="sketch" className="size-5 text-indigo-500" />{s.absolute ? t('Absolute') : t('Sketch')}</span>
          {!tools && more}
          <button aria-label={t('Undo')} disabled={!h.past.length || s.sending || s.sent} onClick={api.undo}><Icon name="undo" className="size-5" /></button>
          <button aria-label={t('Redo')} disabled={!h.future.length || s.sending || s.sent} onClick={api.redo}><Icon name="undo" className="size-5 -scale-x-100" /></button>
          <button data-sketch-done className="px-2 text-indigo-600 dark:text-indigo-300" disabled={s.sending || s.sent} onClick={() => multi ? setMulti?.(false) : api.done()}>
            {multi ? t('Finish selection') : t('Done')}
          </button>
        </>}
      </div>, header)}
    {tools && !dragging && !panel && !s.asking && <div data-sketch-context role="group" aria-label={t('Sketch tools')} style={tools}
      className="pointer-events-auto absolute z-30 flex w-[180px] justify-center rounded-[15px] bg-zinc-800 text-white shadow-md">
      <button data-sketch-act="duplicate" aria-label={t('Duplicate')} onClick={api.duplicate}><Icon name="copy-simple" className="size-5" /></button>
      <button aria-label={t('Color')} disabled={!colors.length} onClick={() => { setSource(colors[0] ?? ''); setPanel('color') }}><Icon name="palette" className="size-5" /></button>
      <button data-sketch-act="hide" aria-label={t('Hide')} onClick={api.hide}><Icon name="eyeoff" className="size-5" /></button>
      {more}
    </div>}
    {!s.asking && (s.sent || s.error || s.lost > 0) && <div className="absolute inset-x-3 bottom-2 rounded-xl bg-white shadow dark:bg-zinc-900">{children}</div>}
    <Drawer.Root open={!!panel || s.asking} onOpenChange={open => { if (!open) close() }}>
      <Drawer.Portal container={uiBox()}>
        <Drawer.Backdrop className="fixed inset-0 z-[200] bg-black/10" />
        <Drawer.Viewport className="fixed inset-0 z-[200] flex items-end justify-center p-2 pb-[max(8px,env(safe-area-inset-bottom))]">
          <Drawer.Popup data-sketch-panel className="max-h-[70dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-[18px] border border-black/10 bg-white px-2 pb-2 text-[13px] text-zinc-900 shadow-lg dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100">
            <Drawer.Content>
              <div className="flex items-center justify-between ps-2">
                <Drawer.Title className="text-[15px] font-semibold">{title}</Drawer.Title>
                <Drawer.Close disabled={s.sending} aria-label={t('Close')}><Icon name="x" className="size-5" /></Drawer.Close>
              </div>
              {s.asking ? children : panel === 'color' ? <>
                <div className="flex flex-wrap">
                  {colors.map(c => <button key={c} data-sketch-color={c} aria-label={t('Change color {c}', { c })} aria-pressed={active === c} onClick={() => setSource(c)}>
                    <span className="size-6 rounded-full ring-1 ring-inset ring-black/10" style={{ background: shown(c) }} />
                  </button>)}
                </div>
                <p className="mt-1 border-t border-black/10 px-2 pt-2 font-medium dark:border-white/10">{t('Replace with')}</p>
                <div className="flex flex-wrap">
                  {presets.map(c => <button key={c} aria-label={t('Color {c}', { c })} onClick={() => api.recolor(active, c)}>
                    <span className="size-6 rounded-full ring-1 ring-inset ring-black/10" style={{ background: c }} />
                  </button>)}
                  <label className="relative grid size-11 place-items-center">
                    <Icon name="palette" className="size-5" />
                    <input type="color" aria-label={t('Color')} className="absolute inset-0 size-full opacity-0" value={shown(active)}
                      onChange={e => api.recolor(active, e.target.value)} />
                  </label>
                </div>
              </> : panel === 'more' && <div className="grid grid-cols-2 gap-x-1">
                <div className="col-span-2 mb-1 flex rounded-xl bg-zinc-500/10 p-0.5" role="group" aria-label={t('Drag mode')}>
                  {[false, true].map(absolute => <button key={String(absolute)} data-sketch-mode={absolute ? 'absolute' : 'layout'}
                    className="flex-1 aria-pressed:bg-white aria-pressed:shadow-sm dark:aria-pressed:bg-zinc-700"
                    aria-pressed={s.absolute === absolute} onClick={() => { api.setAbsolute(absolute); setPanel(null) }}>
                    {s.absolute === absolute && <Icon name="check" className="size-4" />}{absolute ? t('Absolute') : t('Layout')}
                  </button>)}
                </div>
                <button disabled={!sel || !('el' in sel)} onClick={() => action(api.parent)}><Icon name="grow" />{t('Select the part around it')}</button>
                <button onClick={() => { setPanel(null); setMulti?.(!multi) }}><Icon name="select" />{multi ? t('Finish selection') : t('Select multiple')}</button>
                <button disabled={!many || !!api.savedOf(sel)} onClick={() => action(api.group)}><Icon name="group" />{t('Group')}</button>
                <button disabled={!api.inSaved(sel)} onClick={() => action(api.ungroup)}><Icon name="ungroup" />{t('Ungroup')}</button>
                <button disabled={!sel || !!many} onClick={() => action(() => api.order(1))}><Icon name="layers" />{t('Bring forward')}</button>
                <button disabled={!sel || !!many} onClick={() => action(() => api.order(-1))}><Icon name="shrink" />{t('Send backward')}</button>
                {hidden.map(i => <button key={i.id} className="col-span-2" onClick={() => action(() => api.unhide(i.id))}>
                  <Icon name="eye" />{t('Restore hidden part')}<span className="truncate text-zinc-500">{i.el.text || i.el.tag}</span>
                </button>)}
                <button disabled={!countParts(h.now)} onClick={() => action(api.reset)}><Icon name="replay" />{t('Reset')}</button>
                <button className="text-rose-600 dark:text-rose-400" onClick={() => action(api.cancel)}><Icon name="x" />{t('Cancel')}</button>
              </div>}
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  </>
}
