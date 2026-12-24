// The Share link sheet (spec: Owner: the Share sheet). Two views: New link (what to share, where the
// link opens, a preview, then the link with Copy, Open and its QR code) and Your links (each link of
// this session: changed since shared, Update link, Remove). A dialog on a wide screen, Base UI's
// Drawer on a phone, like the shell's other sheets.
//
// Phase 1 has one open link per share, and commenting needs a GitHub sign-in on the link; passwords,
// people and expiry come in a later phase, as rows under "Who can open it".
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Drawer } from '@base-ui/react/drawer'
import { uiBox } from './portals'
import { rtl, t, tn } from './i18n'
import { ago } from './ui'
import { variantLabel } from './variants'
import { captureRoute } from './share-capture'
import { drawQr } from './share-link-qr'
import { VIRTUAL_THRESHOLD } from './virtual'
import { Icon } from './comments/ui'
import { loadOwner, mustSignIn, mustWait, notLetIn, putListed, route, shareAsk, shareState, signedOut, type Listed, type Owner, type ShareRow } from './share-state'
import { isSendKey } from './comments/enter-sends'

export type P = { id: string; title: string; archived: boolean; screen?: [number, number]; variants: { id: string; name: string }[] }
export type LinkProps = {
  protos: P[]
  /** The prototype and variant the sheet was opened on. */
  proto: string
  variant: string
  /** What is picked to start with: the variant (from its own menu), its prototype, or everything (the popover's Choose…). */
  what: 'variant' | 'proto' | 'all'
  /** The popover's message for viewers, carried into the sheet by its Choose…. */
  message?: string
  dark: boolean
  pathOf: (proto: string, variant: string) => string
  onClose: () => void
  returnFocus: () => HTMLElement | null
}
export type What = 'variant' | 'proto' | 'all' | 'custom'
export type Found = { code?: string; message: string; where?: string }
/** found: the notes with their codes; a session server from before them sends only notes. */
export type Review = { sizeMiB: number; block: Found[]; notes: string[]; found?: Found[] }
export type Step = { phase: 'busy' | 'blocked' | 'down' | 'error'; review?: Review; error?: string }
/** The most a message for viewers can be (the host keeps 280). */
export const MESSAGE_MAX = 280

function copyText(text: string) {
  try { void navigator.clipboard.writeText(text); return } catch { /* not a secure page: the old way */ }
  const el = document.createElement('textarea')
  el.value = text; el.style.position = 'fixed'; el.style.opacity = '0'
  document.body.appendChild(el); el.select()
  try { document.execCommand('copy') } finally { el.remove() }
}
export const keyOf = (proto: string, variant: string) => `${proto}/${variant}`

export const SMALL = 'text-xs text-zinc-500 dark:text-zinc-400'
export const TEXT_BTN = 'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-900/5 disabled:opacity-40 dark:text-zinc-200 dark:hover:bg-white/10'
export const ICON_BTN = 'grid size-9 shrink-0 place-items-center rounded-lg text-zinc-600 hover:bg-zinc-900/5 hover:text-zinc-900 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white'
export const PRIMARY_BTN = 'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-proto-primary px-3.5 text-[13px] font-medium text-proto-primary-fg hover:bg-proto-primary-hover disabled:opacity-40'
export const SECTION = 'px-1 pb-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400'

/** A button that says Copied for a moment after it copies. */
export function CopyButton({ text, label, icon = true, ...rest }: { text: string; label?: string; icon?: boolean } & Record<string, unknown>) {
  const [done, setDone] = useState(false)
  useEffect(() => { if (!done) return; const id = window.setTimeout(() => setDone(false), 1800); return () => clearTimeout(id) }, [done])
  return (
    <button type="button" {...rest} onClick={() => { copyText(text); setDone(true) }} aria-label={label ? undefined : done ? t('Copied') : t('Copy link')} title={label ? undefined : t('Copy link')}
      className={label ? TEXT_BTN : ICON_BTN}>
      {icon && <Icon name={done ? 'check-simple' : 'copy-simple'} className="size-4" />}{label && (done ? t('Copied') : label)}
    </button>
  )
}

export function Spinner() { return <span className="inline-flex animate-spin motion-reduce:animate-none"><Icon name="spinner" className="size-4" /></span> }

// Previews already drawn, by route, theme and size, so a variant taken out and put back (or shown
// again after a tab switch) is drawn at once. Each capture loads the design in a frame, so they run
// one at a time: a strip of twenty never loads twenty frames together.
const shots = new Map<string, HTMLCanvasElement>()
let line: Promise<unknown> = Promise.resolve()
function shotOf(path: string, w: number, h: number, dark: boolean, signal: AbortSignal, keep: boolean): Promise<HTMLCanvasElement> {
  const id = `${path}|${dark ? 'd' : 'l'}|${w}x${h}`
  const had = keep && shots.get(id)
  if (had) return Promise.resolve(had)
  const run = line.then(async () => {
    signal.throwIfAborted()
    const now = keep && shots.get(id)
    if (now) return now
    const raw = await captureRoute(path, { id: 'stage', label: '', w, h }, dark, signal)
    // The top of it, as wide as a Preview needs on a sharp screen: by its height, a phone's came out a blur.
    const scale = Math.min(1, 480 / raw.width)
    const out = document.createElement('canvas')
    out.width = Math.round(raw.width * scale); out.height = Math.round(Math.min(raw.height * scale, out.width * 10 / 16))
    const g = out.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    g.drawImage(raw, 0, 0, out.width, raw.height * scale)
    if (keep) shots.set(id, out)
    return out
  })
  line = run.catch(() => {})
  return run
}

/**
 * A variant as it looks, from the same capture the screenshots use. Captured once it scrolls into
 * view. When it can't be had: nothing, or with `keep` the empty frame (a strip keeps its place).
 * With `cache`, a capture is kept for the next Preview of the same route (the sheet clears it on close).
 */
export function Preview({ path, screen, dark, className = 'w-28', keep = false, cache = false }: { path: string; screen?: [number, number]; dark: boolean; className?: string; keep?: boolean; cache?: boolean }) {
  const box = useRef<HTMLSpanElement>(null)
  const ref = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'wait' | 'ok' | 'none'>('wait')
  const [seen, setSeen] = useState(false)
  const [w, hgt] = screen && screen[0] > 0 && screen[1] > 0 ? screen : [1280, 800]
  useEffect(() => {
    const el = box.current
    if (!el || seen) return
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setSeen(true); io.disconnect() } }, { rootMargin: '0px 200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  useEffect(() => {
    if (!seen) return
    const controller = new AbortController()
    setState('wait')
    const id = window.setTimeout(() => {
      shotOf(path, w, hgt, dark, controller.signal, cache).then(shot => {
        const out = ref.current
        if (controller.signal.aborted || !out) return
        out.width = shot.width; out.height = shot.height
        out.getContext('2d')!.drawImage(shot, 0, 0)
        setState('ok')
      }).catch(() => { if (!controller.signal.aborted) setState('none') })
    }, 250)
    return () => { clearTimeout(id); controller.abort() }
  }, [seen, path, dark, w, hgt, cache])
  if (state === 'none' && !keep) return null
  return (
    <span ref={box} data-link-preview className={`relative block aspect-[16/10] ${className} shrink-0 overflow-hidden rounded-lg ${state === 'wait' ? 'animate-pulse motion-reduce:animate-none' : ''} bg-zinc-100 ring-1 ring-black/[.08] dark:bg-zinc-800 dark:ring-white/10`}>
      <canvas ref={ref} aria-hidden className={`absolute inset-0 size-full object-cover object-top transition-opacity motion-reduce:transition-none ${state === 'ok' ? 'opacity-100' : 'opacity-0'}`} />
    </span>
  )
}

