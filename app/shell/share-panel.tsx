// What Share shows, the same in the bar's popover, the wide page's dialog and the phone's drawer
// (prototype share-links #2). Home is the link of the variant in view with its one next step: update
// it when it fell behind, else copy it. A variant with no link yet starts at making one. Making
// another link, and all the owner's links, are one step in.
//
// A link being made or updated is kept outside the surface (`held`), so it goes on when that closes and
// is there when it opens again.
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Menu } from '@base-ui/react/menu'
import { uiBox } from './portals'
import { t, tn } from './i18n'
import { ago } from './ui'
import { variantLabel } from './variants'
import { Icon } from './comments/ui'
import { drawQr } from './share-link-qr'
import { Fold, Pages, Swap, useFollow } from './share-motion'
import {
  Again, Gate, MESSAGE_MAX, MessageField, NoHost, Preview, RepairRequest, ReviewBox, SMALL, Spinner, TEXT_BTN, Trouble,
  clearPreviews, copyText, keyOf, showsCode, troubleOf, useLinkActions, type P, type Review, type Step,
} from './share-parts'
import { loadList, loadOwner, mustSignIn, mustWait, notLetIn, nowIn, route, shareAsk, shareState, signedOut, type LinkOffer, type ShareRow } from './share-state'

export type PanelProps = {
  protos: P[]
  /** The prototype in view and its variant: the link looked for, and what a new one starts from. */
  proto: string
  variant: string
  dark: boolean
  pathOf: (proto: string, variant: string) => string
  /** The most a page can be tall, as a CSS length, under the header. */
  max: string
  title: (words: ReactNode, className: string) => ReactNode
  close: ReactNode
  onClose: () => void
}

// ---------- what goes on while the surface is closed ----------
type Up = { step: Step | null; done: boolean; note: string; review?: Review }
type Made = { on: string; row: ShareRow; review?: Review }
type Held = { ups: Record<string, Up>; step: Step | null; made: Made | null; message: string }
const NO_UP: Up = { step: null, done: false, note: '' }
let held: Held = { ups: {}, step: null, made: null, message: '' }
const subs = new Set<() => void>()
const hold = (next: Partial<Held>) => { held = { ...held, ...next }; subs.forEach(f => f()) }
const useHeld = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => held)
/** The surface closed: it opens on home again, unless a link is being made (then on that one, once it is). */
export function shareClosed() {
  clearPreviews()
  if (held.step?.phase !== 'busy') hold({ made: null, step: null })
}
const failed = (r: { status: number; body: Record<string, any> }): Step =>
  ({ phase: r.status === 503 ? 'down' : 'error', error: r.body.error || t('The session server answered {status}.', { status: r.status }) })

function useUpdate(s: ShareRow) {
  const up = useHeld().ups[s.id] ?? NO_UP
  const put = (next: Partial<Up>) => hold({ ups: { ...held.ups, [s.id]: { ...(held.ups[s.id] ?? NO_UP), ...next } } })
  const run = async () => {
    if (held.ups[s.id]?.step?.phase === 'busy') return
    const note = (held.ups[s.id]?.note ?? '').trim()
    put({ step: { phase: 'busy' }, review: undefined, done: false })
    const r = await route('update', { id: s.id, ...(note ? { note } : {}), yes: true })
    if (r.status === 200 && r.body.ok) {
      // The list first: once Updated has been said, the link already reads up to date.
      await loadList()
      put({ step: null, done: true, note: '', review: r.body.review })
      window.setTimeout(() => put({ done: false }), 2600)
    } else if (r.status === 422) put({ step: { phase: 'blocked', review: r.body.review } })
    else put({ step: failed(r) })
  }
  return { ...up, busy: up.step?.phase === 'busy', setNote: (note: string) => put({ note }), clear: () => put({ step: null }), run }
}

// ---------- links, in words ----------
type Ctx = PanelProps & { find: (key: string) => { p: P; name: string; label: string } | null }
const keysOf = (s: ShareRow) => s.scope.protos.flatMap(x => x.variants.map(v => keyOf(x.id, v)))
const onHost = (s: ShareRow) => s.live !== false
/** The link of a variant: the narrowest that holds it, the newest of those. */
const linkOf = (shares: ShareRow[], key: string) => shares.filter(s => onHost(s) && keysOf(s).includes(key))
  .sort((a, b) => keysOf(a).length - keysOf(b).length || Date.parse(b.publishedAt) - Date.parse(a.publishedAt))[0] as ShareRow | undefined
const nameOf = (c: Ctx, key: string) => { const f = c.find(key); return f ? `#${f.label} ${f.name}` : key }
/** A name inside a sentence keeps its own direction, and the sentence its order. */
const own = (name: string) => `\u2068${name}\u2069`
const whatIn = (c: Ctx, s: ShareRow) => { const keys = keysOf(s); return keys.length === 1 && c.find(keys[0]) ? nameOf(c, keys[0]) : tn(keys.length, '{n} variant', '{n} variants') }

/** What the link holds (or where it came from), then its comments. */
const Line = ({ c, s }: { c: Ctx; s: ShareRow }) => (
  <span className={`block truncate leading-5 ${SMALL}`}>
    <bdi>{s.elsewhere ? t('in {project}', { project: s.project || s.host }) : whatIn(c, s)}</bdi> · {s.comments.total ? tn(s.comments.total, '{n} comment', '{n} comments') : t('No comments')}
    {s.comments.new > 0 && <span data-pop-new className="text-sky-700 dark:text-sky-300"> · {tn(s.comments.new, '{n} new', '{n} new')}</span>}
  </span>
)
const stateOf = (s: ShareRow): [dot: string, tone: string, words: string] =>
  !onHost(s) ? ['bg-zinc-400', 'text-zinc-500 dark:text-zinc-400', t('Not on the host any more')]
    : s.disabled ? ['bg-zinc-400', 'text-zinc-500 dark:text-zinc-400', t('Disabled. Viewers can’t open it.')]
    : s.changed ? ['bg-amber-500', 'text-amber-800 dark:text-amber-300', t('Has changes that aren’t in the link yet')]
    : ['bg-emerald-500', 'text-emerald-800 dark:text-emerald-300', `${t('Up to date')} · ${ago(Date.parse(s.publishedAt))}`]
