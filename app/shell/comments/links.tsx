// The "From links" tray: what viewers wrote on this session's share links, in the
// comments list (the island, its side panel and the phone's sheet all draw CommentList). The session
// server polls the host and sends the tray over the Vite websocket (`proto:shares`, app/share/routes.mjs);
// the page asks for it once as it opens and again whenever it gets the focus back.
//
// A viewer's words are untrusted: every field from the host (login, name, body, the element's path)
// is drawn as text, never as HTML. Nothing reaches Claude until the owner presses Send, and then
// it goes through /__proto/share/send, which fences it (the page can never post `from` itself).
import { useContext, useEffect, useRef, useState } from 'react'
import { Menu } from '@base-ui/react/menu'
import { uiBox } from '../portals'
import { post } from '../transport'
import { t, tn } from '../i18n'
import { ago } from '../ui'
import { variantLabel } from '../variants'
import { useAgentName, useCtx, type Host } from './ctx'
import { useStore, type Store } from './store'
import { createPortal } from 'react-dom'
import { Icon, ChatText } from './ui'
import { PhoneReplyBox } from './focus-thread'
import { FeedHeading, HoverActions, useFeedActions } from './feed'
import type { LinkComment, LinkTray } from './types'
import { isSendKey } from './enter-sends'

type Result = { id: string; result: 'sent' | 'already_sent' | 'deleted' | 'unknown' | 'ambiguous' | 'error'; error?: string }
type Answer = { image?: string; tray?: LinkTray; error?: string; results?: Result[]; batch?: string | null; pending?: boolean }

/** One of the tray's routes; the tray it answers with goes straight into the store. */
async function call(store: Store, name: string, body: Record<string, unknown>): Promise<Answer> {
  const res = await post(`share/${name}`, body)
  const data = await res.json().catch(() => ({})) as Answer & LinkTray
  if (!res.ok) throw new Error(data.error || t('The session server answered {status}.', { status: res.status }))
  const tray = name === 'comments' ? data as LinkTray : data.tray
  if (tray && Array.isArray(tray.comments)) store.set({ links: tray })
  return data
}

/** Asks for the tray now, and each time the page comes back into focus. Returns the stop. */
export function watchLinks(store: Store) {
  const ask = () => { void call(store, 'comments', {}).catch(() => { /* the server is away: the next focus asks again */ }) }
  ask()
  window.addEventListener('focus', ask)
  return () => window.removeEventListener('focus', ask)
}

/** What the island's count adds for the tray: comments that are new and not dismissed. */
export const linksNew = (tray?: LinkTray) => tray?.new ?? 0

const routeOf = (variant: string) => { const [slug, letter = ''] = variant.split('/'); return `${slug}/${variantLabel(null, letter)}` }
const STATUS: Record<LinkComment['status'], { label: () => string; cls: string }> = {
  new: { label: () => t('New'), cls: '' },
  sent: { label: () => t('Sent'), cls: 'text-proto-primary-soft-fg' },
  working: { label: () => t('In progress'), cls: 'text-amber-700 dark:text-amber-300' },
  done: { label: () => t('Done'), cls: 'text-emerald-700 dark:text-emerald-400' },
}
const TEXT_BTN = 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-zinc-600 hover:bg-zinc-900/5 hover:text-zinc-900 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white'

/**
 * Opens the variant a comment is on and shows where it is: the element outlined while the viewer's
 * selector still finds it, else a pin where it was ("On v2. It has changed since." when the link
 * has moved on). Both fade after a moment; nothing stays on the design.
 */