/** The three quick choices: a radio group of segments, with arrow keys that follow the line. */
export function Quick({ value, onChange, options }: { value: What; onChange: (w: What) => void; options: { id: What; label: string }[] }) {
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 1 : e.key === 'ArrowUp' || e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? -1 : 0
    if (!step) return
    e.preventDefault()
    const i = Math.max(0, options.findIndex(o => o.id === value))
    const next = options[(i + step + options.length) % options.length]
    onChange(next.id)
    e.currentTarget.querySelector<HTMLElement>(`[data-link-what="${next.id}"]`)?.focus()
  }
  return (
    <div role="radiogroup" aria-label={t('What to share')} onKeyDown={keys} className="flex gap-0.5 rounded-xl bg-zinc-900/[.05] p-0.5 dark:bg-white/[.07]">
      {options.map(o => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} tabIndex={value === o.id || (value === 'custom' && o.id === 'proto') ? 0 : -1} data-link-what={o.id} onClick={() => onChange(o.id)}
          className={`h-8 min-w-0 flex-1 truncate rounded-[10px] px-2 text-xs font-medium ${value === o.id ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-white' : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'}`}>{o.label}</button>
      ))}
    </div>
  )
}

/** What a review found, as the agent reads it under the owner's words. */
export const findingsOf = (found: Found[]) => found.map(f => `- ${f.message}${f.where ? ` (${f.where})` : ''}`).join('\n')

/**
 * Fix before sharing: the owner tells the agent what to change about what the review found (use a
 * hosted font, drop a file), sent as a request of its own with the findings quoted. It waits with
 * the agent like a comment; the owner makes the link again, or updates the one made, once it is done.
 */
function AskFix({ found, made = false, on, open, setOpen }: { found: Found[]; made?: boolean; on?: { proto: string; variant: string }; open: boolean; setOpen: (on: boolean) => void }) {
  const ask = shareAsk()
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [err, setErr] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (open) box.current?.focus() }, [open])
  if (!ask) return null
  if (state === 'sent') return <p data-link-asked className="flex items-start gap-2 font-medium"><Icon name="check" className="mt-px size-4" /><span>{made ? t('Sent to {agent}. Update the link once it is done.', { agent: ask.agent }) : t('Sent to {agent}. Make the link again once it is done.', { agent: ask.agent })}</span></p>
  if (!open) return <button type="button" data-link-ask onClick={() => setOpen(true)} className={`${TEXT_BTN} -ms-2 !text-current`}><Icon name="comment" className="size-4" />{t('Ask {agent} to fix this', { agent: ask.agent })}</button>
  const send = async () => {
    setState('sending'); setErr('')
    const words = note.trim()
    try {
      await ask.send(on ?? null, `${words || 'Fix what the review found'}\n\nThe share review found:\n${findingsOf(found)}`)
      setState('sent'); setOpen(false)
    } catch (e) { setState('idle'); setErr(e instanceof Error ? e.message : t('Could not send')) }
  }
  return (
    <div data-link-ask-box className="space-y-2">
      <textarea ref={box} dir="auto" rows={2} value={note} onChange={e => setNote(e.target.value)} disabled={state === 'sending'}
        onKeyDown={e => { if (isSendKey(e)) { e.preventDefault(); void send() } }}
        placeholder={t('What should {agent} change? For example: use a hosted font instead of uploading these files', { agent: ask.agent })}
        aria-label={t('Ask {agent} to fix this', { agent: ask.agent })}
        className="block w-full resize-none rounded-lg bg-white/70 px-2.5 py-2 text-[13px] text-zinc-900 outline-none placeholder:text-zinc-500 focus:ring-2 focus:ring-proto-primary-ring dark:bg-black/25 dark:text-zinc-100 dark:placeholder:text-zinc-400" />
      {err && <p role="alert" className="text-rose-700 dark:text-rose-300">{err}</p>}
      <div className="flex justify-end gap-1">
        <button type="button" onClick={() => { setOpen(false); setErr('') }} className={`${TEXT_BTN} !text-current`}>{t('Cancel')}</button>
        <button type="button" data-link-ask-send disabled={state === 'sending'} onClick={() => void send()} className={PRIMARY_BTN}>{state === 'sending' ? <Spinner /> : <Icon name="send" className="size-4" />}{t('Send to {agent}', { agent: ask.agent })}</button>
      </div>
    </div>
  )
}

/** What stops a share. capped: a long list scrolls in itself, so the buttons under it stay in sight. */
export function ReviewBox({ review, on, capped = false, children }: { review: Review; on?: { proto: string; variant: string }; capped?: boolean; children?: ReactNode }) {
  // While the owner writes to the agent, its Send is the one action: Back waits.
  const [asking, setAsking] = useState(false)
  return (
    <div data-link-review className="space-y-2 rounded-xl bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200">
      <p className="flex items-center gap-2 font-medium"><Icon name="warning" className="size-4" />{t('This can’t be shared yet')}<span className="ms-auto font-normal tabular-nums opacity-70">{t('{size} MiB', { size: review.sizeMiB })}</span></p>
      <ul className={`list-disc space-y-1 ps-5 ${capped ? 'max-h-[30dvh] overflow-y-auto overscroll-contain' : ''}`}>
        {review.block.map((b, i) => <li key={i} dir="auto">{b.message}{b.where && <code dir="ltr" className="ms-1 break-all rounded bg-black/5 px-1 font-mono text-[11px] dark:bg-white/10">{b.where}</code>}</li>)}
      </ul>
      <AskFix found={review.block} on={on} open={asking} setOpen={setAsking} />
      {!asking && children}
    </div>
  )
}

// Notes about who sees what rather than about something wrong: the page shows the variants in the
// link as pictures, so real screens go unsaid, and the code is one line where the link is made.
const ABOUT_CODE = ['project-code', 'forkable']
const notesOf = (review: Review): Found[] => review.found ?? review.notes.map(message => ({ message }))
/** Whether a link's code is the owner's own, which its viewers can read too. */
const showsCode = (review?: Review) => !!review?.found?.some(f => ABOUT_CODE.includes(f.code ?? ''))
/** What may go wrong for viewers of a link: what a finished publish has left to say. */
export const troubleOf = (review?: Review) => review ? notesOf(review).filter(f => f.code !== 'real-screens' && !ABOUT_CODE.includes(f.code ?? '')) : []

/** What may go wrong for viewers, said once the link is made or updated: nothing waits for it. */
export function Trouble({ review, on }: { review?: Review; on?: { proto: string; variant: string } }) {
  const [asking, setAsking] = useState(false)
  const found = troubleOf(review)
  if (!review || !found.length) return null
  const unloaded = found.filter(f => f.where && (f.code === 'outside-url' || f.code === 'private-url'))
  const rest = found.filter(f => !unloaded.includes(f))
  return (
    <div data-link-trouble className="space-y-2 rounded-xl bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-100">
      <ul className="max-h-[30dvh] space-y-1.5 overflow-y-auto overscroll-contain">
        {unloaded.length > 0 && <li>{t('This won’t load for viewers:')}{unloaded.map(f => <code key={f.where} dir="ltr" className="ms-1 break-all rounded bg-black/5 px-1 font-mono text-[11px] dark:bg-white/10">{f.where}</code>)}</li>}
        {rest.map((f, i) => <li key={i} dir="auto">{f.code === 'heavy' ? t('At {size} MiB, it may open slowly on a phone.', { size: review.sizeMiB }) : f.message}</li>)}
      </ul>
      <AskFix found={found} made on={on} open={asking} setOpen={setAsking} />
    </div>
  )
}

export function Again({ onRetry, busy }: { onRetry: () => void; busy: boolean }) {
  return <button type="button" data-link-retry disabled={busy} onClick={onRetry} className={TEXT_BTN}>{busy ? <Spinner /> : <Icon name="refresh" className="size-4" />}{t('Check again')}</button>
}

