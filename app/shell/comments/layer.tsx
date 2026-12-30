// Over the design: the outline on what the pointer is on, a numbered pin on each commented
// element (or on the spot itself, for one pinned with a long press), the ring under a holding
// finger, the outline that stays on what a new comment is being written on, the composer beside
// the one being written, and a sent comment's card.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAgentName, useCtx } from './ctx'
import { frameClicks } from '../view/frame'
import { climb, describe, find } from './dom'
import { listen } from '../quiet'
import { Glide, HoldRing, HoverBox, Marquee, MIN_REGION, useBoxes, usePick } from './inspect'
import { editable } from './types'
import { Composer } from './composer'
import { freeze, release, watch } from './hover'
import { useRows } from './list'
import { progress, type Said } from './store'
import type { Box, Item, Target } from './types'
import { Icon, PinDot, Reply, STATE, Body } from './ui'
import { sameView } from '../view/sizes'
import { t } from '../i18n'

function Pins({ items, boxes, active, onOpen, compare }: { compare?: boolean; items: { item: Item; done: boolean }[]; boxes: Record<string, Box>; active: string | null; onOpen: (id: string) => void }) {
  // Comments hidden in something closed share their opener: one pin there, with how many.
  const via = new Map<string, { n: number; ids: string[] }>()
  for (const { item: c, done } of items) {
    const b = boxes[c.id]
    if (!b?.via || done) continue
    const k = `${Math.round(b.x)},${Math.round(b.y)}`, g = via.get(k) ?? { n: c.n, ids: [] }
    g.ids.push(c.id); g.n = Math.min(g.n, c.n); via.set(k, g)
  }
  return <>{[...via].map(([k, g]) => {
    const b = boxes[g.ids[0]]
    return (
      <button key={`via-${k}`} data-shoot="comment-via" onClick={() => onOpen(g.ids[0])}
        aria-label={g.ids.length > 1 ? t('{n} comments inside: open', { n: g.ids.length }) : t('Comment {n}, inside: open', { n: g.n })}
        title={g.ids.length > 1 ? t('{n} comments are in what this opens. Click to open it.', { n: g.ids.length }) : t('This comment is in what this opens. Click to open it.')}
        className="pointer-events-auto absolute z-20 rounded-full shadow-md ring-2 ring-white ring-offset-0 transition hover:scale-110 dark:ring-zinc-950"
        style={{ left: b.x + b.w - 10, top: b.y - 10 }}>
        <span className="relative block">
          <PinDot n={g.n} />
          <span className="absolute -bottom-1 -end-1 grid min-w-3.5 place-items-center rounded-full bg-zinc-900 px-0.5 text-[9px] font-bold leading-[14px] text-white ring-1 ring-white dark:bg-white dark:text-zinc-900">{g.ids.length > 1 ? g.ids.length : '↓'}</span>
        </span>
      </button>
    )
  })}{items.map(({ item: c, done }) => {
    const b = boxes[c.id]
    if (!b || b.via) return null
    const on = active === c.id
    // A spot's pin sits on the spot; an element's on its top right corner.
    const pt = !!c.target?.point, whole = !!c.target?.whole
    const ring = done ? 'ring-emerald-500' : 'ring-proto-primary-ring'
    // The variant as a whole has no corner of its own to sit on: its pin is inside the top left, and its outline is the edge of the design.
    return (
      <div key={c.id}>
        {on && (pt
          ? <div className={`pointer-events-none absolute z-10 size-8 rounded-full ring-2 ${ring}`} style={{ left: b.x - 16, top: b.y - 16 }} />
          : whole
            ? <div className={`pointer-events-none absolute z-10 ring-2 ring-inset ${ring}`} style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />
            : <div className={`pointer-events-none absolute z-10 rounded-md ring-2 ${ring}`} style={{ left: b.x - 3, top: b.y - 3, width: b.w + 6, height: b.h + 6 }} />)}
        {!done && <button data-comment={c.id} onClick={() => onOpen(c.id)} aria-label={whole ? t('Comment {n}, on the whole variant', { n: c.n }) : t('Comment {n}', { n: c.n })} className="pointer-events-auto absolute z-20 rounded-full shadow-md ring-2 ring-white transition hover:scale-110 dark:ring-zinc-950" style={pt ? { left: b.x - 10, top: b.y - 10 } : whole ? { left: b.x + 8, top: b.y + 8 } : { left: b.x + b.w - 10, top: b.y - 10 }}>
          <PinDot n={c.n} label={compare ? c.variant : undefined} whole={whole} />
        </button>}
      </div>
    )
  })}</>
}

