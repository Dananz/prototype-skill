import { Component, createElement, useCallback, useEffect, useState, type ElementType, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import { rtl, t, tn } from '../i18n'
import { Ph } from '../tree/row'
import { Status } from './sidebar'
import { request, useCatalog, type Entry, type Token } from './data'
import { propertyRow, usePanel } from './panel'
import { palette, Swatch } from './colors'

type Story = Record<string, ElementType>
const storyKeys = (m: Story) => Object.keys(m).filter(k => {
  const component = m[k]
  return (k === 'default' || /^[A-Z]/.test(k)) &&
    (typeof component === 'function' || (component && typeof component === 'object' && '$$typeof' in component))
})
type Ask = (id: string) => Promise<unknown>
const quiet = 'flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium hover:bg-zinc-500/10'
const kb = (n: number) => (n / 1024).toFixed(2) + ' KB'

class Boundary extends Component<{ children: ReactNode; failed(): void }> {
  state = { error: false }
  static getDerivedStateFromError() { return { error: true } }
  componentDidCatch() { this.props.failed() }
  render() { return this.state.error ? null : this.props.children }
}

function Automatic({ entry, component }: { entry: Entry; component: ElementType }) {
  const options = [t('Open'), t('Closed')]
  const [value, setValue] = useState(options[0])
  const [checked, check] = useState(true)
  const [open, show] = useState(true)
  const change = (next: any) => {
    const v = next?.target ?? next
    if (v?.type === 'checkbox' || typeof v === 'boolean') check(v?.checked ?? v)
    else setValue(v?.value ?? v)
  }
  const has = (p: string) => entry.props.includes(p)
  const list = /select|combobox/i.test(entry.name) || has('options')
  const toggle = /switch|checkbox/i.test(entry.name) || has('checked')
  const modal = /dialog|modal|popover/i.test(entry.name) || has('open')
  const controlled = has('value') || list || /input|field/i.test(entry.name)
  const props = {
    ...(has('placeholder') ? { placeholder: entry.name } : {}),
    ...(has('label') ? { label: entry.name } : {}),
    ...(has('children') || /button|badge|chip/i.test(entry.name) || !(list || toggle || controlled || modal || entry.props.length) ? { children: entry.name } : {}),
    ...(list ? { options } : {}),
    ...(controlled ? { value, onValueChange: change } : {}),
    ...(toggle ? { checked, onCheckedChange: check } : {}),
    ...(toggle || controlled || has('onChange') ? { onChange: change } : {}),
    ...(modal ? { open, onOpenChange: show, onClose: () => show(false) } : {}),
  }
  return <>{modal && !open && <button onClick={() => show(true)}>{t('Open')}</button>}{createElement(component, props)}</>
}

type DetailsState = 'initial' | 'open' | 'closing' | 'closed'

function Details({ state, exited, entry, tokens, samples }: { state: DetailsState; exited(): void; entry: Entry; tokens: Token[]; samples?: ReturnType<typeof palette> }) {
  const open = state !== 'closing'
  const ref = usePanel(open, exited)
  const [weight, set] = useState<number | null>()
  const [copied, mark] = useState('')
  useEffect(() => {
    let live = true
    request<{ bytes: number | null }>('weight', entry.id).then(r => { if (live) set(r.bytes) }, () => { if (live) set(null) })
    return () => { live = false }
  }, [entry])
  const path = (f: string) => <button dir="ltr" key={f} title={t('Copy path')} onClick={async () => {
    try { await navigator.clipboard.writeText(f); mark(f) } catch { window.prompt(t('Copy path'), f) }
  }} className="flex w-full items-center gap-2 rounded-md py-1 text-left hover:text-sky-600">
    <span dir="ltr" className="min-w-0 flex-1 truncate" title={f}>{f.replace('.prototypes/_project/src/protos/', t('Prototypes') + ' / ')}</span><Ph name={copied === f ? 'checkSimple' : 'copyIcon'} className="size-3.5 text-zinc-400" />
  </button>
  return <aside ref={ref} inert={!open} data-catalog-details={state} className="min-h-0 w-[300px] shrink-0 divide-y divide-zinc-500/15 overflow-auto overscroll-contain border-zinc-500/15 bg-[var(--desk-card)] pb-6 text-xs lg:border-s lg:pb-16 max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-10 max-lg:w-[min(360px,90%)] max-lg:border-r max-lg:shadow-xl [&>section]:space-y-2 [&>section]:p-4 [&_h3]:text-start [&_h3]:text-[13px] [&_h3]:font-semibold">
    <section>
      <div className="flex items-center justify-between"><h3>{t('Details')}</h3><Status entry={entry} /></div>
      {entry.source && path(entry.source)}{entry.file && entry.file !== entry.source && path(entry.file)}
      {[[t('Export'), entry.exported], [t('Props'), entry.props.join(', ')], [t('From'), entry.from]].map(([k, v]) => v && <div key={k} dir="ltr" className={propertyRow}><span className="text-zinc-500">{k}</span><span className="break-words">{v}</span></div>)}
    </section>
    {entry.file && <section><h3>{t('Weight')}</h3>
      <div className="flex justify-between"><span className="text-zinc-500">{t('Source')}</span><span><bdi dir="ltr">{kb(entry.bytes)}</bdi> · {tn(entry.lines, '1 line', '{n} lines')}</span></div>
      <div className="flex justify-between"><span className="text-zinc-500">{t('Estimated gzip')}</span><bdi data-weight dir="ltr">{weight === undefined ? t('Loading…') : weight === null ? t('Unavailable') : kb(weight)}</bdi></div>
    </section>}
    <section><h3>{t('Colors and tokens')}</h3>
      <div dir="ltr" className="space-y-2 text-left">
        {samples?.colors.map(v => <Swatch key={v} value={v} tokens={tokens} />)}
        {samples?.matches.map((token, i) => <div key={i} className="flex gap-2 break-all"><span>{token.name}</span><span className="text-zinc-500">{token.value}</span></div>)}
      </div>
    </section>
    <section><h3>{t('Used in')} · {entry.uses.length}</h3><div dir="ltr" className="space-y-2 text-left">{entry.uses.map(path)}</div></section>
  </aside>
}

function Preview({ entry, tokens, host, ask }: { entry: Entry; tokens: Token[]; host: HTMLElement; ask: Ask }) {
  const attach = useCallback((el: HTMLDivElement | null) => { if (el) el.append(host) }, [host])
  const [prior] = useState(() => new Set([...document.body.children]))
  const story = !!entry.story && entry.preview === entry.story
  const [module, load] = useState<Story>()
  const [variant, select] = useState('')
  const [blank, fail] = useState(false)
  const [samples, paint] = useState<ReturnType<typeof palette>>()
  const [sent, send] = useState<'sending' | 'sent' | 'failed'>()
  const [details, toggle] = useState<DetailsState>(() => innerWidth >= 1100 ? 'initial' : 'closed')
  const exited = useCallback(() => toggle('closed'), [])
  const open = details === 'initial' || details === 'open'
  useEffect(() => {
    let live = true
    if (!entry.preview) { fail(true); return }
    const url = '/__proto/catalog/preview.js?id=' + encodeURIComponent(entry.id) + '&v=' + encodeURIComponent(entry.version)
    import(/* @vite-ignore */ url).then(m => {
      if (!live) return
      const keys = story ? storyKeys(m) : []
      const key = story ? (keys.includes('default') ? 'default' : keys[0]) : entry.exported.split(' ')[0]
      if (!key || !m[key]) return fail(true)
      select(key); load(m)
    }, () => { if (live) fail(true) })
    return () => { live = false }
  }, [entry.id, entry.preview, entry.version, entry.exported, story])
  useEffect(() => {
    if (!module) return
    let previous = ''
    const sample = () => {
      if (document.hidden) return
      const next = palette(host, tokens, prior)
      const key = JSON.stringify(next)
      if (previous === key) return
      previous = key
      paint(next)
      fail(!next.visible)
    }
    // React commits, CSS-only changes and dialogs rendered outside the host.
    const timer = setInterval(sample, 1200)
    const first = setTimeout(sample, 180)
    return () => { clearInterval(timer); clearTimeout(first) }
  }, [module, variant, host, tokens, prior])
  const options = story && module ? storyKeys(module) : []
  const action = entry.story && <button data-story-request disabled={sent === 'sent' || sent === 'sending'} className={quiet + ' text-sky-700 dark:text-sky-300'} onClick={() => {
    send('sending'); ask(entry.id).then(() => send('sent'), () => send('failed'))
  }}><Ph name="sparkle" />{sent === 'sent' ? t('Request sent') : sent === 'failed' ? t('Try again') : blank ? t('Ask agent for live preview') : t('Improve preview')}</button>
  return <>
    <div className="flex flex-wrap items-center gap-1 border-b border-zinc-500/15 bg-[var(--desk-card)] p-2">
      {options.length > 1 && <select aria-label={t('Story state')} className="max-w-36 rounded-lg p-2 text-xs" value={variant} onChange={e => select(e.target.value)}>{options.map(k => <option key={k} value={k}>{k === 'default' ? t('Default') : k}</option>)}</select>}
      <div className="ms-auto">{!blank && action}</div>
      <button data-details-toggle aria-expanded={open} className={quiet + ' aria-expanded:bg-zinc-500/10'} onClick={() => toggle(open ? 'closing' : 'open')}><Ph name="info" />{t('Details')}</button>
    </div>
    <div className="relative flex min-h-0 flex-1">
      <div ref={attach} className="relative isolate min-w-0 flex-1 overflow-auto" />
      {blank && <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-sm text-zinc-500"><p>{t('No visible preview')}</p>{action}</div>}
      {details !== 'closed' && <>
        <div data-catalog-shade inert={!open} onClick={() => toggle('closing')} className="absolute inset-0 z-10 bg-black/25 lg:hidden dark:bg-black/50" />
        <Details state={details} exited={exited} entry={entry} tokens={tokens} samples={samples} />
      </>}
    </div>
    {module && createPortal(<div className="app w-full max-w-full">
      <Boundary key={variant} failed={() => fail(true)}>{story ? createElement(module[variant]) : <Automatic entry={entry} component={module[variant]} />}</Boundary>
    </div>, host)}
  </>
}

function Stage({ id, host, ask, refresh }: { id: string; host: HTMLElement; ask: Ask; refresh(): void }) {
  const { apps, failed } = useCatalog(true)
  const app = apps?.find(a => a.entries.some(e => e.id === id))
  const entry = app?.entries.find(e => e.id === id)
  // On a direct visit the shell learns the human-readable name after the first list arrives.
  useEffect(() => { if (entry?.name && entry.name !== id.split('.')[0]) refresh() }, [entry?.name, id, refresh])
  return <div dir={rtl ? 'rtl' : 'ltr'} className="flex h-full min-h-0 flex-col overflow-hidden lg:rounded-xl bg-zinc-50 dark:bg-zinc-950">
    {app && entry ? <Preview key={entry.preview + ':' + entry.version} entry={entry} tokens={app.tokens} host={host} ask={ask} />
      : <div className="m-auto p-5 text-sm text-zinc-500">{failed || apps ? t('Catalog unavailable') : t('Loading…')}</div>}
  </div>
}

export function mountComponent(el: HTMLElement, id: string, ask: Ask, refresh: () => void) {
  const host = document.createElement('div')
  host.dataset.mount = ''
  host.dataset.route = '__catalog-' + id + '/A'
  host.dir = 'ltr'
  host.className = 'grid min-h-full place-items-center p-5 pb-20 [&>.app]:grid [&>.app]:justify-items-center'
  const root = createRoot(el)
  root.render(<Stage id={id} host={host} ask={ask} refresh={refresh} />)
  return { host, dispose: () => root.unmount() }
}
