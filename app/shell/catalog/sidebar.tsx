import { useEffect, useState, type ReactNode } from 'react'
import { t, tn } from '../i18n'
import { Ph } from '../tree/row'
import { componentId, prefix, request, useCatalog, type Entry } from './data'

const labels = { all: t('All'), existing: t('Existing'), planned: t('Planned'), copied: t('Copied') }
const dots = { existing: 'bg-emerald-500', planned: 'bg-amber-500', copied: 'bg-violet-500' }

export function Status({ entry }: { entry: Entry }) {
  return <span className="inline-flex items-center gap-1.5"><span className={'size-1.5 rounded-full ' + dots[entry.status]} />{labels[entry.status]}</span>
}

export function Sidebar({ place, go, hide, children }: { place: string; hide?(): void; go(route: string): void; children: ReactNode }) {
  const id = componentId(place.split('/')[0])
  const [on, set] = useState(!!id)
  const [count, setCount] = useState(0)
  const [app, choose] = useState('')
  const [search, query] = useState('')
  const [filter, select] = useState<keyof typeof labels>('all')
  const { apps, failed } = useCatalog(on)
  useEffect(() => { set(!!id); choose('') }, [id])
  useEffect(() => { if (!on) void request<{ count: number }>('summary').then(r => setCount(r.count), () => {}) }, [on])
  const current = apps?.find(a => app ? a.app === app : a.entries.some(e => e.id === id)) ?? apps?.[0]
  const n = on && apps ? apps.reduce((s, a) => s + a.entries.length, 0) : count
  const rows = current?.entries.filter(e => (filter === 'all' || e.status === filter) && e.name.toLowerCase().includes(search.trim().toLowerCase()))
  return <>
    <div data-catalog-strip className="flex h-10 shrink-0 items-stretch gap-px bg-zinc-100 px-1 pt-1 dark:bg-zinc-800">
      {[false, true].map(c => {
        const label = c ? t('Component catalog') : t('Prototypes')
        return <button key={label} title={label} aria-label={label} aria-pressed={on === c} data-catalog-tab={c ? 'catalog' : 'tree'}
          onClick={() => set(c)} className="relative grid w-11 place-items-center rounded-t-lg text-zinc-500 hover:text-zinc-900 aria-pressed:bg-[var(--desk-card)] aria-pressed:text-zinc-950 aria-pressed:shadow-[0_-1px_3px_#0001] dark:hover:text-white dark:aria-pressed:text-white">
          <Ph name={c ? 'squaresFour' : 'treeStructure'} className="size-[19px]" />
          {c && n > 0 && <span className="absolute end-0 bottom-1 min-w-3.5 rounded-full bg-sky-600 px-1 text-[10px] font-semibold leading-[14px] text-white">{n}</span>}
        </button>
      })}
      {on && hide && <button type="button" onClick={hide} aria-label={t('Hide sidebar')} title={t('Hide sidebar')} className="ms-auto grid size-8 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-500/10"><Ph name="sidebar" /></button>}
    </div>
    <div hidden={on} className="min-h-0 flex-1">{children}</div>
    {on && <section data-catalog-sidebar className="flex min-h-0 flex-1 flex-col gap-3 pt-4">
      <h2 className="px-4 text-sm font-semibold">{t('Components')}</h2>
      {apps && apps.length > 1 && <select aria-label={t('App')} className="mx-3 rounded-lg border border-zinc-500/20 p-2" value={current?.app} onChange={e => choose(e.target.value)}>
        {apps.map(a => <option key={a.app} value={a.app}>{a.app}</option>)}
      </select>}
      <label className="mx-3 flex items-center gap-2 rounded-lg border border-zinc-500/15 bg-zinc-500/5 px-2.5 text-zinc-500">
        <Ph name="magnifyingGlass" /><input type="search" dir="auto" value={search} onChange={e => query(e.target.value)} placeholder={t('Find a component')} aria-label={t('Find a component')} className="h-9 min-w-0 flex-1 text-[13px] text-zinc-900 dark:text-white" />
      </label>
      <div className="mx-3 flex flex-wrap gap-1">{(Object.keys(labels) as (keyof typeof labels)[]).map(k =>
        <button key={k} data-catalog-filter={k} aria-pressed={filter === k} onClick={() => select(k)} className="rounded-md px-2 py-1.5 text-xs text-zinc-500 hover:bg-zinc-500/5 aria-pressed:bg-zinc-500/10 aria-pressed:font-semibold aria-pressed:text-zinc-900 dark:aria-pressed:text-white">{labels[k]}</button>)}</div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-3">
        {rows?.map(e => <button key={e.id} data-component={e.id} aria-current={e.id === id} onClick={() => go(prefix + e.id + '/A')}
          className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-start hover:bg-zinc-500/5 aria-[current=true]:bg-sky-500/10 aria-[current=true]:text-sky-700 dark:aria-[current=true]:text-sky-300">
          <Ph name="cube" /><span className="min-w-0 flex-1"><bdi className="block truncate text-[13px] font-medium">{e.name}</bdi>
          <span className="text-[11px] text-zinc-500"><Status entry={e} /></span></span>
          <span className="text-xs tabular-nums text-zinc-500">{tn(e.uses.length, '1 file', '{n} files')}</span>
        </button>)}
        {!rows?.length && <p className="px-2 py-5 text-center text-xs leading-5 text-zinc-500">{failed ? t('Catalog unavailable') : !apps ? t('Loading…') : current?.entries.length ? t('No matches') : t('Add components to DESIGN.md or pick a prototype with declared components.')}</p>}
      </div>
    </section>}
  </>
}