function showOn(host: Host, c: LinkComment) {
  const [proto, letter] = c.variant.split('/')
  if (!proto || !letter) return
  host.go(proto, letter)
  const target = c.target
  if (!target) return
  let tries = 0
  const look = () => {
    const mount = host.mount()
    if ((!mount || mount.dataset.route !== `${proto}/${letter}`) && tries++ < 40) return void window.setTimeout(look, 50)
    if (!mount || mount.ownerDocument !== host.layer.ownerDocument) return
    let el: Element | null = null
    // The path is a viewer's: a selector that doesn't parse finds nothing.
    try { el = target.path ? mount.querySelector(target.path) : null } catch { el = null }
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const L = host.layer.getBoundingClientRect(), M = mount.getBoundingClientRect()
    const mark = document.createElement('div')
    mark.setAttribute('data-link-mark', '')
    mark.style.cssText = 'position:absolute;pointer-events:none;z-index:40;transition:opacity .4s'
    if (el) {
      const r = el.getBoundingClientRect()
      Object.assign(mark.style, { left: `${r.left - L.left - 3}px`, top: `${r.top - L.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px`, borderRadius: '8px', boxShadow: '0 0 0 2px #0ea5e9, 0 0 0 6px rgb(14 165 233 / .2)' })
    } else {
      const k = mount.offsetWidth ? M.width / mount.offsetWidth : 1
      Object.assign(mark.style, { left: `${M.left - L.left + target.x * k - 7}px`, top: `${M.top - L.top + target.y * k - 7}px` })
      const dot = document.createElement('span')
      dot.style.cssText = 'display:block;width:14px;height:14px;border-radius:9999px;background:#0ea5e9;box-shadow:0 0 0 3px #fff,0 2px 8px rgb(0 0 0/.3)'
      mark.append(dot)
      if (c.changed) {
        const label = document.createElement('span')
        label.textContent = t('On v{version}. It has changed since.', { version: c.version })
        label.style.cssText = 'position:absolute;top:20px;inset-inline-start:0;white-space:nowrap;border-radius:8px;background:#18181b;color:#fff;padding:3px 8px;font:500 11px/16px system-ui,sans-serif'
        mark.append(label)
      }
    }
    host.layer.append(mark)
    window.setTimeout(() => { mark.style.opacity = '0' }, 2400)
    window.setTimeout(() => mark.remove(), 2900)
  }
  window.setTimeout(look, 60)
}

/** What a viewer is called: a GitHub login, or the name on a Google account. */
const nameOf = (c: LinkComment) => (c.author.provider === 'google' && c.author.name) || c.author.login

function Avatar({ c }: { c: LinkComment }) {
  const [broken, setBroken] = useState(false)
  // Only pictures on GitHub's and Google's own hosts get here (viewer-text.mjs trayRow); anything else is a letter.
  if (c.author.avatar && !broken)
    return <img data-link-avatar src={c.author.avatar} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(true)} className="size-8 shrink-0 rounded-full bg-zinc-200 ring-1 ring-black/10 dark:bg-zinc-700 dark:ring-white/10" />
  return <span data-link-avatar aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-zinc-900/[.06] text-[13px] font-semibold uppercase text-zinc-600 dark:bg-white/10 dark:text-zinc-300">{[...nameOf(c)][0]}</span>
}

