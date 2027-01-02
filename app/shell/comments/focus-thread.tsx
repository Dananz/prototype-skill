import { createContext, useContext, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { flushSync } from 'react-dom'
import { t, tn } from '../i18n'
import { useAgentName, useCtx } from './ctx'
import { useStore, type Said } from './store'
import { editable, noteSays, shotsOf, type Item, type Quote, type State } from './types'
import { aboutOf, AgentMark, AGENT, Body, ChatText, Icon, PictureStrip, plain, PRIMARY, spanOf, ViewChip } from './ui'
import { besideWords, InlineImage } from './inline-image'
import { PLACEHOLDER, useTagField } from './tag-field'
import { isSendKey, sendKeyLabel } from './enter-sends'
import type { Row } from './list'
import { useSwipeReply } from './swipe-reply'
import { HoverActions, useFeedActions } from './feed'
import './focus-thread.css'

export const PhoneReplyBox = createContext<Dispatch<SetStateAction<HTMLDivElement | null>> | null>(null)
export const REPLY_TAG_OWNER = 'reply:'
type Draft = State['replies'][string]
const empty: Draft = { note: { body: [], tags: [] }, busy: false, error: '', quote: undefined }
const clock = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
function Time({ at }: { at?: number | string }) {
  const date = at == null ? null : new Date(at)
  if (!date || !Number.isFinite(date.getTime())) return null
  return <time dateTime={date.toISOString()} title={date.toLocaleString()}>{clock.format(date)}</time>
}

export function ThreadBack() {
  const { store } = useCtx()
  return <button type="button" data-shoot="thread-back" className="flex min-h-8 items-center gap-1 rounded-lg px-1 text-[13px] font-semibold hover:bg-zinc-500/10"
    onClick={() => store.set({ threadId: undefined })}><Icon name="left" />{t('All comments')}</button>
}

export function QuoteBlock({ quote, remove }: { quote: Quote; remove?: () => void }) {
  // Isolate the author so the quoted words determine the side of the whole block.
  return <blockquote className="pt-quote" dir="auto" data-own-side>
    <div><strong><bdi>{quote.author}</bdi></strong><div className="pt-quote-text"><ChatText text={quote.text} /></div></div>
    {remove && <button className="pt-action" aria-label={t('Remove quote')} onMouseDown={e => e.preventDefault()} onClick={remove}><Icon name="x" /></button>}
  </blockquote>
}

function CommentContent({ item }: { item: Item }) {
  const pictures = besideWords(item.body, shotsOf(item))
  return <>
    {item.quote && <QuoteBlock quote={item.quote} />}
    {item.action && <div dir="auto" className="font-semibold">{aboutOf(item)}</div>}
    <Body chat c={item} className="pt-body block whitespace-pre-wrap" />
    {item.time && <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-black/15 px-1.5 py-0.5 text-xs font-medium tabular-nums">
      <Icon name="clock" className="size-3.5" /><bdi dir="ltr">{spanOf(item.time)}</bdi>
    </span>}
    <ViewChip v={item.target?.view} />
    {!!pictures.length && <PictureStrip>{pictures.map((shot, i) => <InlineImage key={i} shot={shot} n={i + 1} />)}</PictureStrip>}
  </>
}

function Message({ item, reply, onQuote, edit, tools, badge, detail }: {
  tools?: ReactNode; badge?: ReactNode; detail?: ReactNode; item: Item; reply?: Said; onQuote?: (quote: Quote) => void; edit?: () => void }) {
  const author = reply ? AGENT[reply.by] : t('You')
  const text = reply ? reply.text : plain(item) || aboutOf(item)
  const quote = onQuote && text && !edit ? () => onQuote({ author, text }) : undefined
  const swipe = useSwipeReply(quote)
  const arrow = quote && <button className="pt-action pt-reply" data-shoot="quote-message" title={t('Quote this message')} aria-label={t('Quote this message')}
    onClick={quote}><Icon name="reply-back" className="size-[18px]" /></button>
  return <div className={reply ? 'pt-message pt-agent' : 'pt-message pt-mine'} data-shoot={reply ? 'comment-reply' : undefined}>
    <div className="pt-bubble" {...swipe}>
      {quote && <span className="pt-swipe-mark" aria-hidden="true"><Icon name="reply-back" className="size-[18px]" /></span>}
      {reply ? <>
        <div className="pt-author" dir="ltr"><AgentMark by={reply.by} />{author}<Time at={reply.at} /></div>
        <div dir="auto" data-own-side><ChatText text={text} /></div>
      </> : <CommentContent item={item} />}
    </div>
    {badge}
    {detail}
    {tools ? <HoverActions beside>{arrow}{tools}</HoverActions> : edit ? <button className="pt-action" data-shoot="edit-sent" aria-label={t('Edit this comment')} onClick={edit}><Icon name="share-pencil" /></button>
      : arrow}
  </div>
}

const replyCount = (r: Row) => r.turns.slice(1).reduce((n, turn) => n + 1 + Number(!!turn.reply), 0)
const replyLabel = (count: number) => tn(count, 'One reply', '{n} replies')

function Progress({ r, unread }: { r: Row; unread?: boolean }) {
  const agent = useAgentName()
  const last = r.turns.at(-1)!
  if (r.stopped) return <span data-shoot="comment-stopped" className="text-amber-700 dark:text-amber-300">{last.reply ? t('Stopped') : t('Not picked up')}</span>
  if (unread && r.state === 'done') return <span className="text-sky-600 dark:text-sky-300" title={t('New reply')}><Icon name="chat-text" className="size-[18px]" /></span>
  if (r.state === 'done') {
    const label = last.reply ? t('Answered') : t('Marked done, no note.')
    return <span title={label} className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><Icon name="picked" className="size-5" /><span className={last.reply ? 'sr-only' : ''}>{label}</span></span>
  }
  return <span className="flex items-center gap-1 text-amber-700 dark:text-amber-300"><Icon name={r.state === 'seen' ? 'spinner' : 'clock'} />
    {r.state === 'seen' ? t('{agent} is on it', { agent }) : t('In queue')}</span>
}

type Open = (id: string, quote?: Quote) => void
export function Conversation({ r, active, open, unread, onShow, onEdit, children }: {
  r: Row; active: boolean; open: Open; unread: boolean; onShow: () => void; onEdit: () => void; children: ReactNode
}) {
  const { store } = useCtx()
  const s = useStore(store)
  const { item, reply } = r
  const count = replyCount(r)
  const tools = useFeedActions()
  const agent = useAgentName()
  const working = r.state === 'seen' && !r.stopped
  const queued = r.state === 'sent' && !r.stopped
  const quote = (q: Quote) => open(item.id, q)
  const draft = s.replies[item.id]
  const hasDraft = draft && noteSays(draft.note)
  const activity = working || queued ? (
    <span className={`pt-float ${working ? 'pt-thinking' : 'pt-queue'}`} dir="ltr" role="status">
      <span className="sr-only">{working ? t('{agent} is on it', { agent }) : t('In queue')}</span>
      {working ? <>
        <AgentMark by={agent === AGENT.claude ? 'claude' : agent === AGENT.codex ? 'codex' : 'agent'} className="size-[18px]" />
        <span aria-hidden="true" className="pt-dots"><i /><i /><i /></span>
      </> : <Icon name="clock" />}
    </span>
  ) : null
  const answer = <button type="button" data-shoot="comment-answer" className="pt-count pt-float pt-answer" dir="ltr"
    aria-expanded={s.threadId === item.id} onClick={() => open(item.id)}>
    {r.state === 'done' && reply ? <Progress r={r} unread={unread} /> : <Icon name="chat-circle" />}
    <bdi>{count ? replyLabel(count) : t('Reply')}</bdi>
    {unread && <span className="size-1.5 rounded-full bg-sky-500" title={t('New reply')}><span className="sr-only">{t('New reply')}</span></span>}
    {hasDraft && <small>{t('Draft')}</small>}
  </button>
  const toolbar = <>
    {!queued && !reply && !count && <button className="pt-action" data-shoot="comment-answer" onClick={() => open(item.id)} aria-label={t('Reply')} title={t('Reply')}><Icon name="reply-back" /></button>}
    {editable(item, r.turns[0].state) && <button className="pt-action" onClick={onEdit} aria-label={t('Edit this comment')} title={t('Edit')}><Icon name="share-pencil" /></button>}
    {(item.target || item.time) && <button className="pt-action" data-shoot="locate-comment" onClick={onShow} title={t('Show on design')} aria-label={t('Show on design')}><Icon name="target" /></button>}
    {children}
  </>
  return <div {...tools} data-comment={item.id} data-shoot="comment-row" className={`pt-conversation pt-local ${active ? 'bg-proto-primary-soft' : ''}`}>
    <div className="pt-pair">
      <Message item={item} onQuote={reply || count ? quote : undefined} tools={toolbar} badge={activity} />
      {reply && <Message item={item} reply={reply} onQuote={quote} detail={answer} />}
    </div>
    <div className="pt-tools" dir="ltr">
      {(!reply && count > 0) && answer}
      {(r.stopped || (!reply && r.state === 'done')) && <Progress r={r} />}
      {working ? <span role="tooltip" className="pt-float pt-timestamp"><Time at={item.at} /></span> : <Time at={item.at} />}
    </div>
  </div>
}

/** Both layouts read and send the same draft, including any quote selected in chat. */
export function useReplyDraft(item: Item, close: () => void, sent: () => void) {
  const { store, act } = useCtx()
  const id = item.id
  const draft = useStore(store).replies[id] ?? empty
  const { note, quote, busy, error } = draft
  const update = (patch: Partial<Draft>) => store.set(s => s.items.some(i => i.id === id)
    ? { replies: { ...s.replies, [id]: { ...(s.replies[id] ?? empty), ...patch } } } : {})
  const cancel = () => {
    if (!busy) update(empty)
    close()
  }
  const send = async () => {
    const n = field.read()
    if (!noteSays(n) || field.adding || store.get().replies[id]?.busy) return
    update({ busy: true, error: '' })
    try {
      await act.followUp(id, n, quote)
      update(empty)
      sent()
    } catch (e) { update({ busy: false, error: e instanceof Error ? e.message : t('Could not send') }) }
  }
  const field = useTagField({
    owner: REPLY_TAG_OWNER + id, initial: note, about: { proto: item.proto, variant: item.variant },
    onChange: n => update({ note: n }),
    onKey: e => {
      if (isSendKey(e)) { e.preventDefault(); void send() }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() }
    },
  })
  // A send may finish while a freshly reopened composer holds its pending text.
  useLayoutEffect(() => { if (note === empty.note) field.clear() }, [note])
  return { field, quote, busy, error, cancel, send, update }
}

