// The viewer's header: whose link this is and which prototype of it is shown (its title opens the
// list of the share's prototypes), a quiet hint on a wide screen, About, and who is looking: Sign
// in to comment, or the signed-in viewer's face and login with a
// menu to sign out. Little to do up here, so it stays small: 56 px, 48 px on a phone.
import { useState, type ReactNode, type RefObject } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Menu } from '@base-ui/react/menu'
import { LANG_NAMES, LANGS, lang, langChoice, rtl, setLangChoice, t, tn } from '../i18n'
import { ago } from '../ui'
import type { Proto } from '../shell'
import { Icon, card, iconBtn, popup, useClosable } from './ui'
import { Count } from './bar'
import { useTalk } from './comments'

export type Appearance = 'system' | 'light' | 'dark'
/** The signed-in viewer, as the host's api/me answers. mine: they own this link. */
export type Me = { provider?: 'google'; login: string; name: string | null; avatar: string | null; mine?: boolean }
/**
 * Who is looking. me: undefined until the host answers. signIn: where Sign in goes, or null when there
 * is no host to sign in to. report: sends "Report this link" to the host (true once it took it), or
 * null when there is no host (a share opened from a file).
 */
export type Account = { me: Me | null | undefined; comments: boolean; google: boolean; signIn: string | null; signOut: () => void; owner: string; sharer?: Me | null; report?: ((reason: string) => Promise<boolean>) | null }
type Facts = { owner: string; avatar?: string | null; version: number; updatedAt: string }
const dir = rtl ? 'rtl' : 'ltr'
const TINTS = ['bg-zinc-900 text-white dark:bg-white dark:text-zinc-900', 'bg-amber-500 text-white', 'bg-violet-500 text-white', 'bg-teal-500 text-white', 'bg-sky-500 text-white', 'bg-rose-500 text-white']
const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