const Dot = ({ s }: { s: ShareRow }) => <span title={stateOf(s)[2]} className={`size-2 shrink-0 rounded-full transition-colors duration-300 ${stateOf(s)[0]}`}><span className="sr-only">{stateOf(s)[2]}</span></span>
function Status({ s, bare = false }: { s: ShareRow; bare?: boolean }) {
  const [dot, tone, words] = stateOf(s)
  return (
    <span data-link-status={!onHost(s) ? 'gone' : s.disabled ? 'disabled' : s.changed ? 'behind' : 'current'} className={`flex min-w-0 items-start gap-1.5 text-xs font-medium leading-5 ${tone}`}>
      {!bare && <span className={`mt-[7px] size-1.5 shrink-0 rounded-full ${dot}`} />}<span className="min-w-0 break-words">{words}{bare && s.views != null && <span data-pop-views className="font-normal text-zinc-500 dark:text-zinc-400"> · {tn(s.views, '{n} view', '{n} views')}</span>}</span>
    </span>
  )
}
/** Who is in the link this minute, and on what. */
function Looking({ c, s }: { c: Ctx; s: ShareRow }) {
  const now = s.disabled ? [] : nowIn(s)
  if (!now.length) return null
  return <p data-pop-looking className="mt-2.5 truncate px-1 text-xs leading-5 text-emerald-800 dark:text-emerald-300">{now.length > 1 ? tn(now.length, '{n} looking now', '{n} looking now') : t('{name} is looking at {route}', { name: own(now[0].name || now[0].login), route: now[0].route ? own(nameOf(c, now[0].route)) : t('the link') })}</p>
}

const upright = (p?: P) => !!p?.screen && p.screen[1] > p.screen[0]
/** A variant as it looks, upright for a phone's and wide for a page's. One this page doesn't have is a plain tile. */
function Thumb({ c, at, big = false, dim = false }: { c: Ctx; at: string; big?: boolean; dim?: boolean }) {
  const f = c.find(at)
  const size = upright(f?.p) ? big ? 'h-20 w-16 rounded-xl' : 'h-14 w-11 rounded-lg' : big ? 'h-[60px] w-24 rounded-xl' : f ? 'h-10 w-16 rounded-lg' : 'size-11 rounded-lg'
  const [proto, variant] = at.split('/')
  return <span className={`shrink-0 transition-opacity ${dim ? 'opacity-45' : ''}`}>{f
    ? <Preview path={c.pathOf(proto, variant)} screen={f.p.screen} dark={c.dark} className={size} />
    : <span className={`grid place-items-center bg-zinc-900/[.05] text-zinc-500 dark:bg-white/[.07] dark:text-zinc-400 ${size}`}><Icon name="link-simple" className="size-[18px]" /></span>}</span>
}

// ---------- one link ----------
const PRESS = 'transition-[transform,background-color,color] duration-150 active:scale-[.975] disabled:active:scale-100 motion-reduce:transition-none'
const CTA = `${PRESS} h-12 w-full min-w-0 rounded-2xl bg-proto-primary px-3 text-[15px] font-semibold text-proto-primary-fg hover:bg-proto-primary-hover`
const QUIET = `${PRESS} inline-flex h-11 min-w-0 items-center justify-center gap-2 rounded-xl bg-zinc-900/[.05] px-2 text-[13px] font-medium hover:bg-zinc-900/[.09] dark:bg-white/[.07] dark:hover:bg-white/[.12]`
const CARD = 'rounded-2xl bg-zinc-900/[.035] dark:bg-white/[.05]'
const Words = ({ icon, children }: { icon: string; children: ReactNode }) => <><Icon name={icon} className="size-[18px]" />{children}</>

/**
 * The link's one big button: update, copy or enable, by its state. Update asks what changed only once
 * pressed, and the second press sends. Copy is offered once: on the button when the link is up to
 * date, else small beside it, folding away as the button takes over.
 */
function Main({ c, s }: { c: Ctx; s: ShareRow }) {
  const u = useUpdate(s)
  const a = useLinkActions(s, loadList)
  const id = useId()
  const [asking, setAsking] = useState(false), [copied, setCopied] = useState(false)
  useEffect(() => { if (!copied) return; const id = window.setTimeout(() => setCopied(false), 1800); return () => clearTimeout(id) }, [copied])
  if (!onHost(s)) return null
  const at = s.disabled ? 6 : u.busy ? 2 : u.done ? 3 : s.changed && !s.elsewhere ? asking ? 1 : 0 : copied ? 5 : 4
  const copy = () => { if (s.link) { copyText(s.link); setCopied(true) } }
  const press = () => {
    if (at === 0) setAsking(true)
    if (at === 1) { setAsking(false); void u.run() }
    if (at === 4) copy()
    if (at === 6) void a.toggle()
  }
  const side = at < 4 && !!s.link
  const changed = (s.changedVariants ?? []).map(x => x.key.endsWith('/*') ? t('Shared parts') : own(nameOf(c, x.key)))
  return (
    <div onKeyDown={e => { if (e.key === 'Escape' && asking) { e.preventDefault(); e.stopPropagation(); setAsking(false) } }}>
      <Fold open={at === 1}>
        <div data-pop-behind className="pb-2.5">
          <div className="flex h-10 items-center ps-1 text-[13px] font-medium">
            <label htmlFor={id} className="min-w-0 flex-1 truncate">{t('What changed?')} <span className="font-normal text-zinc-500 dark:text-zinc-400">{t('(optional)')}</span></label>
            <button type="button" data-pop-not-now onClick={() => setAsking(false)} className="h-10 shrink-0 rounded-lg px-2 text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10">{t('Cancel')}</button>
          </div>
          <textarea id={id} data-pop-note dir="auto" rows={2} maxLength={MESSAGE_MAX} value={u.note} onChange={e => u.setNote(e.target.value.slice(0, MESSAGE_MAX))} placeholder={t('Viewers see this when they open the new version')}
            className="block w-full resize-none rounded-xl bg-white px-3 py-2.5 text-base leading-6 outline-none ring-1 ring-inset ring-black/[.07] placeholder:text-zinc-500 focus:ring-2 focus:ring-proto-primary-ring sm:text-[13px] sm:leading-5 dark:bg-black/25 dark:ring-white/10 dark:placeholder:text-zinc-400" />
          {changed.length > 0 && <p data-pop-changed className={`truncate px-1 pt-1.5 leading-5 ${SMALL}`}>{t('In this update: {what}', { what: changed.join(', ') })}</p>}
        </div>
      </Fold>
      <div className="flex">
        <button type="button" data-link-main data-pop-update={at < 4 ? '' : undefined} data-link-copy={at === 4 || at === 5 ? '' : undefined} data-pop-enable={at === 6 ? '' : undefined}
          disabled={at === 2 || a.busy} aria-busy={at === 2 || a.busy} aria-expanded={at < 2 ? at === 1 : undefined} onClick={press} className={`${CTA} flex-1 overflow-hidden`}>
          <Swap at={at} faces={[<Words icon="refresh">{t('Update the link')}</Words>, <Words icon="refresh">{t('Update now')}</Words>, <><Spinner />{t('Updating…')}</>, <Words icon="check-simple">{t('Updated')}</Words>,
            <Words icon="copy-simple">{t('Copy link')}</Words>, <Words icon="check-simple">{t('Copied')}</Words>, <Words icon="eye">{t('Enable the link')}</Words>]} />
        </button>
        <div inert={!side} className={`shrink-0 overflow-hidden transition-[width,opacity] duration-300 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none ${side ? 'w-14' : 'w-0 opacity-0'}`}>
          <button type="button" data-link-copy={side ? '' : undefined} aria-label={copied ? t('Copied') : t('Copy link')} title={t('Copy link')} onClick={copy} className={`${PRESS} ms-2 grid size-12 place-items-center rounded-2xl bg-white ring-1 ring-inset ring-black/[.09] hover:bg-zinc-50 dark:bg-white/10 dark:ring-white/10 dark:hover:bg-white/15`}>
            <Swap at={copied ? 1 : 0} faces={[<Icon name="copy-simple" className="size-[18px]" />, <Icon name="check-simple" className="size-[18px] text-emerald-600 dark:text-emerald-400" />]} />
          </button>
        </div>
      </div>
      {u.step?.phase === 'blocked' && u.step.review && <div className="pt-2.5"><ReviewBox review={u.step.review} on={startOf(s)}><div className="flex justify-end"><button type="button" onClick={u.clear} className={TEXT_BTN}>{t('Cancel')}</button></div></ReviewBox></div>}
      {(u.step?.phase === 'down' || u.step?.phase === 'error') && <Oops>{u.step.phase === 'down' ? t('Can’t reach the share host. Ask Claude to share again (it starts the host), then retry.') : u.step.error}</Oops>}
      {a.error && <Oops>{a.error}</Oops>}
      {!s.changed && troubleOf(u.review).length > 0 && <div className="pt-2.5"><Trouble review={u.review} on={startOf(s)} /></div>}
    </div>
  )
}
const Oops = ({ children }: { children: ReactNode }) => <p role="alert" data-link-error className="pt-2 text-xs leading-5 text-rose-700 dark:text-rose-300">{children}</p>
const startOf = (s: ShareRow) => { const [proto, variant] = s.scope.start.split('/'); return proto && variant ? { proto, variant } : undefined }