/**
 * No host on this Mac (or no token for it): what a link needs, in two lines, and the command (the
 * server's: --local for the host on this Mac, else the online setup).
 */
export function NoHost({ onRetry, busy, cmd }: { onRetry: () => void; busy: boolean; cmd: string }) {
  return (
    <div data-link-nohost className="space-y-3 px-1 py-2">
      <p className="text-[13px] font-medium">{t('No share host on this Mac yet')}</p>
      <p className={SMALL}>{t('A link is served by a share host. Ask Claude to set one up, or run this in a terminal:')}</p>
      <div className="flex items-center gap-1 rounded-xl bg-zinc-900/[.05] py-1 pe-1 ps-3 dark:bg-white/[.07]">
        <Icon name="terminal" className="size-4 text-zinc-400" />
        <code dir="ltr" className="min-w-0 flex-1 truncate font-mono text-xs">{cmd}</code>
        <CopyButton text={cmd} label={t('Copy')} icon={false} />
      </div>
      <Again busy={busy} onRetry={onRetry} />
    </div>
  )
}

/** The link once made: read-only with Copy, Open, and its QR code. */
export function Made({ link, title, message, review, on }: { link: string; title: string; message?: string; review?: Review; on?: { proto: string; variant: string } }) {
  const qr = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => { if (qr.current) drawQr(qr.current, link) }, [link])
  return (
    <div data-link-made className="space-y-3">
      <p className="flex items-center gap-2 text-[13px] font-medium"><span className="grid size-5 place-items-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"><Icon name="check-simple" className="size-3.5" /></span>{t('The link is ready')}</p>
      <div className="flex items-center gap-1 rounded-xl bg-zinc-900/[.05] py-0.5 pe-0.5 ps-1 dark:bg-white/[.07]">
        <input data-link-url readOnly value={link} dir="ltr" aria-label={t('Link to {title}', { title })} onFocus={e => e.currentTarget.select()}
          className="h-9 min-w-0 flex-1 bg-transparent px-2 font-mono text-xs outline-none focus:ring-2 focus:ring-proto-primary-ring rounded-lg" />
        <CopyButton text={link} data-link-copy="" />
        <a data-link-open href={link} target="_blank" rel="noopener noreferrer" aria-label={t('Open the link')} title={t('Open the link')} className={ICON_BTN}><Icon name="open-out" className="size-4" /></a>
      </div>
      <div className="flex items-center gap-4">
        <span className="rounded-xl bg-white p-1.5 ring-1 ring-black/[.08] dark:ring-white/10"><canvas ref={qr} data-link-qr aria-label={t('QR code of the link')} role="img" className="block" /></span>
        <p className={`${SMALL} max-w-64`}>
          {message && <span data-link-made-message className="mb-1 block">{t('Viewers see your message first:')} <q dir="auto" className="text-zinc-800 dark:text-zinc-200">{message}</q></span>}
          {t('Anyone with the link can view it. To comment, they sign in with GitHub; their comments come back to this page.')}
          {showsCode(review) && <span data-link-made-code className="mt-1 block">{t('They can also read its code.')}</span>}
        </p>
      </div>
      <Trouble review={review} on={on} />
    </div>
  )
}

/** Three ways to start a message for viewers, in the owner's words once picked. */
const STARTERS = () => [t('Which one would you pick?'), t('Is anything confusing?'), t('Does the copy read well?')]

/** The message viewers see first: optional, at most 280 characters, with three starters. */
export function MessageField({ value, onChange, rows = 2 }: { value: string; onChange: (v: string) => void; rows?: number }) {
  const id = useId()
  return (
    <div className="space-y-2">
      <textarea id={id} data-link-message value={value} rows={rows} dir="auto" maxLength={MESSAGE_MAX} onChange={e => onChange(e.target.value.slice(0, MESSAGE_MAX))}
        aria-label={t('Message for viewers')} placeholder={t('What should they look at? Viewers see this first.')}
        className="block w-full resize-none rounded-xl bg-zinc-900/[.05] px-3 py-2.5 text-[13px] leading-5 outline-none placeholder:text-zinc-400 focus:ring-2 focus:ring-proto-primary-ring dark:bg-white/[.07] dark:placeholder:text-zinc-500" />
      <div className="flex flex-wrap items-center gap-1.5">
        {STARTERS().map(s => (
          <button key={s} type="button" data-link-starter onClick={() => onChange(s)}
            className="h-7 rounded-full bg-zinc-900/[.05] px-2.5 text-[11px] text-zinc-600 hover:bg-zinc-900/10 hover:text-zinc-900 dark:bg-white/[.06] dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white">{s}</button>
        ))}
        {value && <span className="ms-auto text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">{value.length}/{MESSAGE_MAX}</span>}
      </div>
    </div>
  )
}

/**
 * Sign in with GitHub for this share host: the sign-in page opens in a new tab (opened in the press
 * itself, so no popup blocker stops it, then sent on once the server answers), and the owner is
 * asked again every two seconds, for five minutes, until GitHub has answered. With no token yet the
 * session server waits on the host itself and stores the token; the owner then reads signed in.
 */
export function useSignIn() {
  const [phase, setPhase] = useState<'idle' | 'wait' | 'error'>('idle')
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')
  // The code the host's confirm page shows: the person approves only when the two match.
  const [words, setWords] = useState('')
  const timer = useRef(0)
  useEffect(() => () => clearInterval(timer.current), [])
  const go = async () => {
    let tab: Window | null = null
    try { tab = window.open('', '_blank') } catch { /* blocked: the link below opens it */ }
    setPhase('wait'); setError(''); setUrl(''); setWords('')
    const r = await route('signin')
    if (r.status !== 200 || typeof r.body.url !== 'string') {
      tab?.close()
      setPhase('error')
      setError(r.body.code === 'signin_off' ? t('This share host can’t run GitHub sign-in yet. Ask Claude to set it up.') : r.body.error || t('The session server answered {status}.', { status: r.status }))
      return
    }
    setUrl(r.body.url)
    if (typeof r.body.words === 'string') setWords(r.body.words)
    if (tab) { try { tab.opener = null } catch { /* another origin already */ } tab.location.href = r.body.url }
    const end = Date.now() + 5 * 60e3
    clearInterval(timer.current)
    timer.current = window.setInterval(() => {
      if (Date.now() > end) { clearInterval(timer.current); setPhase('idle'); return }
      void loadOwner(true).then(o => { if (o?.signedIn) { clearInterval(timer.current); setPhase('idle') } })
    }, 2000)
  }
  const cancel = () => { clearInterval(timer.current); setPhase('idle') }
  return { phase, error, url, words, go, cancel }
}

/**
 * Signed in, but the maintainer hasn't let this GitHub account in yet (or banned it): who, why the
 * New link view waits, and Check again (the owner asked of the host now).
 */
function Waiting({ owner }: { owner: Owner }) {
  const [busy, setBusy] = useState(false)
  const pending = owner.status === 'pending'
  const again = () => { setBusy(true); void loadOwner(true).finally(() => setBusy(false)) }
  return (
    <div data-link-pending={pending ? '' : undefined} data-link-banned={pending ? undefined : ''} className="space-y-4 px-1 py-1">
      <span className="grid size-10 place-items-center rounded-xl bg-zinc-900/[.05] dark:bg-white/[.07]"><Icon name="github-fill" className="size-[22px]" /></span>
      <div>
        <p className="text-[15px] font-semibold">{pending ? t('Waiting for approval') : t('Sharing is off for this account')}</p>
        <p role="status" className={`mt-1 leading-5 ${SMALL}`}>{pending ? t('Thanks, @{login}. Sharing opens once the maintainer approves you.', { login: owner.login ?? '' }) : t('This GitHub account can’t share on this host.')}</p>
      </div>
      {pending && <Again busy={busy} onRetry={again} />}
    </div>
  )
}

