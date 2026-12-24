// The project tree as the sidebar (design #1 of its prototype): designs › flows › screens, each
// screen's options and the explorations built on them, then explorations on no screen. With
// Conversation first on, the page's scope cuts it (this conversation, the whole project, starred);
// off, four filters do (everything, still open, from this conversation, starred). The shell hands it what it needs through
// an api and tells it when that changed; picking inline and the island's modes come later.
import { Sidebar } from '../catalog/sidebar'
import { Level } from '../creativity'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Menu } from '@base-ui/react/menu'
import { createRoot } from 'react-dom/client'
import type { Design, Proto } from '../shell'
import { rtl, t, tn } from '../i18n'
import { numberOf, variantLabel } from '../variants'
import { treeOf, type Filter, type TreeNode } from './model'
import { Caret, Collapse, Inside, Mark, Ph, Row } from './row'
import { memory } from './memory'
import { selection } from './selection'
import { Near } from '../near'
import { armTagDrag, setTagLabels } from '../tag-drag'
import { uiBox } from '../portals'

/** What a row tags when dragged onto a comment box: an option its variant, a screen pinned to one
 *  option that option, a prototype all of it, a design or a flow every screen in it. */
const dragOf = (n: TreeNode): string[] => n.kind === 'option' || (n.kind === 'screen' && n.key.includes('/')) ? [n.route!]
  : n.kind === 'screen' || n.kind === 'exploration' ? [n.route!.split('/')[0]]
  : [...new Set(n.children.flatMap(dragOf))]

export type TreeInput = {
  protos: Proto[]; designs: Design[]
  /** The route on screen (slug/letter), or '' on an overview. */
  place: string
  /** This conversation ('' or null where there is none, as a share's viewer). */
  me: string | null
  /** Conversation first: the page's scope replaces the tree's own filters. */
  conv?: boolean
  /** What the page shows (shell.ts scope): 'all', 'favs' or 'conv:<conversation>'. */
  scope?: string
  /** The scoped conversation's name, when it isn't this one. */
  scopeName?: string
  building: Set<string>
  /** The open variant's states and tools for the sidebar's foot; null without any. */
  dock: { html: string; title: string; count: number; total: number; at: number; state: string } | null
  /** The variant being worked on, as the old sidebar's strip says it ('' when none). */
  work: string
  /** "Live · edited 2 min ago". */
  live: string
  /** The server is up, for the mark's dot. */
  up: boolean
  /** Open comments per slug. */
  counts: Record<string, number>
  /** The prototype the agent is on ('' when none). */
  workSlug?: string
  /** When each variant was last edited, known to the server since it started. */
  edits?: Record<string, number>
  /** Who recommends (its name on the sparkle's tooltip). */
  agent?: string
}
export type TreeApi = { get(): TreeInput; subscribe(fn: () => void): () => void; go(route: string): void; goWork(): void; hide(): void; name: string
  /** Scopes the page: this conversation, another ('conv:<id>'), the whole project ('all') or favorites ('favs'). */
  setScope?(scope: string): void
  /** Opens Settings on the session: the scope menu on the name keeps the way there the name used to be. */
  settings?(): void
  /** Goes to the page of a design's or a flow's first screen (its tree key), that card open in the gallery. */
  frame(key: string): void
  /** Copies the chosen variants, one a line: their links, or their ids (slug/number). */
  copyChosen(what: 'links' | 'ids', routes: string[]): void
  /** Stars them all, or takes the star off when they all have it. */
  favChosen(routes: string[]): void
  /** Whether a variant is starred. */
  isFav(route: string): boolean }

const FILTERS: [Filter, () => string][] = [['all', () => t('All')], ['open', () => t('Open')], ['mine', () => t('This conversation')], ['favs', () => t('Favorites')]]
const SECTION: Record<string, () => string> = { 'section:loose': () => t('Explorations on no screen') }
/** A tree with more rows than this draws only the explorations near the view. */
const WINDOW_ROWS = 120, ROW_H = 32
const pickedOf = (n: TreeNode) => n.children.find(c => c.kind === 'option' && c.picked)?.route
const HOVER = 'hover:bg-zinc-900/[.04] dark:hover:bg-white/[.06]'
const LIT = 'bg-sky-50 text-sky-900 dark:bg-sky-950/60 dark:text-sky-100'
/** Designs, flows, sections and what still waits on the user start open; the rest starts folded. */
const opensByDefault = (n: TreeNode) => ['design', 'flow', 'section'].includes(n.kind) || (n.kind === 'exploration' && ['open', 'stale', 'building'].includes(n.state ?? ''))
/** Where the open screen is; a pin, since a dot on these rows means new. */
const Here = () => <span title={t('The open screen is here')} aria-label={t('The open screen is here')} data-tree-here className="shrink-0"><Ph name="mapPin" className="size-3.5 text-sky-500" /></span>

/** Marks the chosen rows that touch one above or below them at the same indent, so they draw as one shape. */
function joinChosen(root: Element) {
  for (const r of root.querySelectorAll('[data-tree-join]')) r.removeAttribute('data-tree-join')
  const rows = [...root.querySelectorAll<HTMLElement>('[data-tree-chosen]')].map(el => ({ el, box: el.getBoundingClientRect(), join: [] as string[] }))
  rows.forEach((b, i) => {
    const a = rows[i - 1]
    if (a && Math.abs(a.box.bottom - b.box.top) < 1.5 && Math.abs(a.box.left - b.box.left) < 1.5 && Math.abs(a.box.right - b.box.right) < 1.5) { a.join.push('bottom'); b.join.push('top') }
  })
  for (const r of rows) if (r.join.length) r.el.dataset.treeJoin = r.join.join(' ')
}