/** The composer stays mounted as the root moves between pending and done. Its
 * draft, including a quote or failed send, belongs to the thread, not its row. */
export function FocusThread({ r, onEdit, unread }: { r: Row; onEdit: (id: string) => void; unread: boolean }) {
  const { store, act } = useCtx()
  const { item, turns } = r
  const setPhoneReply = useContext(PhoneReplyBox)
  const box = useRef<HTMLDivElement>(null)
  const stream = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [below, setBelow] = useState(false)
  const [fresh] = useState(unread ? turns.at(-1)?.item.id : null)
  const bottom = () => {
    const el = stream.current
    if (el) el.scrollTop = el.scrollHeight
    pinned.current = true
    setBelow(false)
  }
  useLayoutEffect(() => {
    const el = stream.current!, composer = box.current
    const check = () => {
      pinned.current = el.scrollHeight - el.clientHeight - el.scrollTop < 32
      setBelow(!pinned.current)
    }
    bottom()
    const observer = new ResizeObserver(() => { if (pinned.current) bottom(); else check() })
    observer.observe(el)
    observer.observe(el.firstElementChild!)
    el.addEventListener('scroll', check)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', check)
      setPhoneReply?.(current => current === composer ? null : current)
    }
  }, [setPhoneReply])
  const close = () => store.set({ threadId: undefined })
  const { field, quote, busy, error, cancel, send, update } = useReplyDraft(item, close, bottom)
  const select = (q: Quote) => {
    if (busy) return
    flushSync(() => update({ quote: q }))
    field.focus()
    const el = field.el()
    if (el) getSelection()?.collapse(el, el.childNodes.length)
  }
  const count = replyCount(r)
  return <div className="pt-thread" role="region" aria-label={t('Thread')} data-shoot="focus-thread"
    onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); close() } }}>
    <div className="pt-stream" tabIndex={-1} ref={stream} onClick={e => { if (!(e.target as Element).closest('.pt-bubble, button, .pt-divider') && !getSelection()?.toString()) close() }}>
      <div className="pt-messages">
        {turns.map(({ item: message, reply, state }, i) => <div key={message.id} className={i || fresh === message.id ? 'pt-turn' : 'pt-turn pt-pair'}
          data-shoot={i ? 'comment-turn' : 'thread-root'} data-turn={message.sent ? `${message.sent.batch}/${message.sent.i}` : undefined}>
          {i === 1 && <div className="pt-divider">{replyLabel(count)}</div>}
          <Message item={message} onQuote={select} edit={editable(message, state) ? () => onEdit(message.id) : undefined} />
          {fresh === message.id && reply && <div className="pt-divider pt-new">{t('New reply')}</div>}
          {reply && <Message item={message} reply={reply} onQuote={select} />}
        </div>)}
        {r.state !== 'done' && <div className="pt-tools"><Progress r={r} /></div>}
      </div>
    </div>
    <div ref={box} data-shoot="comment-answer-box" className="pt-composer">
      {below && <button onClick={bottom} className="pt-action pt-latest" title={t('Latest message')} aria-label={t('Latest message')}><Icon name="up" className="size-4 rotate-180" /></button>}
      {quote && <QuoteBlock quote={quote} remove={busy ? undefined : () => { update({ quote: undefined }); field.focus() }} />}
      {error && <span role="alert" className="block px-2 py-1 text-xs text-rose-600 dark:text-rose-400">{error}</span>}
      {field.pictures}{field.menu}
      <span className="flex items-end gap-1" onMouseDown={e => { if ((e.target as Element).closest('button')) e.preventDefault() }}>
        {field.tagElement && <button type="button" data-shoot="comment-answer-tag" aria-pressed={field.picking} disabled={busy} aria-label={t('Tag an element')} title={t('Tag an element')}
          onClick={field.picking ? () => act.wholeTagDone(null) : field.tagElement} className="pt-action"><Icon name="target" /></button>}
        <span {...field.props} contentEditable={!busy} aria-label={t('Reply in thread…')} data-placeholder={t('Reply in thread…')}
          onFocus={() => setPhoneReply?.(box.current)}
          onBlur={() => { field.props.onBlur(); setPhoneReply?.(current => current === box.current ? null : current) }}
          className={`pt-input empty:[direction:inherit] ${PLACEHOLDER}`} />
        {!quote && (error || !field.empty) && <button className="pt-action" disabled={busy} onClick={cancel} aria-label={t('Cancel')} title={t('Cancel')}><Icon name="x" /></button>}
        <button data-shoot="comment-answer-send" onClick={() => void send()} disabled={field.empty || busy} title={sendKeyLabel()} className={`grid size-9 shrink-0 place-items-center rounded-full disabled:opacity-40 ${PRIMARY}`}>
          <Icon name={busy ? 'spinner' : 'up'} className="size-5" /><span className="sr-only">{busy ? t('Sending…') : t('Send')}</span>
        </button>
      </span>
    </div>
  </div>
}