export function Header({ protos, cur, choose, wide, facts, appearance, setAppearance, account, root, center }: {
  protos: Proto[]; cur: Proto; choose: (id: string) => void; wide: boolean; facts: Facts
  appearance: Appearance; setAppearance: (a: Appearance) => void; account: Account; root: RefObject<HTMLDivElement | null>
  /** In the middle of the header: the full view's device and zoom. The desk's hint gives way to it. */
  center?: ReactNode
}) {
  return (
    <header data-viewer-header dir={dir} className={`relative z-30 flex shrink-0 items-center gap-2.5 px-4 ${wide ? 'h-14' : 'h-12'}`}>
      <Protos protos={protos} cur={cur} choose={choose} compact={!wide} owner={facts.owner} avatar={facts.avatar ?? null} signed={!!account.sharer} updated={facts.updatedAt} root={root} mine={account.me?.mine === true} version={facts.version} />
      <div className="flex-1" />
      {center && <div data-header-center className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">{center}</div>}
      {wide && !center && <p className="hidden text-[12px] text-zinc-500 xl:block dark:text-zinc-400">{t('Arrow keys switch designs · drag to move · {key} scroll to zoom', { key: isMac ? '⌘' : 'Ctrl' })}</p>}
      {account.me?.mine ? <Yours root={root} /> : <Fork root={root} />}
      <Language root={root} />
      <About facts={facts} appearance={appearance} setAppearance={setAppearance} root={root} comments={account.comments} report={account.report ?? null} />
      <Who account={account} wide={wide} root={root} />
    </header>
  )
}

const markOf = (protos: Proto[], p: Proto) => ({ letter: (p.title.trim()[0] ?? '?').toUpperCase(), tint: TINTS[Math.max(0, protos.indexOf(p)) % TINTS.length] })

/** Available to signed-out viewers too, including on phones. */
function Language({ root }: { root: RefObject<HTMLDivElement | null> }) {
  const [open, setOpen] = useState(false)
  useClosable(open, setOpen)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger data-viewer-language className={`${iconBtn} shrink-0`} aria-label={t('Language')} title={`${t('Language')}: ${LANG_NAMES[lang]}`}><Icon name="translate" /></Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Positioner side="bottom" align={rtl ? 'start' : 'end'} sideOffset={4} className="z-50">
          <Popover.Popup dir={dir} className={`${popup} w-48`}>
            <Popover.Title className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{t('Language')}</Popover.Title>
            <div role="radiogroup" aria-label={t('Language')}>
              {(['auto', ...LANGS] as const).map(id => (
                <button key={id} data-viewer-lang={id} role="radio" aria-checked={langChoice === id} onClick={() => setLangChoice(id)}
                  className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-start text-[13px] hover:bg-zinc-900/[.04] dark:hover:bg-white/[.06]">
                  <span className="flex-1" lang={id === 'auto' ? undefined : id}><bdi>{id === 'auto' ? t('Browser language') : LANG_NAMES[id]}</bdi></span>
                  {langChoice === id && <Icon name="check" className="size-3.5 text-sky-500" />}
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** prtype.dev/me: every link of the owner's account, on the host's own name (<id>.<base> -> <base>/me; path mode is already on it). */
const meUrl = () => `${location.protocol}//${location.host.replace(/^[0-9a-hjkmnp-tv-z]{10}\./, '')}/me`
function Mark({ protos, p, small }: { protos: Proto[]; p: Proto; small?: boolean }) {
  const { letter, tint } = markOf(protos, p)
  return <span aria-hidden="true" className={`grid shrink-0 place-items-center font-semibold ${tint} ${small ? 'size-7 rounded-lg text-[12px]' : 'size-8 rounded-[10px] text-[13px]'}`}>{letter}</span>
}

/** The prototype shown, and with more than one in the share, the list of them all. */
function Protos({ protos, cur, choose, compact, owner, avatar, signed, updated, root, mine, version }: {
  protos: Proto[]; cur: Proto; choose: (id: string) => void; compact: boolean; owner: string; avatar: string | null; signed: boolean; updated: string; root: RefObject<HTMLDivElement | null>
  mine: boolean; version: number
}) {
  const talk = useTalk()
  const [open, setOpen] = useState(false)
  useClosable(open, setOpen)
  const many = protos.length > 1
  // A share written to a file before any host is set up has no owner name: then no "by" at all.
  const line = `${mine ? t('Your link · version {n}', { n: version }) : owner ? signed ? t('Shared by {owner} · read-only', { owner }) : t('by {owner} · read-only', { owner }) : t('Read-only')} · ${many ? tn(protos.length, '{n} prototype', '{n} prototypes') : tn(cur.variants.length, '{n} design', '{n} designs')}`
  const title = (
    <>
      <Mark protos={protos} p={cur} small={compact} />
      <span className="min-w-0 leading-tight">
        <span className="flex items-center gap-1 text-[14px] font-semibold">
          <bdi className="truncate">{cur.title}</bdi>
          {many && <span data-caret className={`inline-grid text-zinc-400 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}><Icon name="caret-down" className="size-3" /></span>}
        </span>
        {!compact && <span data-shared-by={signed ? owner : undefined} className="flex items-center gap-1 truncate text-[12px] text-zinc-500 dark:text-zinc-400">{signed ? <Face me={{ login: owner, name: null, avatar }} size="size-3.5 text-[8px]" /> : <Icon name="eye" className="size-3" />}{line}</span>}
      </span>
    </>
  )
  if (!many) return <div className="flex min-w-0 items-center gap-2.5 py-1">{title}</div>
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger data-proto-switch aria-label={t('{title}, {n} prototypes on this link. Switch prototype', { title: cur.title, n: protos.length })}
        className="-ms-1.5 flex min-w-0 items-center gap-2.5 rounded-xl py-1 ps-1.5 pe-2 text-start transition-colors hover:bg-zinc-900/5 data-[popup-open]:bg-zinc-900/5 motion-reduce:transition-none dark:hover:bg-white/[.07] dark:data-[popup-open]:bg-white/[.07]">
        {title}
      </Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Positioner side="bottom" align={rtl ? 'end' : 'start'} sideOffset={6} className="z-50">
          <Popover.Popup dir={dir} className={`${popup} w-[min(320px,calc(100vw-24px))]`}>
            <Popover.Title className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{owner ? t('Shared with you by {owner}', { owner }) : t('Shared with you')}</Popover.Title>
            {protos.map(p => {
              const on = p.id === cur.id
              return (
                <button key={p.id} data-proto-row={p.id} aria-current={on || undefined} onClick={() => { setOpen(false); if (!on) choose(p.id) }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-start ${on ? 'bg-sky-500/10' : 'hover:bg-zinc-900/[.04] dark:hover:bg-white/[.06]'}`}>
                  <Mark protos={protos} p={p} small />
                  <span className="min-w-0 flex-1 leading-tight">
                    <bdi className={`block truncate text-[13px] ${on ? 'font-semibold' : ''}`}>{p.title}</bdi>
                    <span className="block truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">{tn(p.variants.length, '{n} design', '{n} designs')} · {t('updated {when}', { when: ago(Date.parse(updated)) })}</span>
                  </span>
                  <Count n={talk.notes.filter(c => c.variant.startsWith(`${p.id}/`)).length} />
                  {on && <Icon name="check" className="size-3.5 text-sky-500" />}
                </button>
              )
            })}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/**
 * About this link: who shared it, when, which version, that it is read-only, and this viewer's theme.
 * At its foot, quietly, Report this link: a short reason the host's maintainer reads.
 */
function About({ facts, appearance, setAppearance, root, comments, report }: { facts: Facts; appearance: Appearance; setAppearance: (a: Appearance) => void; root: RefObject<HTMLDivElement | null>; comments: boolean; report: ((reason: string) => Promise<boolean>) | null }) {
  const [open, setOpen] = useState(false)
  useClosable(open, setOpen)
  const rows: [string, string][] = [
    ...(facts.owner ? [[t('Shared by'), facts.owner] as [string, string]] : []),
    [t('Updated'), `${ago(Date.parse(facts.updatedAt))} · ${t('version {n}', { n: facts.version })}`],
  ]
  const themes: [Appearance, string][] = [['system', t('System')], ['light', t('Light')], ['dark', t('Dark')]]
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={iconBtn} aria-label={t('About this link')} title={t('About this link')}><Icon name="info" /></Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Positioner side="bottom" align={rtl ? 'start' : 'end'} sideOffset={4} className="z-50">
          <Popover.Popup dir={dir} className={`${card} w-[min(340px,calc(100vw-32px))] origin-[var(--transform-origin)] p-4 shadow-2xl outline-none transition-[opacity,scale] duration-150 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 motion-reduce:transition-none`}>
            <div className="flex items-start justify-between">
              <Popover.Title className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t('About this link')}</Popover.Title>
              <Popover.Close className={iconBtn} aria-label={t('Close')}><Icon name="x" /></Popover.Close>
            </div>
            <dl className="mt-2 space-y-2 text-[13px]">
              {rows.map(([k, val]) => (
                <div key={k} className="flex justify-between gap-4"><dt className="text-zinc-500">{k}</dt><dd className="text-end text-zinc-900 dark:text-zinc-100">{val}</dd></div>
              ))}
            </dl>
            <p className="mt-3 rounded-lg bg-zinc-900/[.04] p-2.5 text-[12px] leading-snug text-zinc-600 dark:bg-white/[.05] dark:text-zinc-400">
              {facts.owner ? t('This is a read-only copy that {owner} shared. Nothing you do here changes it.', { owner: facts.owner }) : t('This is a read-only copy. Nothing you do here changes it.')}
              {comments && <> {t('Comments go to {owner}, who may pass them to an AI assistant. Everyone with this link sees your name and comments.', { owner: facts.owner || t('the owner') })}</>}
            </p>
            <div className="mt-3 flex items-center justify-between gap-3 text-[13px]">
              <span className="text-zinc-500">{t('Theme')}</span>
              <div role="radiogroup" aria-label={t('Theme')} className="flex rounded-lg bg-zinc-900/5 p-0.5 dark:bg-white/10">
                {themes.map(([id, name]) => (
                  <button key={id} role="radio" aria-checked={appearance === id} onClick={() => setAppearance(id)}
                    className={`h-7 rounded-md px-2.5 text-[12px] font-medium ${appearance === id ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100' : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'}`}>{name}</button>
                ))}
              </div>
            </div>
            {report && <Report report={report} />}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/**
 * Fork: what to tell an agent to keep working on this on your own machine. Only where the page carries
 * its source (the owner can leave it out, and an older link has none) and has a link to name (not a
 * file opened from disk).
 */
function Fork({ root }: { root: RefObject<HTMLDivElement | null> }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  useClosable(open, setOpen)
  const [forkable] = useState(() => /^https?:$/.test(location.protocol) && !!document.getElementById('proto-source'))
  if (!forkable) return null
  const command = `/prototype fork ${location.origin}${location.pathname}`
  const copy = () => navigator.clipboard.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) }, () => {})
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger data-fork className={iconBtn} aria-label={t('Fork this prototype')} title={t('Fork this prototype')}><Icon name="git-fork" /></Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Positioner side="bottom" align={rtl ? 'start' : 'end'} sideOffset={4} className="z-50">
          <Popover.Popup data-fork-popup dir={dir} className={`${card} w-[min(340px,calc(100vw-32px))] origin-[var(--transform-origin)] p-4 shadow-2xl outline-none transition-[opacity,scale] duration-150 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 motion-reduce:transition-none`}>
            <div className="flex items-start justify-between">
              <Popover.Title className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t('Fork this prototype')}</Popover.Title>
              <Popover.Close className={iconBtn} aria-label={t('Close')}><Icon name="x" /></Popover.Close>
            </div>
            <p className="mt-1 text-[13px] leading-snug text-zinc-600 dark:text-zinc-400">{t('Keep working on your own copy, on your machine. Paste this into Claude Code in your project. You can offer your version back later.')}</p>
            <div className="mt-3 flex items-center gap-1 rounded-lg bg-zinc-900/[.04] py-1 ps-2.5 pe-1 dark:bg-white/[.06]">
              <code data-fork-command dir="ltr" className="min-w-0 flex-1 truncate font-mono text-[12px] text-zinc-800 dark:text-zinc-200">{command}</code>
              <button type="button" data-fork-copy onClick={() => void copy()} className={iconBtn} aria-label={copied ? t('Copied') : t('Copy')} title={copied ? t('Copied') : t('Copy')}><Icon name={copied ? 'check' : 'copy-simple'} /></button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/**
 * The owner on their own link: nothing here changes it (the page holds no source to edit, and this
 * origin runs the shared page's scripts, so it never acts as the owner). Changing it happens where it
 * was made: the command reopens that session in Claude Code, and an update brings it back here.
 */
function Yours({ root }: { root: RefObject<HTMLDivElement | null> }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  useClosable(open, setOpen)
  const [link] = useState(() => /^https?:$/.test(location.protocol) ? `${location.origin}${location.pathname}` : '')
  if (!link) return null
  const command = `/prototype edit ${link}`
  // The owner's page for every link sits on the host's own name: <id>.<base> -> <base>/me; path mode is already on it.
  const me = meUrl()
  const copy = () => navigator.clipboard.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) }, () => {})
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger data-yours className={iconBtn} aria-label={t('Edit your prototype')} title={t('Edit your prototype')}><Icon name="pencil" /></Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Positioner side="bottom" align={rtl ? 'start' : 'end'} sideOffset={4} className="z-50">
          <Popover.Popup data-yours-popup dir={dir} className={`${card} w-[min(340px,calc(100vw-32px))] origin-[var(--transform-origin)] p-4 shadow-2xl outline-none transition-[opacity,scale] duration-150 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 motion-reduce:transition-none`}>
            <div className="flex items-start justify-between">
              <Popover.Title className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t('Edit your prototype')}</Popover.Title>
              <Popover.Close className={iconBtn} aria-label={t('Close')}><Icon name="x" /></Popover.Close>
            </div>
            <p className="mt-1 text-[13px] leading-snug text-zinc-600 dark:text-zinc-400">{t('This page is a copy, so it can’t change. Paste this into Claude Code on the Mac you shared from: it reopens the prototype there.')}</p>
            <div className="mt-3 flex items-center gap-1 rounded-lg bg-zinc-900/[.04] py-1 ps-2.5 pe-1 dark:bg-white/[.06]">
              <code data-yours-command dir="ltr" className="min-w-0 flex-1 truncate font-mono text-[12px] text-zinc-800 dark:text-zinc-200">{command}</code>
              <button type="button" data-yours-copy onClick={() => void copy()} className={iconBtn} aria-label={copied ? t('Copied') : t('Copy')} title={copied ? t('Copied') : t('Copy')}><Icon name={copied ? 'check' : 'copy-simple'} /></button>
            </div>
            <p className="mt-3 text-[12px] leading-snug text-zinc-500 dark:text-zinc-400">{t('Ask for your changes there. When you say so, Claude updates this link: same address, comments kept.')}</p>
            {me && <a data-yours-me href={me} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white">{t('Manage it on {where}', { where: me.replace(/^https?:\/\//, '') })}<Icon name="open-out" className="size-3.5" /></a>}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

const REASON_MAX = 500

/** "Report this link": a text link that opens a short reason, sent once. */
function Report({ report }: { report: (reason: string) => Promise<boolean> }) {
  const [step, setStep] = useState<'closed' | 'open' | 'busy' | 'sent' | 'failed'>('closed')
  const [reason, setReason] = useState('')
  const quiet = 'inline-flex items-center gap-1.5 text-[12px] text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
  if (step === 'sent') return <p role="status" data-report-sent className="mt-3 border-t border-black/[.06] pt-3 text-[12px] text-zinc-500 dark:border-white/10 dark:text-zinc-400">{t('Thanks. The host’s maintainer will look at this link.')}</p>
  if (step === 'closed') return (
    <div className="mt-3 border-t border-black/[.06] pt-3 dark:border-white/10">
      <button type="button" data-report onClick={() => setStep('open')} className={quiet}><Icon name="flag" className="size-3.5" />{t('Report this link')}</button>
    </div>
  )
  const send = async () => {
    if (!reason.trim()) return
    setStep('busy')
    setStep(await report(reason.trim()).catch(() => false) ? 'sent' : 'failed')
  }
  return (
    <div data-report-form className="mt-3 space-y-2 border-t border-black/[.06] pt-3 dark:border-white/10">
      <label className="block text-[12px] font-medium text-zinc-700 dark:text-zinc-300" htmlFor="proto-report">{t('What is wrong with this link?')}</label>
      <textarea id="proto-report" dir="auto" rows={3} maxLength={REASON_MAX} value={reason} onChange={e => setReason(e.target.value)} autoFocus
        placeholder={t('For example: phishing, malware, someone else’s private work')}
        className="block w-full resize-none rounded-lg bg-zinc-900/[.04] px-2.5 py-2 text-[13px] text-zinc-900 outline-none placeholder:text-zinc-400 focus-visible:ring-2 focus-visible:ring-sky-500/50 dark:bg-white/[.06] dark:text-zinc-100" />
      {step === 'failed' && <p role="alert" className="text-[12px] text-rose-600 dark:text-rose-400">{t('Couldn’t send the report. Try again in a while.')}</p>}
      <div className="flex items-center justify-end gap-3">
        <button type="button" onClick={() => { setStep('closed'); setReason('') }} className={quiet}>{t('Cancel')}</button>
        <button type="button" data-report-send disabled={!reason.trim() || step === 'busy'} onClick={() => void send()}
          className="h-7 rounded-md bg-zinc-900 px-3 text-[12px] font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">{t('Send report')}</button>
      </div>
    </div>
  )
}

/** Signed out, with comments on: Sign in. Signed in: their face and login, and a menu to sign out. */
function Who({ account, wide, root }: { account: Account; wide: boolean; root: RefObject<HTMLDivElement | null> }) {
  const { me, google, comments, signIn, signOut } = account
  const [open, setOpen] = useState(false)
  useClosable(open, setOpen)
  if (me === undefined) return null
  if (!me) {
    if (!signIn) return null
    // Without GitHub set up for this link the button stays, switched off, and says why.
    if (!comments) return (
      <span title={t("Comments aren't set up for this link yet")} className="inline-flex shrink-0">
        <button type="button" data-signin disabled aria-label={`${t('Sign in with GitHub')}. ${t("Comments aren't set up for this link yet")}`}
          className="inline-flex h-8 cursor-not-allowed items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-zinc-400 ring-1 ring-inset ring-black/[.06] dark:text-zinc-500 dark:ring-white/[.08]">
          <Icon name="github" className="size-4" />{wide && <span>{t('Sign in with GitHub')}</span>}
        </button>
      </span>
    )
    const label = google ? t('Sign in') : t('Sign in with GitHub')
    return (
      <a data-signin href={signIn} aria-label={label}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-zinc-700 ring-1 ring-inset ring-black/[.08] hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-200 dark:ring-white/10 dark:hover:bg-white/10 dark:hover:text-white">
        <Icon name={google ? 'userCircle' : 'github'} className="size-4" />{wide && <span>{label}</span>}
      </a>
    )
  }
  const label = viewerName(me)
  const row = 'flex h-9 w-full cursor-default items-center gap-2.5 rounded-lg px-2.5 text-start text-[13px] text-zinc-700 outline-none data-[highlighted]:bg-zinc-900/[.05] dark:text-zinc-300 dark:data-[highlighted]:bg-white/[.07]'
  return (
    <Menu.Root modal={false} open={open} onOpenChange={setOpen}>
      <Menu.Trigger data-account aria-label={t('Signed in as {login}', { login: label })}
        className="-me-1.5 flex h-9 shrink-0 items-center gap-2 rounded-full py-1 ps-1 pe-1 text-[13px] font-medium hover:bg-zinc-900/5 data-[popup-open]:bg-zinc-900/5 sm:pe-2.5 dark:hover:bg-white/[.07] dark:data-[popup-open]:bg-white/[.07]">
        <Face me={me} size="size-7 text-[12px]" />
        <span dir="auto" className={wide ? 'max-w-[140px] truncate' : 'sr-only'}>{label}</span>
      </Menu.Trigger>
      <Menu.Portal container={root}>
        <Menu.Positioner side="bottom" align={rtl ? 'start' : 'end'} sideOffset={6} collisionPadding={8} className="z-50 outline-none">
          <Menu.Popup data-account-menu dir={dir} className={`${popup} w-64`} finalFocus={type => type === 'keyboard'}>
            <div className="flex items-center gap-2.5 px-2.5 pt-2 pb-2.5">
              <Face me={me} size="size-9 text-[14px]" />
              <span className="min-w-0 leading-tight">
                <span dir="auto" className="block truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{me.name || me.login}</span>
                <span className="mt-0.5 flex items-center gap-1 text-[12px] text-zinc-500 dark:text-zinc-400"><Icon name={me.provider ?? 'github'} className="size-3.5" />{me.provider === 'google' ? t('Signed in with Google') : t('Signed in with GitHub')}</span>
              </span>
            </div>
            <Menu.Separator className="mx-2 my-1 h-px bg-black/[.06] dark:bg-white/10" />
            {me.mine && (
              <Menu.Item data-account-me onClick={() => window.open(meUrl(), '_blank', 'noopener,noreferrer')} className={row}>
                <Icon name="link" className="size-4 text-zinc-500 dark:text-zinc-400" /><span className="flex-1">{t('Your links')}</span><Icon name="open-out" className="size-3.5 text-zinc-400" />
              </Menu.Item>
            )}
            <Menu.Item data-signout onClick={signOut} className={row}>
              <Icon name="sign-out" className="size-4 text-zinc-500 rtl:-scale-x-100 dark:text-zinc-400" />{t('Sign out')}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

const viewerName = (me: Me) => (me.provider === 'google' && me.name) || me.login

/** A viewer's picture or initial. */
function Face({ me, size }: { me: Me; size: string }) {
  const cls = `${size} shrink-0 rounded-full bg-zinc-200 ring-1 ring-black/[.06] dark:bg-zinc-800 dark:ring-white/10`
  const [broken, setBroken] = useState<string | null>(null)
  return me.avatar && broken !== me.avatar
    ? <img data-face src={me.avatar} alt="" referrerPolicy="no-referrer" className={cls} onError={() => setBroken(me.avatar)} />
    : <span data-face aria-hidden="true" className={`${cls} grid place-items-center font-semibold text-zinc-600 dark:text-zinc-300`}>{(viewerName(me)[0] ?? '?').toUpperCase()}</span>
}