/** The link's code, large enough to scan, and its picture sent on: the phone's own share menu, or a download where there is none. */
function Qr({ s }: { s: ShareRow }) {
  const link = s.link ?? ''
  const ref = useRef<HTMLCanvasElement>(null)
  const [file, setFile] = useState<File>()
  const [saved, setSaved] = useState(false)
  useLayoutEffect(() => { if (ref.current) drawQr(ref.current, link, 200) }, [link])
  // Made ahead of the press: a phone opens its share menu only straight from a tap.
  useEffect(() => {
    let live = true
    const big = document.createElement('canvas'); drawQr(big, link, 640)
    big.toBlob(b => { if (live && b) setFile(new File([b], `qr-${s.id}.png`, { type: 'image/png' })) }, 'image/png')
    return () => { live = false }
  }, [link, s.id])
  useEffect(() => { if (!saved) return; const id = window.setTimeout(() => setSaved(false), 1800); return () => clearTimeout(id) }, [saved])
  const native = !!file && !!navigator.canShare?.({ files: [file] })
  const save = () => {
    if (!file) return
    const a = document.createElement('a'), url = URL.createObjectURL(file)
    a.href = url; a.download = file.name; a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000); setSaved(true)
  }
  const send = async () => {
    if (!file) return
    if (!native) return save()
    try { await navigator.share({ files: [file], title: s.title }) } catch (e) { if ((e as Error).name !== 'AbortError') save() }
  }
  return (
    <div className="flex flex-col items-center gap-3 pb-1 pt-4">
      <span className="rounded-xl bg-white p-1 ring-1 ring-inset ring-black/10"><canvas ref={ref} data-link-qr role="img" aria-label={t('QR code of the link')} className="block" /></span>
      <button type="button" data-link-qr-share disabled={!file} onClick={() => void send()} className={`${QUIET} w-52`}>
        <Swap at={saved ? 2 : native ? 0 : 1} faces={[<Words icon="share">{t('Share QR')}</Words>, <Words icon="download">{t('Save image')}</Words>, <Words icon="check-simple">{t('Saved')}</Words>]} />
      </button>
    </div>
  )
}

/** Deleting, asked with room to read: it unfolds where the small actions were, and folds back to them. */
function ConfirmRemove({ s, open, busy, cancel, remove }: { s: ShareRow; open: boolean; busy: boolean; cancel: () => void; remove: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useFollow(box, open)
  useEffect(() => { if (open) box.current?.focus({ preventScroll: true }) }, [open])
  return (
    <div ref={box} tabIndex={-1} role={open ? 'alertdialog' : undefined} aria-label={open ? t('Delete the link?') : undefined} className="outline-none"
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() } }}>
      <Fold open={open}>
        <div className="pt-1"><div data-link-confirm className="rounded-2xl bg-rose-500/[.08] p-4 dark:bg-rose-400/[.12]">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-rose-500/[.14] text-rose-700 dark:bg-rose-400/20 dark:text-rose-300"><Icon name="trash-simple" className="size-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold leading-6">{t('Delete the link?')}</span>
              <span className="block text-[13px] leading-5 text-zinc-600 dark:text-zinc-300">{s.comments.total ? tn(s.comments.total, 'It stops working for everyone, and its {n} comment goes too.', 'It stops working for everyone, and its {n} comments go too.') : t('It stops working for everyone.')}<span className="block">{t('This can’t be undone.')}</span></span>
            </span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" data-link-keep disabled={busy} onClick={cancel} className={`${PRESS} h-11 rounded-xl bg-white text-sm font-medium ring-1 ring-inset ring-black/10 hover:bg-zinc-50 dark:bg-white/10 dark:ring-white/10 dark:hover:bg-white/15`}>{t('Cancel')}</button>
            <button type="button" data-link-remove-yes disabled={busy} aria-busy={busy} onClick={remove} className={`${PRESS} h-11 rounded-xl bg-rose-600 text-sm font-semibold text-white hover:bg-rose-700`}><Swap at={busy ? 1 : 0} faces={[t('Delete link'), <Spinner />]} /></button>
          </div>
        </div></div>
      </Fold>
    </div>
  )
}