function Card({ c, parent, picked, onPick, selecting, onReply, busy, run }: {
  c: LinkComment; parent?: LinkComment; picked: boolean; onPick: (on: boolean) => void; selecting: boolean; onReply: () => void
  busy: boolean; run: (name: string, body: Record<string, unknown>) => Promise<Answer | null>
}) {
  const agent = useAgentName()
  const { host } = useCtx()
  const tools = useFeedActions()
  const [details, setDetails] = useState(false)
  const [pictures, setPictures] = useState<Record<number, string>>({})
  const login = nameOf(c)
  const fresh = c.status === 'new'
  const route = routeOf(c.variant)
  const changed = c.changed && t('On v{version}. It has changed since.', { version: c.version })
  const status = [changed, STATUS[c.status].label(), c.hidden && t('Hidden from the link')].filter(Boolean).join(' · ')
  const description = `${route} · v${c.version} · ${status}`
  const act = (id: 'reply' | 'where' | 'hide' | 'dismiss', icon: string, label: string, go: () => void) => (
    <button type="button" {...{ [`data-link-${id}`]: '' }} disabled={busy} onClick={go} aria-label={label} title={label} className="pt-action"><Icon name={icon} /></button>
  )
  return (
    <div {...tools} data-link-card={c.id} data-shoot="link-card" data-selected={picked || undefined} data-dismissed={c.dismissed || undefined} className="pt-conversation pt-card">
      <div className="pt-message pt-agent">
        <div className="pt-bubble">
          <div className="pt-author">
            {fresh && !c.dismissed && <label className="pt-select"><input type="checkbox" data-link-select checked={picked} onChange={e => onPick(e.target.checked)} aria-label={t('Pick the comment from {login}', { login })} className="size-4 accent-proto-primary" /></label>}
            <Avatar c={c} />
            <bdi data-link-name className="min-w-0 truncate" title={c.author.provider === 'google' ? t('Google account') : c.author.name ?? undefined}>{login}</bdi>
            <time>{ago(c.created_at)}</time>
          </div>
          {c.gone && <p className="mb-1 text-xs text-zinc-500">{t('No longer in this session')}</p>}
          {c.re && <blockquote className="pt-quote" data-link-reply-to>
            <div><strong>{parent ? t('Replying to') : t('A reply on the link')}</strong>
              {parent && <div dir="auto" data-own-side className="pt-quote-text">{parent.owner_reply ? t('your reply: {text}', { text: parent.owner_reply }) : parent.body}</div>}
            </div>
          </blockquote>}
          <div dir="auto" data-own-side data-link-body><ChatText text={c.body} /></div>
          {c.tags?.map((target, i) => <button key={i} className="me-1 mt-1 max-w-full truncate rounded-lg bg-proto-primary-soft px-2 py-1 text-xs text-proto-primary-soft-fg"
            onClick={() => showOn(host, { ...c, target })}>{target.label || target.component || t('Element')}</button>)}
          {Array.from({ length: c.photos || 0 }, (_, position) => <button key={position} disabled={busy} className="mt-2 flex items-center gap-1 text-xs text-proto-primary-soft-fg" onClick={async () => {
            if (pictures[position]) { setPictures(old => ({ ...old, [position]: '' })); return }
            const result = await run('picture', { id: c.id, share: c.share.id, position })
            if (result?.image) setPictures(old => ({ ...old, [position]: result.image! }))
          }}>
            {pictures[position] ? <img src={pictures[position]} className="max-h-80 rounded-lg" alt={t('Attached image')} /> : <>{t('Attached image')} {position + 1}</>}
          </button>)}
        </div>
      </div>
      <HoverActions>
        {act('reply', c.owner_reply ? 'share-pencil' : 'reply-back', c.owner_reply ? t('Edit reply') : t('Reply to {login}', { login }), onReply)}
        {act('where', 'target', t('Show it on the design'), () => showOn(host, c))}
        {act('hide', c.hidden ? 'eye' : 'eyeoff', c.hidden ? t('Show on the link again') : t('Hide from the link'), () => void run('hide', { id: c.id, share: c.share.id, ...(c.hidden ? { off: true } : {}) }))}
        {act('dismiss', c.dismissed ? 'original' : 'x-simple', c.dismissed ? t('Undo dismiss') : t('Dismiss'), () => void run('dismiss', { id: c.id, share: c.share.id, ...(c.dismissed ? { off: true } : {}) }))}
      </HoverActions>
      <div className="pt-link-status pt-float" dir="ltr" data-fresh={fresh || undefined}>
        <button type="button" aria-label={description} aria-expanded={details} onClick={() => setDetails(!details)} onBlur={() => setDetails(false)}
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setDetails(false) } }}>
          {changed && <span data-link-changed className="text-amber-700 dark:text-amber-300"><Icon name="clock-history" /><span className="sr-only">{changed}</span></span>}
          {c.hidden && <Icon name="eyeoff" />}
          <span className={STATUS[c.status].cls}>{c.status === 'sent' ? <Icon name="checks" /> : <Icon name={fresh ? 'link-simple' : c.status === 'done' ? 'picked' : 'spinner'} />}</span>
          <span className="pt-info" dir="auto"><bdi dir="ltr">{route} · v{c.version}</bdi><span>{status}</span></span>
        </button>
        {fresh && !selecting && <button type="button" data-link-send disabled={busy} aria-label={t('Send to {agent}', { agent })} onClick={() => void run('send', { ids: [c.id], share: c.share.id })}>
          <Icon name="send-plane" /><span className="pt-info" dir="auto">{t('Send to {agent}', { agent })}</span>
        </button>}
      </div>
      {c.owner_reply && <div className="pt-message pt-mine mt-2">
        <div className="pt-bubble max-w-[88%]">
          <div className="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-white/90"><Icon name="link-simple" className="size-3" />{t('Your reply, seen on the link')}</div>
          <div data-own-side dir="auto"><ChatText text={c.owner_reply} /></div>
        </div>
      </div>}
    </div>
  )
}