export function Layer() {
  const { host, act } = useCtx()
  const { s, rows, held } = useRows('editor')
  const m = s.mode
  // Tagging an element from a comment on the motion, which is written in the motion dock.
  const tagging = m.kind === 'tag' || (m.kind === 'time' && !!m.tagging)
  const picking = m.kind === 'pick' || tagging
  const editing = m.kind === 'compose' || m.kind === 'tag' ? m : null
  const editedItem = editing?.id ? s.items.find(x => x.id === editing.id) : undefined

  const { hover, hold, drag, confirm, up, down } = usePick(picking && !!s.place, m.kind === 'compose' && !!s.place, {
    onPick: (t, trail) => (tagging ? act.tagDone(t) : s.wholeTag ? act.wholeTagDone(t) : act.begin(t, undefined, trail)),
    onCancel: () => (tagging ? act.tagDone(null) : s.wholeTag ? act.wholeTagDone(null) : act.stop()),
    onGuard: act.guard,
  })
  const verb = tagging || s.wholeTag ? t('Tag') : held ? t('Continue your comment') : t('Comment')
  // While a finger has inspected an element in pick mode, the comments island mirrors it so tapping
  // the bar's input opens the same composer (or confirms the tag) without reaching the small outline tab.
  const touchInspected = !!hover?.touch && m.kind === 'pick' && !!s.place
  useEffect(() => {
    act.setInspect(touchInspected ? confirm : null)
    return () => act.setInspect(null)
  }, [touchInspected, confirm, act])

  // Hover-only parts of the design (hover.ts): while picking, whatever a hover made appear stays up
  // while the pointer is on it; from the moment a comment's pin goes down until it is closed, the
  // design's hover is held as it was.
  const writing = m.kind === 'compose'
  useEffect(() => {
    const mount = picking && s.place ? host.mount() : null
    return mount ? watch(mount) : undefined
  }, [host, picking, s.place])
  useEffect(() => {
    const mount = writing ? host.mount() : null
    if (!mount) return
    freeze(mount)
    return release
  }, [host, writing])

  // ⌥-click comments on one element without turning comment mode on, in a device view's frame too.
  useEffect(() => {
    if (!s.place || m.kind !== 'idle') return
    const alt = (e: MouseEvent) => {
      const mount = host.mount(), t = e.target as HTMLElement
      if (!e.altKey || !mount || !mount.contains(t) || t === mount) return
      e.preventDefault(); e.stopPropagation()
      act.begin(describe(mount, t))
    }
    listen(document, 'click', alt, true)
    frameClicks.add(alt)
    return () => { document.removeEventListener('click', alt, true); frameClicks.delete(alt) }
  }, [host, act, s.place, m.kind])

  // Only comments are on the design; a decision (Pick, More, Build) is on the variant as a whole.
  // One written in a device view is on that layout: its pin shows over the view at that size only.
  const here = rows.filter(r => r.here && r.item.target && !r.item.action && sameView(r.item.target.view, s.place?.view))
  const listed = here.map(r => ({ id: r.item.id, t: s.place?.compare ? { ...r.item.target!, source: { proto: r.item.proto, variant: r.item.variant, ...(r.item.state ? { state: r.item.state } : {}) } } : r.item.target! }))
  if (editing && !editing.id) listed.push({ id: '__new', t: editing.target })
  // The whole-variant box has the focus: the variant is outlined edge to edge, with no composer.
  // Variants side by side: each one the comment goes to is outlined.
  const wholes = !s.wholeFocus || !s.place ? [] : act.chosenWholes()?.map(w => w.target) ?? (() => { const w = act.wholeTarget(); return w ? [w] : [] })()
  wholes.forEach((t, k) => listed.push({ id: `__whole${k}`, t }))
  const boxes = useBoxes(listed)
  if (!s.place) return null
  const phone = s.place.phone
  const nextN = Math.max(0, ...s.items.filter(i => i.proto === s.place!.proto && i.variant === (editing?.target.source?.variant ?? s.place!.variant)).map(i => i.n)) + 1
  // What a new comment is on stays outlined while it is written (an existing one is outlined by its pin).
  const onNew = editing && !editing.id ? boxes['__new'] : undefined
  const onSpot = !!editing?.target.point
  const opened = !editing && s.active ? rows.find(r => r.item.id === s.active && r.here && !r.item.time) : undefined
  return (
    <>
      <HoverBox hover={hover} verb={verb} onConfirm={confirm} onUp={up} onDown={down} />
      <HoldRing at={hold} />
      <Marquee box={drag} />
      {onNew && m.kind === 'compose' && m.target.region && <RegionEdit box={onNew} />}
      <Glide item={onNew && !onSpot && !(m.kind === 'compose' && m.target.region) ? { box: onNew } : null} pad={3} className="rounded-md border-2 border-proto-primary-ring bg-proto-primary/[.08]">
        {h => onNew && !onSpot && m.kind === 'compose' && !m.target.region && <Climb box={h.box} up={canClimb(host.mount(), m.target)} down={!!m.trail?.length} />}
      </Glide>
      {onNew && onSpot && <div className="pointer-events-none absolute z-10 size-8 rounded-full ring-2 ring-proto-primary-ring" style={{ left: onNew.x - 16, top: onNew.y - 16 }} />}
      {wholes.map((_, k) => { const b = boxes[`__whole${k}`]; return b && (
        <div key={k} data-whole-outline className="pointer-events-none absolute z-10 border-2 border-proto-primary-ring bg-proto-primary/[.05]" style={{ left: b.x, top: b.y, width: b.w, height: b.h }}>
          <span className="absolute start-14 top-0 inline-flex h-6 items-center gap-1.5 rounded-b-md bg-proto-primary px-2 text-[11px] font-semibold text-proto-primary-fg"><Icon name="frame" className="size-3" />{t('Whole variant')}</span>
        </div>
      ) })}
      <Pins items={here.map(r => ({ item: r.item, done: r.state === 'done' }))} boxes={boxes} active={s.active} onOpen={act.open} compare={s.place.compare} />
      {editing && (
        <Composer key={editing.id ?? '__new'} target={editing.target} n={editedItem?.n ?? nextN} place={boxes[editing.id ?? '__new'] ?? (editedItem?.re && boxes[editedItem.re.id]) ?? null}
          sheet={phone} tagging={m.kind === 'tag'} editing={!!editedItem} id={editedItem?.id}
          initial={editedItem ?? (editing.kind === 'compose' && editing.quote ? { body: [`“${editing.quote}” `], tags: [] } : held?.target ? held : undefined)} />
      )}
      {opened && <ReadCard row={opened} box={boxes[opened.item.id]} canEdit={editable(opened.item, opened.turns[0].state)} />}
    </>
  )
}

