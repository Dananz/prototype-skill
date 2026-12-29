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
import { usePointerPlace, type Beside } from './menu'
import { useVariantSubmenu } from './variant-submenu'
import { rtl, t } from '../i18n'
import { post } from '../transport'
import { Rules } from './rules'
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

/** Only commands with the same purpose share a submenu. A lone command runs directly. */
export type VariantCommand = { id: string; label: string; icon: string; kbd?: string; hint?: string; on?: boolean; run: () => void }
type CommandGroup = { id: string; label: string; icon: string; items: VariantCommand[] }
export type VariantMenu = { quick: VariantCommand[]; lead: VariantCommand[]; groups: CommandGroup[] }

const row = 'flex min-h-8 [@media(max-height:650px)_and_(pointer:fine)]:min-h-[30px] min-w-0 w-full items-center gap-2.5 rounded-lg px-2 text-start text-[13px] hover:bg-zinc-900/[.05] disabled:opacity-50 dark:hover:bg-white/[.07] [@media(pointer:coarse)]:min-h-11'

function Commands({ items, quick, onDone }: { items: VariantCommand[]; quick?: boolean; onDone?: () => void }) {
  return <>{items.map(c => (
    <button key={c.id} role={c.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={c.on}
      data-shoot={c.id === 'comment' ? 'vm-comment' : `ctx-${c.id}`}
      title={quick ? (c.kbd ? `${c.label} · ${c.kbd}` : c.label) : undefined}
      onClick={() => { c.run(); onDone?.() }}
      className={`${quick ? 'grid size-8 shrink-0 place-items-center rounded-lg hover:bg-zinc-900/[.05] dark:hover:bg-white/[.07] [@media(pointer:coarse)]:size-11' : row} ${c.on ? 'bg-proto-primary-soft text-proto-primary-soft-fg' : c.icon === 'star-fill' ? 'text-amber-500' : 'text-zinc-700 dark:text-zinc-200'}`}>
      <Icon name={c.icon} />
      <span className={quick ? 'sr-only' : 'flex-1'}>{c.label}</span>
      {!quick && (c.kbd || c.hint) && <span dir="auto" className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">{c.kbd ?? c.hint}</span>}
      {c.on && <Icon name="check-simple" />}
    </button>
  ))}</>
}

/** The phone sheet can target the open variant or a different row in the tree. */
export type Tiles = { fav: boolean; comments: number; onFav: () => void; onComment: () => void; onShare: () => void; onLink: () => void; onOpen?: () => void; onSelect?: () => void }

export function Decide({ subject, sheet = false, onDone, commands, tiles }: { subject: Subject; sheet?: boolean; onDone?: () => void; commands?: VariantMenu; tiles?: Tiles }) {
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
  // Opening an agent request must not reuse or erase an unfinished reason for picking.
  const reason = useTagField({ noElements: sheet, about: subject })
  const returnTo = useRef<Ask | 'brief' | 'rules' | null>(null)
  const field = useTagField({ noElements: sheet, about: subject })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [said, setSaid] = useState<Ask | Step | null>(null)
  // A settings change can refresh the menu without silently changing an open note's skill.
  const [polishDraft, setPolishDraft] = useState(polish)
  const startAsk = (action: Ask) => {
    field.clear()
    setError('')
    if (action === 'unslop') setPolishDraft(polish)
    returnTo.current = action
    setAsk(action)
  }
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

  // The prototype's decision brief, made by the server when asked (app/brief.mjs), shown in place.
  const [paper, setPaper] = useState<{ markdown: string; file: string } | 'loading' | null>(null)
  const [rules, setRules] = useState(false)
  const openRules = () => { returnTo.current = 'rules'; setRules(true) }
  const sub = useVariantSubmenu(sheet, !!(paper || ask || said || rules))
  const { menu } = sub
  const [copied, setCopied] = useState(false)
  const [linked, setLinked] = useState(false)
  const openBrief = async () => {
    returnTo.current = 'brief'
    setPaper('loading'); setError(''); setCopied(false)
    try {
      const res = await post('brief', { proto: subject.proto })
      const body = await res.json()
      if (!res.ok) throw new Error(body?.error || t('Could not make the brief'))
      setPaper({ markdown: body.markdown, file: body.file })
    } catch (e) { setPaper(null); setError(e instanceof Error ? e.message : t('Could not make the brief')) }
  }
  const send = async (a: Ask | Step | 'unpick', words: Note = { body: [], tags: [] }) => {
    if (sending.current || field.adding || reason.adding) return
    sending.current = true
    const flip = a === 'pick' || a === 'unpick'
    setBusy(true); setError('')
    // A pick shows at once, and goes back with the reason when the server couldn't make it.
    if (flip) setWant(a === 'pick')
    try {
      await act.decide(subject, a, words, a === 'unslop' ? polishDraft : undefined)
      // The tiles stay open on a plain pick (it shows there, in green); a pick with a note closes them.
      if (flip) { const noted = ask === 'pick'; setAsk(null); field.clear(); if (!tiles || noted) onDone?.() }
      else { sub.reset(); setAsk(null); field.clear(); setSaid(a) }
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
  // Context menus start on Comment. From Decide the note takes focus, so P then Mod+Enter picks.
  useLayoutEffect(() => {
    if (!ask && !said && !paper && !rules) {
      const from = returnTo.current
      returnTo.current = null
      if (sheet && !from) return
      const target = from === 'rules' ? '[data-rules-open]'
        : from === 'brief' ? '[data-brief-open]'
        : from === 'pick' ? '[data-pick-note]'
        : from ? `[data-request-extra="${from}"]`
        : '[data-shoot=ctx-comment-el], [data-shoot=vm-comment], [contenteditable=true], [data-undo-pick]'
      menu.current?.querySelector<HTMLElement>(target)?.focus({ preventScroll: !from })
    }
  }, [sheet, ask, said, paper, rules])
  // Asked for a note, the cursor goes in its box.
  useLayoutEffect(() => { if (ask && !(sheet && tiles)) field.focus() }, [ask]) // eslint-disable-line react-hooks/exhaustive-deps
  // Enter on a button activates that button, even with the Enter-to-send preference.
  const sendKey = (e: KeyboardEvent) => isSendKey(e) && ((e.target as HTMLElement).isContentEditable || e.metaKey || e.ctrlKey)
  const arrows = (e: KeyboardEvent) => {
    if (sub.key(e)) return
    const within = sub.panel.current?.contains(e.target as Node)
    if (!within && !picked && sendKey(e)) { e.preventDefault(); void send('pick', reason.read()); return }
    const target = e.target as HTMLElement
    if (target.isContentEditable) return
    const across = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
    if (!across && !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
    // Up and down stay within the current menu. Left and right also move along the quick actions.
    const group = across ? target.closest('[data-command-strip]') : within ? sub.panel.current : menu.current
    if (!group) return
    const items = [...group.querySelectorAll<HTMLElement>('button[role^=menuitem]:not(:disabled)')]
      .filter(item => item.closest('[role=menu]') === group || across)
    if (!items.length) return
    e.preventDefault()
    const forward = across ? (e.key === 'ArrowRight') !== rtl : e.key === 'ArrowDown'
    const next = (items.indexOf(target) + (forward ? 1 : -1) + items.length) % items.length
    items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : next].focus()
  }
  // In the note, Esc goes back to the choices instead of closing everything, and ⌘↩ sends.
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!sending.current) { setAsk(null); field.clear(); setError('') } }
    else if (ask && sendKey(e)) { e.preventDefault(); void send(ask, field.read()) }
  }
  const status = <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400"><Pulse on={listening} className="size-1.5" /><span className="truncate">{listening ? t('{agent} is listening', { agent }) : t('{agent} sees this on its next turn', { agent })}</span></span>
  const oops = error && <p role="alert" className="mt-2 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-700 dark:text-rose-300">{error}</p>

  if (said) return (
    <div role="status" className={sheet ? 'px-1 py-1.5' : 'p-3'}>
      <p className="flex items-center gap-2 text-[13px] font-medium"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-proto-primary-soft text-proto-primary-soft-fg"><Icon name="check" className="size-3" /></span>{said === 'closer' || said === 'bolder' ? t('Requested a new version of {v}', { v }) : noteFor(said).done(v)}</p>
      <p className="mt-1.5 ps-7 text-xs text-zinc-500">{listening ? t('Sent to {agent}.', { agent }) : t('It waits until {agent} listens, on its next turn.', { agent })}</p>
    </div>
  )

  if (rules) return <Rules subject={subject} sheet={sheet} back={() => setRules(false)} />

  if (paper) return (
    <div data-brief className={sheet ? 'px-1' : 'p-2'} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setPaper(null) } }}>
      <div className="flex items-center gap-1 pb-1.5">
        <button autoFocus onClick={() => setPaper(null)} aria-label={t('Back')} className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-500 [@media(pointer:coarse)]:size-11 hover:bg-zinc-900/5 hover:text-zinc-900 dark:hover:bg-white/10 dark:hover:text-white"><Icon name="left" /></button>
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
        <button onClick={() => { if (!sending.current) { setAsk(null); field.clear(); setError('') } }} aria-label={t('Back')} className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-500 [@media(pointer:coarse)]:size-11 hover:bg-zinc-900/5 hover:text-zinc-900 dark:hover:bg-white/10 dark:hover:text-white"><Icon name="left" /></button>
        <Icon name={ACTION[ask].icon} className="size-3.5 text-zinc-400" />
        <span className="text-[13px] font-semibold">{noteFor(ask).title(v)}</span>
      </div>
      <div {...field.props} dir={rtl && field.empty ? 'rtl' : 'auto'} data-placeholder={noteFor(ask).hint} aria-label={t('Note for {action}', { action: noteFor(ask).title(v) })}
        className={`block max-h-40 min-h-[76px] w-full overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-zinc-900/[.04] px-3 py-2 text-[13px] leading-5 outline-none ring-1 ring-inset ring-transparent focus:ring-proto-primary-ring dark:bg-white/[.06] [@media(pointer:coarse)]:text-base ${PLACEHOLDER}`} />
      {field.pictures}{field.menu}
      {oops}
      <div className="mt-2 flex items-center justify-end gap-1.5">
        <button onClick={() => { if (!sending.current) { setAsk(null); field.clear(); setError('') } }} className="h-8 shrink-0 rounded-lg px-2.5 text-xs font-medium text-zinc-500 [@media(pointer:coarse)]:h-11 hover:bg-zinc-900/5 dark:hover:bg-white/10">{t('Cancel')}</button>
        <button onClick={() => send(ask, field.read())} disabled={busy || field.adding} className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg ps-2 pe-3 text-xs font-semibold disabled:opacity-50 [@media(pointer:coarse)]:h-11 ${PRIMARY}`}><Icon name={ask === 'pick' ? 'check' : 'send'} className="size-3.5" />{busy ? t('Sending…') : ask === 'pick' || ask === 'build' ? NOTE[ask].title(v) : ask === 'more' ? t('Ask for more') : t('Send')}</button>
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
  const extra = `${row} [overflow-wrap:anywhere] ${sheet ? 'min-h-11!' : ''}`
  const paired = !sheet || !!tiles
  const more = { id: 'more' as const, icon: 'more', label: t('More like this'), what: t('{agent} makes new versions in this direction', { agent }) }
  const build = { id: 'build' as const, icon: 'code', label: paired ? t('Build in the app') : t('Build it'), what: t('{agent} puts this design into the real code', { agent }) }
  const sketchRow = (
    <button role={sheet ? undefined : 'menuitem'} data-request-extra="sketch" disabled={busy} onClick={openSketch}
      title={t('Move, resize, copy, hide and recolor this variant’s parts by hand, then have {agent} build it as a new variant', { agent })}
      className={extra}>
      <Icon name="sketch" className="size-4" /><span className="flex-1">{sketchLabel}</span>
      {pending('sketch') && <span className="text-xs text-zinc-500">{t('Requested')}</span>}
    </button>
  )

  const level = subject.level
  const stepPending = pending('closer') || pending('bolder')
  const cancelHint = <p className="px-2 py-1 text-xs text-zinc-500">{t('Requests wait in Comments. Delete one there to cancel it.')}</p>
  const steps = level && <div className="mb-1.5 rounded-xl bg-zinc-900/[.04] dark:bg-white/[.06]">
    {(['closer', 'bolder'] as const).map(action => {
      const next = level + (action === 'closer' ? -1 : 1)
      const waiting = pending(action)
      return <button key={action} role={sheet ? undefined : 'menuitem'} data-step={action}
        disabled={busy || reason.adding || !!waiting || next < 1 || next > 5} onClick={() => void send(action)}
        className={extra}>
        <Icon name={action} className="size-4 text-sky-700 dark:text-sky-400" />
        <span className="flex-1 font-medium">{action === 'closer' ? t('Closer to existing') : t('Bolder')}</span>
        <span className="text-xs text-zinc-600 dark:text-zinc-400">{waiting ? t('Requested') : levelLabel(next)}</span>
      </button>
    })}
    {stepPending && cancelHint}
  </div>

  const direct = <>
    {(paired ? [more] : [more, build]).map(a => <button key={a.id} role={sheet ? undefined : 'menuitem'} data-request-extra={a.id}
      onClick={() => startAsk(a.id)}
      disabled={busy || reason.adding} className={extra}>
      <Icon name={a.icon} /><span className="flex-1">{a.label}</span>
    </button>)}
  </>
  const requestRows = <>
    {(['try-it', 'copy-options'] as const).map(a => {
      const ready = a === 'try-it' ? subject.hints : subject.copy
      const waiting = pending(a)
      // Ready, a row is the thing itself; before, it asks for it.
      const label = ready ? (a === 'try-it' ? t('Try it') : t('Copy options')) : a === 'try-it' ? t('Needs explanation') : t('Generate copy options')
      return <button key={a} role={sheet ? undefined : 'menuitem'} data-request-extra={a} disabled={busy || waiting || ready}
        onClick={() => startAsk(a)}
        className={extra}>
        <Icon name={ready && a === 'try-it' ? 'key' : ACTION[a].icon} className="size-4" /><span className="flex-1">{label}</span>
        {(ready || waiting) && <span className="text-xs text-zinc-500">{ready ? t('Ready') : t('Requested')}</span>}
      </button>
    })}
    <button role={sheet ? undefined : 'menuitem'} data-request-extra="unslop" disabled={busy || !!pending('unslop')}
      onClick={() => startAsk('unslop')}
      className={extra}>
      <Icon name="eraser" /><span className="flex-1">{polishLabel}</span>
      {pending('unslop') && <span className="text-xs text-zinc-500">{t('Requested')}</span>}
    </button>
    {polish.warning && <p className="px-2 pb-1 text-xs text-zinc-500">{polish.warning}</p>}
    {sketchRow}
  </>
  const documents = <>
    <button role={sheet ? undefined : 'menuitem'} data-rules-open disabled={busy} onClick={openRules} className={extra}>
      <Icon name="notebook" /><span className="flex-1">{t('Rules')}</span>
    </button>
    <button role={sheet ? undefined : 'menuitem'} data-brief-open disabled={busy}
      onClick={() => void openBrief()} className={extra}>
      <Icon name="list-checks" /><span className="flex-1">{t('Decision brief')}</span>
    </button>
  </>
  const askTitle = t('Ask {agent}', { agent })
  const trigger = (id: string, label: string, icon: string) => (
    <button key={id} role={sheet ? undefined : 'menuitem'} data-group={id}
      aria-haspopup={sheet ? undefined : 'menu'} aria-expanded={sub.active === id}
      aria-controls={sub.active === id ? sub.panelId : undefined}
      onClick={() => sub.open(id)} className={`${extra} aria-expanded:bg-black/[.06] dark:aria-expanded:bg-white/10 ${tiles ? 'min-h-12! gap-3! px-3! text-sm font-semibold' : ''}`}>
      <Icon name={icon} className={tiles ? 'size-5' : 'size-4'} />
      <span className="min-w-0 flex-1">{label}</span>
      {id === 'ask' && <Level level={level} />}
      <Icon name="caret-down" className={`size-3 text-zinc-500 dark:text-zinc-400 ${sub.forward ? '-rotate-90' : 'rotate-90'}`} />
    </button>
  )
  const askButton = trigger('ask', askTitle, 'sparkle')
  const group = commands?.groups.find(g => g.id === sub.active)
  const agentPanel = sub.active === 'ask'
  const title = agentPanel ? askTitle : group?.label
  const submenu = (content = requestRows) => title && (
    <div ref={sub.panel} id={sub.panelId} data-submenu={sub.active} role={sheet ? 'group' : 'menu'} aria-label={title} style={sub.panelStyle}
      className={sub.inline ? '' : 'fixed z-10 overflow-y-auto overscroll-contain rounded-xl border border-black/10 bg-white p-1 shadow-xl shadow-black/15 dark:border-white/10 dark:bg-zinc-900'}>
      {sub.inline && <button data-submenu-back role={sheet ? undefined : 'menuitem'} onClick={sub.back} aria-label={t('Back')}
        className="mb-1 flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-sm font-semibold">
        <Icon name="left" /><span className="shrink-0">{title}</span>
        <span className="ms-auto flex min-w-0 gap-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">
          <span dir="ltr">{v}</span><span dir="auto" className="truncate">{subject.name}</span>
        </span>
      </button>}
      {agentPanel ? <>
        {sub.inline && level && <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs">{status}<Level level={level} /></div>}
        {steps}
        <div className="[&_svg]:text-sky-700 dark:[&_svg]:text-sky-400">{content}</div>
        {!stepPending && (['try-it', 'copy-options', 'unslop', 'sketch'] as const).some(pending) && cancelHint}
        {(!sub.inline || !level) && <div className="mx-2 mt-1 flex border-t border-black/[.06] py-2 dark:border-white/10">{status}</div>}
        {oops}
      </> : group && <>
        <Commands items={group.items} onDone={onDone} />
        {group.id === 'view' && <div className="mt-1 border-t border-black/[.06] pt-1 dark:border-white/10">{documents}</div>}
      </>}
    </div>
  )
  const groups = commands?.groups.map(({ id, label, icon, items }) => {
    if (!items.length) return id === 'view' ? <div key={id}>{documents}</div> : null
    if (items.length === 1 && id !== 'view') return <Commands key={id} items={items} onDone={onDone} />
    return trigger(id, label, icon)
  })
  const primary = <div className="mt-1.5 rounded-xl bg-zinc-900/[.035] dark:bg-white/[.05] [&_svg:not(.size-3)]:text-sky-700 dark:[&_svg:not(.size-3)]:text-sky-400">
    {direct}
    {askButton}
  </div>

  const pickTitle = picked ? t('Picked. Choose it again to take the pick back') : t('Mark this design as the one, now')
  const solid = 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200'
  const tileAction = 'flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl px-2 py-2 text-[15px] font-semibold leading-tight transition-colors disabled:opacity-60 [overflow-wrap:anywhere] [@media(max-width:359px)]:gap-1 [@media(max-width:359px)]:px-1 [@media(max-width:359px)]:text-sm'
  const actionLayout = tiles ? tileAction : `flex w-full items-center justify-center gap-2 font-semibold transition-colors disabled:opacity-60 ${sheet ? 'min-h-[52px] rounded-2xl text-base' : 'min-h-9 rounded-[10px] text-[13px] [@media(pointer:coarse)]:min-h-11'}`
  const pickTone = picked
    ? 'bg-emerald-500/12 text-emerald-700 ring-1 ring-inset ring-emerald-500/30 dark:text-emerald-300'
    : paired ? 'bg-zinc-100 text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-white dark:hover:bg-zinc-700' : solid
  const pick = (
    <button role={sheet ? undefined : 'menuitem'} data-send={!sheet || undefined} data-tile={tiles ? 'pick' : undefined} data-undo-pick={picked || undefined}
      onClick={() => send(picked ? 'unpick' : 'pick', picked || sheet ? undefined : reason.read())}
      disabled={busy || reason.adding || field.adding} title={pickTitle} aria-pressed={sheet ? picked : undefined}
      className={`${actionLayout} ${pickTone}`}>
      <Icon name={picked ? 'picked' : 'pick'} className={sheet ? 'size-5' : 'size-4'} />
      {busy ? t('Sending…') : picked ? (sheet ? t('Picked. Tap to undo') : t('Undo pick')) : t('Pick {v}', { v })}
      {!sheet && !picked && <kbd dir="ltr" aria-hidden data-shortcut={sendKeyLabel()} className="hidden whitespace-nowrap after:content-[attr(data-shortcut)] font-sans text-[11px] font-medium text-zinc-600 group-focus-within/reason:block dark:text-zinc-300 [@media(pointer:coarse)]:hidden!" />}
    </button>
  )
  const actions = (
    <div data-command-strip={sheet ? undefined : ''} className="grid grid-cols-2 gap-2">
      {pick}
      <button role={sheet ? undefined : 'menuitem'} data-tile={tiles ? 'build' : undefined} data-request-extra="build"
        onClick={() => startAsk('build')} disabled={busy || field.adding || reason.adding} title={build.what}
        className={`${actionLayout} ${solid}`}>
        <Icon name={build.icon} className={sheet ? 'size-5' : 'size-4'} />{build.label}
      </button>
    </div>
  )
  const addReason = !picked && <button data-tile="note" data-pick-note onClick={() => startAsk('pick')} disabled={busy || field.adding}
    className="mx-auto flex min-h-11 items-center px-3 text-[13px] font-medium text-sky-700 disabled:opacity-50 dark:text-sky-400">{t('Add a reason')}</button>
  if (sheet && tiles) {
    const head = 'grid size-11 shrink-0 place-items-center rounded-full text-zinc-500 active:bg-zinc-900/5 dark:text-zinc-400 dark:active:bg-white/10'
    const quiet = 'flex min-h-11 items-center gap-1 rounded-lg px-1 text-xs font-medium text-zinc-700 active:bg-zinc-900/5 dark:text-zinc-300 dark:active:bg-white/10'
    const tourReady = !!subject.hints, tourWaiting = !!pending('try-it')
    const mainTools = [{ ...more, status: null, open: () => startAsk(more.id) }]
    const tools = [
      { id: 'try-it', icon: tourReady ? 'key' : 'help', label: t('Guided tour of the screen'),
        what: t('{agent} adds a step-by-step explanation to this version', { agent }),
        status: tourReady ? t('Ready') : tourWaiting ? t('Requested') : null,
        open: () => startAsk('try-it') },
      { id: 'unslop', icon: 'eraser', label: polishLabel,
        what: isUnslop ? t('{agent} runs unslop on a copy; this version stays as it is', { agent }) : t('{agent} uses {skill} on a copy', { agent, skill: polish.label }),
        status: pending('unslop') ? t('Requested') : null, open: () => startAsk('unslop') },
      { id: 'sketch', icon: 'sketch', label: sketchLabel,
        what: hasDraft ? t('Pick up where you left off in your draft') : t('Move, resize and recolor parts of this version'),
        status: null, open: openSketch },
    ]
    const cards = (items: typeof tools, main = false) => (
      <div className="overflow-hidden rounded-2xl bg-zinc-900/[.045] dark:bg-white/[.06]">
        {items.map(tool => <button key={tool.id} data-tile={tool.id} data-request-extra={tool.id} onClick={tool.open} disabled={busy || field.adding || !!tool.status}
          className="group flex min-h-11 w-full items-center gap-3 ps-3 text-start active:bg-zinc-900/5 disabled:opacity-50 dark:active:bg-white/10">
          <span className="text-sky-700 dark:text-sky-400"><Icon name={tool.icon} className="size-5" /></span>
          <span className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 border-t border-black/[.06] py-2 pe-3 group-first:border-none dark:border-white/[.08]">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="block text-sm font-semibold">{tool.label}</span>
              <span className="block text-xs leading-4 text-zinc-600 dark:text-zinc-400 [@media(max-height:659px)]:sr-only">{tool.what}</span>
            </span>
            {tool.status && <span className="text-xs text-zinc-500">{tool.status}</span>}
          </span>
        </button>)}
        {main && <div className="border-t border-black/[.06] dark:border-white/[.08] [&_svg:not(.size-3)]:text-sky-700 dark:[&_svg:not(.size-3)]:text-sky-400">{askButton}</div>}
      </div>
    )
    return (
      <div ref={menu} data-decide-tiles className="px-3" onKeyDown={sub.key}>
        {sub.active ? submenu(<>
          {cards(tools)}
          {polish.warning && <p className="mt-2 text-xs text-zinc-500">{polish.warning}</p>}
        </>) : <>
          <div className="flex items-center">
            <div className="relative min-h-11 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[18px] font-semibold leading-tight">
                <span dir="ltr" className="shrink-0 tabular-nums">{v}</span><span dir="auto" className="truncate">{subject.name}</span>
              </div>
              {tiles.onOpen
                ? <button data-tile="open" onClick={() => { tiles.onOpen!(); onDone?.() }}
                    className="absolute inset-0 flex items-end gap-1 text-[13px] font-medium text-sky-700 dark:text-sky-400">
                    {t('Open {v}', { v })}<Icon name="open-out" className="mb-0.5 size-3.5" />
                  </button>
                : <p className="mt-0.5 truncate text-[13px] text-zinc-500 dark:text-zinc-400">{picked ? t('Picked') : t('Not picked yet')}{tiles.comments > 0 && <> · {tiles.comments === 1 ? t('1 comment') : t('{n} comments', { n: tiles.comments })}</>}</p>}
            </div>
            <button data-tile="fav" onClick={tiles.onFav} aria-pressed={tiles.fav} aria-label={t('Favorite')} className={`${head} aria-pressed:text-amber-500`}><Icon name={tiles.fav ? 'star-fill' : 'star'} className="size-5" /></button>
            <button data-tile="comment" onClick={() => { tiles.onComment(); onDone?.() }} aria-label={t('Comment on this')} className={head}><Icon name="chat-text" className="size-5" /></button>
            <button data-tile="share" onClick={() => { tiles.onShare(); onDone?.() }} aria-label={t('Share screenshots')} className={head}><Icon name="share" className="size-5" /></button>
          </div>
          <div className="mt-2.5">{actions}</div>
          {addReason}
          <div className="mt-2">{cards(mainTools, true)}</div>
          <div className="mt-1 flex flex-wrap justify-between">
            <button data-tile="link" onClick={() => { tiles.onLink(); setLinked(true); window.setTimeout(() => setLinked(false), 1600) }} className={quiet}><Icon name={linked ? 'check' : 'link-simple'} />{linked ? t('Copied') : t('Copy link')}</button>
            <button data-tile="rules" data-rules-open onClick={openRules} disabled={busy} className={quiet}><Icon name="notebook" />{t('Rules')}</button>
            <button data-tile="brief" data-brief-open onClick={() => void openBrief()} disabled={busy} className={quiet}><Icon name="list-checks" />{t('Decision brief')}</button>
            {tiles.onSelect && <button data-tile="select" onClick={() => { tiles.onSelect!(); onDone?.() }} className={quiet}><Icon name="check-simple" />{t('Select in tree')}</button>}
          </div>
          {oops}
        </>}
      </div>
    )
  }
  if (sheet) return (
    <div ref={menu} className="px-1" onKeyDown={sub.key}>
      {sub.active ? submenu() : <>
        <p className="flex min-w-0 items-center gap-1.5 px-1 pb-2 text-xs text-zinc-500"><b className="font-semibold text-zinc-700 dark:text-zinc-200">{v}</b><span dir="auto" className="truncate">{subject.name}</span></p>
        {pick}{addReason}
        {primary}
        {documents}
        {oops}
      </>}
    </div>
  )
  return (
    <div ref={menu} role="menu" aria-label={`${v} · ${subject.name}`} onKeyDown={arrows} {...sub.pointer} className="p-2">
      {!sub.inline && <>
        <div className="mb-1.5 flex min-h-7 items-center ps-1.5">
          <b dir="ltr" className="shrink-0 text-[13px] font-semibold tabular-nums">{v}</b>
          <span dir="auto" className="mx-1.5 min-w-0 truncate text-sm font-semibold">{subject.name}</span>
          {commands && <div data-command-strip className="ms-auto flex shrink-0">
            <Commands items={commands.quick} quick onDone={onDone} />
          </div>}
        </div>
        {!!commands?.lead.length && <div className="mb-1.5 border-t border-black/[.06] pt-1 dark:border-white/10">
          <Commands items={commands.lead} onDone={onDone} />
        </div>}
        <div className="group/reason">
          {actions}
          {!picked && <div className="mt-1 rounded-lg bg-zinc-900/[.035] focus-within:ring-1 focus-within:ring-proto-primary-ring dark:bg-white/[.05]">
            <div {...reason.props} data-pick-note dir={rtl && reason.empty ? 'rtl' : 'auto'} contentEditable={!busy} aria-disabled={busy || undefined}
              aria-label={t('Note for {action}', { action: NOTE.pick.title(v) })} data-placeholder={NOTE.pick.hint}
              className={`block max-h-32 min-h-9 w-full overflow-y-auto whitespace-pre-wrap break-words rounded-lg px-2 py-2 text-[13px] leading-5 outline-none [@media(pointer:coarse)]:text-base ${PLACEHOLDER}`} />
            {reason.pictures}{reason.menu}
          </div>}
        </div>
        {!agentPanel && oops}
        {primary}
        <div className="mt-1 border-t border-black/[.07] pt-1 dark:border-white/10">{groups ?? documents}</div>
      </>}
      {submenu()}
    </div>
  )
}

/** Where the menu opens on a wide page: under the bar's check button, its right edge on the button's. */
export type DecidePopProps = {
  /** Which of the shell's menus this is: it fades as it closes (leave-fade.ts). */
  popFor: string
  open: boolean; anchor: () => HTMLElement | null; subject: Subject | null; onClose: () => void; at?: { x: number; y: number }
  /** The sidebar a row's menu was opened from: it opens beside it when there is room. */
  beside?: Beside; commands?: VariantMenu
}
export function DecidePop({ popFor, open, anchor, subject, onClose, at: pointer, beside: sidebar, commands }: DecidePopProps) {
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
  // Leave room to scroll a long note or brief even when opened from the strip or focus dock.
  // When a narrow stage cannot fit the menu beside the strip, open back over the sidebar.
  const width = Math.min(320, innerWidth - 16)
  const anchored = () => {
    if (!from || !at) return
    if (from.closest('[data-dock]')) return { bottom: 76, left: (innerWidth - width) / 2, maxHeight: innerHeight - 84 }
    const beside = !!from.closest('[data-strip]')
    const top = beside ? Math.max(8, Math.min(at.top, innerHeight - 420)) : at.bottom + 6
    let left = rtl ? at.left : at.right - width
    if (beside) {
      const before = at.left - 12 - width, after = at.right + 12
      left = rtl ? (before >= 8 ? before : after) : (after + width <= innerWidth - 8 ? after : before)
    }
    return { top, left: Math.max(8, Math.min(left, innerWidth - width - 8)), maxHeight: innerHeight - top - 8 }
  }
  // The shell closes it on Esc and on a click outside. A click inside goes no further: a choice
  // redraws the menu under it, and the shell would take a click on a removed button for one outside.
  return (
    <div ref={box} data-pop data-pop-for={popFor} data-context-menu={pointer ? '' : undefined} onClick={e => e.stopPropagation()} onContextMenu={e => { if (pointer && !e.shiftKey) e.preventDefault() }} className="fixed z-40 overflow-y-auto overscroll-contain rounded-2xl transition-opacity has-[[data-tag-picking]]:pointer-events-none has-[[data-tag-picking]]:opacity-40 border border-black/10 bg-white text-[13px] text-zinc-900 shadow-xl shadow-black/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100" style={{ width, ...(pointer ? atPointer : anchored()) }}>
      <Decide key={`${subject.proto}/${subject.variant}`} subject={subject} onDone={onClose} commands={commands} />
    </div>
  )
}