/** What to do with the rows chosen, while there are any. At the sidebar's foot; on top in the phone's sheet, whose foot starts below the screen. */
function ChosenBar({ api, routes, top }: { api: TreeApi; routes: string[]; top?: boolean }) {
  const [copied, setCopied] = useState<'links' | 'ids' | null>(null)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = (what: 'links' | 'ids') => { api.copyChosen(what, routes); setCopied(what); clearTimeout(timer.current); timer.current = window.setTimeout(() => setCopied(null), 1600) }
  const starred = routes.every(api.isFav)
  const btn = 'grid size-8 shrink-0 place-items-center rounded-md text-zinc-500 hover:bg-zinc-900/[.06] hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white [@media(pointer:coarse)]:size-10'
  const tool = (act: string, label: string, icon: React.ReactNode, run: () => void) => <button type="button" data-tree-chosen-act={act} aria-label={label} title={label} onClick={run} className={btn}>{icon}</button>
  return (
    <section data-tree-chosen-bar aria-label={t('Selected rows')} className={'flex shrink-0 items-center gap-0.5 border-black/[.06] py-1 pe-1.5 ps-3 text-[12px] dark:border-white/10 ' + (top ? 'border-b' : 'border-t')}>
      <span role="status" className="min-w-0 flex-1 truncate font-medium">{copied ? t('Copied') : tn(routes.length, '1 selected', '{n} selected')}</span>
      {tool('links', t('Copy links'), <Ph name={copied === 'links' ? 'check' : 'linkSimple'} className="size-4" />, () => copy('links'))}
      {tool('ids', t('Copy IDs'), <Ph name={copied === 'ids' ? 'check' : 'hash'} className="size-4" />, () => copy('ids'))}
      {tool('fav', starred ? t('Unfavorite') : t('Favorite'), <Ph name={starred ? 'starFill' : 'star'} className={'size-4 ' + (starred ? 'text-amber-400' : '')} />, () => api.favChosen(routes))}
      {tool('clear', t('Clear selection'), <Ph name="x" className="size-4" />, selection.clear)}
    </section>
  )
}

/** The foot's shelf: what is finished or was left alone, with the archive inside it. It stays shut
 *  (kept in this browser) except for the one thing it can't hide: what is on screen. */
function Shelf({ nodes, archive, slug, draw, go }: { nodes: TreeNode[]; archive: TreeNode | undefined; slug: string; draw(n: TreeNode): React.ReactNode; go(route: string): void }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('proto-tree-shelf') === '1' } catch { return false } })
  const [arch, setArch] = useState(false)
  const flip = () => { const next = !open; setOpen(next); try { localStorage.setItem('proto-tree-shelf', next ? '1' : '0') } catch { /* private window */ } }
  const holds = (n: TreeNode): boolean => (!!n.route && n.route.split('/')[0] === slug) || n.children.some(holds)
  const here = nodes.find(holds)
  const held = !!(here || (archive?.children.some(holds)))
  return (
    <section data-tree-shelf aria-label={t('Settled')} className="shrink-0 border-t border-black/[.06] text-[12px] dark:border-white/10">
      <div className="mx-1.5 flex items-center gap-1.5 py-0.5 pe-2" style={{ paddingInlineStart: 2 }}>
        <Caret open={open} onFlip={flip} label={open ? t('Collapse {name}', { name: t('Settled') }) : t('Expand {name}', { name: t('Settled') })} />
        <button type="button" data-tree-shelf-head onClick={flip} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-start font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"><Ph name="tray" className="size-3.5" />{t('Settled')}</button>
        {held && !open && <Here />}
        <span className="tabular-nums text-zinc-400 dark:text-zinc-500">{nodes.length}</span>
      </div>
      {!open && here && <div className="pb-1 text-zinc-500">{draw(here)}</div>}
      <Collapse open={open}>
        <div className="max-h-56 overflow-y-auto overscroll-contain pb-1.5"><Inside>
          <div className="text-zinc-500">{nodes.map(draw)}</div>
          {archive && (
            <>
              <div className="mx-1.5 mt-1 flex items-center gap-1.5 pe-2" style={{ paddingInlineStart: 2 }}>
                <Caret open={arch} onFlip={() => setArch(!arch)} />
                <button type="button" data-tree-archive onClick={() => setArch(!arch)} className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-start text-zinc-400 hover:text-zinc-600 dark:text-zinc-500 dark:hover:text-zinc-300"><Ph name="archive" className="size-3.5" />{t('Archive')}</button>
                <span className="text-[11px] tabular-nums text-zinc-400 dark:text-zinc-600">{archive.children.length}</span>
              </div>
              <Collapse open={arch}><Inside>{archive.children.map(n => <Row key={n.key} id={n.key} depth={0} on={!!n.route && n.route.split('/')[0] === slug} onClick={() => go(n.route!)} mv={n.route} drag={dragOf(n)} label={<span dir="auto" className="text-zinc-400 dark:text-zinc-600">{n.label}</span>} />)}</Inside></Collapse>
            </>
          )}
        </Inside></div>
      </Collapse>
    </section>
  )
}

/** The sidebar's foot: the open variant's states, in one place however far the tree scrolls. It folds to
 *  one line naming the state showing, and its top edge drags it taller or shorter; dragged down past its
 *  head it folds. Both stay as left (kept in this browser). */