// Which sides of the region each handle moves: [left, top, right, bottom].
const HANDLES: { at: string; sides: [number, number, number, number]; cursor: string; corner?: true }[] = [
  { at: 'left-0 top-0 h-2.5 w-full -translate-y-1/2', sides: [0, 1, 0, 0], cursor: 'ns-resize' },
  { at: 'bottom-0 left-0 h-2.5 w-full translate-y-1/2', sides: [0, 0, 0, 1], cursor: 'ns-resize' },
  { at: 'left-0 top-0 h-full w-2.5 -translate-x-1/2', sides: [1, 0, 0, 0], cursor: 'ew-resize' },
  { at: 'right-0 top-0 h-full w-2.5 translate-x-1/2', sides: [0, 0, 1, 0], cursor: 'ew-resize' },
  { at: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2', sides: [1, 1, 0, 0], cursor: 'nwse-resize', corner: true },
  { at: 'right-0 top-0 translate-x-1/2 -translate-y-1/2', sides: [0, 1, 1, 0], cursor: 'nesw-resize', corner: true },
  { at: 'bottom-0 left-0 -translate-x-1/2 translate-y-1/2', sides: [1, 0, 0, 1], cursor: 'nesw-resize', corner: true },
  { at: 'bottom-0 right-0 translate-x-1/2 translate-y-1/2', sides: [0, 0, 1, 1], cursor: 'nwse-resize', corner: true },
]

// The four corner marks, as [is right, is bottom], and the sides each one resizes.
const CORNERS: { right: boolean; bottom: boolean; sides: [number, number, number, number] }[] = [
  { right: false, bottom: false, sides: [1, 1, 0, 0] }, { right: true, bottom: false, sides: [0, 1, 1, 0] },
  { right: false, bottom: true, sides: [1, 0, 0, 1] }, { right: true, bottom: true, sides: [0, 0, 1, 1] },
]
/** How near a corner the pointer comes for its mark to grow. */
const CORNER_NEAR = 24

/**
 * The region a new comment is on, while it is written: dragged by its inside to move it, by an
 * edge or a corner to resize it. Let go, the comment is on the new box (and its picture retaken).
 * At rest it is a thin outline; thin marks on its corners show while the pointer is on it, and
 * the corner the pointer nears (or drags) grows, so it reads as the one to grab.
 */
function RegionEdit({ box }: { box: Box }) {
  const { host, act } = useCtx()
  const [live, setLive] = useState<Box | null>(null)
  const [hover, setHover] = useState(false)
  const [nearest, setNearest] = useState(-1)
  const [held, setHeld] = useState<[number, number, number, number] | null>(null)
  // The box drawn while dragging stays until the comment's own box has caught up with it.
  const key = `${box.x},${box.y},${box.w},${box.h}`
  useEffect(() => setLive(null), [key])
  const grab = (e: React.PointerEvent, sides: [number, number, number, number]) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const x0 = e.clientX, y0 = e.clientY, b0 = box
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    setHeld(sides)
    let next = b0
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0
      let l = b0.x, t = b0.y, r = b0.x + b0.w, b = b0.y + b0.h
      // The inside moves every side; a handle only its own, never past the side across from it.
      const all = !sides.some(Boolean)
      if (all || sides[0]) l = all ? l + dx : Math.min(l + dx, r - MIN_REGION)
      if (all || sides[1]) t = all ? t + dy : Math.min(t + dy, b - MIN_REGION)
      if (all || sides[2]) r = all ? r + dx : Math.max(r + dx, l + MIN_REGION)
      if (all || sides[3]) b = all ? b + dy : Math.max(b + dy, t + MIN_REGION)
      next = { x: l, y: t, w: r - l, h: b - t }
      setLive(next)
    }
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up)
      setHeld(null)
      if (next === b0) return setLive(null)
      const L = host.layer.getBoundingClientRect()
      act.reshape(L.left + next.x, L.top + next.y, L.left + next.x + next.w, L.top + next.y + next.h)
    }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
  }
  const near = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setNearest(CORNERS.findIndex(c => Math.hypot(e.clientX - (c.right ? r.right : r.left), e.clientY - (c.bottom ? r.bottom : r.top)) < CORNER_NEAR))
  }
  const b = live ?? box
  const shown = hover || !!held
  return (
    <div data-inspect-ui data-region-edit onPointerDown={e => grab(e, [0, 0, 0, 0])} title={t('Drag to move; drag an edge or a corner to resize')}
      onPointerEnter={() => setHover(true)} onPointerLeave={() => { setHover(false); setNearest(-1) }} onPointerMove={near}
      className="pointer-events-auto absolute z-20 cursor-move touch-none rounded-[3px] border border-proto-primary-ring/70 bg-proto-primary/[.07]"
      style={{ left: b.x, top: b.y, width: b.w, height: b.h }}>
      {CORNERS.map((c, k) => {
        const big = k === nearest || (!!held && c.sides.every((v, i) => v === held[i]))
        return <span key={k} className={`pointer-events-none absolute transition-all duration-150 ease-out ${c.bottom ? '-bottom-px border-b-2' : '-top-px border-t-2'} ${c.right ? '-right-px border-r-2' : '-left-px border-l-2'} ${c.bottom ? (c.right ? 'rounded-br-[3px]' : 'rounded-bl-[3px]') : (c.right ? 'rounded-tr-[3px]' : 'rounded-tl-[3px]')} ${big ? 'size-5 border-proto-primary' : 'size-2.5 border-proto-primary-ring'} ${shown ? 'opacity-100' : 'opacity-0'}`} />
      })}
      {HANDLES.map(h => <span key={h.at} onPointerDown={e => grab(e, h.sides)} className={`absolute ${h.at} ${h.corner ? 'size-3.5' : ''}`} style={{ cursor: h.cursor }} />)}
    </div>
  )
}

