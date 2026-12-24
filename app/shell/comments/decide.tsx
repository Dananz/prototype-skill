// A variant's own decisions, made in the page instead of by pasting its link into chat: Pick
// (marked at once; on the picked variant it reads Picked and takes the pick back), More like this
// and Build it, each with an optional short note (Pick also as "Pick with a note…", so a choice can say why
// or what to change in it). All three reach Claude the way comments do, a
// batch of one comment with an action and no element, so the inbox, `proto reply` and the Comments
// list treat them like any other. A wide page opens them from the bar's check button as a menu; a
// phone has them at the top of the variant sheet.
import { Level, levelLabel } from '../creativity'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useAgentName, useCtx } from './ctx'
import { useStore } from './store'
import type { Note } from './types'
import { PLACEHOLDER, useTagField } from './tag-field'
import { ACTION, Icon, PRIMARY, Pulse } from './ui'
import { BROWSER_HINT, MenuRows, usePointerPlace, type Beside, type MenuRow } from './menu'
import { rtl, t } from '../i18n'
import { post } from '../transport'
import { BriefView } from './brief-view'
import { isSendKey, sendKeyLabel } from './enter-sends'

/** The variant on screen, and whether it is the prototype's pick. */
export type Subject = { proto: string; variant: string; label: string; name: string; level?: number; picked: boolean; hints?: boolean; copy?: boolean }
type Step = 'closer' | 'bolder'
type Ask = 'pick' | 'more' | 'build' | 'try-it' | 'copy-options' | 'unslop'

const NOTE: Record<Ask, { title: (v: string) => string; hint: string; done: (v: string) => string }> = {
  pick: { title: v => t('Pick {v}', { v }), hint: t('Optional: why this one, or what to change in it'), done: v => t('Picked {v}', { v }) },
  'try-it': { title: v => t('Needs explanation: {v}', { v }), hint: t('What is hard to figure out? Optional.'), done: v => t('Asked for an explanation of {v}', { v }) },
  'copy-options': { title: v => t('Generate copy options for {v}', { v }), hint: t('Optional: which lines or what tone? Starts with the headline and primary text.'), done: v => t('Asked for copy options for {v}', { v }) },
  unslop: { title: v => t('Unslop {v}', { v }), hint: t('Optional: what to keep. Write “just do it” to skip the check-in. This version stays as it is.'), done: v => t('Asked to unslop {v} into a new variant', { v }) },
  more: { title: v => t('More like {v}', { v }), hint: t('Optional: what to keep, what to push further'), done: v => t('Asked for more like {v}', { v }) },
  build: { title: v => t('Build {v}', { v }), hint: t('Optional: anything to know before building it'), done: v => t('Asked to build {v}', { v }) },
}

/** The phone's decide sheet with the project tree on: its tiles (Pick, the star, More like this, Build it,
 *  a comment, share) and the quiet line under them (copy link, Pick with a note), and Open when
 *  it is about a variant other than the one on screen (a tree row's ⋯). */
export type Tiles = { fav: boolean; comments: number; onFav: () => void; onComment: () => void; onShare: () => void; onLink: () => void; onOpen?: () => void; onSelect?: () => void }

