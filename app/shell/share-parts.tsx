// What the Share surfaces are drawn with (share-panel.tsx, the body of the bar's popover, the wide
// page's dialog and the phone's drawer): a variant's preview, the review of a share and what may go
// wrong for its viewers, no host yet, signing in, the message for viewers, and a link's own actions.
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { t } from './i18n'
import { captureRoute } from './share-capture'
import { Icon } from './comments/ui'
import { loadOwner, mustWait, route, shareAsk, type Owner, type ShareRow } from './share-state'
import { isSendKey } from './comments/enter-sends'

export type P = { id: string; title: string; archived: boolean; screen?: [number, number]; variants: { id: string; name: string }[] }
export type Found = { code?: string; message: string; where?: string }
/** found: the notes with their codes; a session server from before them sends only notes. */
export type Review = { sizeMiB: number; block: Found[]; notes: string[]; found?: Found[] }
export type Step = { phase: 'busy' | 'blocked' | 'down' | 'error'; review?: Review; error?: string }
/** The most a message for viewers can be (the host keeps 280). */
export const MESSAGE_MAX = 280

export function copyText(text: string) {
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
// one at a time: a grid of twenty never loads twenty frames together.
const shots = new Map<string, HTMLCanvasElement>()
/** A surface closed: a variant edited since is drawn afresh next time. */
export const clearPreviews = () => shots.clear()
let line: Promise<unknown> = Promise.resolve()
function shotOf(path: string, w: number, h: number, dark: boolean, signal: AbortSignal): Promise<HTMLCanvasElement> {
  const id = `${path}|${dark ? 'd' : 'l'}|${w}x${h}`
  const had = shots.get(id)
  if (had) return Promise.resolve(had)
  const run = line.then(async () => {
    signal.throwIfAborted()
    const now = shots.get(id)
    if (now) return now
    const raw = await captureRoute(path, { id: 'stage', label: '', w, h }, dark, signal)
    // The top of it, as wide as a Preview needs on a sharp screen: by its height, a phone's came out a blur.
    const scale = Math.min(1, 480 / raw.width)
    const out = document.createElement('canvas')
    out.width = Math.round(raw.width * scale); out.height = Math.round(Math.min(raw.height * scale, out.width * 1.6))
    const g = out.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    g.drawImage(raw, 0, 0, out.width, raw.height * scale)
    shots.set(id, out)
    return out
  })
  line = run.catch(() => {})
  return run
}

/**
 * A variant as it looks, from the same capture the screenshots use. Captured once it scrolls into
 * view and kept for the next Preview of the same route, until the surface closes. When it can't be had,
 * the empty frame keeps its place. className sizes and rounds it.
 */
export function Preview({ path, screen, dark, className }: { path: string; screen?: [number, number]; dark: boolean; className: string }) {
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
      shotOf(path, w, hgt, dark, controller.signal).then(shot => {
        const out = ref.current
        if (controller.signal.aborted || !out) return
        out.width = shot.width; out.height = shot.height
        out.getContext('2d')!.drawImage(shot, 0, 0)
        setState('ok')
      }).catch(() => { if (!controller.signal.aborted) setState('none') })
    }, 250)
    return () => { clearTimeout(id); controller.abort() }
  }, [seen, path, dark, w, hgt])
  return (
    <span ref={box} data-link-preview className={`relative block shrink-0 overflow-hidden ${className} ${state === 'wait' ? 'animate-pulse motion-reduce:animate-none' : ''} bg-zinc-100 ring-1 ring-black/[.08] dark:bg-zinc-800 dark:ring-white/10`}>
      <canvas ref={ref} aria-hidden className={`absolute inset-0 size-full object-cover object-top transition-opacity motion-reduce:transition-none ${state === 'ok' ? 'opacity-100' : 'opacity-0'}`} />
    </span>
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
export const showsCode = (review?: Review) => !!review?.found?.some(f => ABOUT_CODE.includes(f.code ?? ''))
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

/** Three ways to start a message for viewers, in the owner's words once picked. */
const STARTERS = () => [t('Which one would you pick?'), t('Is anything confusing?'), t('Does the copy read well?')]

/** The message viewers see first: optional, at most 280 characters, with three starters. */
export function MessageField({ value, onChange, rows = 2 }: { value: string; onChange: (v: string) => void; rows?: number }) {
  const id = useId()
  return (
    <div className="space-y-2">
      <textarea id={id} data-link-message value={value} rows={rows} dir="auto" maxLength={MESSAGE_MAX} onChange={e => onChange(e.target.value.slice(0, MESSAGE_MAX))}
        aria-label={t('Message for viewers')} placeholder={t('What should they look at? Viewers see this first.')}
        className="block w-full resize-none rounded-xl bg-zinc-900/[.05] px-3 py-2.5 text-base leading-6 outline-none placeholder:text-zinc-500 focus:ring-2 focus:ring-proto-primary-ring sm:text-[13px] sm:leading-5 dark:bg-white/[.07] dark:placeholder:text-zinc-400" />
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
      if (r.body.code === 'already_linked') { await loadOwner(true); setPhase('idle'); return }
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

/** Signed out of the share host: why a link needs GitHub, and the way to sign in, drawn as the viewer's own drawer (host/lib/signin-sheet.mjs); or, signed in, why it waits. */
export function Gate({ signin = true, owner }: { signin?: boolean; owner?: Owner }) {
  const s = useSignIn()
  const waiting = s.phase === 'wait'
  if (owner && mustWait(owner)) return <Waiting owner={owner} />
  return (
    <div data-link-gate className="space-y-4 px-1 py-1">
      <div>
        <p className="text-[15px] font-semibold">{t('Sign in to share')}</p>
        <p className={`mt-1 leading-5 ${SMALL}`}>{t('Links go out under your GitHub name, so viewers know who sent them, and only you can update or remove them.')}</p>
      </div>
      {signin ? (
        <>
          <button type="button" data-link-signin disabled={waiting} onClick={() => void s.go()}
            className="inline-flex h-10 w-full items-center justify-center gap-2.5 rounded-xl bg-zinc-900/[.05] px-4 text-[13px] font-medium transition-colors hover:bg-zinc-900/[.09] disabled:opacity-70 max-sm:h-12 max-sm:rounded-[18px] max-sm:text-[15px] motion-reduce:transition-none dark:bg-white/[.07] dark:hover:bg-white/[.12]">
            {waiting ? <Spinner /> : <Icon name="github-fill" className="size-[18px]" />}{waiting ? t('Waiting for GitHub…') : t('Sign in with GitHub')}
          </button>
          {waiting && s.words && (
            <div data-link-signin-words className="rounded-xl bg-zinc-900/[.04] px-3 py-2.5 dark:bg-white/[.06]">
              <p className={`leading-5 ${SMALL}`}>{t('Approve on the sign-in page only if it shows this code:')}</p>
              <p dir="ltr" className="mt-1 text-[17px] font-semibold tracking-[.12em]">{s.words}</p>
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
 * A link's repair request, Disable or Enable, and Remove (the panel asks first). onChanged
 * runs before busy ends, so the buttons don't flicker back to what they said. Keeps its own error.
 */
export function useLinkActions(s: ShareRow, onChanged: () => void | Promise<void>) {
  const key = `${s.host}:${s.id}:${s.version}`
  const sent = useSyncExternalStore(subscribeRepairs, () => repairSends.get(key))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [repair, setRepair] = useState<'closed' | 'open'>('closed')
  const [note, setNote] = useState(() => sent?.note ?? '')
  const pending = useRef(false)
  const run = async (name: string, body: Record<string, unknown>) => {
    if (pending.current || repairSends.get(key)?.phase === 'sending') return
    pending.current = true
    setBusy(true); setError('')
    try {
      const r = await route(name, { id: s.id, ...(s.elsewhere ? { elsewhere: true } : {}), ...body })
      if (r.status === 200) await onChanged()
      else setError(r.status === 503 ? t('Can’t reach the share host. Ask Claude to share again (it starts the host), then retry.') : r.body.error || t('The session server answered {status}.', { status: r.status }))
    } finally { setBusy(false); pending.current = false }
  }
  const sendRepair = async () => {
    const agent = shareAsk()
    if (pending.current || repairSends.get(key)?.phase === 'sending' || (repair !== 'open' && sent?.phase !== 'error') || !agent || s.elsewhere || !s.link || s.live === false) return
    pending.current = true
    setBusy(true); setError('')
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
    finally { setBusy(false); pending.current = false }
  }
  return {
    busy: busy || sent?.phase === 'sending', error: sent?.error || error,
    repair: sent?.phase === 'sent' ? 'sent' as const : sent ? 'open' as const : repair, note, setNote, sendRepair,
    openRepair: () => { if (repairSends.get(key)?.phase !== 'sending') { if (sent?.phase === 'sent') setNote(''); putRepair(key); setRepair('open'); setError('') } },
    cancelRepair: () => { if (!pending.current && sent?.phase !== 'sending') { putRepair(key); setRepair('closed'); setError('') } },
    toggle: () => run('disable', { disabled: !s.disabled }),
    remove: () => run('remove', {}),
  }
}

/** A published link's repair request, queued for the local agent with an optional description. */
export function RepairRequest({ a, cancel }: { a: ReturnType<typeof useLinkActions>; cancel: () => void }) {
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