/** Whether the element a comment is on has a parent inside the design to move up to. */
function canClimb(mount: HTMLElement | null, t: Target) {
  const el = mount && find(mount, t)
  return !!el && !!climb(mount!, el)
}

/**
 * The tab on the top edge of a new comment's outline: Parent moves the comment up to the element
 * around it, and the arrow beside it steps back down to where it came from. Drawn inside the
 * outline's top edge when there is no room above it.
 */
function Climb({ box, up, down }: { box: Box; up: boolean; down: boolean }) {
  const { act } = useCtx()
  if (!up && !down) return null
  const inside = box.y < 26
  const btn = 'inline-flex h-5 items-center gap-1 px-1.5 hover:bg-white/15'
  return (
    <div data-inspect-ui className={`pointer-events-auto absolute left-1/2 flex -translate-x-1/2 items-stretch whitespace-nowrap bg-proto-primary-ring text-[11px] font-semibold text-proto-primary-fg shadow ${inside ? 'top-0 rounded-b' : 'bottom-full rounded-t'}`}>
      {up && <button onClick={act.parent} title={t('Comment on the element around it')} className={`${btn} ${inside ? 'rounded-es' : 'rounded-ss'} ${down ? '' : inside ? 'rounded-ee' : 'rounded-se'}`}><Icon name="up" className="size-3" />{t('Parent')}</button>}
      {up && down && <span className="my-1 w-px bg-white/30" />}
      {down && <button onClick={act.down} aria-label={t('Back to the element inside')} title={t('Back to the element inside')} className={`${btn} ${inside ? 'rounded-ee' : 'rounded-se'} ${up ? '' : inside ? 'rounded-es' : 'rounded-ss'}`}><Icon name="child" className="size-3" /></button>}
    </div>
  )
}