/** The link's smaller actions in one line: Open, its QR code, and the rarer ones in a menu. What each opens takes its place under them. */
function Actions({ s }: { s: ShareRow }) {
  const more = useRef<HTMLButtonElement>(null), code = useRef<HTMLDivElement>(null), fix = useRef<HTMLDivElement>(null)
  const [qr, setQr] = useState(false), [ask, setAsk] = useState(false), [menu, setMenu] = useState(false)
  // A removed link takes the button that had the focus with it: the surface keeps it, for Esc and the keyboard.
  const a = useLinkActions(s, async () => { const box = more.current?.closest<HTMLElement>('[data-share-panel]'); await loadList(); if (ask) box?.focus({ preventScroll: true }) })
  useFollow(code, qr && !ask)
  useFollow(fix, a.repair !== 'closed')
  const was = useRef(a.repair)
  useLayoutEffect(() => { if (a.repair === 'closed' && was.current === 'open') more.current?.focus(); was.current = a.repair }, [a.repair])
  const here = onHost(s)
  const agent = shareAsk()?.agent
  const canFix = !s.elsewhere && !!s.link && here && !!agent
  const item = 'flex h-11 cursor-default items-center gap-3 rounded-lg px-3 text-[13px] outline-none data-highlighted:bg-zinc-900/5 dark:data-highlighted:bg-white/10'
  return (
    <>
      <Fold open={!ask}>
        <div className={`grid gap-2 ${here && s.link ? 'grid-cols-3' : ''}`}>
          {here && s.link && <a data-link-open href={s.link} target="_blank" rel="noopener noreferrer" className={QUIET}><Words icon="open-out">{t('Open')}</Words></a>}
          {here && s.link && <button type="button" data-link-qr-open aria-expanded={qr} onClick={() => setQr(!qr)} className={QUIET}><Words icon="qr">{t('QR code')}</Words></button>}
          <Menu.Root modal={false} open={menu} onOpenChange={setMenu}>
            <Menu.Trigger ref={more} data-pop-more disabled={a.busy} aria-label={t('More for {title}', { title: s.title })} className={`${QUIET} data-popup-open:bg-zinc-900/[.09] dark:data-popup-open:bg-white/[.12]`}>{a.busy && !ask ? <Spinner /> : <Icon name="dots" className="size-5" />}{t('More')}</Menu.Trigger>
            <Menu.Portal container={uiBox()}>
              <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-[310]">
                <Menu.Popup data-pop-actions onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenu(false); more.current?.focus() } }}
                  className="w-56 origin-[var(--transform-origin)] rounded-xl border border-black/10 bg-white p-1 text-zinc-900 shadow-xl shadow-black/15 outline-none transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-[.97] data-ending-style:opacity-0 data-starting-style:scale-[.97] data-starting-style:opacity-0 motion-reduce:transition-none dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-100">
                  {here && <Menu.Item data-link-disable className={item} onClick={() => void a.toggle()}><Icon name={s.disabled ? 'eye' : 'eyeoff'} className="size-[18px]" />{s.disabled ? t('Enable') : t('Disable')}</Menu.Item>}
                  {canFix && <Menu.Item data-link-repair className={item} onClick={a.openRepair}><Icon name="build" className="size-[18px]" />{t('Ask {agent} for a fix', { agent })}</Menu.Item>}
                  {here && <Menu.Separator className="my-1 h-px bg-black/[.07] dark:bg-white/10" />}
                  <Menu.Item data-link-remove className={`${item} text-rose-700 dark:text-rose-300`} onClick={() => setAsk(true)}><Icon name="trash-simple" className="size-[18px]" />{t('Delete link')}</Menu.Item>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        </div>
      </Fold>
      <ConfirmRemove s={s} open={ask} busy={a.busy} cancel={() => { setAsk(false); more.current?.focus({ preventScroll: true }) }} remove={() => void a.remove()} />
      {a.error && <Oops>{a.error}</Oops>}
      <div ref={code}><Fold open={qr && !ask}><Qr s={s} /></Fold></div>
      <div ref={fix}>{canFix && a.repair !== 'closed' && <div className="pt-2"><RepairRequest a={a} cancel={a.cancelRepair} /></div>}</div>
    </>
  )
}

// ---------- home ----------
function Here({ c, s, made }: { c: Ctx; s: ShareRow; made: Made | null }) {
  return (
    <div data-pop-here={s.id} data-version={s.version} {...(made ? { 'data-link-made': '' } : {})}>
      <section className={`${CARD} p-3.5`}>
        <div className="mb-4 flex items-center gap-3">
          <Thumb c={c} at={s.scope.start} big dim={s.disabled} />
          <span className="min-w-0 flex-1"><span className="block break-words text-[15px] font-semibold leading-6">{made ? t('The link is ready') : t('This screen has a link')}</span><Line c={c} s={s} /><Status s={s} /></span>
        </div>
        <Main key={s.id} c={c} s={s} />
        <Looking c={c} s={s} />
      </section>
      {made && showsCode(made.review) && <p data-link-made-code className={`px-1 pt-2 leading-5 ${SMALL}`}>{t('They can also read its code.')}</p>}
      {made && troubleOf(made.review).length > 0 && <div className="pt-2"><Trouble review={made.review} on={startOf(s)} /></div>}
      <div className="pt-2"><Actions key={s.id} s={s} /></div>
    </div>
  )
}

