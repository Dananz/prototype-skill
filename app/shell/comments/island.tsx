// The comments island: one small bar floating over the stage, collapsed most of the time. Select
// (pick an element to comment on), a box for a comment on the whole variant, and the count, which
// opens the list above the same bar. When the agent starts on a comment, finishes it or replies,
// the island grows for a moment to say so, like a system notification, and its edge takes the
// colour of the news. A wide screen keeps it on an edge of the stage (island-drag.ts): flat on the
// foot or the top, or upright on the side (the right, the left in Hebrew), where it rests as a small tab, widens into a rail under the
// pointer and opens as the full-height panel. A phone has it as the top row of one bar with the
// pill, flush with the screen's foot, and its count opens the list in it. Docked (Settings, the
// classic layout), a wide screen has it as the side panel's Comments tab instead: the list, and the
// same bar at its foot.
import { createPortal } from 'react-dom'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { lang, rtl, t, tn } from '../i18n'
import { useAgentName, useCtx } from './ctx'
import { islandPrefs, useIslandPrefs, type IslandPrefs } from './island-prefs'
import { useEdgeDrag, type Side } from './island-drag'
import { CommentList, Notices, PhoneReplyBox, REPLY_TAG_OWNER, useRows } from './list'
import { linksNew } from './links'
import { Icon, Listening, plain } from './ui'
import { useKeyboardInsets } from './keyboard'
import { usePhoneDrawer } from './phone-drawer'
import type { Chosen, CState } from './types'
import { useTagField } from './tag-field'
import { isSendKey, sendKeyLabel } from './enter-sends'
import { OptionsTray, useOptionsTray } from './options'
import { RoundTray, useRoundTray } from './round'

type Kind = 'working' | 'done' | 'reply'
type News = { key: number; kind: Kind; title: string; text: string }
const EDGE: Record<Kind, string> = { working: '#f59e0b', done: '#10b981', reply: '#0ea5e9' }
const SHOWN_MS = 4500
const RANK: Record<Kind, number> = { working: 1, done: 2, reply: 3 }

const phoneMq = () => matchMedia('(max-width: 639px)')
const usePhone = () => useSyncExternalStore(l => { const mq = phoneMq(); mq.addEventListener('change', l); return () => mq.removeEventListener('change', l) }, () => phoneMq().matches)

/**
 * What changed since the last look at the list: a comment the agent took (sent → seen), finished
 * (→ done) or answered (a new reply). The most telling one is shown for a few seconds; a reply
 * also counts as unread until the list is opened.
 */
function useNews(rows: ReturnType<typeof useRows>['rows'], agent: string, which: IslandPrefs['news'], ready: boolean) {
  const last = useRef<Map<string, { state: CState; reply: string }> | null>(null)
  const [news, setNews] = useState<News | null>(null)
  const [unread, setUnread] = useState(0)
  const n = useRef(0)
  const now = rows.map(r => [r.item.id, r.state, [...r.turns].reverse().find(x => x.reply)?.reply?.text ?? ''] as const)
  const sig = JSON.stringify(now)
  useEffect(() => {
    // Until the server's first word on them, sent comments read as just sent: comparing then would
    // announce, after a reload, what was finished long ago.
    if (!ready) return
    const before = last.current
    last.current = new Map(now.map(([id, state, reply]) => [id, { state, reply }]))
    // The first look, and a page that just opened, have nothing new: only what changes after.
    if (!before) return
    let next: News | null = null
    for (const [id, state, reply] of now) {
      const b = before.get(id), row = rows.find(r => r.item.id === id)
      if (!b || !row) continue
      const words = plain(row.item)
      const kind: Kind | null = reply && reply !== b.reply ? 'reply' : state === 'done' && b.state !== 'done' ? 'done' : state === 'seen' && b.state === 'sent' ? 'working' : null
      if (!kind || (next && RANK[next.kind] >= RANK[kind])) continue
      next = kind === 'reply' ? { key: 0, kind, title: t('{agent} replied', { agent }), text: reply }
        : kind === 'done' ? { key: 0, kind, title: t('Done'), text: words }
        : { key: 0, kind, title: t('{agent} is on it', { agent }), text: words }
    }
    if (!next) return
    if (next.kind === 'reply') setUnread(u => u + 1)
    if (which === 'off' || (which === 'replies' && next.kind !== 'reply')) return
    setNews({ ...next, key: ++n.current })
  }, [sig, ready])
  useEffect(() => {
    if (!news) return
    const id = window.setTimeout(() => setNews(null), SHOWN_MS)
    return () => clearTimeout(id)
  }, [news])
  return { news, unread, read: () => { setUnread(0); setNews(null) } }
}

/** The news row keeps the last news a moment after it goes, so it fades out instead of vanishing. */
function useShown(news: News | null) {
  const [shown, setShown] = useState(news)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (news) { setShown(news); setLeaving(false); return }
    if (!shown) return
    setLeaving(true)
    const id = window.setTimeout(() => { setShown(null); setLeaving(false) }, 320)
    return () => clearTimeout(id)
  }, [news?.key])
  return { shown, leaving }
}

const NEWS_ICON: Record<Kind, string> = { working: 'spinner', done: 'check', reply: 'comment' }