/** A sent or answered comment, opened from the list: what was asked and what Claude did, small, under its element. */
function ReadCard({ row, box, canEdit }: { row: { item: Item; state: ReturnType<typeof progress>['state']; reply: Said | null; here: boolean }; box?: Box; canEdit: boolean }) {
  const agent = useAgentName()
  const { host, act } = useCtx()
  const el = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); act.close() } }
    // A press anywhere else puts it away (the press still does what it was for), and so does
    // a minute of nobody touching it. The list and the pins open their own.
    const away = (e: PointerEvent) => {
      const t = e.target as Element
      if (el.current?.contains(t) || t.closest?.('[data-cbody], [role=dialog], [data-inspect-ui]') || t.closest?.('button[aria-label^="Comment "]')) return
      act.close()
    }
    const timer = window.setTimeout(act.close, 60_000)
    listen(document, 'keydown', k, true)
    listen(document, 'pointerdown', away, true)
    return () => { document.removeEventListener('keydown', k, true); document.removeEventListener('pointerdown', away, true); clearTimeout(timer) }
  }, [act, row.item.id])
  // Under the element and its outline; above it only when there is no room below.
  useLayoutEffect(() => {
    if (!box || !el.current) return
    const H = host.layer.clientHeight, W = host.layer.clientWidth, w = el.current.offsetWidth, h = el.current.offsetHeight
    const below = box.y + box.h + 10
    const top = below + h <= H - 8 ? below : box.y - 10 - h >= 8 ? box.y - 10 - h : Math.max(8, Math.min(below, H - h - 8))
    setAt({ left: Math.min(Math.max(box.x, 8), Math.max(8, W - w - 8)), top })
  }, [box?.x, box?.y, box?.w, box?.h, row.reply?.text, host])
  if (!box) return null
  const { item, state, reply } = row
  return (
    <div ref={el} className="pointer-events-auto absolute z-30 max-h-[min(50dvh,24rem)] overflow-y-auto [overflow-wrap:anywhere] w-[min(15rem,calc(100%-1rem))] rounded-xl border border-black/10 bg-white p-2 text-[11px] leading-4 shadow-xl shadow-black/15 dark:border-white/10 dark:bg-zinc-900" style={{ left: at?.left ?? box.x, top: at?.top ?? box.y + box.h + 10, visibility: at ? 'visible' : 'hidden' }}>
      <div className="flex items-center gap-1.5 text-[10px]">
        <PinDot n={item.n} done={state === 'done'} size="sm" whole={item.target?.whole} />
        <span dir="auto" className="min-w-0 flex-1 truncate font-medium text-zinc-500">{item.target?.whole ? t('Whole variant') : t('Comment')}</span>
        <span className={`shrink-0 ${STATE[state].cls}`}>{state === 'seen' ? t('{agent} is on it', { agent }) : STATE[state].label}</span>
      </div>
      <button data-shoot="return-note" className="mt-1 flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-proto-primary-soft-fg hover:bg-zinc-500/10"
        onClick={() => { act.close(); act.openIsland(true) }}><Icon name="left" />{t('Back to comment')}</button>
      <Body c={item} className="mt-1 block whitespace-pre-wrap text-zinc-800 dark:text-zinc-200" />
      {reply && <span className="mt-1.5 block"><Reply text={reply.text} by={reply.by} small /></span>}
      {canEdit && <button data-shoot="edit-sent" onClick={() => act.edit(item.id)} className="mt-1 inline-flex h-6 items-center gap-1 rounded-md px-1 text-[11px] font-medium text-proto-primary-soft-fg hover:bg-zinc-900/5 dark:hover:bg-white/10"><Icon name="share-pencil" className="size-3" />{t('Edit')}</button>}
    </div>
  )
}
