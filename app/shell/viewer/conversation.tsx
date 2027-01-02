import { useState } from 'react'
import { flushSync } from 'react-dom'
import { useSwipeReply } from '../comments/swipe-reply'
import { t, tn } from '../i18n'
import { authorName, Face, PinNumber, StatusChip, useTalk, type Note } from './comments'
import { Icon } from './ui'
import { Picture } from './attachment'

type Props = { note: Note; error: (s: string) => void }

export function Quote({ note, remove }: { note: Note; remove?: () => void }) {
  return <div className="discussion-quote">
    <span className="min-w-0 flex-1 truncate"><bdi>{authorName(note.author)}</bdi> · <bdi>{note.body || t('Attached image')}</bdi></span>
    {remove && <button aria-label={t('Remove quote')} onClick={remove}><Icon name="x" /></button>}
  </div>
}

export function Message({ note: n, error, num, count }: Props & { num?: number; count?: number }) {
  const talk = useTalk()
  const write = talk.can === 'write' && !n.failed && !n.pending
  const [editing, edit] = useState<string>()
  const root = n.re || n.id
  const reply = (quote?: string) => {
    flushSync(() => talk.reply(root, quote))
    document.querySelector<HTMLTextAreaElement>('[data-reply-box]')?.focus({ preventScroll: true })
  }
  const swipe = useSwipeReply(write ? () => reply(n.id) : undefined)
  const quote = n.quote && talk.notes.find(a => a.id === n.quote)
  const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  const save = async () => {
    if (!editing?.trim()) return
    if (await talk.edit(n.id, editing.trim())) edit(undefined)
    else error(t('Could not save changes'))
  }
  return <div data-thread-reply={n.re || undefined} className="discussion-message" data-mine={n.mine || undefined}>
    <div {...swipe} className="discussion-bubble">
      {!n.mine && <div className="mb-1 flex items-center gap-1 text-xs font-semibold"><Face who={n.author} />{authorName(n.author)}</div>}
      {quote && <Quote note={quote} />}
      {editing !== undefined ? <div>
        <textarea autoFocus dir="auto" className="w-full resize-none rounded-lg bg-black/15 p-2" value={editing} onChange={e => edit(e.target.value)} />
        <button onClick={() => edit(undefined)}>{t('Cancel')}</button>
        <button className="ms-3" onClick={save}>{t('Save')}</button>
      </div> : <div data-comment-body dir="auto">{n.body}</div>}
      <div className="flex flex-wrap gap-1">
        {n.tags?.map((target, i) => <button className="discussion-ref" key={i} disabled={!talk.design.current} onClick={() => { talk.setOpen(false); talk.reveal(target) }}><Icon name="tag" />{target.label || target.component || t('Element')}</button>)}
        {Array.from({ length: n.photos || 0 }, (_, i) => <Picture key={i} id={n.id} position={i} />)}
      </div>
      <time dir="ltr">{time(n.created_at)}</time>
    </div>
    <div className="discussion-actions">
      {num && <button onClick={() => { talk.setActive(root); talk.seekTo(root) }}><PinNumber n={num} active={talk.active === root} /><bdi className="truncate">{n.target?.label}</bdi></button>}
      {talk.lost.has(root) && <span data-lost>{t('The spot changed')}</span>}
      <StatusChip n={n} />
      {n.failed && <button data-retry onClick={() => void talk.retry(n.id).then(e => error(e || ''))}>{t('Retry')}</button>}
      {n.mine && n.status === 'new' && !n.pending && <>
        {write && <button data-edit aria-label={t('Edit comment')} onClick={() => edit(n.body)}><Icon name="pencil" /></button>}
        <button data-delete aria-label={t('Delete comment')} onClick={() => void talk.remove(n.id).then(e => error(e || ''))}><Icon name="trash" /></button>
      </>}
      {write && <button data-quote aria-label={t('Quote')} onClick={() => reply(n.id)}><Icon name="quote" /></button>}
      {count !== undefined && (write || count > 0) && <button data-reply onClick={() => reply()}><Icon name="reply" />{count ? tn(count, '{n} reply', '{n} replies') : t('Reply')}</button>}
    </div>
    {n.owner_reply && <div data-owner-reply className="discussion-bubble">
      <div className="mb-1 flex items-center gap-1 text-xs font-semibold"><Face who={{ name: talk.owner, login: talk.owner, avatar: talk.ownerAvatar }} />{talk.owner}</div>
      <div dir="auto">{n.owner_reply}</div>
      {n.owner_reply_at && <time dir="ltr">{time(n.owner_reply_at)}</time>}
    </div>}
  </div>
}

export function Conversation({ note, num, replies, error }: Props & { num?: number; replies: Note[] }) {
  const talk = useTalk()
  return <div data-comment-card={note.id} data-active={talk.active === note.id || undefined}
    onClick={e => { if (!(e.target as Element).closest('button,textarea') && !getSelection()?.toString()) { talk.setActive(note.id); if (note.target) talk.seekTo(note.id) } }}>
    <Message note={note} num={num} count={talk.thread ? undefined : replies.length} error={error} />
    {talk.thread && replies.map(reply => <Message key={reply.id} note={reply} error={error} />)}
  </div>
}