const DOCK_HEAD = 36, DOCK_MIN = 96
const keep = (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k) } catch { /* private window */ } }
function Dock({ dock }: { dock: NonNullable<TreeInput['dock']> }) {
  const [shut, setShut] = useState(() => { try { return localStorage.getItem('proto-tree-dock') === '0' } catch { return false } })
  const fold = (next: boolean) => { setShut(next); keep('proto-tree-dock', next ? '0' : '1') }
  const flip = () => fold(!shut)
  // The height dragged to, or none: as tall as its states, up to 45% of the sidebar.
  const [h, setH] = useState<number | null>(() => { try { const v = Number(localStorage.getItem('proto-tree-dock-h')); return v > 0 ? v : null } catch { return null } })
  const [dragging, setDragging] = useState(false)
  const box = useRef<HTMLElement>(null)
  const most = () => Math.max(DOCK_MIN, (box.current?.parentElement?.clientHeight ?? 800) * 0.75)
  const size = (v: number | null) => {
    const n = v == null ? null : Math.round(Math.min(most(), Math.max(DOCK_MIN, v)))
    setH(n); keep('proto-tree-dock-h', n == null ? '' : String(n))
    return n
  }
  const grab = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !box.current) return
    e.preventDefault()
    const grip = e.currentTarget, bottom = box.current.getBoundingClientRect().bottom
    grip.setPointerCapture(e.pointerId)
    setDragging(true)
    document.documentElement.style.cursor = 'row-resize'
    let folded = shut, last = h
    const move = (m: PointerEvent) => {
      const want = bottom - m.clientY, f = want < DOCK_HEAD + 24
      if (f !== folded) { folded = f; setShut(f) }
      if (!f) { last = Math.round(Math.min(most(), Math.max(DOCK_MIN, want))); setH(last) }
    }
    const end = () => {
      grip.removeEventListener('pointermove', move)
      setDragging(false)
      document.documentElement.style.cursor = ''
      fold(folded)
      if (last != null) size(last)
    }
    grip.addEventListener('pointermove', move)
    grip.addEventListener('lostpointercapture', end, { once: true })
  }
  const nudge = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowUp' ? 16 : e.key === 'ArrowDown' ? -16 : 0
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); return }
    if (!d) return
    e.preventDefault()
    if (shut) { if (d > 0) fold(false); return }
    const now = h ?? box.current?.offsetHeight ?? DOCK_MIN
    if (d < 0 && now <= DOCK_MIN) fold(true)
    else size(now + d)
  }
  // The state showing stays in sight, however it was reached (up and down from anywhere walk the list).
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }) }, [dock.html, shut])
  const sized = h != null && !shut
  return (
    <section ref={box} data-tree-dock data-shut={shut || undefined} aria-label={dock.title} style={sized ? { height: h, maxHeight: '75%' } : undefined}
      className={'relative flex shrink-0 flex-col border-t border-black/[.06] text-[13px] dark:border-white/10 ' + (sized ? '' : 'max-h-[45%]')}>
      <div data-tree-dock-grip role="separator" aria-orientation="horizontal" aria-label={t('Resize states')} tabIndex={0}
        aria-valuemin={DOCK_MIN} aria-valuenow={shut ? 0 : h ?? undefined} title={t('Drag to resize · double-click to reset')}
        onPointerDown={grab} onDoubleClick={() => { size(null); fold(false) }} onKeyDown={nudge}
        className="group/g absolute inset-x-0 top-0 z-10 h-2 -translate-y-1/2 cursor-row-resize touch-none focus-visible:outline-none">
        <span className={'absolute inset-x-0 top-1/2 h-px -translate-y-1/2 transition-colors group-hover/g:h-0.5 group-hover/g:bg-sky-500/50 group-focus-visible/g:h-0.5 group-focus-visible/g:bg-sky-500 ' + (dragging ? 'h-0.5 bg-sky-500' : '')} />
      </div>
      <button type="button" data-tree-dock-head aria-expanded={!shut} onClick={flip} className="flex h-9 w-full shrink-0 items-center gap-1.5 px-3 text-start text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-white">
        <Ph name={shut ? 'caretRight' : 'caretDown'} className={'size-2.5 ' + (shut && rtl ? '-scale-x-100' : '')} />
        <span dir="auto" className="min-w-0 flex-1 truncate">{dock.title}</span>
        {dock.count > 0 && (shut
          ? <span className="flex min-w-0 items-center gap-1.5"><span dir="auto" className="truncate font-medium text-zinc-900 dark:text-white">{dock.state}</span><span className="shrink-0 tabular-nums text-zinc-400">{dock.at + 1}/{dock.total}</span></span>
          : <span className="shrink-0 tabular-nums">{tn(dock.count, '{n} state', '{n} states')}</span>)}
      </button>
      {!shut && <div ref={list} data-tree-dock-list className={'min-h-0 overflow-y-auto overscroll-contain px-1.5 pb-2 ' + (sized ? 'flex-1' : '')} dangerouslySetInnerHTML={{ __html: dock.html }} />}
    </section>
  )
}