export function Decide({ subject, sheet = false, onDone, onComment, rows, lead, commentLabel, tiles }: { subject: Subject; sheet?: boolean; onDone?: () => void; onComment?: () => void; rows?: MenuRow[]; lead?: MenuRow[]; commentLabel?: string; tiles?: Tiles }) {
  const labelComment = commentLabel ?? t('Comment on this')
  const agent = useAgentName()
  const { store, act, sketch, host } = useCtx()
  const state = useStore(store)
  const polish = state.inbox?.polish ?? { id: 'unslop', key: 'prototype:unslop', label: 'Unslop', warning: undefined }
  const isUnslop = polish.key === 'prototype:unslop'
  const polishLabel = isUnslop ? t('Unslop into a new variant') : t('Polish with {skill} into a new variant', { skill: polish.label })
  const listening = !!state.inbox?.listening
  const pending = (a: Ask | Step | 'sketch') => state.inbox?.batches.some(b => b.comments.some(c => c.route === `${subject.proto}/${subject.variant}` && c.action === a && !c.scoped && !c.done && !c.withdrawn))
  const sending = useRef(false)
  const [ask, setAsk] = useState<Ask | null>(null)
  // The card's choice (the menu on a wide page): picked, it starts with nothing chosen.
  const [choice, setChoice] = useState<'pick' | 'more' | 'build' | null>(subject.picked ? null : 'pick')
  // The note (its words, and chips where variants and elements were tagged); one box at a time is shown,
  // the asked one's or the card's.
  const field = useTagField({ noElements: sheet, about: subject })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [said, setSaid] = useState<Ask | Step | null>(null)
  // A settings change can refresh the menu without silently changing an open note's skill.
  const [polishDraft, setPolishDraft] = useState(polish)
  const openPolish = () => { field.clear(); setError(''); setPolishDraft(polish); setAsk('unslop') }
  const noteFor = (a: Ask) => a !== 'unslop' || polishDraft.key === 'prototype:unslop' ? NOTE[a] : {
    title: (v: string) => t('Polish {v} with {skill}', { v, skill: polishDraft.label }),
    hint: NOTE.unslop.hint,
    done: (v: string) => t('Asked to polish {v} with {skill}', { v, skill: polishDraft.label }),
  }
  // A pick shows at once; the page's copy of meta.ts catches up a moment later.
  const [want, setWant] = useState<boolean | null>(null)
  useEffect(() => { if (want !== null && subject.picked === want) setWant(null) }, [subject.picked, want])
  const picked = want ?? subject.picked
  const v = subject.label
  const menu = useRef<HTMLDivElement>(null)

  // The prototype's decision brief, made by the server when asked (app/brief.mjs), shown in place.
  const [paper, setPaper] = useState<{ markdown: string; file: string } | 'loading' | null>(null)
  const [copied, setCopied] = useState(false)
  const [linked, setLinked] = useState(false)
  const openBrief = async () => {
    setPaper('loading'); setError(''); setCopied(false)
    try {
      const res = await post('brief', { proto: subject.proto })
      const body = await res.json()
      if (!res.ok) throw new Error(body?.error || t('Could not make the brief'))
      setPaper({ markdown: body.markdown, file: body.file })
    } catch (e) { setPaper(null); setError(e instanceof Error ? e.message : t('Could not make the brief')) }
  }
  const send = async (a: Ask | Step | 'unpick', words: Note = { body: [], tags: [] }) => {
    if (sending.current || field.adding) return
    sending.current = true
    const flip = a === 'pick' || a === 'unpick'
    setBusy(true); setError('')
    // A pick shows at once, and goes back with the reason when the server couldn't make it.
    if (flip) setWant(a === 'pick')
    try {
      await act.decide(subject, a, words, a === 'unslop' ? polishDraft : undefined)
      // The tiles stay open on a plain pick (it shows there, in green); a pick with a note closes them.
      if (flip) { const noted = ask === 'pick'; setAsk(null); field.clear(); if (!tiles || noted) onDone?.() }
      else { setAsk(null); field.clear(); setSaid(a) }
    } catch (e) {
      if (flip) setWant(null)
      setError(e instanceof Error ? e.message : t('Could not send'))
    } finally { sending.current = false; setBusy(false) }
  }
  // What was asked is said for a moment, then the menu goes away (the sheet goes back to its choices).
  useEffect(() => {
    if (!said) return
    const tId = window.setTimeout(() => { setSaid(null); onDone?.() }, 1800)
    return () => clearTimeout(tId)
  }, [said]) // eslint-disable-line react-hooks/exhaustive-deps
  // As a card, the note takes the focus (a pick is chosen already), so P then ⌘↩ picks; the arrows move between the rows.
  useLayoutEffect(() => { if (!sheet && !ask && !said) menu.current?.querySelector<HTMLElement>('[contenteditable=true], [role=menuitem]')?.focus({ preventScroll: true }) }, [sheet, ask, said])
  // Asked for a note, the cursor goes in its box.
  useLayoutEffect(() => { if (ask && !(sheet && tiles)) field.focus() }, [ask]) // eslint-disable-line react-hooks/exhaustive-deps
  const arrows = (e: KeyboardEvent) => {
    if (isSendKey(e) && choice && !(e.target as HTMLElement).closest('[data-shoot=vm-comment]')) { e.preventDefault(); void send(choice, field.read()); return }
    if ((e.target as HTMLElement).isContentEditable) return
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...menu.current!.querySelectorAll<HTMLElement>('[role=menuitem]:not([disabled]), [role=menuitemradio]:not([disabled])')], i = items.indexOf(document.activeElement as HTMLElement)
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }
  // In the note, Esc goes back to the choices instead of closing everything, and ⌘↩ sends.
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!sending.current) { setAsk(null); field.clear(); setError('') } }
    else if (isSendKey(e) && ask) { e.preventDefault(); void send(ask, field.read()) }
  }
  const status = <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-zinc-500"><Pulse on={listening} className="size-1.5" /><span className="truncate">{listening ? t('{agent} is listening', { agent }) : t('{agent} sees this on its next turn', { agent })}</span></span>
  const oops = error && <p role="alert" className="mt-2 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-700 dark:text-rose-300">{error}</p>

  if (said) return (
    <div role="status" className={sheet ? 'px-1 py-1.5' : 'p-3'}>
      <p className="flex items-center gap-2 text-[13px] font-medium"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-proto-primary-soft text-proto-primary-soft-fg"><Icon name="check" className="size-3" /></span>{said === 'closer' || said === 'bolder' ? t('Requested a new version of {v}', { v }) : noteFor(said).done(v)}</p>
      <p className="mt-1.5 ps-7 text-xs text-zinc-500">{listening ? t('Sent to {agent}.', { agent }) : t('It waits until {agent} listens, on its next turn.', { agent })}</p>
    </div>
  )

  if (paper) return (
    <div data-brief className={sheet ? 'px-1' : 'p-2'} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setPaper(null) } }}>
      <div className="flex items-center gap-1 pb-1.5">
        <button onClick={() => setPaper(null)} aria-label={t('Back')} className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-900/5 hover:text-zinc-900 dark:hover:bg-white/10 dark:hover:text-white"><Icon name="left" /></button>
        <Icon name="text" className="size-3.5 text-zinc-400" />
        <span className="flex-1 text-[13px] font-semibold">{t('Decision brief')}</span>
        {paper !== 'loading' && <button data-brief-copy onClick={() => { void navigator.clipboard?.writeText(paper.markdown).then(() => setCopied(true), () => setError(t('Could not copy'))) }} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10"><Icon name={copied ? 'check' : 'more'} className="size-3.5" />{copied ? t('Copied') : t('Copy')}</button>}
      </div>
      {paper === 'loading'
        ? <p className="px-2 py-3 text-xs text-zinc-500">{t('Making the brief…')}</p>
        : <>
          <div className="max-h-80 overflow-auto overscroll-contain rounded-xl bg-zinc-900/[.04] px-3 py-2.5 dark:bg-white/[.06]"><BriefView markdown={paper.markdown} /></div>
          <p className="mt-1.5 px-1 text-[11px] text-zinc-500">{t('Kept for {agent} in this file:', { agent })}</p>
          <p className="px-1 text-[11px] text-zinc-500"><code dir="ltr" className="font-mono [overflow-wrap:anywhere]">{paper.file}</code></p>
        </>}
      {oops}
    </div>
  )

  if (ask) return (
    <div className={sheet ? 'px-1' : 'p-2'} onKeyDown={keys}>
      <div className="flex items-center gap-1 pb-1.5">
        <button onClick={() => { if (!sending.current) { setAsk(null); field.clear(); setError('') } }} aria-label={t('Back')} className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-900/5 hover:text-zinc-900 dark:hover:bg-white/10 dark:hover:text-white"><Icon name="left" /></button>
        <Icon name={ACTION[ask].icon} className="size-3.5 text-zinc-400" />
        <span className="text-[13px] font-semibold">{noteFor(ask).title(v)}</span>
      </div>
      <div {...field.props} data-placeholder={noteFor(ask).hint} aria-label={t('Note for {action}', { action: noteFor(ask).title(v) })}
        className={`block max-h-40 min-h-[76px] w-full overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-zinc-900/[.04] px-3 py-2 text-[13px] leading-5 outline-none ring-1 ring-inset ring-transparent focus:ring-proto-primary-ring dark:bg-white/[.06] [@media(pointer:coarse)]:text-base ${PLACEHOLDER}`} />
      {field.pictures}{field.menu}
      {oops}
      <div className="mt-2 flex items-center justify-end gap-1.5">
        <button onClick={() => { if (!sending.current) { setAsk(null); field.clear(); setError('') } }} className="h-8 shrink-0 rounded-lg px-2.5 text-xs font-medium text-zinc-500 hover:bg-zinc-900/5 dark:hover:bg-white/10">{t('Cancel')}</button>
        <button onClick={() => send(ask, field.read())} disabled={busy || field.adding} title={sendKeyLabel()} className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg ps-2 pe-3 text-xs font-semibold disabled:opacity-50 ${PRIMARY}`}><Icon name={ask === 'pick' ? 'check' : 'send'} className="size-3.5" />{busy ? t('Sending…') : ask === 'pick' ? t('Pick {v}', { v }) : t('Send')}</button>
      </div>
      <div className={sheet ? 'mt-1 px-1' : 'mx-1 mt-2 border-t border-black/[.06] pt-2 dark:border-white/10'}>{status}</div>
    </div>
  )

  const hasDraft = sketch.hasDraft(subject.proto, subject.variant)
  const sketchLabel = hasDraft ? t('Continue sketch') : t('Sketch a new layout')
  const openSketch = () => {
    // Sketch acts on the variant on screen: go there first when the menu is about another one.
    const go = () => sketch.start(subject.proto, subject.variant)
    const here = state.place && state.place.proto === subject.proto && state.place.variant === subject.variant
    if (here) go(); else { host.go(subject.proto, subject.variant); requestAnimationFrame(() => requestAnimationFrame(go)) }
    onDone?.()
  }
  const sketchRow = (
    <button role={sheet ? undefined : 'menuitem'} data-request-extra="sketch" disabled={busy} onClick={openSketch}
      title={t('Move, resize, copy, hide and recolor this variant’s parts by hand, then have {agent} build it as a new variant', { agent })}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-start text-[13px] hover:bg-zinc-900/[.04] disabled:text-zinc-400 dark:hover:bg-white/[.06]">
      <Icon name="sketch" className="size-4" /><span className="flex-1">{sketchLabel}</span>
      {pending('sketch') && <span className="text-xs text-zinc-500">{t('Requested')}</span>}
    </button>
  )

  const level = subject.level
  const stepPending = pending('closer') || pending('bolder')
  const cancelHint = <p className="px-2 py-1 text-xs text-zinc-500">{t('Requests wait in Comments. Delete one there to cancel it.')}</p>
  const steps = level && <div className="mt-2 grid grid-cols-2 gap-2">
    {(['closer', 'bolder'] as const).map(action => {
      const next = level + (action === 'closer' ? -1 : 1)
      const waiting = pending(action)
      return <button key={action} role={sheet ? undefined : 'menuitem'} data-step={action}
        disabled={busy || !!waiting || next < 1 || next > 5} onClick={() => void send(action)}
        className="flex min-h-12 flex-col items-start justify-center gap-0.5 rounded-xl bg-zinc-900/[.04] px-2.5 py-2 text-start text-xs font-medium enabled:hover:bg-zinc-900/[.08] disabled:opacity-50 dark:bg-white/[.06] dark:enabled:hover:bg-white/10">
        <span className="flex items-center gap-1.5"><Icon name={action} className="size-4 text-sky-700 dark:text-sky-400" />{action === 'closer' ? t('Closer to existing') : t('Bolder')}</span>
        <span className="ps-[22px] text-[11px] font-normal text-zinc-600 dark:text-zinc-400">{waiting ? t('Requested') : levelLabel(next)}</span>
      </button>
    })}
    {stepPending && <div className="col-span-2">{cancelHint}</div>}
  </div>

  const extras = <div className="mt-2 border-t border-black/[.06] pt-1.5 dark:border-white/10">
    {(['try-it', 'copy-options'] as const).map(a => {
      const ready = a === 'try-it' ? subject.hints : subject.copy
      const waiting = pending(a)
      // Ready, a row is the thing itself; before, it asks for it.
      const label = ready ? (a === 'try-it' ? t('Try it') : t('Copy options')) : a === 'try-it' ? t('Needs explanation') : t('Generate copy options')
      return <button key={a} role={sheet ? undefined : 'menuitem'} data-request-extra={a} disabled={busy || waiting || ready}
        onClick={() => { field.clear(); setError(''); setAsk(a) }}
        className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-start text-[13px] hover:bg-zinc-900/[.04] disabled:text-zinc-400 dark:hover:bg-white/[.06]">
        <Icon name={ready && a === 'try-it' ? 'key' : ACTION[a].icon} className="size-4" /><span className="flex-1">{label}</span>
        {(ready || waiting) && <span className="text-xs text-zinc-500">{ready ? t('Ready') : t('Requested')}</span>}
      </button>
    })}
    <button role={sheet ? undefined : 'menuitem'} data-request-extra="unslop" disabled={busy || !!pending('unslop')}
      onClick={openPolish}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-start text-[13px] hover:bg-zinc-900/[.04] disabled:text-zinc-400 dark:hover:bg-white/[.06]">
      <Icon name="eraser" className="size-4" /><span className="flex-1">{polishLabel}</span>
      {pending('unslop') && <span className="text-xs text-zinc-500">{t('Requested')}</span>}
    </button>
    {polish.warning && <p className="px-2 pb-1 text-xs text-zinc-500">{polish.warning}</p>}
    {sketchRow}
    <button role={sheet ? undefined : 'menuitem'} data-brief-open disabled={busy}
      onClick={() => void openBrief()}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-start text-[13px] hover:bg-zinc-900/[.04] disabled:text-zinc-400 dark:hover:bg-white/[.06]">
      <Icon name="text" className="size-4" /><span className="flex-1">{t('Decision brief')}</span>
    </button>
    {!stepPending && (['try-it', 'copy-options', 'unslop', 'sketch'] as const).some(pending) && cancelHint}
  </div>

  // The choices: a menu down the side of a wide page, three quiet buttons across a phone's sheet.
  const pickLabel = picked ? `Picked ${v}` : `Pick ${v}`
  const pickTitle = picked ? t('Picked. Choose it again to take the pick back') : t('Mark this design as the one, now')
  if (sheet && tiles) {
    // One decision first: Pick as the one large button, the asks to the agent as cards that say what
    // each does, and the rest out of the way (the star and share in the header, link and brief as quiet links).
    const head = 'grid size-10 shrink-0 place-items-center rounded-full active:bg-zinc-900/5 disabled:opacity-50 dark:active:bg-white/10'
    const card = 'flex min-w-0 rounded-2xl bg-zinc-900/[.04] text-start transition-transform active:scale-[.98] disabled:opacity-50 disabled:active:scale-100 dark:bg-white/[.06]'
    const quiet = 'flex h-10 min-w-0 items-center gap-1.5 rounded-lg px-2 text-[13px] text-zinc-600 active:bg-zinc-900/5 disabled:opacity-50 dark:text-zinc-300 dark:active:bg-white/10'
    const tourReady = !!subject.hints, tourWaiting = !!pending('try-it')
    const asks = [
      { id: 'more' as const, icon: 'more', label: t('More like this'), what: t('{agent} makes new versions in this direction', { agent }) },
      { id: 'build' as const, icon: 'code', label: t('Build in the app'), what: t('{agent} puts this design into the real code', { agent }) },
    ]
    const tools = [
      { id: 'try-it', icon: tourReady ? 'key' : 'help', label: t('Guided tour of the screen'),
        what: t('{agent} adds a step-by-step explanation to this version', { agent }),
        status: tourReady ? t('Ready') : tourWaiting ? t('Requested') : null,
        open: () => { field.clear(); setError(''); setAsk('try-it') } },
      { id: 'unslop', icon: 'eraser', label: polishLabel,
        what: isUnslop ? t('{agent} runs unslop on a copy; this version stays as it is', { agent }) : t('{agent} uses {skill} on a copy', { agent, skill: polish.label }),
        status: pending('unslop') ? t('Requested') : null, open: openPolish },
      { id: 'sketch', icon: 'sketch', label: sketchLabel,
        what: hasDraft ? t('Pick up where you left off in your draft') : t('Move, resize and recolor parts of this version'),
        status: null, open: openSketch },
    ]
    return (
      <div data-decide-tiles className="px-2">
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex min-w-0 items-center gap-1.5 text-[19px] font-semibold leading-tight"><span className="shrink-0 tabular-nums">{v}</span><span dir="auto" className="min-w-0 truncate">{subject.name}</span><Level level={subject.level} /></div>
            <p className="mt-1 truncate text-[13px] text-zinc-500">{picked ? t('Picked') : t('Not picked yet')}{tiles.comments > 0 && <> · {tiles.comments === 1 ? t('1 comment') : t('{n} comments', { n: tiles.comments })}</>}</p>
          </div>
          <button data-tile="fav" onClick={tiles.onFav} aria-pressed={tiles.fav} aria-label={t('Favorite')} className={`${head} ${tiles.fav ? 'text-amber-500' : 'text-zinc-500'}`}><Icon name={tiles.fav ? 'star-fill' : 'star'} className="size-[22px]" /></button>
          <button data-tile="share" onClick={() => { tiles.onShare(); onDone?.() }} aria-label={t('Share')} className={`${head} text-zinc-500`}><Icon name="share" className="size-[22px]" /></button>
        </div>
        {tiles.onOpen && <button data-tile="open" onClick={() => { tiles.onOpen!(); onDone?.() }} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-zinc-900/[.05] text-[13px] font-semibold dark:bg-white/[.07]"><Icon name="open-out" className="size-4" />{t('Open {v}', { v })}</button>}
        <button data-tile="pick" onClick={() => send(picked ? 'unpick' : 'pick')} disabled={busy || field.adding} aria-pressed={picked} aria-label={pickTitle}
          className={`mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-semibold transition-colors disabled:opacity-60 ${picked ? 'bg-emerald-500/12 text-emerald-700 ring-1 ring-inset ring-emerald-500/30 dark:text-emerald-300' : 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'}`}>
          <Icon name={picked ? 'picked' : 'pick'} className="size-5" />{picked ? t('Picked. Tap to undo') : t('Pick {v}', { v })}
        </button>
        {!picked && <button data-tile="note" data-pick-note onClick={() => { field.clear(); setError(''); setAsk('pick') }} disabled={busy || field.adding} className="mx-auto mt-1 flex h-9 items-center px-3 text-[13px] font-medium text-sky-700 disabled:opacity-50 dark:text-sky-400">{t('Add a reason')}</button>}
        <p className="mt-4 text-[12px] font-semibold text-zinc-500">{t('Ask {agent}', { agent })}</p>
        {steps}
        <div className="mt-2 grid grid-cols-2 gap-2">
          {asks.map(a => <button key={a.id} data-tile={a.id} onClick={() => { field.clear(); setError(''); setAsk(a.id) }} disabled={busy || field.adding} className={`${card} min-h-[92px] flex-col items-start gap-1 p-3`}>
            <span className="text-sky-700 dark:text-sky-400"><Icon name={a.icon} className="size-5" /></span>
            <span className="text-[14px] font-semibold">{a.label}</span>
            <span className="text-[12px] leading-snug text-zinc-500">{a.what}</span>
          </button>)}
          {tools.map(tool => <button key={tool.id} data-tile={tool.id} data-request-extra={tool.id} onClick={tool.open} disabled={busy || !!tool.status}
            className={`${card} col-span-2 min-h-[60px] items-center gap-3 px-3 py-2.5`}>
            <span className="text-sky-700 dark:text-sky-400"><Icon name={tool.icon} className="size-5" /></span>
            <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold">{tool.label}</span><span className="block text-[12px] text-zinc-500">{tool.what}</span></span>
            {tool.status && <span className="shrink-0 text-xs text-zinc-500">{tool.status}</span>}
          </button>)}
        </div>
        {polish.warning && <p className="mt-2 text-xs text-zinc-500">{polish.warning}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-x-1 border-t border-black/[.06] pt-2 dark:border-white/10">
          <button data-tile="link" onClick={() => { tiles.onLink(); setLinked(true); window.setTimeout(() => setLinked(false), 1600) }} className={quiet}><Icon name={linked ? 'check' : 'link-simple'} className="size-4" /><span className="truncate">{linked ? t('Copied') : t('Copy link')}</span></button>
          <button data-tile="brief" data-brief-open onClick={() => void openBrief()} disabled={busy} className={quiet}><Icon name="text" className="size-4" /><span className="truncate">{t('Summary of all versions')}</span></button>
          {tiles.onSelect && <button data-tile="select" onClick={() => { tiles.onSelect!(); onDone?.() }} className={quiet}><Icon name="check-simple" className="size-4" /><span className="truncate">{t('Select')}</span></button>}
        </div>
        {oops}
      </div>
    )
  }
  if (sheet) {
    // Labels stay whole (a word cut short reads as broken) and the buttons stay 44 px tall for a thumb.
    const btn = 'inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl text-[12px] font-medium ring-1 ring-inset disabled:opacity-50'
    const quiet = `${btn} bg-white text-zinc-700 ring-black/[.08] active:bg-zinc-50 dark:bg-zinc-800 dark:text-zinc-200 dark:ring-white/10 dark:active:bg-zinc-700`
    return (
      <div className="px-1">
        <p className="flex min-w-0 items-center gap-1.5 px-1 pb-2 text-xs text-zinc-500"><b className="font-semibold text-zinc-700 dark:text-zinc-200">{v}</b><span dir="auto" className="truncate">{subject.name}</span><Level level={subject.level} /></p>
        <div className="flex gap-1.5">
          <button onClick={() => send(picked ? 'unpick' : 'pick')} disabled={busy || field.adding} aria-pressed={picked} aria-label={pickTitle} className={`shrink-0 px-3 ${picked ? `${btn} bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300` : quiet}`}><Icon name={picked ? 'picked' : 'pick'} className="size-4" />{picked ? t('Picked') : t('Pick')}</button>
          <button onClick={() => setAsk('more')} className={`flex-1 px-2 ${quiet}`}><Icon name="more" className="size-4" />{t('More like this')}</button>
          <button onClick={() => setAsk('build')} className={`shrink-0 px-3 ${quiet}`}><Icon name="code" className="size-4" />{t('Build it')}</button>
        </div>
        {!picked && <button data-pick-note onClick={() => { field.clear(); setError(''); setAsk('pick') }} disabled={busy || field.adding}
          className="mt-1.5 flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-start text-[13px] text-zinc-700 hover:bg-zinc-900/[.04] disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-white/[.06]"><Icon name="check" className="size-4" /><span className="flex-1">{t('Pick with a note…')}</span></button>}
        {steps}
        {extras}
        {oops}
        <p className="mt-2 flex items-center px-1">{status}</p>
      </div>
    )
  }
  const row = 'flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-start text-[13px] outline-none hover:bg-zinc-900/[.04] focus-visible:bg-zinc-900/[.06] disabled:opacity-50 dark:hover:bg-white/[.06] dark:focus-visible:bg-white/10'
  const tile = 'flex flex-col items-center gap-1.5 rounded-xl px-1 py-3 text-xs font-medium outline-none ring-1 ring-inset focus-visible:ring-2 disabled:opacity-50'
  const tileOff = 'text-zinc-600 ring-black/10 hover:bg-zinc-900/[.03] dark:text-zinc-300 dark:ring-white/10 dark:hover:bg-white/5'
  const tileOn = 'bg-proto-primary-soft text-proto-primary-soft-fg ring-proto-primary-ring'
  const choices = [
    { id: 'more' as const, icon: 'more', label: t('More like this') },
    { id: 'build' as const, icon: 'code', label: t('Build it') },
  ]
  const sendLabel = busy ? t('Sending…') : choice === 'pick' ? t('Pick {v}', { v }) : choice === 'more' ? t('Ask for more') : t('Build {v}', { v })
  return (
    <div ref={menu} role="menu" aria-label={`${v} · ${subject.name}`} onKeyDown={arrows} className="p-1.5">
      <div className="flex min-w-0 items-center gap-1.5 px-2 pb-1 pt-1 text-[11px] text-zinc-500"><b className="font-semibold text-zinc-700 dark:text-zinc-200">{v}</b><span dir="auto" className="truncate">{subject.name}</span><Level level={subject.level} /></div>
      {lead && lead.length > 0 && <div className="mb-1 border-b border-black/[.06] pb-1 dark:border-white/10"><MenuRows rows={lead} onAsk={() => {}} onDone={() => onDone?.()} /></div>}
      {onComment && <button role="menuitem" data-shoot="vm-comment" onClick={() => { onComment(); onDone?.() }} className={`${row} text-zinc-700 dark:text-zinc-200`}>
        <Icon name="frame" className="size-4" /><span className="flex-1">{labelComment}</span><kbd className="shrink-0 font-sans text-xs text-zinc-400">⇧C</kbd>
      </button>}
      <div className="px-0.5 pt-1">
        <div className="grid grid-cols-3 gap-1.5">
          {picked
            ? <button role="menuitem" onClick={() => send('unpick')} disabled={busy || field.adding} aria-pressed title={pickTitle} className={`${tile} bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300`}><Icon name="picked" className="size-5" />{t('Picked')}<span className="-mt-1 text-[10px] font-normal opacity-70">{t('Undo')}</span></button>
            : <button role="menuitemradio" data-pick-note aria-checked={choice === 'pick'} onClick={() => setChoice('pick')} disabled={busy || field.adding} title={pickTitle} className={`${tile} ${choice === 'pick' ? tileOn : tileOff}`}><Icon name="pick" className="size-5" />{t('Pick')}</button>}
          {choices.map(c => <button key={c.id} role="menuitemradio" aria-checked={choice === c.id} onClick={() => setChoice(c.id)} disabled={busy || field.adding} className={`${tile} ${choice === c.id ? tileOn : tileOff}`}><Icon name={c.icon} className="size-5" />{c.label}</button>)}
        </div>
        <div className="mt-2 rounded-lg ring-1 ring-inset ring-black/10 focus-within:ring-2 focus-within:ring-proto-primary-ring dark:ring-white/15">
          <div {...field.props} contentEditable={!!choice && !busy} aria-disabled={!choice || busy || undefined}
            aria-label={choice ? t('Note for {action}', { action: NOTE[choice].title(v) }) : t('Note')} data-placeholder={choice ? NOTE[choice].hint : t('Choose what to do first')}
            className={`block max-h-32 min-h-[56px] w-full overflow-y-auto whitespace-pre-wrap break-words rounded-t-lg bg-transparent px-2.5 pb-1 pt-2.5 text-[13px] leading-5 outline-none aria-disabled:opacity-50 [@media(pointer:coarse)]:text-base ${PLACEHOLDER}`} />
          {field.pictures}{field.menu}
          <div className="flex items-center justify-between gap-2 py-1.5 pe-1.5 ps-2.5">
            <span className="flex items-center gap-1 text-[11px] text-zinc-500">{sendKeyLabel().split(' ').map(k => <kbd key={k} className="rounded border border-black/15 bg-zinc-900/[.04] px-1.5 py-px font-sans text-[10px] font-medium leading-4 text-zinc-600 dark:border-white/15 dark:bg-white/[.07] dark:text-zinc-300">{k}</kbd>)}{t('sends')}</span>
            <button data-send onClick={() => choice && send(choice, field.read())} disabled={!choice || busy || field.adding} className={`inline-flex h-8 shrink-0 items-center rounded-md px-3 text-xs font-semibold disabled:opacity-40 ${PRIMARY}`}>{sendLabel}</button>
          </div>
        </div>
      </div>
      {steps}
      {rows && rows.length > 0 && <div className="mt-1 border-t border-black/[.06] pt-1 dark:border-white/10">{<MenuRows rows={rows} onAsk={() => {}} onDone={() => onDone?.()} />}</div>}
      {extras}
      {oops}
      <div className="mx-2 mt-1.5 border-t border-black/[.06] pb-1 pt-2 dark:border-white/10">{status}</div>
    </div>
  )
}