function LinkReply({ comment, busy, text, setText, close, submit }: {
  comment: LinkComment; busy: boolean; text: string; setText: (value: string) => void; close: () => void; submit: (text: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const setPhoneReply = useContext(PhoneReplyBox)
  useEffect(() => {
    const composer = box.current
    return () => setPhoneReply?.(current => current === composer ? null : current)
  }, [setPhoneReply])
  const label = t('Reply to {login}', { login: nameOf(comment) })
  const remove = !text.trim() && !!comment.owner_reply
  return <div ref={box} className="pt-public-reply" data-link-editor={comment.id}>
    <blockquote className="pt-quote">
      <div><strong><bdi>{nameOf(comment)}</bdi></strong> · {t('Everyone on the link sees this')}<div dir="auto" data-own-side className="pt-quote-text">{comment.body}</div></div>
      <button type="button" className="pt-action" onClick={close} aria-label={t('Cancel')}><Icon name="x" /></button>
    </blockquote>
    <div className="flex items-center gap-1">
      <textarea autoFocus data-link-reply-box readOnly={busy} rows={1} value={text} onChange={e => setText(e.target.value)} dir="auto" maxLength={4000}
        onFocus={() => setPhoneReply?.(box.current)}
        onBlur={() => setPhoneReply?.(current => current === box.current ? null : current)}
        aria-label={label} placeholder={t('Reply')}
        onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() } else if (isSendKey(e)) { e.preventDefault(); if (!busy && (text.trim() || remove)) submit(text) } }}
        className="min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-sm leading-5 outline-none placeholder:text-zinc-400 max-sm:text-base" />
      <button type="button" data-link-reply-send disabled={busy || (!text.trim() && !remove)} onClick={() => submit(text)} aria-label={remove ? t('Remove reply') : label}
        className={TEXT_BTN}>{remove ? t('Remove reply') : <Icon name="send-plane" />}</button>
    </div>
  </div>
}