/** Signed out of the share host: why a link needs GitHub, and the way to sign in (or, signed in, why it waits). */
export function Gate({ signin = true, owner }: { signin?: boolean; owner?: Owner }) {
  const s = useSignIn()
  const waiting = s.phase === 'wait'
  if (owner && mustWait(owner)) return <Waiting owner={owner} />
  return (
    <div data-link-gate className="space-y-4 px-1 py-1">
      <span className="grid size-10 place-items-center rounded-xl bg-zinc-900/[.05] dark:bg-white/[.07]"><Icon name="github-fill" className="size-[22px]" /></span>
      <div>
        <p className="text-[15px] font-semibold">{t('Sign in to share')}</p>
        <p className={`mt-1 leading-5 ${SMALL}`}>{t('Links go out under your GitHub name, so viewers know who sent them, and only you can update or remove them.')}</p>
      </div>
      {signin ? (
        <>
          <button type="button" data-link-signin disabled={waiting} onClick={() => void s.go()}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 text-[13px] font-semibold text-white hover:bg-zinc-700 disabled:opacity-70 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200">
            {waiting ? <Spinner /> : <Icon name="github-fill" className="size-[18px]" />}{waiting ? t('Waiting for GitHub…') : t('Sign in with GitHub')}
          </button>
          {waiting && s.words && (
            <div data-link-signin-words className="rounded-xl bg-zinc-900/[.04] px-3 py-2.5 dark:bg-white/[.06]">
              <p className={`leading-5 ${SMALL}`}>{t('Approve on the sign-in page only if it shows this code:')}</p>
              <p dir="ltr" className="mt-1 font-mono text-[17px] font-semibold tracking-[.12em]">{s.words}</p>
            </div>
          )}
          {waiting && s.url && (
            <p className={`flex items-center gap-2 ${SMALL}`}>
              <a data-link-signin-url href={s.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white">{t('Open the sign-in page again')}</a>
              <button type="button" onClick={s.cancel} className="ms-auto hover:text-zinc-900 dark:hover:text-white">{t('Cancel')}</button>
            </p>
          )}
          {s.phase === 'error' && <p role="alert" data-link-error className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">{s.error}</p>}
          <p className="text-[11px] text-zinc-400 dark:text-zinc-500">{t('Your public GitHub name and picture only. No access to your repositories.')}</p>
        </>
      ) : <p role="status" className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">{t('This share host can’t run GitHub sign-in yet. Ask Claude to set it up.')}</p>}
    </div>
  )
}

/** The owner on the share host, asked once as the view opens; undefined while unknown (then nothing is gated). */
export function useOwner() {
  const [s, setS] = useState(shareState.get)
  useEffect(() => { const off = shareState.subscribe(() => setS(shareState.get())); void loadOwner(); return off }, [])
  return s.owner
}

// A send outlives a closed popover or a changed sheet tab. Keep its progress by link/version so
// reopening cannot lose an in-flight request and send it again. The note also survives a retry.
type RepairSend = { phase: 'sending' | 'sent' | 'error'; note: string; error?: string }
const repairSends = new Map<string, RepairSend>()
const repairSubs = new Set<() => void>()
const subscribeRepairs = (f: () => void) => { repairSubs.add(f); return () => { repairSubs.delete(f) } }
const putRepair = (key: string, state?: RepairSend) => {
  if (state) repairSends.set(key, state)
  else repairSends.delete(key)
  repairSubs.forEach(f => f())
}

/**
 * A link's repair request, Disable or Enable and two-press Remove. onChanged
 * runs before busy ends, so the buttons don't flicker back to what they said. Keeps its own error.
 */
export function useLinkActions(s: ShareRow, onChanged: () => void | Promise<void>, hold: (on: boolean) => void = () => {}) {
  const key = `${s.host}:${s.id}:${s.version}`
  const sent = useSyncExternalStore(subscribeRepairs, () => repairSends.get(key))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ask, setAsk] = useState(false)
  const [repair, setRepair] = useState<'closed' | 'open'>('closed')
  const [note, setNote] = useState(() => sent?.note ?? '')
  const pending = useRef(false)
  useEffect(() => { if (!ask) return; const id = window.setTimeout(() => setAsk(false), 4000); return () => clearTimeout(id) }, [ask])
  const run = async (name: string, body: Record<string, unknown>) => {
    if (pending.current || repairSends.get(key)?.phase === 'sending') return
    pending.current = true
    setBusy(true); setError(''); hold(true)
    try {
      const r = await route(name, { id: s.id, ...(s.elsewhere ? { elsewhere: true } : {}), ...body })
      if (r.status === 200) await onChanged()
      else setError(r.status === 503 ? t('Can’t reach the share host. Ask Claude to share again (it starts the host), then retry.') : r.body.error || t('The session server answered {status}.', { status: r.status }))
    } finally { hold(false); setBusy(false); pending.current = false }
  }
  const sendRepair = async () => {
    const agent = shareAsk()
    if (pending.current || repairSends.get(key)?.phase === 'sending' || (repair !== 'open' && sent?.phase !== 'error') || !agent || s.elsewhere || !s.link || s.live === false) return
    pending.current = true
    setBusy(true); setError(''); hold(true)
    putRepair(key, { phase: 'sending', note })
    const [proto, variant] = s.scope.start.split('/')
    try {
      await agent.send({ proto, variant }, [
        note.trim() || 'Investigate this broken shared prototype and identify what needs fixing.',
        `Published link: ${s.link}\nShare ID: ${s.id}\nPublished version: ${s.version}\nOpens on: ${s.scope.start}`,
        'Inspect the published link and its local source. Check loading, navigation between screens, assets and layout. Fix the cause, verify the affected flow, then update this same link with proto share update. Keep its scope, comments and enabled/disabled state. If you cannot reproduce a problem, report what you checked instead of making speculative changes.',
      ].join('\n\n'), 'share-repair')
      putRepair(key, { phase: 'sent', note: '' }); setNote('')
    } catch (e) { putRepair(key, { phase: 'error', note, error: e instanceof Error ? e.message : t('Could not send') }) }
    finally { hold(false); setBusy(false); pending.current = false }
  }
  return {
    busy: busy || sent?.phase === 'sending', error: sent?.error || error, ask,
    repair: sent?.phase === 'sent' ? 'sent' as const : sent ? 'open' as const : repair, note, setNote, sendRepair,
    openRepair: () => { if (repairSends.get(key)?.phase !== 'sending') { if (sent?.phase === 'sent') setNote(''); putRepair(key); setRepair('open'); setAsk(false); setError('') } },
    cancelRepair: () => { if (!pending.current && sent?.phase !== 'sending') { putRepair(key); setRepair('closed'); setError('') } },
    toggle: () => run('disable', { disabled: !s.disabled }),
    remove: () => { if (!ask) return setAsk(true); setAsk(false); return run('remove', {}) },
  }
}

/** A published link's repair request, queued for the local agent with an optional description. */
function RepairRequest({ a, cancel }: { a: ReturnType<typeof useLinkActions>; cancel: () => void }) {
  const note = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const agent = shareAsk()
  useEffect(() => { if (a.repair === 'open') note.current?.focus() }, [a.repair])
  if (!agent || a.repair === 'closed') return null
  if (a.repair === 'sent') return <p data-link-repair-sent role="status" className="w-full px-2 py-2 text-xs text-emerald-700 dark:text-emerald-300">{t('Sent to {agent}. The request is in Comments.', { agent: agent.agent })}</p>
  return (
    <div data-link-repair-box className="w-full space-y-2 rounded-lg bg-zinc-900/[.04] p-3 text-xs dark:bg-white/[.06]">
      <label htmlFor={id} className="block font-medium">{t('What needs fixing? (optional)')}</label>
      <p id={`${id}-help`} className="leading-5 text-zinc-500 dark:text-zinc-400">{t('Describe the problem, or leave blank for {agent} to investigate. After checking the fix, it updates this same link.', { agent: agent.agent })}</p>
      <textarea ref={note} id={id} aria-describedby={`${id}-help`} data-link-repair-note dir="auto" rows={3} maxLength={1000} value={a.note} onChange={e => a.setNote(e.target.value.slice(0, 1000))} disabled={a.busy}
        onKeyDown={e => { if (isSendKey(e)) { e.preventDefault(); void a.sendRepair() } }}
        placeholder={t('For example: screens do not switch, or the page loads slowly')}
        className="block w-full resize-y rounded-lg bg-white px-2.5 py-2 text-[13px] text-zinc-900 outline-none placeholder:text-zinc-400 focus-visible:ring-2 focus-visible:ring-proto-primary-ring dark:bg-black/25 dark:text-zinc-100 dark:placeholder:text-zinc-500" />
      <div className="flex flex-wrap justify-end gap-1">
        <button type="button" data-link-repair-cancel disabled={a.busy} onClick={cancel} className={TEXT_BTN}>{t('Cancel')}</button>
        <button type="button" data-link-repair-send disabled={a.busy} onClick={() => void a.sendRepair()} className={PRIMARY_BTN}>{a.busy ? <Spinner /> : <Icon name="send-plane" className="size-4" />}{t('Send to {agent}', { agent: agent.agent })}</button>
      </div>
    </div>
  )
}

/** Link actions shared by the popover and sheet. A link whose source is elsewhere cannot be repaired here. */
export function LinkActions({ s, a, hideEnable = false, children }: { s: ShareRow; a: ReturnType<typeof useLinkActions>; hideEnable?: boolean; children?: ReactNode }) {
  const repair = useRef<HTMLButtonElement>(null)
  const previous = useRef(a.repair)
  useLayoutEffect(() => {
    if (a.repair === 'closed' && previous.current === 'open') repair.current?.focus()
    previous.current = a.repair
  }, [a.repair])
  return (
    <>
      {s.live !== false && !(hideEnable && s.disabled) && (
        <button type="button" data-link-disable disabled={a.busy} onClick={() => void a.toggle()} title={s.disabled ? t('Open it to viewers again, at the same link') : t('Viewers can’t open it until you enable it. Its comments stay.')} className={TEXT_BTN}>
          <Icon name={s.disabled ? 'eye' : 'eyeoff'} className="size-4" />{s.disabled ? t('Enable') : t('Disable')}
        </button>
      )}
      {!s.elsewhere && s.link && s.live !== false && shareAsk() && a.repair !== 'open' && (
        <button ref={repair} type="button" data-link-repair disabled={a.busy} onClick={a.openRepair} className={TEXT_BTN}><Icon name="build" className="size-4" />{t('Fix prototype')}</button>
      )}
      <button type="button" data-link-remove disabled={a.busy} onClick={() => void a.remove()} title={a.ask ? undefined : t('Deletes the link and its comments for good')} className={`${TEXT_BTN} ${a.ask ? '!bg-rose-500/10 !text-rose-700 dark:!text-rose-300' : ''}`}>
        {!a.ask && <Icon name="trash-simple" className="size-4" />}{a.ask ? (s.comments.total ? tn(s.comments.total, 'Remove it and its {n} comment?', 'Remove it and its {n} comments?') : t('Remove it?')) : t('Remove')}
      </button>
      {children}
      {!s.elsewhere && s.link && s.live !== false && <RepairRequest a={a} cancel={a.cancelRepair} />}
    </>
  )
}

function Row({ s, protos, hold, onChanged }: { s: ShareRow; protos: P[]; hold: (on: boolean) => void; onChanged: () => void }) {
  const [step, setStep] = useState<Step | null>(null)
  const [review, setReview] = useState<Review>()
  const a = useLinkActions(s, onChanged, hold)
  const n = s.scope.protos.reduce((a, x) => a + x.variants.length, 0)
  const [proto, variant] = s.scope.start.split('/'), on = proto && variant ? { proto, variant } : undefined
  const names = s.scope.protos.map(x => protos.find(q => q.id === x.id)?.title ?? x.id).join(', ')
  const update = async () => {
    setStep({ phase: 'busy' }); setReview(undefined); hold(true)
    const r = await route('update', { id: s.id, yes: true }).finally(() => hold(false))
    if (r.status === 200 && r.body.ok) { setStep(null); setReview(r.body.review); onChanged() }
    else if (r.status === 422) setStep({ phase: 'blocked', review: r.body.review })
    else setStep({ phase: r.status === 503 ? 'down' : 'error', error: r.body.error || t('The session server answered {status}.', { status: r.status }) })
  }
  const uploading = step?.phase === 'busy'
  const busy = uploading || a.busy
  return (
    <li data-link-row={s.id} data-version={s.version} className="rounded-xl border border-black/[.08] p-3 dark:border-white/10">
      <div className="flex min-w-0 items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            {s.live === true && !s.disabled && <span title={t('On the host')} className="size-1.5 shrink-0 rounded-full bg-emerald-500" />}
            <span dir="auto" className={`truncate text-[13px] font-medium ${s.disabled ? 'text-zinc-500 dark:text-zinc-400' : ''}`}>{s.title}</span>
          </span>
          <span className={`mt-0.5 block truncate ${SMALL}`}><bdi>{names}</bdi> · {tn(n, '{n} variant', '{n} variants')} · v{s.version} · {t('Updated {when}', { when: ago(Date.parse(s.publishedAt)) })}</span>
          {s.comments.total > 0 && <span className="mt-1 flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">{s.comments.new > 0 && <span className="size-1.5 rounded-full bg-sky-500" />}{s.comments.new > 0 ? tn(s.comments.new, '{n} new comment', '{n} new comments') : tn(s.comments.total, '{n} comment', '{n} comments')}</span>}
          {s.live === false && <span className="mt-1 block text-xs text-zinc-500">{t('Not on the host any more')}</span>}
          {s.disabled && s.live !== false && <span data-link-disabled className="mt-1 block text-xs text-zinc-500">{t('Disabled. Viewers can’t open it.')}</span>}
        </span>
        {s.link && <><CopyButton text={s.link} data-link-row-copy="" /><a href={s.link} target="_blank" rel="noopener noreferrer" aria-label={t('Open the link')} title={t('Open the link')} className={ICON_BTN}><Icon name="open-out" className="size-4" /></a></>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {s.changed && <span data-link-changed className="me-auto inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300"><span className="size-1.5 rounded-full bg-amber-500" />{t('Changed since shared')}</span>}
        {!s.changed && <span className="me-auto" />}
        {uploading && <span className={`inline-flex items-center gap-1.5 ${SMALL}`}><Spinner />{t('Building and uploading…')}</span>}
        {a.busy && <Spinner />}
        <LinkActions s={s} a={{ ...a, busy }}>
          <button type="button" data-link-update disabled={busy} onClick={() => void update()} title={t('Publish what the variants look like now, at the same link')}
            className={s.changed ? `${TEXT_BTN} !text-proto-primary-soft-fg !font-semibold` : TEXT_BTN}><Icon name="refresh" className="size-4" />{t('Update link')}</button>
        </LinkActions>
      </div>
      {step?.phase === 'blocked' && step.review && (
        <div className="mt-2"><ReviewBox review={step.review} on={on}>
          <div className="flex justify-end"><button type="button" onClick={() => setStep(null)} className={TEXT_BTN}>{t('Cancel')}</button></div>
        </ReviewBox></div>
      )}
      {troubleOf(review).length > 0 && <div className="mt-2"><Trouble review={review} on={on} /></div>}
      {a.error && <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">{a.error}</p>}
      {(step?.phase === 'error' || step?.phase === 'down') && <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">{step.phase === 'down' ? t('Can’t reach the share host. Ask Claude to share again (it starts the host), then retry.') : step.error}</p>}
    </li>
  )
}

function Sheet(p: LinkProps & { hold: (on: boolean) => void; phone: boolean; Title: (props: { className: string; children: ReactNode }) => ReactNode; Close: ReactNode }) {
  const live = p.protos.filter(x => !x.archived)
  const here = p.protos.find(x => x.id === p.proto) ?? live[0]
  const all = live.flatMap(x => x.variants.map(v => keyOf(x.id, v.id)))
  const pick = (w: What): string[] => w === 'variant' ? [keyOf(p.proto, p.variant)] : w === 'proto' ? (here?.variants.map(v => keyOf(here.id, v.id)) ?? []) : w === 'all' ? all : []
  const [tab, setTab] = useState<'new' | 'mine'>('new')
  const [listed, setListed] = useState<Listed | null>(null)
  const [listErr, setListErr] = useState('')
  const [loading, setLoading] = useState(false)
  const [what, setWhat] = useState<What>(p.what)
  const [picked, setPicked] = useState<string[]>(() => pick(p.what))
  const [start, setStart] = useState(keyOf(p.proto, p.variant))
  const [open, setOpen] = useState<string[]>(() => [p.proto])
  const [step, setStep] = useState<Step | null>(null)
  const [made, setMade] = useState<{ link: string; title: string; message?: string; review?: Review } | null>(null)
  const [message, setMessage] = useState(p.message ?? '')
  const owner = useOwner()
  const uid = useId()
  const toTab = (id: 'new' | 'mine') => { setTab(id); if (id === 'mine') void load() }
  // Only the latest list answers: an older one arriving late can't put back what a newer one replaced.
  const asked = useRef(0)
  const load = async () => {
    const n = ++asked.current
    setLoading(true)
    const r = await route('list')
    if (n !== asked.current) return
    setLoading(false)
    if (r.status === 200 && Array.isArray(r.body.shares)) { setListed(r.body as Listed); setListErr(''); putListed(r.body as Listed); if (r.body.host) void loadOwner() }
    else setListErr(r.body.error || t('The session server answered {status}.', { status: r.status }))
  }
  useEffect(() => { void load() }, [])
  // Previews are kept while the sheet is open; a variant edited since is drawn afresh next time.
  useEffect(() => () => shots.clear(), [])
  // A review is of the picks it was made for: any change to them asks again (a publish under way keeps them, its fieldset is disabled).
  const changed = () => setStep(s => s?.phase === 'busy' ? s : null)
  const choose = (w: What) => { changed(); setWhat(w); const next = pick(w); setPicked(next); if (w === 'all') setOpen(o => o.includes(p.proto) ? o : [...o, p.proto]) }
  const flip = (k: string) => { changed(); setWhat('custom'); setPicked(a => a.includes(k) ? a.filter(x => x !== k) : [...a, k]) }
  const flipProto = (x: P) => {
    const keys = x.variants.map(v => keyOf(x.id, v.id)), on = keys.every(k => picked.includes(k))
    changed(); setWhat('custom'); setPicked(a => on ? a.filter(k => !keys.includes(k)) : [...a, ...keys.filter(k => !a.includes(k))])
  }
  // The link opens on the variant the sheet was opened on while it is picked, else on the first picked.
  const order = all.filter(k => picked.includes(k))
  const startKey = picked.includes(start) ? start : order[0] ?? ''
  const [startProto, startVariant] = startKey.split('/')
  const protosIn = new Set(order.map(k => k.split('/')[0])).size
  // The scope as the CLI takes it, the start first: a prototype picked whole by its slug, so a big session stays short.
  const words = () => {
    if (what === 'all') return { scope: [startKey], all: true }
    const out = [startKey]
    for (const x of live) {
      const keys = x.variants.map(v => keyOf(x.id, v.id)).filter(k => picked.includes(k))
      if (!keys.length) continue
      if (keys.length === x.variants.length) out.push(x.id)
      else out.push(...keys.filter(k => k !== startKey))
    }
    return { scope: out }
  }
  // The press is the yes to what the review notes; only what must not go out stops it.
  const create = async () => {
    if (!startKey) return
    setStep({ phase: 'busy' }); setMade(null)
    p.hold(true)
    const said = message.trim().slice(0, MESSAGE_MAX)
    const r = await route('publish', { ...words(), ...(said ? { message: said } : {}), yes: true }).finally(() => p.hold(false))
    if (r.status === 200 && r.body.ok) { setStep(null); setMade({ link: r.body.link, title: r.body.share?.title ?? '', message: said || undefined, review: r.body.review }); setMessage(''); void load() }
    else if (r.status === 422) setStep({ phase: 'blocked', review: r.body.review })
    else if (r.status === 409 && r.body.code === 'sign_in') { setStep(null); signedOut() }
    else if (r.status === 409 && (r.body.code === 'pending' || r.body.code === 'banned')) { setStep(null); notLetIn() }
    else if (r.status === 409 && (r.body.code === 'no_host' || r.body.code === 'no_token')) { setStep(null); setListed(l => ({ ...(l ?? { hostError: null, shares: [] }), host: null, setup: r.body.setup ?? l?.setup })) }
    else setStep({ phase: r.status === 503 ? 'down' : 'error', error: r.body.error || t('The session server answered {status}.', { status: r.status }) })
  }
  const noHost = !!listed && !listed.host
  // Signed out of the host: the New link view is the sign-in step (Your links still list and update).
  const gated = !noHost && (mustSignIn(owner) || mustWait(owner))
  const reviewed = step?.phase === 'blocked' ? step.review : undefined
  const reviewRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (reviewed) reviewRef.current?.focus() }, [reviewed])
  const mine = listed?.shares ?? []
  const big = all.length > VIRTUAL_THRESHOLD
  const busy = step?.phase === 'busy'

  const tree = (
    <div role="group" aria-label={t('Prototypes and variants')} className="space-y-1">
      {live.map(x => {
        const keys = x.variants.map(v => keyOf(x.id, v.id)), count = keys.filter(k => picked.includes(k)).length
        // A big session lists the variants of the prototypes opened (or with something picked) only.
        const shown = !big || open.includes(x.id) || (count > 0 && count < keys.length)
        return (
          <div key={x.id} className="rounded-xl">
            <div className="flex h-9 items-center gap-2 rounded-lg px-2 hover:bg-zinc-900/[.03] dark:hover:bg-white/[.04]">
              <input type="checkbox" data-link-proto={x.id} checked={count === keys.length && count > 0} ref={el => { if (el) el.indeterminate = count > 0 && count < keys.length }} onChange={() => flipProto(x)}
                aria-label={t('All of {title}', { title: x.title })} className="size-4 shrink-0 accent-proto-primary" />
              <button type="button" onClick={() => setOpen(o => o.includes(x.id) ? o.filter(i => i !== x.id) : [...o, x.id])} aria-expanded={shown} className="flex min-w-0 flex-1 items-center gap-1.5 text-start">
                <span dir="auto" className="min-w-0 truncate text-[13px] font-medium">{x.title}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-zinc-400">{count ? `${count}/${keys.length}` : keys.length}</span>
                {big && <Icon name={shown ? 'chev' : 'right'} className="ms-auto size-3.5 text-zinc-400" />}
              </button>
            </div>
            {shown && (
              <div className="ms-6 grid grid-cols-1 gap-px sm:grid-cols-2">
                {x.variants.map(v => {
                  const k = keyOf(x.id, v.id)
                  return (
                    <label key={k} className="flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-zinc-900/[.03] dark:hover:bg-white/[.04]">
                      <input type="checkbox" data-link-variant={k} checked={picked.includes(k)} onChange={() => flip(k)} className="size-4 shrink-0 accent-proto-primary" />
                      <span className="w-5 shrink-0 text-center text-[11px] font-semibold tabular-nums text-zinc-500">{variantLabel(x, v.id)}</span>
                      <span dir="auto" className="min-w-0 truncate text-[13px] text-zinc-700 dark:text-zinc-300">{v.name}</span>
                    </label>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )

  // What goes into the link, as pictures, held at the top while the list scrolls under it: the one
  // the link opens on first. Each can be taken out, or made the one it opens on, from here.
  const shown = startKey ? [startKey, ...order.filter(k => k !== startKey)] : []
  const bleed = p.phone ? '-mx-4 px-4' : '-mx-5 px-5'
  // A strip button takes its item away (remove) or moves it (make start): focus goes on to the
  // item now in that place, or to the moved one, so a keyboard user keeps their place.
  const stripRef = useRef<HTMLElement>(null)
  const [refocus, setRefocus] = useState<{ key?: string; at?: number } | null>(null)
  useLayoutEffect(() => {
    if (!refocus) return
    const box = stripRef.current
    const items = [...(box?.querySelectorAll<HTMLElement>('[data-link-remove]') ?? [])]
    const to = refocus.key ? box?.querySelector<HTMLElement>(`[data-link-remove="${CSS.escape(refocus.key)}"]`) : items[Math.min(refocus.at ?? 0, items.length - 1)]
    ;(to ?? box?.querySelector<HTMLElement>('h3') ?? null)?.focus()
    setRefocus(null)
  }, [refocus])
  const strip = (
    <section ref={stripRef} data-link-strip aria-label={t('In the link')} className={`sticky top-0 z-10 ${bleed} border-b border-black/[.07] bg-white pb-3 pt-1 dark:border-white/10 dark:bg-zinc-900`}>
      <h3 tabIndex={-1} className={SECTION}>{t('In the link')}</h3>
      {/* Scrolling sideways clips the top too: the padding there is for the first picture's ring. */}
      {shown.length ? (
        <ul className={`${bleed} -mt-1 flex snap-x gap-2.5 overflow-x-auto pb-1 pt-1 [scrollbar-width:none] ${p.phone ? 'scroll-px-4' : 'scroll-px-5'}`}>
          {shown.map((k, i) => {
            const [a, b] = k.split('/'), x = p.protos.find(q => q.id === a)
            const name = x?.variants.find(v => v.id === b)?.name ?? b
            const label = `${variantLabel(x ?? null, b)} ${name}`
            const first = i === 0
            return (
              <li key={k} data-link-strip-item={k} className="w-32 shrink-0 snap-start">
                <div className="relative">
                  <Preview path={p.pathOf(a, b)} screen={x?.screen} dark={p.dark} keep cache className={`w-full ${first ? '!ring-2 !ring-proto-primary' : ''}`} />
                  {first
                    ? <span data-link-opens className="absolute bottom-1.5 start-1.5 inline-flex h-6 items-center gap-1 rounded-full bg-proto-primary px-2 text-[11px] font-medium text-proto-primary-fg"><Icon name="house-fill" className="size-3.5" />{t('Opens here')}</span>
                    : <button type="button" data-link-make-start={k} onClick={() => { changed(); setStart(k); setRefocus({ key: k }) }} aria-label={t('Open the link on {label}', { label })} title={t('Open the link on {label}', { label })}
                        className="absolute bottom-1.5 start-1.5 grid size-7 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75"><Icon name="house" className="size-3.5" /></button>}
                  <button type="button" data-link-remove={k} onClick={() => { flip(k); setRefocus({ at: i }) }} aria-label={t('Remove {label}', { label })} title={t('Remove {label}', { label })}
                    className="absolute end-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75"><Icon name="x-simple" className="size-3.5" /></button>
                </div>
                <span className="mt-1 flex min-w-0 items-baseline gap-1.5 px-0.5">
                  <span className="shrink-0 text-[11px] font-semibold tabular-nums text-zinc-500">{variantLabel(x ?? null, b)}</span>
                  <bdi className="min-w-0 truncate text-xs">{name}</bdi>
                </span>
                {protosIn > 1 && <bdi className={`block truncate px-0.5 text-[11px] ${SMALL}`}>{x?.title ?? a}</bdi>}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className={`grid h-24 place-items-center rounded-xl border border-dashed border-black/15 dark:border-white/15 ${SMALL}`}>{t('Pick variants below')}</p>
      )}
    </section>
  )

  const newView = made ? <Made link={made.link} title={made.title} message={made.message} review={made.review} on={startKey ? { proto: startProto, variant: startVariant } : undefined} /> : gated ? <Gate signin={owner?.signin !== false} owner={owner} /> : (
    <fieldset disabled={busy} className="m-0 min-w-0 space-y-5 border-0 p-0">
      {strip}
      <section>
        <h3 className={SECTION}>{t('What to share')}</h3>
        <Quick value={what} onChange={choose} options={[{ id: 'variant', label: t('This variant') }, { id: 'proto', label: t('This prototype') }, { id: 'all', label: t('Everything') }]} />
        <div className="mt-2">{tree}</div>
      </section>
      <section>
        <h3 className={SECTION}>{t('Who can open it')}</h3>
        <div className="flex items-start gap-3 rounded-xl bg-zinc-900/[.03] px-3 py-2.5 dark:bg-white/[.04]">
          <Icon name="link-simple" className="mt-0.5 size-4 text-zinc-500" />
          <span className="min-w-0"><span className="block text-[13px] font-medium">{t('Anyone with the link')}</span><span className={`mt-0.5 block ${SMALL}`}>{t('They can view without signing in. To comment, they sign in with GitHub.')}</span></span>
        </div>
      </section>
      <section>
        <h3 className={SECTION}>{t('Message for viewers')}</h3>
        <MessageField value={message} onChange={setMessage} />
      </section>
    </fieldset>
  )

  const mineView = (
    <div className="space-y-2">
      {listed?.hostError && <p className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"><Icon name="warning" className="mt-0.5 size-4" /><span>{t('Can’t reach the share host. What is listed here is this Mac’s copy.')}</span></p>}
      {mine.length ? <ul className="space-y-2">{mine.map(s => <Row key={s.id} s={s} protos={p.protos} hold={p.hold} onChanged={() => void load()} />)}</ul>
        : <p className="px-1 py-6 text-center text-xs text-zinc-400">{t('No links from this session yet.')}</p>}
    </div>
  )

  const tabs = (
    <div role="tablist" aria-label={t('Share link')} className="flex gap-0.5 rounded-xl bg-zinc-900/[.05] p-0.5 dark:bg-white/[.07]"
      onKeyDown={e => {
        const go = e.key === 'Home' ? 'new' : e.key === 'End' ? 'mine' : ['ArrowLeft', 'ArrowRight'].includes(e.key) ? (tab === 'new' ? 'mine' : 'new') : null
        if (!go) return
        e.preventDefault(); toTab(go)
        e.currentTarget.querySelector<HTMLElement>(`[data-link-tab="${go}"]`)?.focus()
      }}>
      {(['new', 'mine'] as const).map(id => (
        <button key={id} type="button" role="tab" id={`${uid}-tab-${id}`} aria-controls={`${uid}-panel`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} data-link-tab={id} onClick={() => toTab(id)}
          className={`h-8 min-w-0 flex-1 truncate rounded-[10px] px-2 text-xs font-medium ${tab === id ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-white' : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'}`}>
          {id === 'new' ? t('New link') : <>{t('Your links')}{mine.length > 0 && <span className="ms-1 tabular-nums opacity-60">{mine.length}</span>}</>}
        </button>
      ))}
    </div>
  )

  const body = !listed && !listErr ? <p className={`flex items-center gap-2 px-1 py-6 ${SMALL}`}><Spinner />{t('Looking for the share host…')}</p>
    : listErr ? <div className="space-y-3 px-1 py-2"><p data-link-error role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">{listErr}</p><Again busy={loading} onRetry={() => void load()} /></div>
    : noHost ? <NoHost busy={loading} onRetry={() => void load()} cmd={listed?.setup || 'proto share setup'} />
    : tab === 'new' ? newView : mineView

  // What Create link came back with is said in the footer, where it was pressed: under the list, which
  // can be thousands of pixels long, the press looked like it did nothing. What stops a share takes the place of
  // the Create link row and the focus, since the button pressed is gone.
  const footer = !listed || noHost ? null : tab === 'mine' || (gated && !made) ? null : made ? (
    <div className="flex items-center justify-end gap-1">
      <button type="button" onClick={() => setMade(null)} className={TEXT_BTN}>{t('Make another link')}</button>
      <button type="button" onClick={() => toTab('mine')} className={TEXT_BTN}>{t('Your links')}</button>
    </div>
  ) : reviewed ? (
    <div ref={reviewRef} tabIndex={-1} className="outline-none">
      <ReviewBox review={reviewed} on={startKey ? { proto: startProto, variant: startVariant } : undefined} capped>
        <div className="flex justify-end"><button type="button" data-link-back onClick={() => setStep(null)} className={TEXT_BTN}>{t('Back')}</button></div>
      </ReviewBox>
    </div>
  ) : (
    <div className="space-y-3">
      {step?.phase === 'down' && (
        <p data-link-error role="alert" className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"><Icon name="warning" className="mt-0.5 size-4" /><span className="min-w-0 flex-1">{t('Can’t reach the share host. Ask Claude to share again (it starts the host), then retry.')}</span></p>
      )}
      {step?.phase === 'error' && <p data-link-error role="alert" className="max-h-[30dvh] overflow-y-auto overscroll-contain rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">{step.error}</p>}
      <div className="flex items-center gap-3">
        <p role="status" className={`min-w-0 flex-1 truncate ${SMALL}`}>{busy ? <span className="inline-flex items-center gap-1.5"><Spinner />{t('Building and uploading…')}</span> : order.length ? `${tn(order.length, '{n} variant', '{n} variants')} · ${tn(protosIn, '{n} prototype', '{n} prototypes')}` : t('Pick at least one variant')}</p>
        <button type="button" data-link-create disabled={!order.length || busy} onClick={() => void create()} className={PRIMARY_BTN}><Icon name="link-simple" className="size-4" />{t('Create link')}</button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className={`flex shrink-0 items-center gap-3 ${p.phone ? 'px-4 pb-2 pt-1' : 'px-5 pb-3 pt-4'}`}>
        <span className="min-w-0 flex-1">
          {p.Title({ className: 'block text-[15px] font-semibold', children: t('Share link') })}
          {listed && !noHost && !gated && tab === 'new' && !made && order.length > 0 && <span data-link-subtitle className={`mt-0.5 block truncate ${SMALL}`}>{protosIn === 1 ? <><bdi>{p.protos.find(x => x.id === order[0].split('/')[0])?.title}</bdi> · {tn(order.length, '{n} variant', '{n} variants')}</> : `${tn(protosIn, '{n} prototype', '{n} prototypes')} · ${tn(order.length, '{n} variant', '{n} variants')}`}</span>}
        </span>
        {p.Close}
      </header>
      {listed && !noHost && <div className={`shrink-0 ${p.phone ? 'px-4' : 'px-5'} pb-3`}>{tabs}</div>}
      <div data-link-scroll id={`${uid}-panel`} {...(listed && !noHost ? { role: 'tabpanel', 'aria-labelledby': `${uid}-tab-${tab}` } : {})} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${p.phone ? 'px-4' : 'px-5'} pb-4`}>{body}</div>
      {footer && <footer className={`shrink-0 border-t border-black/[.07] dark:border-white/10 ${p.phone ? 'px-4 pt-3' : 'px-5 py-3'}`}>{footer}</footer>}
    </div>
  )
}

const BACKDROP = '[--backdrop-opacity:0.3] [--bleed:3rem] dark:[--backdrop-opacity:0.6] fixed inset-0 z-[300] min-h-dvh bg-black opacity-[calc(var(--backdrop-opacity)*(1-var(--drawer-swipe-progress)))] transition-opacity duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:duration-0 data-ending-style:opacity-0 data-starting-style:opacity-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] motion-reduce:transition-none supports-[-webkit-touch-callout:none]:absolute'
const POPUP = '-mb-[3rem] flex w-full max-h-[calc(88vh+3rem)] flex-col overflow-hidden rounded-t-3xl bg-white pb-[calc(0.75rem+env(safe-area-inset-bottom,0px)+3rem)] pt-2 text-[13px] text-zinc-900 shadow-2xl shadow-black/20 outline-none touch-auto [transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:select-none data-ending-style:[transform:translateY(calc(100%-3rem+2px))] data-starting-style:[transform:translateY(calc(100%-3rem+2px))] data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] motion-reduce:transition-none dark:bg-zinc-900 dark:text-zinc-100'

/** The sheet: a dialog on a wide screen, the phone's bottom drawer on a narrow one. */
export function LinkSheet(p: LinkProps) {
  const [phone] = useState(() => matchMedia('(max-width: 639px)').matches)
  const [open, setOpen] = useState(true)
  // While a link is being built, uploaded or removed, Esc, a press outside and Close leave the sheet up.
  const busy = useRef(0)
  const hold = (on: boolean) => { busy.current = Math.max(0, busy.current + (on ? 1 : -1)) }
  const ask = (o: boolean) => { if (!o && !busy.current) setOpen(false) }
  const done = (o: boolean) => { if (!o) p.onClose() }
  if (phone) return (
    <Drawer.Root open={open} onOpenChange={ask} onOpenChangeComplete={done}>
      <Drawer.Portal container={uiBox()}>
        <Drawer.Backdrop className={BACKDROP} />
        <Drawer.Viewport className="fixed inset-0 z-[300] flex items-end justify-center">
          <Drawer.Popup data-share-link="" data-phone="" finalFocus={p.returnFocus} className={POPUP}>
            <div className="mx-auto mb-1 h-1 w-10 shrink-0 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <Drawer.Content className="flex min-h-0 flex-1 flex-col">
              <Sheet {...p} hold={hold} phone Title={({ className, children }) => <Drawer.Title className={className}>{children}</Drawer.Title>}
                Close={<Drawer.Close aria-label={t('Close')} className="grid size-9 shrink-0 place-items-center rounded-full text-zinc-500 active:bg-zinc-900/5 dark:active:bg-white/10"><Icon name="x-simple" className="size-4" /></Drawer.Close>} />
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
  return (
    <Dialog.Root open={open} onOpenChange={ask} onOpenChangeComplete={done}>
      <Dialog.Portal container={uiBox()}>
        <Dialog.Backdrop className="fixed inset-0 z-[300] bg-black/30 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none dark:bg-black/60" />
        <Dialog.Popup data-share-link="" finalFocus={p.returnFocus}
          className="fixed inset-x-0 top-[7vh] z-[301] mx-auto flex max-h-[86vh] w-[min(36rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white text-[13px] text-zinc-900 shadow-2xl shadow-black/20 transition-[opacity,scale] duration-200 ease-out data-ending-style:scale-[.98] data-ending-style:opacity-0 data-starting-style:scale-[.98] data-starting-style:opacity-0 motion-reduce:transition-none dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100">
          <Sheet {...p} hold={hold} phone={false} Title={({ className, children }) => <Dialog.Title className={className}>{children}</Dialog.Title>}
            Close={<Dialog.Close aria-label={t('Close')} className={ICON_BTN}><Icon name="x-simple" className="size-4" /></Dialog.Close>} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