/** Someone's version of a link, offered back. It is someone else's code, so it comes in only from here or on the user's word. */
function OfferRow({ s, o, go }: { s: ShareRow; o: LinkOffer; go: (slug: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [landed, setLanded] = useState<{ slug: string; missing: string[] } | null>(null)
  const ask = async (name: string) => {
    setBusy(true); setErr('')
    const r = await route(name, { on: s.id, id: o.id })
    setBusy(false)
    if (r.status !== 200) setErr(r.body.error || t('The session server answered {status}.', { status: r.status }))
    else if (name === 'offerDismiss') void loadList()
    else if (typeof r.body.slug === 'string') setLanded({ slug: r.body.slug, missing: Array.isArray(r.body.missing) ? r.body.missing : [] })
  }
  return (
    <li data-pop-offer={o.id} className={`${CARD} p-3.5`}>
      <p dir="auto" className="text-[13px] font-medium leading-5">{t('{who} offered a version of {title}', { who: o.name || o.login || t('Someone'), title: s.title })}</p>
      <p dir="auto" className={`truncate leading-5 ${SMALL}`}>{o.changed.length ? t('Changed {what}', { what: o.changed.join(', ') }) : o.message || ago(o.at)}</p>
      {landed && landed.missing.length > 0 && <p className={`leading-5 ${SMALL}`}>{t('It needs {what}: ask Claude to add them.', { what: landed.missing.join(', ') })}</p>}
      <div className="mt-2.5 flex gap-2">
        {landed ? <button type="button" data-pop-offer-go onClick={() => go(landed.slug)} className={`${QUIET} flex-1`}>{t('Open it')}</button>
          : <button type="button" data-pop-offer-take disabled={busy} onClick={() => void ask('offerTake')} className={`${QUIET} flex-1`}>{busy ? <Spinner /> : t('Bring in')}</button>}
        {o.link && <a href={o.link} target="_blank" rel="noreferrer" data-pop-offer-open aria-label={t('Open their link')} title={t('Open their link')} className={`${QUIET} w-11 shrink-0`}><Icon name="open-out" className="size-[18px]" /></a>}
        {!landed && <button type="button" data-pop-offer-dismiss disabled={busy} onClick={() => void ask('offerDismiss')} aria-label={t('Dismiss')} title={t('Dismiss')} className={`${QUIET} w-11 shrink-0`}><Icon name="x-simple" className="size-[18px]" /></button>}
      </div>
      {err && <Oops>{err}</Oops>}
    </li>
  )
}

const Go = ({ icon, n, children, ...rest }: { icon: string; n?: number; children: ReactNode; onClick: () => void } & Record<string, unknown>) => (
  <button type="button" {...rest} className="flex h-[52px] w-full items-center gap-3 rounded-xl px-2 text-start text-sm font-medium transition-colors hover:bg-zinc-900/[.04] dark:hover:bg-white/[.05]">
    <Icon name={icon} className="size-5 text-zinc-500 dark:text-zinc-400" /><span className="min-w-0 flex-1 truncate">{children}</span>{n != null && <span className="text-[13px] font-normal tabular-nums text-zinc-500 dark:text-zinc-400">{n}</span>}<Icon name="right" className="size-4 text-zinc-500 dark:text-zinc-400" />
  </button>
)
const Away = () => <p className="mb-2 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-900 dark:text-amber-100"><Icon name="warning" className="mt-0.5 size-4" /><span>{t('Can’t reach the share host. What is listed here is this Mac’s copy.')}</span></p>

// ---------- all the links ----------
const Cap = ({ children }: { children: ReactNode }) => <h3 className={`px-3.5 pb-1 pt-2 font-medium leading-5 ${SMALL}`}>{children}</h3>
/** A link in the list: its state is the dot, its words join as it opens in its place into the whole link. */
function Item({ c, s, open, toggle }: { c: Ctx; s: ShareRow; open: boolean; toggle: () => void }) {
  const row = useRef<HTMLLIElement>(null)
  useFollow(row, open)
  return (
    <li ref={row} data-link-row={s.id} data-version={s.version} {...(s.elsewhere ? { 'data-pop-elsewhere': s.id } : {})}>
      <section className={`rounded-2xl transition-colors duration-300 ${open ? 'bg-zinc-900/[.035] dark:bg-white/[.05]' : ''}`}>
        <button type="button" data-link-row-open aria-expanded={open} onClick={toggle} className="flex min-h-[72px] w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-start">
          <Thumb c={c} at={s.scope.start} dim={s.disabled} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2"><Dot s={s} /><span dir="auto" className="min-w-0 truncate text-sm font-semibold leading-5">{s.title}</span></span>
            <Line c={c} s={s} />
            <Fold open={open}><Status s={s} bare /></Fold>
          </span>
          <Icon name="chev" className={`size-4 text-zinc-500 transition-transform duration-300 motion-reduce:transition-none dark:text-zinc-400 ${open ? 'rotate-180' : ''}`} />
        </button>
        <Fold open={open}><div className="px-3.5 pb-3.5 pt-1.5"><Main c={c} s={s} /></div></Fold>
      </section>
      <Fold open={open}><div className="pb-2 pt-2"><Actions s={s} /></div></Fold>
    </li>
  )
}

function List({ c, shares, elsewhere, here, me, openId, setOpenId }: { c: Ctx; shares: ShareRow[]; elsewhere: ShareRow[]; here?: ShareRow; me?: string | null; openId: string; setOpenId: (id: string) => void }) {
  const rest = shares.filter(s => s !== here)
  const rows = (list: ShareRow[]) => <ul>{list.map(s => <Item key={s.id} c={c} s={s} open={openId === s.id} toggle={() => setOpenId(openId === s.id ? '' : s.id)} />)}</ul>
  return (
    <>
      {here && <section><Cap>{t('The screen in view')}</Cap>{rows([here])}</section>}
      {rest.length > 0 && <section><Cap>{here ? t('Your other links') : t('Your links')}</Cap>{rows(rest)}</section>}
      {elsewhere.length > 0 && <section data-pop-elsewhere-list><Cap>{t('In your other projects')}</Cap>{rows(elsewhere)}<p className={`px-3.5 pt-1 leading-5 ${SMALL}`}>{t('To change one, ask Claude in its project.')}</p></section>}
      {me && <a data-pop-me href={me} target="_blank" rel="noreferrer" className={`mt-1 inline-flex min-h-9 items-center gap-1.5 px-3.5 ${SMALL} hover:text-zinc-900 dark:hover:text-zinc-100`}>{t('All your links, from any browser')}<Icon name="open-out" className="size-3.5" /></a>}
    </>
  )
}

// ---------- a new link ----------
type Picks = { keys: string[]; start: string; setStart: (k: string) => void; set: (keys: string[]) => void; flip: (k: string) => void }
function usePicks(c: Ctx): Picks & { all: string[] } {
  const here = keyOf(c.proto, c.variant)
  const mine = c.protos.find(p => p.id === c.proto)
  const all = [...(mine ? [mine] : []), ...c.protos.filter(p => !p.archived && p !== mine)].flatMap(p => p.variants.map(v => keyOf(p.id, v.id)))
  const [picked, set] = useState<string[]>([here])
  const [start, setStart] = useState(here)
  const keys = all.filter(k => picked.includes(k))
  return { all, keys, start: keys.includes(start) ? start : keys[0] ?? '', setStart, set, flip: k => set(a => a.includes(k) ? a.filter(x => x !== k) : [...a, k]) }
}

const Tick = ({ on, half = false }: { on: boolean; half?: boolean }) => (
  <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-md transition-colors duration-150 ${on || half ? 'bg-proto-primary text-proto-primary-fg' : 'shadow-[inset_0_0_0_1.5px] shadow-zinc-400 dark:shadow-zinc-500'}`}>{on ? <Icon name="check-simple" className="size-3.5" /> : half ? <span className="h-0.5 w-2.5 rounded bg-current" /> : null}</span>
)

/** The other prototypes, each folded to one line; its variants come with their pictures. */
function Others({ c, p, list }: { c: Ctx; p: Picks; list: P[] }) {
  const [open, setOpen] = useState<string[]>([])
  const every = list.flatMap(x => x.variants.map(v => keyOf(x.id, v.id))), all = every.every(k => p.keys.includes(k))
  return (
    <div role="group" aria-label={t('Prototypes and variants')}>
      {list.length > 1 && <button type="button" data-link-everything onClick={() => p.set(all ? p.keys.filter(k => !every.includes(k)) : [...new Set([...p.keys, ...every])])} className="h-9 px-1 text-xs font-medium text-proto-primary-soft-fg">{all ? t('Clear these') : t('Add everything')}</button>}
      {list.map(x => {
        const mine = x.variants.map(v => keyOf(x.id, v.id)), n = mine.filter(k => p.keys.includes(k)).length, on = open.includes(x.id)
        return (
          <div key={x.id}>
            <div className="flex h-11 items-center gap-1">
              <button type="button" role="checkbox" data-link-proto={x.id} aria-checked={n && n < mine.length ? 'mixed' : n > 0} aria-label={t('All of {title}', { title: x.title })} onClick={() => p.set(n === mine.length ? p.keys.filter(k => !mine.includes(k)) : [...new Set([...p.keys, ...mine])])} className="grid size-10 shrink-0 place-items-center rounded-lg"><Tick on={n > 0 && n === mine.length} half={n > 0} /></button>
              <button type="button" aria-expanded={on} onClick={() => setOpen(o => on ? o.filter(i => i !== x.id) : [...o, x.id])} className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg pe-1 text-start text-[13px] font-medium">
                <span dir="auto" className="min-w-0 truncate">{x.title}</span><span dir="ltr" className="shrink-0 text-xs font-normal tabular-nums text-zinc-500 dark:text-zinc-400">{n ? `${n}/${mine.length}` : mine.length}</span>
                <Icon name="chev" className={`ms-auto size-4 text-zinc-500 transition-transform duration-300 motion-reduce:transition-none dark:text-zinc-400 ${on ? 'rotate-180' : ''}`} />
              </button>
            </div>
            <Fold open={on}><div className="ps-5">{x.variants.map(v => {
              const k = keyOf(x.id, v.id)
              return (
                <button key={k} type="button" role="checkbox" data-link-variant={k} aria-checked={p.keys.includes(k)} onClick={() => p.flip(k)} className="flex h-[60px] w-full items-center gap-2 rounded-lg pe-2 text-start text-[13px]">
                  <span className="grid size-10 shrink-0 place-items-center"><Tick on={p.keys.includes(k)} /></span><Thumb c={c} at={k} />
                  <span className="ms-1 shrink-0 tabular-nums text-zinc-500 dark:text-zinc-400">{variantLabel(x, v.id)}</span><span dir="auto" className="min-w-0 truncate">{v.name}</span>
                </button>
              )
            })}</div></Fold>
          </div>
        )
      })}
    </div>
  )
}

/** What the link opens on, once it holds more than one. */
function OpensOn({ c, p }: { c: Ctx; p: Picks }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <Menu.Root modal={false} open={open} onOpenChange={setOpen}>
      <Menu.Trigger ref={trigger} data-link-start className="flex h-11 w-full items-center gap-2 rounded-lg text-start text-[13px] font-medium"><Icon name="house" className="size-[18px] text-zinc-500 dark:text-zinc-400" />{t('Opens on')}<span className="min-w-0 flex-1 truncate text-end font-normal text-zinc-600 dark:text-zinc-300"><bdi>{p.start && nameOf(c, p.start)}</bdi></span><Icon name="chev" className="size-4 text-zinc-500 dark:text-zinc-400" /></Menu.Trigger>
      <Menu.Portal container={uiBox()}>
        <Menu.Positioner side="top" align="end" sideOffset={4} collisionPadding={12} className="z-[310]">
          <Menu.Popup onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); trigger.current?.focus() } }} className="max-h-72 w-64 overflow-y-auto rounded-xl border border-black/10 bg-white p-1 text-zinc-900 shadow-xl shadow-black/15 outline-none transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-100">
            <Menu.RadioGroup value={p.start} onValueChange={p.setStart}>{p.keys.map(k => (
              <Menu.RadioItem key={k} value={k} closeOnClick data-link-make-start={k} className="flex h-11 cursor-default items-center gap-2 rounded-lg px-3 text-[13px] outline-none data-highlighted:bg-zinc-900/5 dark:data-highlighted:bg-white/10"><span dir="auto" className="min-w-0 flex-1 truncate">{nameOf(c, k)}</span><Menu.RadioItemIndicator><Icon name="check-simple" className="size-4" /></Menu.RadioItemIndicator></Menu.RadioItem>
            ))}</Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

/** This prototype's variants as pictures, the one in view first; everything else is folded away. */
function PickScreens({ c, p, shares }: { c: Ctx; p: Picks; shares: ShareRow[] }) {
  const [others, setOthers] = useState(false)
  const mine = c.protos.find(x => x.id === c.proto)
  if (!mine) return null
  const here = keyOf(c.proto, c.variant)
  const vs = [...mine.variants].sort((a, b) => Number(b.id === c.variant) - Number(a.id === c.variant))
  const keys = vs.map(v => keyOf(mine.id, v.id)), extra = p.keys.filter(k => !keys.includes(k)), all = keys.every(k => p.keys.includes(k))
  const list = c.protos.filter(x => !x.archived && x !== mine)
  return (
    <>
      <div className="flex h-9 items-center gap-3">
        <span dir="auto" className={`min-w-0 flex-1 truncate ${SMALL}`}>{mine.title}</span>
        {keys.length > 1 && <button type="button" data-link-all onClick={() => p.set(all ? [here, ...extra] : [...keys, ...extra])} className="h-9 shrink-0 px-1 text-xs font-medium text-proto-primary-soft-fg">{all ? t('Keep only {label}', { label: `#${variantLabel(mine, c.variant)}` }) : t('Pick all')}</button>}
      </div>
      <div role="group" aria-label={mine.title} className={`grid gap-3 px-0.5 pt-1 ${upright(mine) ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {vs.map(v => {
          const k = keyOf(mine.id, v.id), on = p.keys.includes(k), linked = !!linkOf(shares, k), label = `#${variantLabel(mine, v.id)}`
          return (
            <button key={k} type="button" role="checkbox" data-link-variant={k} aria-checked={on} aria-label={`${label} ${v.name}${linked ? `, ${t('In a link')}` : ''}`} onClick={() => p.flip(k)} className={`${PRESS} min-w-0 rounded-2xl text-start`}>
              <span className={`relative block overflow-hidden rounded-2xl transition-shadow duration-200 ${on ? 'ring-[2.5px] ring-proto-primary' : 'ring-1 ring-black/10 dark:ring-white/15'}`}>
                <Preview path={c.pathOf(mine.id, v.id)} screen={mine.screen} dark={c.dark} className={`w-full ${upright(mine) ? 'aspect-[3/4.5]' : 'aspect-[16/10]'}`} />
                <span className="absolute bottom-2 end-2 rounded-lg bg-white p-0.5 dark:bg-zinc-900"><Tick on={on} /></span>
                {linked && <span data-link-linked title={t('In a link')} className="absolute bottom-2 start-2 grid size-6 place-items-center rounded-full bg-zinc-900/80 text-white"><Icon name="link-simple" className="size-3.5" /></span>}
              </span>
              <span className="mt-1.5 flex min-h-9 gap-1 text-xs leading-[18px]"><span className="shrink-0 text-zinc-500 dark:text-zinc-400">{label}</span><span dir="auto" className="line-clamp-2 h-fit min-w-0 break-words">{v.name}</span></span>
            </button>
          )
        })}
      </div>
      {list.length > 0 && (
        <>
          <button type="button" data-link-others aria-expanded={others} onClick={() => setOthers(!others)} className="mt-1 flex h-11 w-full items-center gap-2 rounded-lg text-start text-[13px] font-medium">
            <Icon name="plus" className="size-[18px] text-zinc-500 dark:text-zinc-400" /><span className="min-w-0 flex-1 truncate">{extra.length ? tn(extra.length, '{n} more from other prototypes', '{n} more from other prototypes') : t('Add from other prototypes')}</span><Icon name="chev" className={`size-4 text-zinc-500 transition-transform duration-300 motion-reduce:transition-none dark:text-zinc-400 ${others ? 'rotate-180' : ''}`} />
          </button>
          <Fold open={others}><Others c={c} p={p} list={list} /></Fold>
        </>
      )}
      <Fold open={p.keys.length > 1}><OpensOn c={c} p={p} /></Fold>
    </>
  )
}