export function Island({ dock }: { dock: HTMLElement }) {
  const { act, copyStore, host } = useCtx()
  const copying = useSyncExternalStore(copyStore.subscribe, () => copyStore.get().on)
  const agent = useAgentName()
  const { s, rows, drafts, stalled } = useRows()
  const prefs = useIslandPrefs()
  const phone = usePhone()
  // Options chosen on the design (options.tsx) wait here, above the bar, to be sent.
  const optionsTray = useOptionsTray(), roundTray = useRoundTray()
  const tray = optionsTray || roundTray
  const docked = !!prefs.docked && !phone
  // On an exploration's own page there is no design to point at: the box is on all of it.
  const onCard = !s.place && !!s.card
  // Variants side by side on the stage: the box says which of them a comment goes to.
  const chosen = !onCard && s.chosen && s.chosen.length > 1 ? s.chosen : null
  const chosenOn = chosen ? chosen.filter(c => !s.chosenOff.includes(c.route)) : null
  const refsOf = (l: Chosen[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(l.map(c => `#${c.label}`))
  const wholeLabel = s.place?.proto.startsWith('__catalog-') ? t('Comment on the entire component') : onCard ? t('Comment on the entire prototype')
    : chosen && chosenOn ? (!chosenOn.length ? t('Turn one on to comment') : chosenOn.length === chosen.length ? t('Comment on all {n}', { n: chosen.length }) : chosenOn.length === 1 ? t('Comment on {v} only', { v: `#${chosenOn[0].label}` }) : chosen.length > 3 ? t('Comment on {k} of {n}', { k: chosenOn.length, n: chosen.length }) : t('Comment on {list}', { list: refsOf(chosenOn) }))
    : t('Comment on the entire variant')
  const fanLabel = chosenOn && chosenOn.length > 1 ? t('Send to {n}', { n: chosenOn.length }) : ''
  // Past six the chips end in +N, and from ten the pill is one summary: both open the whole list.
  const [checklist, setChecklist] = useState(false)
  // The pill glides to its chips' width as they come and go; the chips of a pill that just appeared
  // pop in one after another, and a chip added later pops in on its own.
  const [rowW, setRowW] = useState(0), born = useRef(0), rowRo = useRef<ResizeObserver | null>(null)
  const chipRow = useCallback((el: HTMLDivElement | null) => {
    rowRo.current?.disconnect(); rowRo.current = null
    if (!el) { setRowW(0); return }
    born.current = performance.now(); setRowW(el.offsetWidth)
    const ro = new ResizeObserver(() => setRowW(el.offsetWidth)); ro.observe(el); rowRo.current = ro
  }, [])
  const popIn = (i: number) => ({ animationDelay: `${performance.now() - born.current < 300 ? 60 + i * 35 : 0}ms` })
  const POP = 'animate-[proto-isl-pop_.45s_cubic-bezier(.3,1.6,.5,1)_both] motion-reduce:animate-none'
  useEffect(() => { if (!chosen) setChecklist(false) }, [!!chosen])
  useEffect(() => {
    if (!checklist) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setChecklist(false) } }
    const down = (e: PointerEvent) => { if (!(e.target as Element | null)?.closest?.('[data-chosen-pill]')) setChecklist(false) }
    addEventListener('keydown', key, true); addEventListener('pointerdown', down, true)
    return () => { removeEventListener('keydown', key, true); removeEventListener('pointerdown', down, true) }
  }, [checklist])
  const { news, unread, read } = useNews(rows, agent, prefs.news, !!s.inbox)
  const { shown, leaving } = useShown(news)
  const [focus, setFocus] = useState(false)
  // The box: words, and chips where other variants (its @ menu) and elements picked on the design (the
  // menu's Tag an element) were tagged. A picked element comes back with the box (and on the right
  // edge, the panel it is in) open again and the cursor after it.
  const field = useTagField({
    owner: 'island',
    reopen: () => { if (docked) return 0; if (!phone && side) act.openIsland(true); return side ? 160 : 0 },
    onKey: e => {
      // Mod Enter adds and sends, as in the element composer; with nothing typed it sends the drafts.
      if (isSendKey(e)) { e.preventDefault(); e.stopPropagation(); if (act1 === 'add') { add(); if (!s.live) void act.send() } else if (act1 === 'send' && !s.sending) void act.send() }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); field.el()?.blur() }
    },
  })
  const empty = field.empty
  const card = useRef<HTMLDivElement>(null)
  const lastPanel = useRef(0)
  const cap = useRef<HTMLDivElement>(null)
  const listScroll = useRef<HTMLDivElement>(null)
  const [replyBox, setReplyBox] = useState<HTMLSpanElement | null>(null)
  // Keep the reply mounted while the phone's picker has the stage.
  const replyPicking = phone && s.wholeTag && s.tagOwner?.startsWith(REPLY_TAG_OWNER)
  const open = (s.island && !replyPicking) || docked
  // Typing on a phone, the bar rides the keyboard and the pill row under it steps aside (shell.ts).
  const { top: keyboardTop, bottom: kb } = useKeyboardInsets(phone && (focus || (open && !!replyBox)))
  const phoneTyping = phone && (focus || kb > 0 || keyboardTop > 0)
  const drawer = usePhoneDrawer(phone, s.island, cap, keyboardTop, kb, () => act.openIsland(false))
  const expandDrawer = drawer.expand
  useLayoutEffect(() => {
    const list = listScroll.current
    if (!phone || !open || !replyBox || !list) return
    expandDrawer()
    const revealReply = () => {
      const view = list.getBoundingClientRect(), box = replyBox.getBoundingClientRect()
      // Scroll within the comments, leaving the page and the keyboard's viewport in place.
      if (box.top < view.top || box.height + 12 > view.height) list.scrollTop += box.top - view.top
      else if (box.bottom + 12 > view.bottom) list.scrollTop += box.bottom + 12 - view.bottom
    }
    revealReply()
    const observer = new ResizeObserver(revealReply)
    observer.observe(list)
    observer.observe(replyBox)
    return () => observer.disconnect()
  }, [phone, open, replyBox, expandDrawer])
  useEffect(() => {
    const zone = cap.current?.closest('[data-zone]')
    zone?.toggleAttribute('data-typing', phoneTyping)
    return () => zone?.removeAttribute('data-typing')
  }, [phoneTyping])
  const picking = s.mode.kind === 'pick'
  // Selecting an element to comment on (the button or C), or to tag in the box: the open list folds
  // away, so the whole design is free to point at. A reply manages its own temporary fold above.
  useEffect(() => { if (picking && s.island && (!s.wholeTag || s.tagOwner === 'island')) act.openIsland(false) }, [picking])
  // ⇧C, or a sidebar row's Comment on this: the cursor goes in the box. A tick later, so the key
  // that asked (⇧C) has finished and its letter cannot land in the box.
  useEffect(() => {
    if (!s.focusAsk) return
    act.askDone()
    // Upright, the box is in the panel: it opens first, and the cursor goes in once it has grown.
    const upright = !phone && side && !s.island && !docked
    if (upright) act.openIsland(true)
    window.setTimeout(() => field.focus(), upright ? 140 : 0)
  }, [s.focusAsk, act])
  useEffect(() => () => act.wholeFocus(false), [act])
  // Opened, the list has been seen.
  useEffect(() => { if (open || s.sheet) read() }, [open, s.sheet])

  // On a wide screen it rests on an edge of the stage (island-drag.ts). `side` turns with the drag,
  // ahead of the preferences, so the card stands upright while it is still held.
  const sideOf = (place: IslandPrefs['place']): Side | null => place === 'right' ? 'right' : null
  const [side, setSide] = useState<Side | null>(sideOf(prefs.place))
  useEffect(() => setSide(sideOf(prefs.place)), [prefs.place])
  const [rail, setRail] = useState(false)
  // Folding the panel, its contents stay a moment, fading at full width while the card shrinks to
  // the tab, so nothing reflows on the way; opening or folding, the rail's hover starts over.
  const [closing, setClosing] = useState(false)
  // Sizes dragged by hand (the edges of the open list or panel), live while dragged, kept on release.
  const [size, setSize] = useState({ listH: prefs.listH, listW: prefs.listW, sideW: prefs.sideW })
  const [resizing, setResizing] = useState(false)
  const wasOpen = useRef(open)
  useEffect(() => {
    setRail(false)
    const was = wasOpen.current
    wasOpen.current = open
    if (!was || open || !side) return setClosing(false)
    setClosing(true)
    const id = window.setTimeout(() => setClosing(false), 300)
    return () => clearTimeout(id)
  }, [open])
  // From the very render that folds it, not one later: otherwise the tab's hover area fills the
  // still-large card for a frame and the pointer over it reads as a hover.
  const folding = closing || (wasOpen.current && !open && !!side)
  useEdgeDrag({
    card, on: !phone && !docked && (!!s.place || onCard) && !copying, place: prefs.place, along: prefs.along, full: !!side && open,
    onSide: next => { setSide(next); setRail(false) },
    // Picked up, the open list folds out of the way.
    onHold: on => { setRail(false); if (on && s.island) act.openIsland(false) },
    onDrop: (place, along) => islandPrefs.set({ place, along }),
  })

  // Copy mode is the other way of acting on the design, with a bar of its own: a wide screen puts
  // the island away while it is on, so the lines it marks are all free to press.
  // The long placeholder only where it fits on one line; a narrow phone gets the short one.
  const [fits, setFits] = useState(true)
  useLayoutEffect(() => {
    const el = field.el()
    const c = document.createElement('canvas').getContext('2d')
    if (!el || !c) return
    const f = () => {
      const cs = getComputedStyle(el)
      c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      setFits(c.measureText(wholeLabel).width <= el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight))
    }
    f()
    const ro = new ResizeObserver(f)
    ro.observe(el)
    return () => ro.disconnect()
  }, [phone, docked, !!s.place, onCard, wholeLabel])
  // One button beside the box goes through every state, its width gliding between them: hidden, the
  // add arrow while there is text, the Send n pill while drafts wait, hidden again. Leaving, it keeps
  // what it showed until it has shrunk away; the pill's width is measured off a hidden copy.
  const act1: 'add' | 'send' | null = !empty ? 'add' : drafts > 0 && !s.live ? 'send' : null
  const lastAct = useRef(act1)
  if (act1) lastAct.current = act1
  const shownAct = act1 ?? lastAct.current
  const sendLabel = s.sending ? t('Sending…') : tn(drafts, 'Send {n}', 'Send {n}')
  // Several variants on: the add arrow is a pill that says how many, and adds and sends at once.
  const fan = act1 === 'add' && !!fanLabel
  const pillText = shownAct === 'add' && fanLabel ? fanLabel : sendLabel
  // Measured again each time the copy mounts, too: the bar (and the copy with it) is not there while
  // the side panel is folded to its tab, so the panel opened later kept a width of 0 and had no Send.
  const pillEl = useRef<HTMLSpanElement | null>(null)
  const [pillW, setPillW] = useState(0)
  const pillRef = useCallback((el: HTMLSpanElement | null) => { pillEl.current = el; if (el) setPillW(el.offsetWidth) }, [])
  useLayoutEffect(() => { if (pillEl.current) setPillW(pillEl.current.offsetWidth) }, [pillText, phone, docked, !!s.place, onCard])
  if (!docked && ((!s.place && !onCard) || (copying && !phone))) return null

  const add = () => { const n = field.read(); if ((onCard ? act.commentProto : act.commentWhole)(n.body, n.tags, n.shots)) field.clear() }
  const addSend = () => { add(); if (!s.live) void act.send() }
  const typing = focus || !empty
  const working = rows.some(r => r.state === 'seen' && !r.stopped)
  const live = news && !open ? news : null
  const edge = live ? EDGE[live.kind] : working ? EDGE.working : ''
  const top = prefs.place === 'top' && !phone
  // Viewers' new comments from share links count too, in the colour of news that waits on you.
  const fromLinks = linksNew(s.links)
  const total = rows.length + fromLinks
  const dot = (unread || fromLinks) && !open ? EDGE.reply : working ? EDGE.working : total ? EDGE.done : ''
  const width = phone ? '100%' : open ? size.listW ?? 440 : tray ? 500 : typing ? 400 : shown && !open ? 360 : 300
  const showNews = !!shown && !open
  // Send n takes the field's room: then the short placeholder, so it stays on one line.
  const sendShown = empty && drafts > 0 && !s.live
  const openList = () => act.openIsland(!s.island)
  // The count: a comments icon carrying the number as a badge, in the colour of the news. A new reply
  // pops it once and leaves it blue until the list is opened; nothing keeps pulsing. The news colours
  // are light, so their number is near-black (white on them barely reads); the grey keeps white.
  const mark = (
    <span className="relative grid place-items-center">
      <Icon name="chats" className="size-[18px]" />
      {total > 0 && <span key={`u${unread}-${fromLinks}`} data-link-badge={fromLinks > 0 ? fromLinks : undefined} className={`absolute -end-2 -top-2 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-semibold tabular-nums transition-colors duration-500 ${(unread > 0 || fromLinks > 0) && !open ? 'animate-[proto-isl-pop_.5s_cubic-bezier(.3,1.6,.5,1)]' : ''}`} style={{ background: dot || '#71717a', color: dot ? '#18181b' : '#fff' }}>
        {total}
      </span>}
    </span>
  )

  const newsRow = (
    <div className="grid transition-[grid-template-rows] duration-500 ease-[cubic-bezier(.2,.9,.25,1)]" style={{ gridTemplateRows: showNews ? '1fr' : '0fr' }}>
      <div className="min-h-0 overflow-hidden">
        {shown && (
          <button type="button" data-shoot="island-news" data-news={shown.kind} onClick={() => { read(); openList() }} tabIndex={showNews ? 0 : -1}
            className="flex w-full items-center gap-2.5 px-3 pb-0.5 pt-2.5 text-start">
            <span key={`i${shown.key}`} className={`grid size-7 shrink-0 place-items-center rounded-full text-white ${leaving ? 'animate-[proto-isl-out_.3s_ease-in_forwards]' : 'animate-[proto-isl-pop_.5s_cubic-bezier(.3,1.6,.5,1)]'}`} style={{ background: EDGE[shown.kind] }}><Icon name={NEWS_ICON[shown.kind]} className={`size-3.5 ${shown.kind === 'working' ? 'animate-spin' : ''}`} /></span>
            <span key={`t${shown.key}`} className={`min-w-0 flex-1 ${leaving ? 'animate-[proto-isl-out_.3s_ease-in_forwards]' : 'animate-[proto-isl-rise_.45s_cubic-bezier(.2,.9,.3,1)_both]'}`}>
              <span className="block truncate text-[13px] font-medium">{shown.title}</span>
              <span dir="auto" className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{shown.text}</span>
            </span>
          </button>
        )}
      </div>
    </div>
  )

  const listBody = (fold?: ReactNode) => (<>
    <div data-island-grip {...(phone ? drawer.grip : {})} className={`relative flex shrink-0 cursor-grab items-center gap-2 px-3.5 pb-1 ${phone ? 'touch-none select-none pt-6 active:cursor-grabbing' : 'pt-3'}`}>
      {phone && <button type="button" data-comment-drawer-handle aria-label={drawer.full ? t('Half the screen') : t('Full screen')} onClick={drawer.toggle}
        className="absolute inset-x-12 top-0 flex h-6 items-center justify-center rounded-full">
        <span aria-hidden className="h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-600" />
      </button>}
      <h2 className="text-[13px] font-semibold">{t('Comments')}</h2>
      <Listening on={!!s.inbox?.listening} stalled={stalled > 0} className="ms-auto" />
      {fold || (!docked && <button type="button" data-shoot="island-collapse" onClick={() => act.openIsland(false)} aria-label={t('Collapse the comments')} title={t('Collapse the comments')} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-500 hover:bg-zinc-900/5 active:bg-zinc-900/10 dark:text-zinc-400 dark:hover:bg-white/10 dark:active:bg-white/15">
        <Icon name="chev" className="size-4" />
      </button>)}
    </div>
    {/* The list fades out at its own foot, so the fade never lies over what comes after it (a notice,
        the tags over the box). */}
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={listScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
        <PhoneReplyBox.Provider value={phone ? setReplyBox : null}><CommentList /></PhoneReplyBox.Provider>
      </div>
      <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-white to-transparent dark:from-zinc-900" />
    </div>
    <div className="shrink-0 space-y-2 px-2 empty:hidden"><Notices /></div>
  </>)
  // On a phone only the list's height animates, including to zero on dismissal. Combining that
  // with the grid's desktop fold would grow the list back to its snap height as a swipe ends.
  const list = (
    <div data-island-list className={`grid ${phone ? '' : 'transition-[grid-template-rows] duration-500 ease-[cubic-bezier(.2,.9,.25,1)]'}`} style={{ gridTemplateRows: phone || open ? '1fr' : '0fr' }} inert={!open}>
      <div className="min-h-0 overflow-hidden">
        <div data-shoot="comments" className={`flex flex-col ${phone ? (drawer.dragging ? '' : 'transition-[height] duration-300 ease-out motion-reduce:transition-none') : 'max-h-[min(30rem,calc(100dvh-12rem))]'}`} style={phone ? { height: open ? drawer.height : 0 } : size.listH ? { height: size.listH, maxHeight: 'calc(100dvh - 9rem)' } : undefined}>{listBody()}</div>
      </div>
    </div>
  )

  // When an element is highlighted by touch in pick mode, the bar's input turns into a direct
  // trigger to comment on (or tag) it, opening the same composer as the outline's Comment button.
  const tapSelected = picking && s.inspected && empty
  const placeholder = tapSelected ? (s.wholeTag ? t('Tag selected element') : t('Comment on selected element'))
    : picking ? (s.wholeTag ? t('Click what to tag') : phone ? t('Tap an element') : t('Click what to comment on'))
    : (typing || phone || onCard || !!chosen) && !sendShown && fits ? wholeLabel : t('Comment…')
  // Typing on a phone, the box takes the whole width: the select button, Send and the count fold out
  // of the row, Select and Send open in the box's foot and the count over it. A draft left at rest
  // folds to its first line, so the row keeps its height.
  const lift = phone && focus && !replyPicking
  const rest1 = phone && !focus && !empty && !tapSelected
  const phoneFold = (gone: boolean, w: number) => ({ width: gone ? 0 : w, marginInlineStart: gone ? -8 : 0, opacity: gone ? 0 : 1, transition: `width .42s ${SOFT}, margin .42s ${SOFT}, opacity .25s ease-out` })
  const row = (
    <div className={`relative flex shrink-0 items-end ${phone ? 'gap-2 p-2' : 'gap-1.5 p-1.5'}`}>
      {!onCard && <div inert={lift} className="shrink-0 overflow-hidden" style={phone ? phoneFold(lift, 40) : undefined}><button type="button" data-act="comment:toggle" data-shoot="comment" aria-pressed={picking} aria-label={t('Select an element to comment on')}
        title={picking ? t('Stop selecting · Esc') : `${t('Select an element to comment on')} · C`}
        className={`grid shrink-0 place-items-center rounded-full transition-colors ${phone ? 'size-10' : 'size-8'} ${picking ? 'bg-proto-primary text-proto-primary-fg' : 'bg-zinc-900/[.05] text-zinc-600 hover:bg-zinc-900/10 hover:text-zinc-900 dark:bg-white/[.08] dark:text-zinc-300 dark:hover:bg-white/15 dark:hover:text-white'}`}>
        <Icon name={phone ? (picking ? 'tap-on' : 'tap') : picking ? 'select-on' : 'select'} className={phone ? 'size-5' : 'size-4'} />
      </button></div>}
      <div className={`relative min-w-0 flex-1 ${phone ? 'rounded-[20px] bg-zinc-900/[.05] dark:bg-white/[.08]' : ''}`}>
        <div {...field.props} data-shoot="whole-input" enterKeyHint="enter" inert={tapSelected} aria-hidden={tapSelected || undefined}
          aria-label={wholeLabel} aria-placeholder={placeholder} title={`${onCard || s.place?.proto.startsWith('__catalog-') ? wholeLabel : t('Comment on the whole variant')} · ⇧C`}
          onFocus={() => { setFocus(true); act.wholeFocus(true) }} onBlur={() => { field.props.onBlur(); setFocus(false); act.wholeFocus(false) }}
          style={phone ? { transition: `max-height .42s ${SOFT}` } : undefined}
          className={`${lift ? 'max-h-[264px]' : rest1 ? 'max-h-10 !overflow-hidden line-clamp-1 [mask-image:linear-gradient(#000_32px,transparent_32px)]' : 'max-h-[116px]'} w-full overflow-y-auto whitespace-pre-wrap break-words outline-none ${phone ? 'min-h-10 rounded-[20px] px-4 py-2 text-base leading-6' : 'min-h-8 rounded-2xl px-3 py-1.5 text-[13px] leading-5 [@media(pointer:coarse)]:text-base'} ${phone ? '' : 'bg-zinc-900/[.05] focus:ring-2 focus:ring-proto-primary-ring dark:bg-white/[.08]'} ${tapSelected ? 'opacity-0' : ''}`} />
        {empty && !tapSelected && <span aria-hidden className={`pointer-events-none absolute inset-x-0 top-0 truncate text-start text-zinc-400 ${phone ? 'px-4 py-2 text-base leading-6' : 'px-3 py-1.5 text-[13px] leading-5 [@media(pointer:coarse)]:text-base'}`}>{placeholder}</span>}
        {tapSelected && <button type="button" data-shoot="pick-input" onClick={() => act.confirmInspect()}
          className={`absolute inset-0 flex w-full items-center bg-proto-primary-soft text-start text-proto-primary-soft-fg ring-1 ring-inset ring-proto-primary-ring/40 transition-colors active:bg-proto-primary/[.14] ${phone ? 'rounded-[20px] px-4 text-base leading-6' : 'rounded-2xl px-3 text-[13px] leading-5 [@media(pointer:coarse)]:text-base'}`}>
          <span className="truncate">{placeholder}</span>
        </button>}
        {phone && <div inert={!lift} className="grid" style={{ gridTemplateRows: lift ? '1fr' : '0fr', opacity: lift ? 1 : 0, transition: `grid-template-rows .42s ${SOFT}, opacity .3s ease-out` }}>
          <div className="min-h-0 overflow-hidden">
            <div className="flex items-center justify-between px-1.5 pb-1.5">
              {onCard ? <span /> : <button type="button" data-act="comment:toggle" data-shoot="comment-foot" aria-label={t('Select an element to comment on')}
                onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => field.el()?.blur()}
                className="grid size-[34px] place-items-center rounded-full bg-zinc-900/[.05] text-zinc-600 dark:bg-white/[.08] dark:text-zinc-300">
                <Icon name="tap" className="size-[18px]" />
              </button>}
              <button type="button" data-shoot="whole-add-foot" onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
                onClick={sendShown ? act.send : fanLabel ? addSend : add} disabled={sendShown ? s.sending : empty}
                aria-label={sendShown || fanLabel ? undefined : t('Add the comment')}
                className={`flex h-[34px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-proto-primary text-xs font-semibold text-proto-primary-fg transition-colors duration-200 ease-out disabled:bg-zinc-900/[.06] disabled:text-zinc-500 motion-reduce:transition-none dark:disabled:bg-white/10 dark:disabled:text-zinc-400 ${sendShown || fanLabel ? 'px-3' : 'w-[34px]'}`}>
                {/* Typing, the foot's button adds; emptied with drafts waiting, it is Send n, as the row's pill is at rest. */}
                <Icon name="send" className={sendShown || fanLabel ? 'size-3.5' : 'size-4'} />{sendShown ? sendLabel : fanLabel}
              </button>
            </div>
          </div>
        </div>}
      </div>
      <div inert={!act1 || lift} className="relative shrink-0"
        style={{ width: lift ? 0 : act1 === 'send' || fan ? pillW : act1 ? (phone ? 40 : 32) : 0, marginInlineStart: act1 && !lift ? 0 : phone ? -8 : -6, opacity: lift ? 0 : 1, transition: `width .42s ${SOFT}, margin .42s ${SOFT}, opacity .25s ease-out` }}>
        <span ref={pillRef} aria-hidden className="invisible absolute flex items-center gap-1.5 whitespace-nowrap px-3 text-xs font-semibold"><Icon name="send" className="size-3.5" />{pillText}</span>
        <button type="button" data-shoot={shownAct === 'send' ? 'send' : 'whole-add'} onClick={shownAct === 'send' ? act.send : fan ? addSend : add} disabled={shownAct === 'send' && s.sending}
          aria-label={shownAct === 'send' || fan ? undefined : t('Add the comment')}
          title={fan ? `${tn(chosenOn!.length, 'Send one comment to each of the {n} to {agent}', 'Send one comment to each of the {n} to {agent}', { agent })} · ${sendKeyLabel()}` : shownAct === 'send' ? `${tn(drafts, 'Send {n} to {agent}', 'Send {n} to {agent}', { agent })} · ${sendKeyLabel()}` : s.live ? `${t('Add the comment')} · ${sendKeyLabel()}` : t('Add, to send with the rest · {key} adds and sends to {agent}', { key: sendKeyLabel(), agent })}
          className={`flex w-full items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap rounded-full bg-proto-primary text-xs font-semibold text-proto-primary-fg hover:bg-proto-primary-hover disabled:opacity-60 ${phone ? 'h-10' : 'h-8'}`}
          style={act1
            // In, it pops a little past its size as its room opens; out, it shrinks and fades a beat ahead of the room closing.
            ? { transform: 'none', opacity: 1, transition: `transform .5s cubic-bezier(.3,1.5,.5,1) 60ms, opacity .2s ease-out 60ms, background-color .15s` }
            : { transform: 'scale(.3)', opacity: 0, transition: `transform .24s cubic-bezier(.4,0,1,1), opacity .18s ease-in, background-color .15s` }}>
          <Icon name="send" className={`shrink-0 ${shownAct === 'send' || fan ? 'size-3.5' : phone ? 'size-5' : 'size-4'}`} />
          {(shownAct === 'send' || fan) && <span key={fan ? 'fan' : 'label'} className="animate-[proto-isl-rise_.35s_cubic-bezier(.2,.9,.25,1)_both]">{pillText}</span>}
        </button>
      </div>
      {/* Upright, the panel has its own fold button and the count is its header's. */}
      {(phone || (!side && !docked)) && <button type="button" data-shoot="island-open" onClick={() => { read(); openList() }} aria-expanded={open} inert={lift} style={phone ? phoneFold(lift, 40) : undefined} aria-label={open ? t('Collapse the comments') : tn(total, 'Open {n} comment', 'Open all {n} comments')}
        className={`flex shrink-0 items-center rounded-full text-xs ${phone ? 'size-10 justify-center gap-0.5 overflow-hidden' : 'h-8 gap-1.5 px-2'} text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10`}>
        {/* Wide, the count is the comments icon with its badge, as on the side tab. A phone has no room
            for it: the count itself takes the news colour, lined up over the pill's end button. */}
        {phone ? <span className="tabular-nums" data-link-badge={fromLinks > 0 ? fromLinks : undefined} style={dot ? { color: dot } : undefined}>{total}</span> : <span className="me-0.5">{mark}</span>}
        <span className={`transition-transform duration-300 ${open !== top ? 'rotate-180' : ''}`}><Icon name="caret-up" className="size-3 opacity-60" /></span>
      </button>}
    </div>
  )

  const bar = phone ? (
    <div className="flex shrink-0 flex-col">
      <div inert={!lift} className="grid" style={{ gridTemplateRows: lift ? '1fr' : '0fr', opacity: lift ? 1 : 0, transition: `grid-template-rows .42s ${SOFT}, opacity .3s ease-out` }}>
        <div className="min-h-0 overflow-hidden">
          <div className="flex justify-end px-4 pt-2.5">
            <button type="button" data-shoot="island-open-top" aria-expanded={open}
              onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}
              onClick={() => { field.el()?.blur(); read(); openList() }}
              className="flex items-center gap-1 text-[13px] text-zinc-500 dark:text-zinc-400">
              <span className="tabular-nums" style={dot ? { color: dot } : undefined}>{total}</span>{t('Comments')}<Icon name="caret-up" className="size-3 opacity-60" />
            </button>
          </div>
        </div>
      </div>
      {row}
    </div>
  ) : row

  // Docked, the panel's Comments tab: the list, what needs saying, and the same bar at its foot. The
  // panel's tab already names it, so no title; who is listening goes under the bar.
  if (docked) return createPortal(
    <div data-island data-comment-ui="" data-docked data-shoot="comments" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2 pt-3"><CommentList /></div>
      <div className="shrink-0 space-y-2 px-2 pb-2 empty:hidden"><Notices /></div>
      <div className="shrink-0 border-t border-black/[.07] dark:border-white/10">
        <RoundTray /><OptionsTray />
        {s.place || onCard ? bar : <p className="px-3 py-3 text-center text-xs text-zinc-400">{t('Open a variant to comment on it.')}</p>}
        {field.pictures}
        <div className="flex justify-center pb-2"><Listening on={!!s.inbox?.listening} stalled={stalled > 0} /></div>
      </div>
      {field.menu}
    </div>, dock)
  // A phone opens the list in the bar itself, above the same row, over a dimmed page; a tap on the
  // page folds it again. The bar is solid, in the page's light or dark, flush with the screen's
  // sides and foot: its padding is the pill row's room (the pill draws over it, shell.ts), only
  // the foot's while folded, and none while it rides the keyboard.
  if (phone) return (<>
    {open && <button type="button" aria-label={t('Collapse the comments')} onClick={() => act.openIsland(false)} className="pointer-events-auto absolute inset-0 bg-black/30" />}
    <div ref={cap} data-island data-comment-ui="" data-open={open || undefined} data-preview-drawer={!open && !replyPicking && (showNews || tray) ? '' : undefined}
      className="pointer-events-auto absolute inset-x-0 bottom-0 flex flex-col overflow-hidden rounded-t-[22px] border-t border-black/10 bg-white pb-[calc(var(--pill-h,0px)-var(--isl-h,0px))] text-zinc-900 shadow-[0_-10px_30px_-18px_rgb(0_0_0/.35)] transition-[padding-bottom,bottom,border-radius] duration-300 ease-out dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-100 [[data-fold]_&]:pb-[max(.5rem,env(safe-area-inset-bottom))] [[data-tweaks-up]_&]:rounded-t-none [[data-tweaks-up]_&]:border-t-transparent [[data-tweaks-up]_&]:shadow-none"
      style={{ ...(kb || phoneTyping ? { bottom: kb, paddingBottom: 4 } : {}), ...(edge ? { boxShadow: `inset 0 2px ${edge}, inset 2px 0 ${edge}, inset -2px 0 ${edge}` } : {}) }}>
      {list}
      {replyPicking ? (
        <div className="flex min-h-14 items-center justify-between gap-2 px-4 text-sm">
          <span className="text-zinc-600 dark:text-zinc-300">{t('Tap an element')}</span>
          <button type="button" data-shoot="comment-answer-tag-cancel" onClick={() => act.wholeTagDone(null)} className="h-10 rounded-full px-3 font-medium hover:bg-zinc-900/5 dark:hover:bg-white/10">{t('Cancel')}</button>
        </div>
      ) : <>{newsRow}<RoundTray phone /><OptionsTray phone />{bar}{field.pictures}</>}
    </div>
    {field.menu}
  </>)
  // An edge of the open list (its far edge for the height, its sides for the width, growing both ways
  // from its centre) or of the panel on the side (its inner edge): dragged, it resizes; double-clicked,
  // it goes back to its own size. It holds the pointer, so the drag goes on over the design's iframe.
  const edgeHandle = (k: 'listH' | 'listW' | 'sideW', at: 'top' | 'bottom' | 'start' | 'end') => {
    const across = at === 'top' || at === 'bottom'
    return (
      <div aria-hidden data-island-resize className={`group absolute z-10 ${across ? `inset-x-8 h-2 cursor-ns-resize ${at === 'top' ? 'top-0' : 'bottom-0'}` : `inset-y-8 w-2 cursor-ew-resize ${k === 'sideW' ? 'start-0' : at === 'start' ? 'left-0' : 'right-0'}`}`}
        onPointerDown={e => {
          const c = card.current, handle = e.currentTarget
          if (e.button !== 0 || !c) return
          e.stopPropagation()
          e.preventDefault()
          handle.setPointerCapture(e.pointerId)
          const x0 = e.clientX, y0 = e.clientY, stage = c.closest<HTMLElement>('[data-island-host]')
          const from = k === 'listH' ? c.querySelector<HTMLElement>('[data-shoot="comments"]')?.offsetHeight ?? 320 : c.offsetWidth
          const within = (v: number, lo: number, hi: number) => Math.round(Math.min(Math.max(v, lo), Math.max(lo, hi)))
          let last = from
          setResizing(true)
          const move = (ev: PointerEvent) => {
            const dx = ev.clientX - x0, dy = ev.clientY - y0, W = stage?.clientWidth ?? innerWidth, H = stage?.clientHeight ?? innerHeight
            last = k === 'listH' ? within(from + (at === 'top' ? -dy : dy), 160, H - 160)
              : k === 'listW' ? within(from + 2 * (at === 'start' ? -dx : dx), 320, W - 32)
              : within(from + (rtl ? dx : -dx), 280, Math.min(720, W - 120))
            setSize(z => ({ ...z, [k]: last }))
          }
          const end = () => {
            handle.removeEventListener('pointermove', move)
            handle.removeEventListener('lostpointercapture', end)
            setResizing(false)
            islandPrefs.set({ [k]: last })
          }
          handle.addEventListener('pointermove', move)
          handle.addEventListener('lostpointercapture', end)
        }}
        onDoubleClick={e => { e.stopPropagation(); setSize(z => ({ ...z, [k]: undefined })); islandPrefs.set({ [k]: undefined }) }}>
        <span className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-400/0 transition-colors duration-150 group-hover:bg-zinc-400/70 ${across ? 'h-1 w-10' : 'h-10 w-1'}`} />
      </div>
    )
  }
  const home = (e: ReactMouseEvent) => { if (!(e.target as Element).closest('button, [contenteditable="true"], [data-island-list]')) islandPrefs.set({ place: 'bottom', along: 0 }) }
  const ring = edge ? { boxShadow: `0 0 0 2px ${edge}, 0 18px 44px -14px rgb(0 0 0 / .35)` } : {}
  const surface = 'pointer-events-auto absolute start-0 top-0 data-[held]:!transition-none bg-white text-zinc-900 shadow-[0_18px_44px_-14px_rgb(0_0_0/.35)] ring-1 ring-black/[.08] will-change-transform dark:bg-zinc-900 dark:text-zinc-100 dark:ring-white/10 data-[held]:cursor-grabbing data-[held]:select-none'
  if (side) {
    const toPanel = () => { read(); act.openIsland(true) }
    const toWrite = () => { toPanel(); window.setTimeout(() => field.focus(), 140) }
    // No ring of the news colour on the side: the count's badge carries it.
    const shape = open ? 'panel' : rail ? 'rail' : 'tab'
    return (
      <div ref={card} data-island data-comment-ui="" data-open={open || undefined} data-edge-side={side} data-shape={shape} onDoubleClick={home}
        className={`${surface} cursor-grab ${resizing ? '' : 'transition-[width,height,border-radius] duration-[360ms] ease-[cubic-bezier(.32,.72,0,1)]'} rounded-s-[22px] ${folding ? 'overflow-hidden' : ''}`}
        style={{ width: open ? size.sideW ?? 340 : rail ? 48 : 40, height: open ? 'calc(100% - 32px - var(--pill-h, 0px) - var(--dock-h, 0px) - var(--copy-h, 0px))' : rail ? 153 : 56, visibility: 'hidden' }}>
        {open || folding
          // The panel: its header, the comments and the bar arrive one after another as it grows.
          ? <div data-island-list data-shoot="comments" inert={folding} style={folding ? { width: size.sideW ?? 340, height: lastPanel.current || undefined } : undefined}
              ref={el => { if (el && !folding) lastPanel.current = el.offsetHeight }}
              className={`flex flex-col overflow-hidden ${folding ? `absolute start-0 top-0 opacity-0 transition-opacity duration-[80ms] ease-linear` : 'size-full'} rounded-s-[22px] [&>*]:animate-[proto-isl-rise_.45s_cubic-bezier(.2,.9,.25,1)_both] [&>*:nth-child(2)]:[animation-delay:60ms] [&>*:nth-child(3)]:[animation-delay:100ms] [&>*:nth-child(4)]:[animation-delay:130ms] [&>*:nth-child(5)]:[animation-delay:160ms]`}>
              {listBody(<button type="button" data-shoot="island-fold" onClick={() => act.openIsland(false)} aria-label={t('Fold the comments')} title={t('Fold the comments')}
                className="-me-1.5 grid size-7 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"><Icon name="fold-right" className="size-3.5" /></button>)}
              {newsRow}
              <div className="border-t border-black/[.06] dark:border-white/[.06]"><RoundTray /><OptionsTray />{bar}</div>
              {field.pictures}{field.menu}
              {open && !folding && edgeHandle('sideW', 'start')}
            </div>
          // The tab and the rail are one set of buttons, placed from the foot: under the pointer the
          // card grows upward, the count settles a little lower and the rest rise out from behind it,
          // nearest first; leaving, they sink back into it together.
          : <div className="relative size-full" onPointerEnter={e => { if (e.pointerType === 'mouse') setRail(true) }} onPointerLeave={() => setRail(false)}>
              <Rise open={rail} at={131} order={4}><span className="grid h-4 place-items-center text-zinc-300 dark:text-zinc-600"><Icon name="grip-v" className="size-3.5 rotate-90" /></span></Rise>
              <Rise open={rail} at={93} order={3}>
                <button type="button" data-act="comment:toggle" data-shoot="comment" aria-pressed={picking} aria-label={t('Select an element to comment on')} title={picking ? t('Stop selecting · Esc') : `${t('Select an element to comment on')} · C`}
                  className={`grid size-8 place-items-center rounded-full transition-colors ${picking ? 'bg-proto-primary text-proto-primary-fg' : 'bg-zinc-900/[.05] text-zinc-600 hover:bg-zinc-900/10 hover:text-zinc-900 dark:bg-white/[.08] dark:text-zinc-300 dark:hover:bg-white/15 dark:hover:text-white'}`}><Icon name={picking ? 'select-on' : 'select'} className="size-4" /></button>
              </Rise>
              <Rise open={rail} at={55} order={2}>
                <button type="button" data-shoot="island-write" onClick={toWrite} aria-label={wholeLabel} title={`${wholeLabel} · ⇧C`}
                  className="grid size-8 place-items-center rounded-full bg-zinc-900/[.05] text-zinc-600 hover:bg-zinc-900/10 hover:text-zinc-900 dark:bg-white/[.08] dark:text-zinc-300 dark:hover:bg-white/15 dark:hover:text-white"><Icon name="chat-text" className="size-4" /></button>
              </Rise>
              <Rise open={rail} at={46} order={1}><span className="block h-px w-5 bg-zinc-900/10 dark:bg-white/10" /></Rise>
              {/* The count pops in as the tab appears: docked, or folded back from the panel. */}
              <button type="button" data-shoot="island-open" onClick={toPanel} aria-expanded={false} aria-label={tn(total, 'Open {n} comment', 'Open all {n} comments')}
                className={`absolute left-1/2 grid size-8 -translate-x-1/2 place-items-center rounded-full text-zinc-600 [animation:proto-isl-pop_.45s_cubic-bezier(.3,1.6,.5,1)_both] dark:text-zinc-300 ${rail ? 'hover:bg-zinc-900/5 dark:hover:bg-white/10' : ''}`}
                style={{ bottom: rail ? 6 : 12, transition: `bottom .42s ${EASE}` }}>{mark}</button>
            </div>}
      </div>
    )
  }
  // Who a whole-variant comment goes to, while variants are side by side: a pill of its own just off
  // the island's edge, a chip per variant that leaves it out or puts it back.
  const chips = chosen && !open && !phone ? (
    <div data-chosen-pill role="group" aria-label={t('Who gets this comment')}
      className={`absolute left-1/2 z-10 -translate-x-1/2 cursor-default ${top ? 'top-full mt-1.5' : 'bottom-full mb-1.5'}`}>
      <div className={`overflow-hidden rounded-full bg-white text-zinc-900 shadow-[0_10px_28px_-12px_rgb(0_0_0/.35)] ring-1 ring-black/[.08] transition-[width] duration-[420ms] ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none dark:bg-zinc-900 dark:text-zinc-100 dark:ring-white/10 ${top ? 'animate-[proto-isl-menu-in_.32s_cubic-bezier(.2,.9,.25,1)_both]' : 'animate-[proto-isl-rise_.4s_cubic-bezier(.2,.9,.25,1)_both]'} motion-reduce:animate-none`} style={rowW ? { width: rowW } : undefined}>
      <div ref={chipRow} className="flex w-max items-center gap-1 whitespace-nowrap p-1 ps-3">
      <span className="me-0.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{t('On')}</span>
      {chosen.length >= 10 && <button type="button" data-shoot="chosen-summary" aria-expanded={checklist} onClick={() => setChecklist(!checklist)} style={popIn(0)}
        className={`${POP} flex h-6 items-center gap-1 rounded-full pe-2 ps-2.5 text-[11px] font-semibold tabular-nums transition-colors ${chosenOn!.length ? 'bg-proto-primary text-proto-primary-fg hover:bg-proto-primary-hover' : 'text-zinc-500 ring-1 ring-inset ring-zinc-900/15 dark:text-zinc-400 dark:ring-white/15'}`}>
        {t('{k} of {n}', { k: chosenOn!.length, n: chosen.length })}<Icon name="caret-up" className={`size-3 transition-transform ${checklist !== top ? 'rotate-180' : ''}`} /></button>}
      {chosen.length < 10 && chosen.slice(0, 6).map((c, i) => {
        const off = s.chosenOff.includes(c.route)
        return (
          <button key={c.route} type="button" data-shoot={`chosen-chip-${c.label}`} aria-pressed={!off} onClick={() => act.flipChosen(c.route)} style={popIn(i)}
            title={`#${c.label} ${c.name}`} data-tip-body={off ? t('Left out. Click to comment on it too.') : t('Click to leave it out of this comment.')}
            className={`${POP} flex h-6 items-center gap-1 rounded-full ps-1 pe-2 text-[11px] font-semibold tabular-nums transition-colors ${off ? 'text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200' : 'bg-proto-primary text-proto-primary-fg hover:bg-proto-primary-hover'}`}>
            <span className={`grid size-4 place-items-center rounded-full ${off ? 'ring-1 ring-inset ring-current opacity-70' : 'bg-white/25'}`}>{!off && <Icon name="check" className="size-2.5" />}</span>
            {c.label}
          </button>
        )
      })}
      {chosen.length < 10 && chosen.length > 6 && <button key={`more-${chosen.length}`} type="button" data-shoot="chosen-more" aria-expanded={checklist} onClick={() => setChecklist(!checklist)} style={popIn(6)}
        title={t('All {n} chosen', { n: chosen.length })}
        className={`${POP} flex h-6 items-center rounded-full px-2 text-[11px] font-semibold tabular-nums text-zinc-600 ring-1 ring-inset ring-zinc-900/15 transition-colors hover:bg-zinc-900/5 dark:text-zinc-300 dark:ring-white/15 dark:hover:bg-white/10 ${checklist ? 'bg-zinc-900/5 dark:bg-white/10' : ''}`}>+{chosen.length - 6}</button>}
      </div>
      </div>
      {checklist && (
        <div data-chosen-list role="group" aria-label={t('This comment goes to')}
          className={`absolute inset-x-0 mx-auto w-64 rounded-2xl bg-white p-1 text-zinc-900 shadow-[0_18px_44px_-14px_rgb(0_0_0/.45)] ring-1 ring-black/[.08] dark:bg-zinc-900 dark:text-zinc-100 dark:ring-white/10 ${top ? 'top-full mt-2' : 'bottom-full mb-2'}`}>
          <div className="flex items-center gap-2 px-2.5 pb-1 pt-1.5 text-[11px]">
            <span className="min-w-0 flex-1 truncate font-medium text-zinc-500 dark:text-zinc-400">{t('This comment goes to')}</span>
            <button type="button" data-shoot="chosen-all" onClick={() => act.setChosenOff([])} className="rounded px-1 font-semibold text-proto-primary hover:underline dark:text-indigo-300">{t('All')}</button>
            <button type="button" data-shoot="chosen-none" onClick={() => act.setChosenOff(chosen.map(c => c.route))} className="rounded px-1 font-semibold text-proto-primary hover:underline dark:text-indigo-300">{t('None')}</button>
          </div>
          <div className="max-h-[296px] overflow-y-auto overscroll-contain">
            {chosen.map(c => {
              const off = s.chosenOff.includes(c.route)
              return (
                <button key={c.route} type="button" role="checkbox" aria-checked={!off} data-shoot={`chosen-row-${c.label}`} onClick={() => act.flipChosen(c.route)}
                  className="flex h-9 w-full items-center gap-2 rounded-xl px-2 text-start text-[13px] hover:bg-zinc-900/[.04] dark:hover:bg-white/[.06]">
                  <span className={`grid size-4 shrink-0 place-items-center rounded-[5px] ${off ? 'ring-[1.5px] ring-inset ring-zinc-300 dark:ring-zinc-600' : 'bg-proto-primary text-proto-primary-fg'}`}>{!off && <Icon name="check" className="size-2.5" />}</span>
                  <span className="shrink-0 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">#{c.label}</span>
                  <span dir="auto" className={`min-w-0 flex-1 truncate ${off ? 'text-zinc-400 dark:text-zinc-500' : ''}`}>{c.name}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  ) : null
  return (
    <div ref={card} data-island data-comment-ui="" data-open={open || undefined} data-edge-side="flat" onDoubleClick={home}
      className={`${surface} flex max-w-[calc(100%-32px)] cursor-grab flex-col ${chips ? '' : 'overflow-hidden'} rounded-[22px] ${resizing ? '' : 'transition-[width,box-shadow] duration-500 ease-[cubic-bezier(.2,.9,.25,1.1)]'} ${top ? 'flex-col-reverse' : ''}`}
      style={{ width, visibility: 'hidden', ...ring }}>
      {open && <>{edgeHandle('listH', top ? 'bottom' : 'top')}{edgeHandle('listW', 'start')}{edgeHandle('listW', 'end')}</>}
      {chips}
      {list}
      {newsRow}
      <RoundTray /><OptionsTray />
      {bar}
      {field.pictures}{field.menu}
    </div>
  )
}

const EASE = 'cubic-bezier(.2,.9,.25,1)'
const SOFT = 'cubic-bezier(.32,.72,0,1)'
/** One of the rail's buttons: placed from the foot when open, folded into the count when not. */
function Rise({ open, at, order, children }: { open: boolean; at: number; order: number; children: ReactNode }) {
  return (
    <div aria-hidden={!open} inert={!open} className="absolute left-1/2"
      style={{
        bottom: open ? at : 12,
        opacity: open ? 1 : 0,
        transform: `translateX(-50%) scale(${open ? 1 : 0.55})`,
        transition: open
          ? `bottom .42s ${EASE} ${order * 45}ms, transform .42s ${EASE} ${order * 45}ms, opacity .25s ease-out ${order * 45 + 40}ms`
          : `bottom .22s ${EASE}, transform .22s ${EASE}, opacity .12s ease-in`,
      }}>
      {children}
    </div>
  )
}