/** desk: the wide page's sidebar, which also says what each variant has and holds the dock. */
function Tree({ api, desk }: { api: TreeApi; desk?: boolean }) {
  const input = useSyncExternalStore(api.subscribe, api.get)
  // The scope is the page's (shell.ts): the tree and the gallery show the same explorations.
  const scope = input.scope ?? 'all', sid = scope.startsWith('conv:') ? scope.slice('conv:'.length) : null
  // Off, the tree keeps its own filter (kept in this browser).
  const [own, setOwn] = useState<Filter>(() => { try { return (localStorage.getItem('proto-tree-filter') as Filter) || 'all' } catch { return 'all' } })
  const choose = (f: Filter) => { setOwn(f); try { localStorage.setItem('proto-tree-filter', f) } catch { /* private window */ } }
  const filter: Filter = !input.conv ? own : sid ? 'mine' : scope === 'favs' ? 'favs' : 'all'
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [shutFavs, setShutFavs] = useState<Set<string>>(() => new Set())
  const list = useRef<HTMLDivElement>(null)
  // What a row dragged onto a comment box becomes there, written as the box writes it (tag-drag.ts).
  useEffect(() => setTagLabels(route => {
    const [slug, letter] = route.split('/'), p = input.protos.find(x => x.id === slug), v = letter && p?.variants.find(x => x.id === letter)
    return !p ? null : !letter ? `@${p.title}` : v ? `@${v.name} #${variantLabel(p, v.id)}` : null
  }), [input.protos])
  useSyncExternalStore(memory.subscribe, memory.version)
  const chosen = useSyncExternalStore(selection.subscribe, selection.get)
  // Again once a fold has finished moving the rows.
  const rootEl = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = rootEl.current
    if (!root) return
    joinChosen(root)
    if (!chosen.length) return
    const later = setTimeout(() => joinChosen(root), 240)
    return () => clearTimeout(later)
  })
  // Another filter hides rows: nothing it hides should stay chosen. A variant gone is let go of.
  useEffect(() => { selection.clear() }, [filter, sid])
  useEffect(() => { selection.keep(r => { const [slug, letter] = r.split('/'); return !!input.protos.find(p => p.id === slug)?.variants.some(v => v.id === letter) }) }, [input.protos])
  const touched = (p: Proto) => Math.max(Date.parse(p.created) || 0, memory.visitedAt(p.id), ...p.variants.flatMap(v => [input.edits?.[`${p.id}/${v.id}`] ?? 0, ...(p.versions?.[v.id] ?? []).map(x => Date.parse(x.at) || 0)]))
  const { nodes: tree, waiting, settled, waits } = treeOf(input.protos, input.designs, { filter, me: input.conv ? sid : input.me, building: input.building, settle: {
    now: Date.now(), touched, aside: memory.asideOf, seen: (route, p) => memory.isSeen(route, p.created),
    keep: id => id === input.workSlug || (input.counts[id] ?? 0) > 0,
  } })
  const nodes = tree.filter(n => n.key !== 'section:archive'), archive = tree.find(n => n.key === 'section:archive')
  useEffect(() => {
    memory.settled = new Set(settled.map(n => n.route!.split('/')[0]))
    memory.loose = new Set([...memory.settled, ...(tree.find(n => n.key === 'section:loose')?.children ?? []).map(n => n.route!.split('/')[0])])
  })
  const total = input.protos.filter(p => !p.archived).length
  const toggle = (k: string) => { auto.current.delete(k); setOpen(o => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n }) }
  /** What the place opened by itself, not the user: it folds again when the place moves on. */
  const auto = useRef(new Set<string>())

  // The place on screen opens the tree down to its row, which scrolls into view.
  const slug = input.place.split('/')[0]
  useEffect(() => {
    if (!slug) return
    memory.visit(input.place)
    // Its ancestors, opened (a design, flow or section is open while its key is not in the set). Its
    // own row opens too, unless the row already shows what is on screen: its winner.
    const path: TreeNode[] = []
    const walk = (list: TreeNode[], up: TreeNode[]): boolean => list.some(n => {
      if (n.route?.split('/')[0] === slug && n.kind !== 'option') { const showsIt = !input.place.split('/')[1] || pickedOf(n) === input.place; path.push(...up, ...(showsIt ? [] : [n])); return true }
      return walk(n.children, [...up, n])
    })
    walk(nodes, [])
    const keys = new Set(path.map(n => n.key))
    setOpen(o => {
      const next = new Set(o)
      for (const k of auto.current) if (!keys.has(k)) { next.delete(k); auto.current.delete(k) }
      for (const n of path) {
        if (opensByDefault(n)) next.delete(n.key)
        else if (!next.has(n.key)) { next.add(n.key); auto.current.add(n.key) }
      }
      return [...next].length === o.size && [...next].every(k => o.has(k)) ? o : next
    })
    requestAnimationFrame(() => list.current?.querySelector('[data-on="true"]:not([data-tree-waiting] *)')?.scrollIntoView({ block: 'nearest' }))
    // nodes change with every edit; the place is what moves the tree.
  }, [input.place]) // eslint-disable-line react-hooks/exhaustive-deps

  // Designs, flows, sections and undecided explorations start open; the rest starts closed.
  // Under Favorites everything kept starts open, to show the starred options; what is closed there is its own.
  const isOpen = (n: TreeNode) => filter === 'favs' ? !shutFavs.has(n.key) : opensByDefault(n) ? !open.has(n.key) : open.has(n.key)
  const flip = (n: TreeNode) => filter === 'favs' ? setShutFavs(o => { const s = new Set(o); if (s.has(n.key)) s.delete(n.key); else s.add(n.key); return s }) : toggle(n.key)

  const shownRows = (n: TreeNode): number => 1 + (n.children.length && isOpen(n) ? n.children.reduce((sum, c) => sum + shownRows(c), 0) : 0)
  const windowed = nodes.reduce((sum, n) => sum + shownRows(n), 0) > WINDOW_ROWS
  const holdsPlace = (n: TreeNode): boolean => (!!n.route && n.route.split('/')[0] === slug) || n.children.some(holdsPlace)
  // The first screenfuls are drawn from the first render, so a long tree never opens empty.
  let firstRows = 60
  // Every level folds alike, so the depth is in the nesting (Inside), not in the padding.
  const foldable = (list: TreeNode[]): TreeNode[] => list.flatMap(n => [...(n.kind === 'option' || n.kind === 'section' || !n.children.length ? [] : [n]), ...foldable(n.children)])
  const anyOpen = () => foldable(nodes).some(isOpen)
  const foldAll = () => { const shut = anyOpen(); auto.current.clear(); setOpen(o => { const next = new Set(o); for (const n of foldable(nodes)) { if (opensByDefault(n) === shut) next.add(n.key); else next.delete(n.key) } return next }) }
  const FoldAll = () => filter === 'favs' ? null : (
    <button type="button" data-tree-fold-all onClick={foldAll} aria-label={anyOpen() ? t('Fold everything') : t('Open everything')} title={anyOpen() ? t('Fold everything') : t('Open everything')}
      className="grid size-7 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-zinc-900/[.06] hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-white/10 dark:hover:text-zinc-200 [@media(pointer:coarse)]:size-9"><Ph name={anyOpen() ? 'foldAll' : 'openAll'} className="size-3.5" /></button>
  )
  // The agent's recommendation (meta.ts recommend): a sparkle on its option while nothing is picked.
  const recOf = (slug: string) => input.protos.find(p => p.id === slug)?.recommend
  const REC = 'text-indigo-600 dark:text-indigo-300'
  const recSays = (v: string | number) => t('{agent} suggests {v}', { agent: input.agent || t('The agent'), v: `#${v}` })
  /** A decided row says one thing, its pick; the rest of what it has is in the pick's tooltip. */
  const said = (winner: TreeNode, num: number, below: number, passed: number) => {
    const r = recOf(winner.route!.split('/')[0])
    return [`${t('Picked #{n}', { n: num })}: ${winner.label}`,
      winner.became && t('became {name}', { name: winner.became }),
      below && tn(below, '{n} exploration built on this', '{n} explorations built on this'),
      passed && tn(passed, '{n} more option', '{n} more options'),
      r && r.pick !== winner.route!.split('/')[1] && recSays(numberOf(r.pick)),
    ].filter(Boolean).join(' · ')
  }
  const favOf = (route: string) => input.protos.find(p => p.id === route.split('/')[0])?.favorites.includes(route.split('/')[1])
  const statesOf = (route: string) => { const letter = route.split('/')[1]; return desk ? (input.protos.find(p => p.id === route.split('/')[0])?.states.filter(s => !s.only?.length || s.only.includes(letter)).length ?? 0) : 0 }
  const protoOf = (n: TreeNode) => input.protos.find(p => p.id === n.route!.split('/')[0])
  const isNew = (route: string) => { const p = input.protos.find(x => x.id === route.split('/')[0]); return !!p && !memory.isSeen(route, p.created) }
  const optionEnd = (n: TreeNode) => {
    const states = statesOf(n.route!)
    return states > 0 && <span data-tree-states={states} title={tn(states, '{n} state', '{n} states')} className="shrink-0 text-[11px] tabular-nums text-zinc-400">{states}</span>
  }
  /** tone: picked (the plain row, under Favorites), passed (grey, a step back), candidate (undecided: new or seen). */
  const option = (n: TreeNode, tone: 'picked' | 'passed' | 'candidate') => {
    const num = numberOf(n.route!.split('/')[1]), on = n.route === input.place
    const seen = tone === 'candidate' && !isNew(n.route!), fresh = tone === 'candidate' && !seen
    const faint = !on && (tone === 'passed' || seen)
    return (
      <Row key={n.key} id={n.key} depth={0} on={on} onClick={() => api.go(n.route!)} mv={n.route} drag={dragOf(n)}
        icon={<span className={'grid size-4 shrink-0 place-items-center rounded text-[10px] font-semibold tabular-nums ' + (n.picked ? 'bg-emerald-500 text-white' : 'bg-zinc-900/[.06] text-zinc-500 dark:bg-white/10 dark:text-zinc-400 ') + (faint ? 'opacity-60' : '')}>{num}</span>}
        label={<span className="flex min-w-0 items-center gap-1" title={n.became ? t('became {name}', { name: n.became }) : undefined}><span dir="auto" className={'truncate ' + (faint ? 'text-zinc-500' : fresh ? 'font-medium' : '')}>{n.label}</span><Level level={n.level} />{favOf(n.route!) && <Ph name="starFill" className="size-3 shrink-0 text-amber-400" />}</span>}
        end={<>{optionEnd(n)}
          {tone === 'candidate' && recOf(n.route!.split('/')[0])?.pick === n.route!.split('/')[1] && <span data-tree-rec title={recSays(num)} className={'flex shrink-0 ' + REC}><Ph name="sparkle" className="size-3" /></span>}
          {fresh && <span data-tree-new role="img" title={t('New')} aria-label={t('New')} className="flex h-4 shrink-0 items-center"><span className="size-1.5 rounded-full bg-amber-500" /></span>}
        </>} />
    )
  }
  /** depth: how many rows above this one stick while what is on screen is inside it. up: the row it hangs under. */
  const draw = (n: TreeNode, inside = false, depth = 0, up?: TreeNode): React.ReactNode => {
    const here = !!n.route && n.kind !== 'option' && n.route.split('/')[0] === slug
    const lit = n.kind === 'option' ? n.route === input.place : here && !n.children.some(c => c.kind === 'option' && c.route === input.place)
    const shut = n.children.length ? isOpen(n) : undefined
    const kids = (nest = inside) => <Collapse open={!!shut}><Inside>{n.children.map(c => draw(c, nest, depth + 1, n))}</Inside></Collapse>
    // The path to what is on screen stays in view: each open row on it sticks under the one above
    // (0.25rem up, over the list's top padding, so nothing shows through above the first).
    const stuck = (row: React.ReactNode, wrap?: Record<string, string>) => shut && holdsPlace(n)
      ? <div {...wrap} data-tree-stuck className="sticky z-[1] bg-[var(--desk-card)]" style={{ top: `calc(${depth} * var(--tree-row) - 0.25rem)` }}>{row}</div>
      : wrap ? <div {...wrap}>{row}</div> : row
    if (n.kind === 'design') return (
      <div key={n.key}>
        {stuck(<Row id={n.key} depth={0} strong open={shut} onCaret={() => flip(n)} onClick={() => api.frame(n.key)} count={n.count} drag={dragOf(n)}
          icon={<span className="size-2.5 shrink-0 rounded-full bg-indigo-500" />} label={<span dir="auto">{n.label}</span>} end={nodes[0] === n ? <FoldAll /> : null} />)}
        {kids()}
      </div>
    )
    // A design or a flow: its caret folds it here, its name goes to its first screen's page (/slug).
    if (n.kind === 'flow') return <div key={n.key}>{stuck(<Row id={n.key} depth={0} medium open={shut} onCaret={() => flip(n)} onClick={() => api.frame(n.key)} count={n.count} drag={dragOf(n)} label={<span dir="auto">{n.label}</span>} />)}{kids()}</div>
    if (n.kind === 'section') return (
      <div key={n.key}>
        <div className="mx-1.5 mt-1 flex items-center gap-1.5 pe-1.5" style={{ paddingInlineStart: 2 }}>
          <Caret open={!!shut} onFlip={() => flip(n)} />
          <button type="button" onClick={() => flip(n)} className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-start text-[11px] font-medium text-zinc-400 hover:text-zinc-600 dark:text-zinc-500 dark:hover:text-zinc-300">
            <Ph name="squaresFour" className="size-3.5" /><span className="truncate">{SECTION[n.key]()}</span>{n.count != null && ` · ${n.count}`}
          </button>
          {nodes[0] === n && <FoldAll />}
        </div>
        <Collapse open={!!shut}>{n.children.map(c => draw(c, inside, depth, up))}</Collapse>
      </div>
    )
    if (n.kind === 'option') return option(n, n.picked ? 'picked' : 'candidate')
    const picked = pickedOf(n)
    const comments = input.counts[n.route!.split('/')[0]] ?? 0
    // "on #4" only when it isn't the pick of the row it hangs under, which already says #4.
    const upPick = up && pickedOf(up)
    const parent = n.kind === 'exploration' && n.on && !(upPick && numberOf(upPick.split('/')[1]) === n.on) ? n : null
    const title = <span dir="auto">{n.label}</span>
    const working = !!input.workSlug && (n.route!.split('/')[0] === input.workSlug || (!shut && JSON.stringify(n).includes(`"route":"${input.workSlug}/`)))
    // Its open comments, as a button. For now it opens the prototype; opening its comments there comes later.
    const comment = comments > 0 && <button type="button" data-tree-comments onClick={() => { selection.clear(); api.go(n.route!.split('/')[0]) }} title={t('Open comments')} aria-label={`${t('Open comments')}: ${comments}`}
      className="flex h-6 shrink-0 items-center gap-0.5 rounded-md px-1 text-[11px] tabular-nums text-zinc-500 hover:bg-zinc-900/[.06] hover:text-zinc-800 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white"><Ph name="chatCircle" className="size-3.5" />{comments}</button>
    const options = n.children.filter(c => c.kind === 'option'), below = n.children.filter(c => c.kind !== 'option')
    const winner = options.find(c => c.picked), passed = options.filter(c => !c.picked)
    // Decided, even when Favorites hides its pick.
    const decided = !!winner || n.state === 'done'
    const page = () => api.go(n.kind === 'exploration' ? n.route!.split('/')[0] : n.route!)
    // Built only for a row that is drawn: a long tree draws the ones near the view.
    const block = () => {
      const fresh = decided ? 0 : passed.filter(c => isNew(c.route!)).length
      // One status at the start, in the icon's place: what the row waits on. A screen keeps its own icon.
      // Its own mark (building, waiting above, changed) stays while the agent works on it: then the
      // work shows at the row's end.
      const marked = n.state === 'waits' || n.state === 'stale' || n.state === 'building'
      const icon = marked ? <Mark state={n.state!} />
        : working ? <span data-tree-working role="img" title={t('The agent is working on this')} aria-label={t('The agent is working on this')} className="grid size-4 shrink-0 place-items-center"><Ph name="sparkle" className="size-3.5 animate-pulse text-sky-500" /></span>
        : n.kind === 'screen' ? <Ph name="browser" className="size-3.5 text-sky-500" />
        : fresh ? <Mark state="open" />
        : <Ph name="shuffle" className={'size-3.5 ' + (decided ? 'text-zinc-400 dark:text-zinc-500' : 'text-amber-500')} />
      const pulse = working && marked && n.state !== 'building' && <span data-tree-working role="img" title={t('The agent is working on this')} aria-label={t('The agent is working on this')} className="size-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500" />
      // What the agent suggests, on a row with no pick: in the tooltips of its name and its count.
      const rec = !decided && n.kind === 'exploration' ? recOf(n.route!.split('/')[0]) : null, suggests = rec ? recSays(numberOf(rec.pick)) : ''
      const counts = fresh ? tn(fresh, '{n} new', '{n} new') : n.standIn ? t('#1 stands in until one is picked') : tn(passed.length, '1 option', '{n} options')
      // Decided: one row, its name with its pick's number at the end (the pick's own link). Its ⋯ and
      // Cmd + click act on the pick; open, what was built on it comes first and the options passed on
      // stay behind one more row.
      if (winner && filter !== 'favs') {
        const onIt = winner.route === input.place || lit, hidden = !shut && !onIt && holdsPlace(n)
        const num = numberOf(winner.route!.split('/')[1])
        return (
          <>
            {stuck(
              <Row id={n.key} depth={0} on={onIt} onPick={winner.route === input.place} open={shut} onCaret={() => flip(n)} onClick={page} mv={winner.route} stands={winner.route} drag={dragOf(n)} strong={!n.on && !!below.length} medium={!n.on && !below.length} icon={icon}
                label={<span className={n.on ? 'font-medium dark:text-zinc-200' : ''}>{title}{parent && <span className="text-[11px] font-normal text-zinc-400"> · {t('on #{n}', { n: parent.on! })}</span>}</span>}
                end={<span className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums text-zinc-400">{pulse}{comment}{hidden && <Here />}
                  <button type="button" data-tree-picked onClick={() => { selection.clear(); api.go(winner.route!) }} title={said(winner, num, below.length, passed.length)} aria-label={`${t('Picked #{n}', { n: num })}: ${winner.label}`}
                    className="-me-1 flex h-6 items-center gap-0.5 rounded-md px-1 font-medium text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400">
                    {favOf(winner.route!) && <Ph name="starFill" className="size-3 text-amber-400" />}<Ph name="checkFill" className="size-3.5" />{num}</button></span>} />,
              { 'data-tree-decided': '' })}
            <Collapse open={!!shut}><Inside>
              {below.map(c => draw(c, inside || windowed, depth + 1, n))}
              {below.length > 0 && passed.length > 0 ? <PassedRows n={n} drag={passed.map(c => c.route!)} more={passed.length} hold={passed.some(c => c.route === input.place)}>{options.map(c => option(c, c.picked ? 'picked' : 'passed'))}</PassedRows> : passed.length > 0 && options.map(c => option(c, c.picked ? 'picked' : 'passed'))}
            </Inside></Collapse>
          </>
        )
      }
      return (
        <>
          {stuck(<Row id={n.key} depth={0} on={lit} open={shut} onCaret={() => flip(n)} mv={n.route} drag={dragOf(n)}
            /* An exploration's name goes to its own page (/slug), its card open in the gallery; a screen's opens it. */
            onClick={() => { if (!shut) flip(n); page() }}
            icon={icon}
            label={<span title={suggests || undefined} className={n.state === 'waits' ? 'text-zinc-400' : n.state === 'open' ? 'font-medium' : ''}>{title}{parent && <span className="text-[11px] font-normal text-zinc-400"> · {t('on #{n}', { n: parent.on! })}</span>}</span>}
            end={<span className="flex shrink-0 items-center gap-1.5">
              {pulse}{comment}
              {!shut && !lit && holdsPlace(n) && <Here />}
              {n.state === 'open' && !decided && (fresh || passed.length) > 0 && <span data-mark="open" role="img" aria-label={[counts, suggests].filter(Boolean).join(' · ')} title={[counts, suggests].filter(Boolean).join(' · ')} data-tip-body={t('Open it and pick the option you want to keep.')}
                className={'shrink-0 text-[11px] font-medium tabular-nums ' + (fresh || n.standIn ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-400')}>{fresh || passed.length}</span>}
              {n.state === 'done' && <Mark state={n.state} picked={picked ? numberOf(picked.split('/')[1]) : undefined} />}
            </span>} />)}
          <Collapse open={!!shut}><Inside>
            {n.state === 'stale' && <StaleNote n={n} protos={input.protos} />}
            {options.map(c => option(c, c.picked ? 'picked' : 'candidate'))}
            {below.map(c => draw(c, inside || windowed, depth + 1, n))}
          </Inside></Collapse>
        </>
      )
    }
    return windowed && !inside
      ? <Near key={n.key} estimate={shownRows(n) * ROW_H} scroller={() => list.current} force={holdsPlace(n)} start={(firstRows -= shownRows(n)) + shownRows(n) > 0}>{block}</Near>
      : <div key={n.key}>{block()}</div>
  }
  /** A shelf row: one quiet line, its pick or that none was made. What was built on it opens under it. */
  const shelved = (n: TreeNode): React.ReactNode => {
    const options = n.children.filter(c => c.kind === 'option'), below = n.children.filter(c => c.kind !== 'option')
    const winner = options.find(c => c.picked), here = !!n.route && n.route.split('/')[0] === slug
    const shut = !!isOpen(n)
    return (
      <div key={n.key}>
        <Row id={n.key} depth={0} on={here} open={below.length ? shut : undefined} onCaret={() => flip(n)} onClick={() => api.go(n.route!)} mv={n.route} drag={dragOf(n)}
          label={<span dir="auto" className="text-[12px]">{n.label}</span>}
          end={winner ? <span className="opacity-60"><Mark state="done" picked={numberOf(winner.route!.split('/')[1])} /></span>
            : <span className="flex shrink-0 items-center gap-1 text-[11px] text-zinc-400 dark:text-zinc-600"><Ph name="eyeSlash" className="size-3.5" />{t('Not picked')}</span>} />
        {below.length > 0 && <Collapse open={shut}><Inside>{below.map(shelved)}</Inside></Collapse>}
      </div>
    )
  }

  // What the tree shows, chosen from the menu on the project's name. Without Conversation first the
  // tree keeps its own filter; with it, the page's scope (the gallery follows it too).
  const scopes: ScopeItem[] = !input.conv
    ? FILTERS.map(([k, label]) => ({ k, label: k === 'open' ? `${label()} · ${waiting}` : label(), on: filter === k, pick: () => choose(k), star: k === 'favs' }))
    : [
        // A past conversation in scope is a row of its own, so This conversation stays one tap away.
        ...(sid && sid !== input.me ? [{ k: 'past', label: input.scopeName || t('A past conversation'), on: true, pick: () => {} }] : []),
        ...(input.me ? [{ k: 'conv', label: t('This conversation'), on: !!sid && sid === input.me, pick: () => api.setScope?.(`conv:${input.me}`) }] : []),
        { k: 'all', label: `${t('Whole project')} · ${total}`, on: !sid && scope === 'all', pick: () => api.setScope?.('all') },
        { k: 'favs', label: t('Favorites'), on: !sid && scope === 'favs', pick: () => api.setScope?.('favs'), star: true },
      ]
  return (
    <div ref={rootEl} data-tree-root className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2.5 px-3">
        <ScopeMenu name={api.name} up={input.up} items={scopes} onSettings={api.settings} />
        <button type="button" onClick={api.hide} aria-label={t('Hide sidebar')} title={t('Hide sidebar · ⌘\\')} className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-900/5 dark:hover:bg-white/10"><Ph name="sidebar" className="size-[17px]" /></button>
      </div>
      {input.work && (
        <button type="button" data-tree-work onClick={api.goWork} className="mx-2 mb-1 flex min-w-0 items-center gap-2 rounded-lg bg-emerald-500/10 px-2 py-1.5 text-start text-[12px] text-emerald-800 dark:text-emerald-200">
          <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500" /><span className="truncate" dir="auto">{input.work}</span>
        </button>
      )}
      {!desk && chosen.length > 0 && <ChosenBar top api={api} routes={chosen} />}
      <div ref={list} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pb-3 pt-1 text-[13px]">
        {waits.length > 0 && <Waiting waits={waits} isNew={isNew} slug={slug} go={api.go} />}
        {nodes.length ? nodes.map(n => draw(n))
          : <p className="px-4 py-6 text-center text-[12px] text-zinc-400">{filter === 'open' ? t('Nothing waits for you') : filter === 'mine' ? t('Nothing from this conversation yet') : filter === 'favs' ? t('No favorites yet') : t('No prototypes yet')}</p>}
      </div>
      {desk && chosen.length > 0 && <ChosenBar api={api} routes={chosen} />}
      {(settled.length > 0 || archive) && <Shelf nodes={settled} archive={archive} slug={slug} draw={shelved} go={api.go} />}
      {desk && input.dock && <Dock dock={input.dock} />}
      <div className="flex h-10 shrink-0 items-center gap-2 border-t border-black/[.06] px-3 text-[12px] text-zinc-500 dark:border-white/10">
        <span className={'size-2 rounded-full ' + (input.up ? 'bg-emerald-500' : 'bg-zinc-400')} /><span className="truncate">{input.live}</span>
      </div>
    </div>
  )
}

/** What waits on the user, above the tree, in a frame and folded to one line until opened (kept in
 *  this browser): built on a pick that changed first, then new options, then the ones to pick. */
function Waiting({ waits, isNew, slug, go }: { waits: { p: Proto; state: 'open' | 'stale'; route: string }[]; isNew(route: string): boolean; slug: string; go(route: string): void }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('proto-tree-waiting') === 'open' } catch { return false } })
  const flip = () => { setOpen(!open); try { localStorage.setItem('proto-tree-waiting', open ? 'shut' : 'open') } catch { /* private window */ } }
  const rows = waits.map(w => ({ ...w, fresh: w.p.variants.filter(v => isNew(`${w.p.id}/${v.id}`)).length }))
    .sort((a, b) => rank(a) - rank(b) || b.p.created.localeCompare(a.p.created))
  return (
    <div data-tree-waiting className="mx-2 mb-2 rounded-xl border border-amber-500/40 dark:border-amber-400/25">
      <button type="button" aria-expanded={open} onClick={flip} className="flex h-8 w-full items-center gap-1.5 rounded-xl px-2 text-start text-[12px] font-medium text-amber-700 hover:bg-amber-500/[.06] dark:text-amber-300 [@media(pointer:coarse)]:h-10">
        <span className={'grid w-2.5 place-items-center transition-transform duration-200 ease-out motion-reduce:transition-none ' + (open ? '' : 'ltr:-rotate-90 rtl:rotate-90')}><Ph name="caretDown" className="size-2.5" /></span>
        {tn(rows.length, 'Waiting for you', '{n} waiting for you')}
      </button>
      <Collapse open={open}><div className="pb-1">
        {rows.map(({ p, state, route, fresh }) => (
          <Row key={p.id} id={`wait:${p.id}`} depth={0} on={p.id === slug} onClick={() => go(route)}
            icon={state === 'stale' ? <Mark state="stale" />
              : fresh ? <span className="grid size-4 shrink-0 place-items-center"><span className="size-1.5 rounded-full bg-amber-500" /></span>
              : <Ph name="shuffle" className="size-3.5 text-amber-500" />}
            label={<bdi className={fresh ? 'font-medium' : ''}>{p.title}</bdi>}
            end={state === 'open' && (fresh || p.variants.length) > 0 && <span data-tree-wait-count role="img" aria-label={fresh ? tn(fresh, '{n} new', '{n} new') : tn(p.variants.length, '1 option', '{n} options')} title={fresh ? tn(fresh, '{n} new', '{n} new') : tn(p.variants.length, '1 option', '{n} options')}
              className={'shrink-0 text-[11px] font-medium tabular-nums ' + (fresh ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-400')}>{fresh || p.variants.length}</span>} />
        ))}
      </div></Collapse>
    </div>
  )
}
const rank = (w: { state: 'open' | 'stale'; fresh: number }) => w.state === 'stale' ? 0 : w.fresh ? 1 : 2

/** The options passed on, behind one row, under what was built on a decided exploration. */
function PassedRows({ n, more: count, hold, drag, children }: { n: TreeNode; more: number; hold: boolean; drag: string[]; children: React.ReactNode[] }) {
  const [more, setMore] = useState(false), open = more || hold
  return (
    <>
      <button type="button" data-tree-more={n.key} aria-expanded={open} onClick={() => setMore(!more)} data-drag={JSON.stringify(drag)} onPointerDown={e => armTagDrag(e, () => drag)} className="mx-1.5 flex h-8 w-[calc(100%-12px)] items-center gap-1.5 rounded-lg px-2 text-start text-[12px] text-zinc-400 hover:bg-zinc-900/[.04] dark:text-zinc-500 dark:hover:bg-white/[.06] [@media(pointer:coarse)]:h-10">
        <span className={'grid place-items-center transition-transform duration-200 ease-out motion-reduce:transition-none ' + (open ? '' : 'ltr:-rotate-90 rtl:rotate-90')}><Ph name="caretDown" className="size-2.5" /></span>
        <Ph name="rows" className="size-3.5" />{open ? t('Hide') : tn(count, '{n} more option', '{n} more options')}
      </button>
      <Collapse open={open}>{children}</Collapse>
    </>
  )
}

/** A stale exploration, open: which option it was built on and which one is picked now. */
function StaleNote({ n, protos }: { n: TreeNode; protos: Proto[] }) {
  const p = protos.find(x => `exp:${x.id}` === n.key), parent = p?.from && protos.find(x => x.id === p.from!.proto)
  if (!p?.from || !parent?.picked) return null
  return (
    <div className="mb-1 rounded-lg bg-amber-50 px-2 py-1.5 text-[12px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" style={{ marginInlineStart: 8, marginInlineEnd: 8 }}>
      {t('Built on #{was}, and #{now} is picked now', { was: numberOf(p.from.variant), now: numberOf(parent.picked) })}
    </div>
  )
}

/** The tree as a component, for a host that renders it in a root of its own (the phone's tree sheet). */
export function TreeView({ api, desk }: { api: TreeApi; desk?: boolean }) {
  const { place } = useSyncExternalStore(api.subscribe, api.get)
  return <Sidebar place={place} go={api.go} hide={desk ? api.hide : undefined}><Tree api={api} desk={desk} /></Sidebar>
}

/** Draws the tree into host; the shell calls the api's listeners when anything it reads changed. */
export function mountTree(host: HTMLElement, api: TreeApi) {
  createRoot(host).render(<TreeView api={api} desk />)
}

type ScopeItem = { k: string; label: string; on: boolean; pick(): void; star?: boolean }
const SCOPE_ITEM = 'flex h-9 cursor-default items-center gap-2.5 rounded-lg px-2 outline-none data-[highlighted]:bg-zinc-900/[.05] dark:data-[highlighted]:bg-white/[.07]'

/** The project's mark and name: what the tree shows (the scope, written under the name) and the way
 *  to the session's settings, in one menu. It took the place of the row of tabs under the name. */
function ScopeMenu({ name, up, items, onSettings }: { name: string; up?: boolean; items: ScopeItem[]; onSettings?: () => void }) {
  const now = items.find(i => i.on) ?? items[0]
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger data-tree-session data-tree-scope-menu="" aria-label={`${name}: ${now?.label ?? ''}`} title={t('Show')}
        className="-ms-1 flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-1 text-start hover:bg-zinc-900/5 data-[popup-open]:bg-zinc-900/5 dark:hover:bg-white/10 dark:data-[popup-open]:bg-white/10">
        <span className="relative grid size-7 shrink-0 place-items-center rounded-lg bg-zinc-900 text-[13px] font-bold text-white dark:bg-white dark:text-zinc-900">{(name[0] || 'P').toUpperCase()}
          <span data-tree-live={up ? 'on' : 'off'} className={'absolute -end-1 -top-1 size-2.5 rounded-full ring-2 ring-white dark:ring-zinc-950 ' + (up ? 'bg-emerald-500' : 'bg-zinc-400')} /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold leading-tight" dir="auto">{name}</span>
          {now && <span data-tree-scope-now className="block truncate text-[11.5px] leading-tight text-zinc-500 dark:text-zinc-400" dir="auto">{now.label}</span>}
        </span>
        <Ph name="caretDown" className="size-2.5 shrink-0 text-zinc-400" />
      </Menu.Trigger>
      <Menu.Portal container={uiBox()}>
        <Menu.Positioner side="bottom" align="start" sideOffset={4} collisionPadding={8} className="z-[260] outline-none">
          <Menu.Popup data-tree-scope="" className="w-[max(14rem,var(--anchor-width))] max-w-[calc(100vw-1rem)] rounded-xl border border-black/10 bg-white p-1 text-[13px] text-zinc-800 shadow-lg outline-none transition-[opacity,transform] duration-150 ease-out data-ending-style:opacity-0 data-starting-style:-translate-y-1 data-starting-style:opacity-0 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100">
            <Menu.Group>
              <Menu.GroupLabel className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-zinc-400">{t('Show')}</Menu.GroupLabel>
              <Menu.RadioGroup value={now?.k}>
                {items.map(i => (
                  <Menu.RadioItem key={i.k} value={i.k} data-tree-filter={i.k} aria-label={i.label} closeOnClick onClick={() => { if (!i.on) i.pick() }} className={SCOPE_ITEM}>
                    {i.star ? <Ph name="starFill" className={'size-3.5 ' + (i.on ? 'text-amber-500' : 'text-zinc-400')} /> : <span className="size-3.5 shrink-0" />}
                    <span className="min-w-0 flex-1 truncate" dir="auto">{i.label}</span>
                    <Menu.RadioItemIndicator className="shrink-0 text-zinc-500"><Ph name="checkSimple" className="size-4" /></Menu.RadioItemIndicator>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
            {onSettings && <>
              <Menu.Separator className="mx-2 my-1 h-px bg-black/[.07] dark:bg-white/10" />
              <Menu.Item data-tree-settings onClick={onSettings} className={SCOPE_ITEM}>
                <Ph name="gear" className="size-3.5 text-zinc-500" /><span className="min-w-0 flex-1 truncate">{t('Session settings')}</span>
              </Menu.Item>
            </>}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