/** The words viewers see first, folded to one line until wanted. */
function Message() {
  const { message } = useHeld()
  const [open, setOpen] = useState(!!message)
  return (
    <div>
      <button type="button" data-link-message-open aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-11 w-full items-center gap-2 rounded-lg text-start text-[13px] font-medium"><span className="min-w-0 flex-1 truncate">{t('Message for viewers')} <span className="font-normal text-zinc-500 dark:text-zinc-400">{t('(optional)')}</span></span><Icon name="chev" className={`size-4 text-zinc-500 transition-transform duration-300 motion-reduce:transition-none dark:text-zinc-400 ${open ? 'rotate-180' : ''}`} /></button>
      <Fold open={open}><div className="p-0.5"><MessageField value={message} onChange={m => hold({ message: m })} /></div></Fold>
    </div>
  )
}

function NewLink({ c, p, shares, show, onMade }: { c: Ctx; p: ReturnType<typeof usePicks>; shares: ShareRow[]; show: (s: ShareRow) => void; onMade: () => void }) {
  const { step } = useHeld()
  const busy = step?.phase === 'busy'
  const key = keyOf(c.proto, c.variant)
  // The same choice may already be out: say so and offer to go there, without standing in the way of another.
  const match = shares.find(s => onHost(s) && keysOf(s).length === p.keys.length && keysOf(s).every(k => p.keys.includes(k)))
  const last = useRef(match); if (match) last.current = match
  const picked = p.keys.join()
  useEffect(() => { if (held.step && held.step.phase !== 'busy') hold({ step: null }) }, [picked, p.start])
  // The scope as the CLI takes it, the start first: a prototype picked whole by its slug, so a big session stays short.
  const words = () => {
    const live = c.protos.filter(x => !x.archived)
    if (live.length > 1 && live.some(x => x.id === c.proto) && p.keys.length === p.all.length) return { scope: [p.start], all: true }
    const scope = [p.start]
    for (const x of c.protos) {
      const keys = x.variants.map(v => keyOf(x.id, v.id)).filter(k => p.keys.includes(k))
      if (keys.length && keys.length === x.variants.length) scope.push(x.id)
      else scope.push(...keys.filter(k => k !== p.start))
    }
    return { scope }
  }
  // The press is the yes to what the review notes; only what must not go out stops it.
  const create = async () => {
    if (!p.start || busy) return
    const said = held.message.trim().slice(0, MESSAGE_MAX)
    const protos = c.protos.map(x => ({ id: x.id, variants: x.variants.filter(v => p.keys.includes(keyOf(x.id, v.id))).map(v => v.id) })).filter(x => x.variants.length)
    hold({ step: { phase: 'busy' }, made: null })
    const r = await route('publish', { ...words(), ...(said ? { message: said } : {}), yes: true })
    if (r.status === 200 && r.body.ok) {
      const row: ShareRow = { title: '', version: 1, publishedAt: new Date().toISOString(), host: '', changed: false, ...r.body.share, scope: { protos, start: p.start }, link: r.body.link, comments: { total: 0, new: 0 } }
      hold({ step: null, message: '', made: { on: key, row, review: r.body.review } })
      onMade(); void loadList()
    } else if (r.status === 422) hold({ step: { phase: 'blocked', review: r.body.review } })
    else if (r.status === 409 && r.body.code === 'sign_in') { hold({ step: null }); signedOut() }
    else if (r.status === 409 && (r.body.code === 'pending' || r.body.code === 'banned')) { hold({ step: null }); notLetIn() }
    else if (r.status === 409 && (r.body.code === 'no_host' || r.body.code === 'no_token')) { hold({ step: null }); void loadList() }
    else hold({ step: failed(r) })
  }
  // What stops a share takes the button's place and the focus, since the button pressed is gone.
  const review = step?.phase === 'blocked' ? step.review : undefined
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (review) box.current?.focus() }, [review])
  const n = p.keys.length
  const [proto, variant] = p.start.split('/')
  return (
    <>
      {/* The fieldset is inside: one that scrolls itself doesn't give way to the button under it. */}
      <div data-share-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-2"><fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0"><PickScreens c={c} p={p} shares={shares} /><Message /></fieldset></div>
      <footer className="relative shrink-0 px-5 pb-3 pt-2 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-linear-to-t before:from-white before:to-transparent dark:before:from-zinc-900">
        {review ? (
          <div ref={box} tabIndex={-1} className="outline-none"><ReviewBox review={review} on={proto && variant ? { proto, variant } : undefined} capped><div className="flex justify-end"><button type="button" data-link-back onClick={() => hold({ step: null })} className={TEXT_BTN}>{t('Back')}</button></div></ReviewBox></div>
        ) : (
          <>
            <Fold open={!!match}><div className="pb-2.5"><div data-link-match className="flex h-12 items-center gap-2 rounded-2xl bg-zinc-900/[.045] pe-1 ps-4 dark:bg-white/[.07]"><span className="min-w-0 flex-1 truncate text-[13px]">{t('This choice already has a link')}</span><button type="button" data-link-show onClick={() => { if (last.current) show(last.current) }} className="h-10 shrink-0 rounded-xl px-3 text-[13px] font-semibold text-proto-primary-soft-fg hover:bg-proto-primary-soft">{t('Show it')}</button></div></div></Fold>
            {(step?.phase === 'down' || step?.phase === 'error') && <p role="alert" data-link-error className="mb-2.5 max-h-[30dvh] overflow-y-auto rounded-xl bg-rose-500/10 px-3 py-2 text-xs leading-5 text-rose-800 dark:text-rose-200">{step.phase === 'down' ? t('Can’t reach the share host. Ask Claude to share again (it starts the host), then retry.') : step.error}</p>}
            <button type="button" data-link-create disabled={!n || busy} aria-busy={busy} onClick={() => void create()} className={`${CTA} overflow-hidden ${n ? '' : 'opacity-45'}`}>
              <Swap at={busy ? 1 : 0} faces={[<><Icon name="link-simple" className="size-[18px]" /><bdi className="max-w-[min(17rem,62vw)] truncate">{n === 0 ? t('Pick at least one variant') : n === 1 ? t('Link to {label}', { label: nameOf(c, p.keys[0]) }) : tn(n, 'Create a link to {n} variant', 'Create a link to {n} variants')}</bdi></>, <><Spinner />{t('Building and uploading…')}</>]} />
            </button>
            <p className={`mt-2 text-center leading-5 ${SMALL}`}>{t('Anyone can view it. Comments need a sign-in.')}</p>
          </>
        )}
      </footer>
    </>
  )
}