/** Where the menu opens on a wide page: under the bar's check button, its right edge on the button's. */
export type DecidePopProps = {
  /** Which of the shell's menus this is: it fades as it closes (leave-fade.ts). */
  popFor: string
  open: boolean; anchor: () => HTMLElement | null; subject: Subject | null; onClose: () => void; at?: { x: number; y: number }
  /** The sidebar a row's menu was opened from: it opens beside it when there is room. */
  beside?: Beside; onComment?: () => void; rows?: MenuRow[]; lead?: MenuRow[]; commentLabel?: string
  /** Opened by right-click: says how to reach the browser's own menu. */
  hint?: boolean }
export function DecidePop({ popFor, open, anchor, subject, onClose, at: pointer, beside: sidebar, onComment, rows, lead, commentLabel, hint }: DecidePopProps) {
  const [, redraw] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const atPointer = usePointerPlace(box, open && !!subject, pointer, sidebar)
  useEffect(() => {
    if (!open) return
    const f = () => redraw(n => n + 1)
    addEventListener('resize', f)
    return () => removeEventListener('resize', f)
  }, [open])
  const from = open && !pointer ? anchor() : null, at = from?.getBoundingClientRect() ?? null
  if (!open || !subject || (!at && !pointer)) return null
  // From the tool strip down the stage's side it opens beside its button.
  const beside = !!from?.closest('[data-strip]')
  // From the focus dock along the foot of the screen it opens above it, centred (the dock may still be growing).
  const above = !!from?.closest('[data-dock]')
  // A row's menu opens where it was asked for (its ⋯, or the pointer), kept inside the window; the bar's under its button.
  const place = pointer
    ? atPointer
    : above ? { bottom: 76, left: Math.max(8, innerWidth / 2 - 160) }
    : beside ? (rtl ? { top: Math.min(at!.top, innerHeight - 420), right: innerWidth - at!.left + 12 } : { top: Math.min(at!.top, innerHeight - 420), left: at!.right + 12 })
    : rtl ? { top: at!.bottom + 6, left: Math.max(8, at!.left) } : { top: at!.bottom + 6, right: Math.max(8, innerWidth - at!.right) }
  const scroll = subject.level && !pointer ? { maxHeight: innerHeight - (above ? 76 : place.top ?? 0) - 8 } : {}
  // The shell closes it on Esc and on a click outside. A click inside goes no further: a choice
  // redraws the menu under it, and the shell would take a click on a removed button for one outside.
  return (
    <div ref={box} data-pop data-pop-for={popFor} data-context-menu={pointer ? '' : undefined} onClick={e => e.stopPropagation()} onContextMenu={e => { if (pointer && !e.shiftKey) e.preventDefault() }} className={`fixed z-40 w-80 ${pointer || subject.level ? 'overflow-y-auto overscroll-contain' : 'overflow-hidden'} rounded-2xl transition-opacity has-[[data-tag-picking]]:pointer-events-none has-[[data-tag-picking]]:opacity-40 border border-black/10 bg-white text-[13px] text-zinc-900 shadow-xl shadow-black/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100`} style={{ ...place, ...scroll }}>
      <Decide key={`${subject.proto}/${subject.variant}`} subject={subject} onDone={onClose} onComment={onComment} rows={rows} lead={lead} commentLabel={commentLabel} />
      {hint && <p className="border-t border-black/[.06] px-3.5 py-2 text-xs text-zinc-400 dark:border-white/10">{BROWSER_HINT}</p>}
    </div>
  )
}