/** The tray: its header (how many are new, its ⋯), the cards, and Send n once several are picked. */
export function LinksTray({ dock }: { dock?: HTMLDivElement | null }) {
  const agent = useAgentName()
  const { store } = useCtx()
  const tray = useStore(store).links
  const [expanded, setExpanded] = useState(true)
  const [replyTo, setReplyTo] = useState<LinkComment>()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<string[]>([])
  const [showDismissed, setShowDismissed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const replying = tray?.comments.find(c => c.id === replyTo?.id && c.share.id === replyTo?.share.id && !c.withdrawn)
  const comments = (tray?.comments ?? []).filter(c => !c.withdrawn && (showDismissed || !c.dismissed))
  // A pick whose comment was sent or went away is no pick.
  useEffect(() => { setPicked(p => p.filter(id => tray?.comments.some(c => c.id === id && c.status === 'new' && !c.dismissed))) }, [tray])
  useEffect(() => { if (!note) return; const id = window.setTimeout(() => setNote(''), 6000); return () => clearTimeout(id) }, [note])
  if (!tray || (!tray.comments.length && !tray.error)) return null
  const run = async (name: string, body: Record<string, unknown>): Promise<Answer | null> => {
    setBusy(true); setNote('')
    try {
      const r = await call(store, name, body)
      if (name === 'send') {
        const late = (r.results ?? []).filter(x => x.result === 'already_sent').length, bad = (r.results ?? []).filter(x => x.result !== 'sent' && x.result !== 'already_sent')
        if (late) setNote(tn(late, 'Already sent from another session.', '{n} were already sent from another session.'))
        else if (bad.length) setNote(bad[0].error || t('Could not send it: {why}.', { why: bad[0].result }))
        const ids = body.ids as string[]
        setPicked(p => p.filter(id => !ids.includes(id)))
      }
      if (r.pending) setNote(t('The share host is away: it goes as soon as it answers.'))
      return r
    } catch (e) { setNote(e instanceof Error ? e.message : String(e)); return null }
    finally { setBusy(false) }
  }
  const share = (ids: string[]) => { const shares = new Set(tray.comments.filter(c => ids.includes(c.id)).map(c => c.share.id)); return shares.size === 1 ? { share: [...shares][0] } : {} }
  const key = replying ? replying.share.id + '/' + replying.id : ''
  const closeReply = () => {
    setDrafts(current => { const next = { ...current }; delete next[key]; return next })
    setReplyTo(current => current === replyTo ? undefined : current)
  }
  const controls = replying ? <LinkReply key={key} comment={replying} busy={busy} close={closeReply}
    text={drafts[key] ?? replying.owner_reply ?? ''} setText={value => setDrafts(current => ({ ...current, [key]: value }))}
    submit={async text => {
      const result = await run('reply', { id: replying.id, share: replying.share.id, text })
      if (result) closeReply()
    }} /> : picked.length > 0 && <div className="pt-selection flex items-center gap-2 px-2">
    <button type="button" data-link-clear onClick={() => setPicked([])} className={TEXT_BTN}>{t('Cancel')}</button>
    <button type="button" data-link-send-many disabled={busy} onClick={() => void run('send', { ids: picked, ...share(picked) })}
      className="ms-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-proto-primary px-3 text-xs font-semibold text-proto-primary-fg hover:bg-proto-primary-hover disabled:opacity-60">
      <Icon name="send-plane" className="size-3.5" />{tn(picked.length, 'Send {n} to {agent}', 'Send {n} to {agent}', { agent })}
    </button>
  </div>
  return (
    <section data-link-tray aria-label={t('From links')} className="mb-1">
      <FeedHeading links label={t('From links')} tone="text-sky-700 dark:text-sky-400" count={tray.new ? t('{n} new', { n: tray.new }) : null}
        expanded={expanded} toggle={() => setExpanded(!expanded)}>
        <Menu.Root modal={false}>
          <Menu.Trigger data-link-tray-menu aria-label={t('From links options')} className="ms-auto grid size-7 place-items-center rounded-md text-zinc-500 hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"><Icon name="dots" className="size-4" /></Menu.Trigger>
          <Menu.Portal container={uiBox()}>
            <Menu.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8} className="z-[260] outline-none">
              <Menu.Popup data-comment-ui="" className="proto-popover min-w-52 rounded-xl border border-black/10 bg-white p-1 text-[13px] text-zinc-800 shadow-lg outline-none dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100">
                <Menu.CheckboxItem checked={showDismissed} onCheckedChange={v => setShowDismissed(v)} data-link-show-dismissed className="flex h-9 items-center gap-2.5 rounded-lg px-2 outline-none data-[highlighted]:bg-zinc-900/[.05] dark:data-[highlighted]:bg-white/[.07]">
                  <span className="min-w-0 flex-1">{t('Dismissed')}</span><span className="text-xs tabular-nums text-zinc-400">{tray.dismissed}</span>
                  <span className="w-4">{showDismissed && <Icon name="check-simple" className="size-4" />}</span>
                </Menu.CheckboxItem>
                <Menu.Item onClick={() => void run('comments', { refresh: true })} className="flex h-9 items-center gap-2.5 rounded-lg px-2 outline-none data-[highlighted]:bg-zinc-900/[.05] dark:data-[highlighted]:bg-white/[.07]">
                  <span className="min-w-0 flex-1">{t('Check for new comments')}</span><Icon name="refresh" className="size-4 text-zinc-400" />
                </Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </FeedHeading>
      {tray.error && (
        <p className="mb-2 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <Icon name="warning" className="mt-0.5 size-3.5" /><span className="min-w-0 flex-1">{t('Can’t reach the share host. Comments arrive once it answers.')}</span>
          <button type="button" onClick={() => void run('comments', { refresh: true })} className="shrink-0 font-medium underline-offset-2 hover:underline">{t('Check again')}</button>
        </p>
      )}
      <div hidden={!expanded}>
        {comments.map(c => <Card key={`${c.share.id}/${c.id}`} c={c} selecting={!!picked.length} onReply={() => setReplyTo(c)}
          parent={c.re ? comments.find(p => p.id === (c.quote || c.re) && p.share.id === c.share.id) : undefined} busy={busy} run={run} picked={picked.includes(c.id)} onPick={on => setPicked(p => on ? [...p, c.id] : p.filter(x => x !== c.id))} />)}
      </div>
      {note && <p role="status" className="mt-2 px-1 text-xs text-zinc-500">{note}</p>}
      {controls && dock !== null && (dock ? createPortal(controls, dock) : <div className="sticky bottom-0 z-10 bg-white dark:bg-zinc-900">{controls}</div>)}
    </section>
  )
}