// ---------- the panel ----------
/** Drawn anew for another variant, so what was picked on one never carries to the next. */
export const SharePanel = (p: PanelProps) => <Panel key={keyOf(p.proto, p.variant)} {...p} />

function Panel(p: PanelProps) {
  const { listed, listErr, loading, owner } = useSyncExternalStore(shareState.subscribe, shareState.get)
  const { made: last } = useHeld()
  const c: Ctx = { ...p, find: key => { const [id, v] = key.split('/'), x = p.protos.find(q => q.id === id), name = x?.variants.find(q => q.id === v)?.name; return x && name != null ? { p: x, name, label: variantLabel(x, v) } : null } }
  const picks = usePicks(c)
  const [at, setAt] = useState(0), [sub, setSub] = useState<'new' | 'all' | null>(null), [openId, setOpenId] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { void loadOwner(); void loadList() }, [])
  const key = keyOf(p.proto, p.variant)
  const shares = [...(listed?.shares ?? [])].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  const elsewhere = listed?.elsewhere ?? []
  const here = linkOf(shares, key)
  const made = last?.on === key ? last : null
  const home = made ? shares.find(s => s.id === made.row.id) ?? made.row : here
  const count = shares.length + elsewhere.length
  const out = mustSignIn(owner) || mustWait(owner)
  const offers = shares.flatMap(s => (s.offers ?? []).map(o => ({ s, o })))
  // A page turned to takes the focus, so Esc, Tab and a screen reader start there.
  const turn = (to: number) => { setAt(to); requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[data-share-title]')?.focus({ preventScroll: true })) }
  const go = (to: 'new' | 'all') => {
    // This screen alone already has a link: another starts from all of them.
    if (to === 'new') { const all = picks.all.filter(k => k.startsWith(`${p.proto}/`)); picks.set(all); picks.setStart(key) }
    setSub(to); setOpenId(''); turn(1)
  }
  const show = (s: ShareRow) => { if (s.id === home?.id) return turn(0); setSub('all'); setOpenId(s.id); turn(1) }
  const all = <Go data-share-all icon="link-simple" n={count} onClick={() => go('all')}>{t('All links')}</Go>
  const form = <NewLink c={c} p={picks} shares={shares} show={show} onMade={() => turn(0)} />
  const ready = !!listed?.host
  const title = at === 0 ? ready && !out && !home ? t('A link to this screen') : t('Share') : sub === 'new' ? t('New link') : t('All links')
  const LINE = 'border-t border-black/[.07] dark:border-white/10'
  return (
    <div ref={box} tabIndex={-1} data-share-panel className="flex min-h-0 flex-1 flex-col text-[13px] outline-none">
      <header className="flex shrink-0 items-center gap-1 px-3 pb-2 pt-1.5 sm:pt-3">
        {at > 0 && <button type="button" data-pop-back onClick={() => turn(0)} aria-label={t('Back')} className="grid size-10 shrink-0 place-items-center rounded-xl text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10"><Icon name="left" className="size-[18px]" /></button>}
        <span data-share-title tabIndex={-1} className={`min-w-0 flex-1 outline-none ${at ? '' : 'ps-2'}`}>{p.title(title, 'block truncate text-[17px] font-semibold leading-6')}{at === 0 && owner?.login && !out && <span className={`block truncate leading-4 ${SMALL}`}>{t('as {login}', { login: owner.login })}</span>}</span>
        {p.close}
      </header>
      {!listed && !listErr ? <p className={`flex items-center gap-2 px-5 py-6 ${SMALL}`}><Spinner />{t('Looking for the share host…')}</p>
        : !listed ? <div className="space-y-3 px-5 pb-4"><p data-link-error role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">{listErr}</p><Again busy={loading} onRetry={() => void loadList()} /></div>
        : !listed.host ? <div className="px-4 pb-4"><NoHost busy={loading} onRetry={() => void loadList()} cmd={listed.setup || 'proto share setup'} /></div>
        : (
          <Pages at={at} max={p.max}>{[
            out ? <div key="out" className="min-h-0 overflow-y-auto px-4 pb-3"><Gate signin={owner?.signin !== false} owner={owner} />{count > 0 && <nav className={`-mx-1 mt-3 pt-2 ${LINE}`}>{all}</nav>}</div>
              : home ? (
                <div key="home" data-share-scroll className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-2">
                  {listed.hostError && <Away />}
                  <Here key={home.id} c={c} s={home} made={made} />
                  {offers.length > 0 && <section data-pop-offers className="pt-3"><h3 className={`px-1 pb-1.5 font-medium ${SMALL}`}>{t('Offered back to you')}</h3><ul className="space-y-2">{offers.map(({ s, o }) => <OfferRow key={o.id} s={s} o={o} go={slug => { p.onClose(); location.assign(p.pathOf(slug, '')) }} />)}</ul></section>}
                  <nav className={`-mx-2 mt-3 pt-2 ${LINE}`}><Go data-pop-new-link icon="plus" onClick={() => go('new')}>{t('Make another link')}</Go>{all}</nav>
                </div>
              ) : <div key="first" className="contents">{listed.hostError && <div className="px-5"><Away /></div>}{form}{count > 0 && <nav className={`shrink-0 px-3 pt-1 ${LINE}`}>{all}</nav>}</div>,
            <div key="sub" className="contents">{sub === 'all' ? (
              <div data-share-scroll className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-3">
                {listed.hostError && <Away />}
                {count ? <List c={c} shares={shares} elsewhere={elsewhere} here={here} me={listed.me} openId={openId} setOpenId={setOpenId} /> : <p className={`py-10 text-center ${SMALL}`}>{t('No links from this session yet.')}</p>}
              </div>
            ) : sub === 'new' && home ? form : null}</div>,
          ]}</Pages>
        )}
    </div>
  )
}
