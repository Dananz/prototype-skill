// The viewer: what a share link opens (decision 19; the reference is viewer-board/C in session
// f64ced15). Not the owner's shell: no sidebar, decisions, stars, agent status, settings or device
// views, only the shared designs. A header with the share's prototypes and About; on a wide screen
// the desk of every design of the chosen prototype with the bar under it, on a phone one design and
// the switcher. Designs are mounted with the stack's own mount, so each runs exactly as in the
// session, tweaks at their defaults. A design open full size runs in a frame of this same page at a
// device's size (full.tsx); that frame is this page too, opened with ?frame=, and draws only the
// design (framed.tsx). Who is looking comes from the host (api/config, api/me): Sign in,
// or the signed-in viewer at the top right. Comments (comments.tsx, pins.tsx): the bar's second row,
// which grows into the comments of the design in view, pins on the designs, counts on the labels.
import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import type { Design, Proto, Session, Variant } from '../shell'
import { Ph } from '../tree/row'
import { shareInfo, shareScope } from '../mode'
import { lang, rtl, t } from '../i18n'
import { numberOf } from '../variants'
import { Bar } from './bar'
import { Desk } from './desk'
import { Full } from './full'
import { Header, type Account, type Appearance, type Me } from './header'
import { Phone } from './phone'
import { DeviceMenu, clampZoom, loadDevice, saveDevice, type Device } from './device'
import { createFramed, frameKey, frameMsg, holdZoom, navigationKey, zoomKey } from './framed'
import { Face, TalkCtx, hosted, useNotes, type Note, type OwnerMessage, type Placing, type Talk } from './comments'
import { Icon, MountsCtx, closePopups, face, makeStore, presence, surface, usePresence, type Api, type Mounts, type Screen } from './ui'

type Mount = (el: HTMLElement, component: unknown) => () => void
const THEME_KEY = 'proto-theme'

function useWide() {
  const [w, setW] = useState(() => window.innerWidth)
  useEffect(() => {
    const on = () => setW(window.innerWidth)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return w >= 640
}

/** This viewer's theme: System, Light or Dark, kept in this browser. `?theme=` wins for the page (screenshots). */
function useAppearance() {
  const asked = new URLSearchParams(location.search).get('theme')
  const [appearance, set] = useState<Appearance>(() => {
    try { const v = localStorage.getItem(THEME_KEY); if (v === 'light' || v === 'dark') return v } catch { /* private mode */ }
    return 'system'
  })
  const system = matchMedia('(prefers-color-scheme: dark)')
  const [sysDark, setSysDark] = useState(system.matches)
  useEffect(() => {
    const on = (e: MediaQueryListEvent) => setSysDark(e.matches)
    system.addEventListener('change', on)
    return () => system.removeEventListener('change', on)
  }, [system])
  const dark = asked === 'dark' || asked === 'light' ? asked === 'dark' : appearance === 'system' ? sysDark : appearance === 'dark'
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])
  const setAppearance = (a: Appearance) => {
    set(a)
    try { if (a === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, a) } catch { /* this load only */ }
  }
  return { appearance, setAppearance, dark }
}

/** Where Sign in starts: the share's own `_in/start` (at /s/<id>/ in path mode, else at
 *  the root), which sends the viewer on to the apex and brings them back to `back`. None from disk. */
function signInUrl(hash = location.hash): string | null {
  if (!/^https?:$/.test(location.protocol)) return null
  const base = location.pathname.match(/^\/s\/[a-z0-9]+\//)?.[0] ?? '/'
  const language = new URLSearchParams(location.search).has('lang') ? `?lang=${lang}` : ''
  return `${location.origin}${base}_in/start?back=${encodeURIComponent(location.pathname + language + hash)}&lang=${lang}`
}

const ask = (path: string, init?: RequestInit) => fetch(path, { ...init, headers: { 'X-Proto': '1' }, cache: 'no-store' })
  .then(r => (r.ok ? r.json() : Promise.reject(r.status)))

/** Whether comments are on for this link, who is signed in, and who shared it: asked of the host once, at start. */
function useAccount(): Account & { message: string } {
  const [google, setGoogle] = useState(false)
  const [comments, setComments] = useState(false)
  const [owner, setOwner] = useState('')
  const [sharer, setSharer] = useState<Me | null>(null)
  const [message, setMessage] = useState('')
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [signIn] = useState(signInUrl)
  useEffect(() => {
    if (!/^https?:$/.test(location.protocol)) return setMe(null)
    ask('api/config').then(c => { setGoogle(c?.google === true); setComments(c?.comments === true); if (typeof c?.owner === 'string') setOwner(c.owner) }, () => {})
    ask('api/me').then(m => setMe(m && typeof m.login === 'string' ? m : null), () => setMe(null))
    // The owner's GitHub name and picture, and their message for viewers (a host before them has neither).
    ask('api/state').then(s => {
      const o = s?.owner
      if (o && typeof o.login === 'string' && o.login) setSharer({ login: o.login, name: typeof o.name === 'string' ? o.name : null, avatar: typeof o.avatar === 'string' ? o.avatar : null })
      if (typeof s?.message === 'string') setMessage(s.message.trim())
    }, () => {})
  }, [])
  const signOut = () => { void ask('api/signout', { method: 'POST' }).catch(() => {}).finally(() => setMe(null)) }
  // "Report this link": one row for the host's maintainer; the host takes 5 an hour from one place.
  const report = hosted ? (reason: string) => fetch('api/report', { method: 'POST', headers: { 'X-Proto': '1', 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ reason }) }).then(r => r.ok, () => false) : null
  return { me, comments, google, signIn, signOut, owner: sharer?.login || owner, sharer, message, report }
}

/**
 * Who is in the link: a signed-in viewer tells the host where they are (api/here), once a minute
 * while the page is in view and as it comes back into view; never more than once in 50 seconds.
 */
function usePresencePing(me: Me | null | undefined, route: string) {
  const at = useRef({ route, last: 0 })
  at.current.route = route
  useEffect(() => {
    if (!me || !hosted) return
    const ping = () => {
      if (document.visibilityState !== 'visible' || Date.now() - at.current.last < 50_000) return
      at.current.last = Date.now()
      void fetch('api/here', { method: 'POST', headers: { 'X-Proto': '1', 'content-type': 'application/json' }, body: JSON.stringify({ route: at.current.route }), cache: 'no-store' }).catch(() => {})
    }
    ping()
    const tick = window.setInterval(ping, 60_000)
    const back = () => { if (document.visibilityState === 'visible') ping() }
    window.addEventListener('focus', ping)
    document.addEventListener('visibilitychange', back)
    return () => { clearInterval(tick); window.removeEventListener('focus', ping); document.removeEventListener('visibilitychange', back) }
  }, [me])
}

/** The owner's message, open on the first visit and folded once read (then it sits atop the comments), per link and message in this browser. */
function useMessageRead(text: string) {
  const key = `proto-message:${location.pathname}:${text.length}:${[...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)}`
  const [read, setRead] = useState(() => { try { return localStorage.getItem(key) === '1' } catch { return false } })
  useEffect(() => { try { setRead(localStorage.getItem(key) === '1') } catch { /* private mode */ } }, [key])
  const fold = () => { setRead(true); try { localStorage.setItem(key, '1') } catch { /* this load only */ } }
  return { read, fold }
}

/** Whether a popup of the viewer's own is open (Base UI marks its trigger). */
const popupOpen = (root: HTMLElement | null) => !!root?.querySelector('[data-popup-open]')

/** A flag outside React that main.ts raises when the host has a newer version. */
function makeFlag() {
  let on = false
  const subs = new Set<() => void>()
  return { get: () => on, raise: () => { if (!on) { on = true; subs.forEach(f => f()) } }, sub: (f: () => void) => { subs.add(f); return () => { subs.delete(f) } } }
}
type Flag = ReturnType<typeof makeFlag>

const screensOf = (p: Proto): Screen[] => p.variants.map((v, k) => ({ key: `${p.id}/${v.id}`, n: numberOf(v.id) || k + 1, name: v.name, v }))
/** The screen this page's address names: `#/<prototype>/<variant>`, or `#/<prototype>` for its desk.
 *  Empty parts when it names nothing in the share. */
function linkedScreen(protos: Proto[]): [string, string] {
  const parts = location.hash.startsWith('#/') ? location.hash.slice(2).split('/') : []
  const [id, v] = parts.map(x => { try { return decodeURIComponent(x) } catch { return '' } })
  const p = protos.find(x => x.id === id)
  return p ? [p.id, p.variants.some(x => x.id === v) ? v : ''] : ['', '']
}
const hashOf = (route: string) => `#/${route.split('/').map(encodeURIComponent).join('/')}`

function Viewer({ protos, newer, designs }: { protos: Proto[]; newer: Flag; designs: Design[] }) {
  const wide = useWide()
  const root = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const [store] = useState(makeStore)
  const { appearance, setAppearance, dark } = useAppearance()
  const account = useAccount()
  // A link to one screen (its address's #/route) starts there, open full size on a wide screen.
  const [linked] = useState(() => linkedScreen(protos))
  const [start] = useState(() => linked[0] ? linked : (shareScope?.start ?? '').split('/'))
  const [protoId, setProtoId] = useState(() => protos.some(p => p.id === start[0]) ? start[0] : protos[0].id)
  const proto = protos.find(p => p.id === protoId) ?? protos[0]
  const screens = screensOf(proto)
  const [sel, setSel] = useState(() => `${start[0]}/${start[1]}`)
  const i = Math.max(0, screens.findIndex(s => s.key === sel))
  const cur = screens[i]
  const size: [number, number] = proto.kind === 'phone' ? proto.screen : [1200, 750]
  // A prototype chosen in the header starts on its first design.
  useEffect(() => { if (!screens.some(s => s.key === sel)) setSel(screens[0].key) })
  const isNewer = useSyncExternalStore(newer.sub, newer.get)
  const facts = { owner: account.sharer?.login || (shareInfo?.owner ?? ''), avatar: account.sharer?.avatar ?? null, version: shareInfo?.version ?? 1, updatedAt: shareInfo?.updatedAt ?? new Date().toISOString() }
  const bar = useRef<HTMLDivElement>(null)
  // A <Go to> link in a shared screen (adapters/go.react.ts) walks to that screen of the share: the
  // option its design shows, else its first; a screen not in the share stays put.
  const goTo = useRef<(route: string) => void>(() => {})
  goTo.current = route => { setProtoId(route.split('/')[0]); if (wide) openDesign(route); else setSel(route) }
  useEffect(() => {
    const on = (e: Event) => {
      const to = String((e as CustomEvent).detail?.to ?? ''), p = protos.find(x => x.id === to)
      const route = designs.flatMap(d => d.flows.flatMap(f => f.screens)).find(x => x.split('/')[0] === to) ?? (p?.variants[0] ? `${to}/${p.variants[0].id}` : '')
      if (route && p?.variants.some(v => v.id === route.split('/')[1])) goTo.current(route)
    }
    addEventListener('proto:go', on)
    return () => removeEventListener('proto:go', on)
  }, [designs, protos])

  // A design opened full size from the desk, and whether it is on its way back into its preview.
  const [open, setOpen] = useState<string | null>(() => wide && linked[1] ? linked.join('/') : null)
  const [closing, setClosing] = useState(false)
  const full = wide && open !== null
  const openDesign = (key: string) => { setSel(key); setOpen(key); setClosing(false) }
  const back = () => { if (open && !closing) setClosing(true) }
  const closed = () => {
    const key = open
    setOpen(null); setClosing(false)
    if (key) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-board="${CSS.escape(key)}"] [data-frame]`)?.focus({ preventScroll: true }))
  }
  // The device and zoom of the design open full size, this viewer's own (kept in this browser), and
  // the zoom it is drawn at now (Fit's own while zoom is 0).
  const [device, setDevice] = useState<Device>(loadDevice)
  const [shown, setShown] = useState({ z: 1, fit: 1 })
  const [menu, setMenu] = useState(false)
  // The device and zoom sit in the middle of the header while a design is open, coming and going softly.
  const devOn = usePresence(full && !closing)
  const patch = (d: Partial<Device>) => setDevice(was => { const n = { ...was, ...d }; saveDevice(n); return n })
  // A phone turned here is that prototype's: another one opens as it was designed.
  useEffect(() => { setDevice(was => (was.turn ? { ...was, turn: false } : was)) }, [proto?.id])
  // The zoom last asked for, ahead of the render that draws it: a fast wheel or pinch sends several
  // steps between two renders, and each builds on the one before.
  const at = useRef(shown)
  useEffect(() => { at.current = shown }, [shown])
  const zoomBy = (f: number) => {
    const zoom = clampZoom(at.current.z * 100 * f, at.current.fit * 100)
    at.current = { ...at.current, z: zoom ? zoom / 100 : at.current.fit }
    patch({ zoom })
  }
  const zoomKeyed = (k: '0' | '1' | '+' | '-') => {
    if (k === '+' || k === '-') return zoomBy(k === '+' ? 1.25 : 1 / 1.25)
    at.current = { ...at.current, z: k === '1' ? 1 : at.current.fit }
    patch({ zoom: k === '1' ? 100 : 0 })
  }
  const now = useRef({ full, back, zoomBy, zoomKeyed, talkEsc: () => false, togglePins: () => {}, step: (_d: number) => {} })
  now.current = { ...now.current, full, back, zoomBy, zoomKeyed }
  useEffect(() => { if (!full) setMenu(false) }, [full])
  // Esc always goes back to the desk, a popup of the viewer's own closing first (Base UI closes it).
  // Heard before anything else, so the popup is still open when it is asked. The zoom keys, ⌘/Ctrl+
  // wheel and a pinch zoom the device, never the page. The design's own frame tells the same (framed.tsx).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const n = now.current
      if (e.key === 'Escape') {
        if (popupOpen(root.current)) return
        if (n.talkEsc()) { e.preventDefault(); return }
        if (n.full) n.back()
        return
      }
      if (!n.full) return
      if ((e.key === 'c' || e.key === 'C') && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) { e.preventDefault(); n.togglePins(); return }
      const k = !e.defaultPrevented && zoomKey(e)
      if (k) { e.preventDefault(); n.zoomKeyed(k) }
    }
    const message = (e: MessageEvent) => {
      const m = frameMsg(e.data), n = now.current
      const f = document.querySelector<HTMLIFrameElement>('[data-full] iframe')
      if (!m || !n.full || !f || e.source !== f.contentWindow) return
      // Esc from the design closes an open popup of the viewer first, as Esc out here does; a press in it closes them.
      if (m.protoViewer === 'esc') { if (!closePopups() && !popupOpen(root.current) && !n.talkEsc()) n.back() }
      else if (m.protoViewer === 'press') closePopups()
      else if (m.protoViewer === 'step' && (m.by === -1 || m.by === 1) && !popupOpen(root.current)) {
        // Keep repeated arrows on the viewer while the old frame fades away.
        f.blur()
        n.step(m.by)
      }
      else if (m.protoViewer === 'key') { if (m.key === 'c') n.togglePins(); else n.zoomKeyed(m.key) }
      else if (m.protoViewer === 'zoom') n.zoomBy(m.by)
    }
    // Bubble after the design and its controls, so their own arrow handling wins.
    const navigate = (e: KeyboardEvent) => {
      if (popupOpen(root.current)) return
      const d = navigationKey(e)
      if (d) { e.preventDefault(); now.current.step(d) }
    }
    window.addEventListener('keydown', navigate)
    window.addEventListener('keydown', key, true)
    window.addEventListener('message', message)
    const off = holdZoom(window, by => now.current.zoomBy(by), () => now.current.full)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('keydown', navigate); window.removeEventListener('message', message); off() }
  }, [])
  // Another prototype chosen in the header goes back to its desk (a screen of it opened by a link stays).
  useEffect(() => { if (open && open.split('/')[0] !== protoId) { setOpen(null); setClosing(false) } }, [protoId])
  // The address names the screen in view, so it can be copied and sent: on a phone the one shown, on
  // a wide screen the one open full size, else the prototype's desk (nothing, when it is the only one).
  // Replaced, not pushed: going through the screens doesn't fill Back.
  // The full view draws `cur`, which a pin or a phone-width swipe can move without `open`.
  const place = wide ? (open && !closing ? cur.key : protos.length > 1 ? proto.id : '') : cur.key
  // Sign in comes back to the screen in view now, not the one the page was loaded on.
  const signedIn = { ...account, signIn: account.signIn ? signInUrl(place ? hashOf(place) : '') : null }
  useEffect(() => {
    const want = place ? hashOf(place) : ''
    if (location.hash !== want) history.replaceState(history.state, '', location.pathname + location.search + want)
  }, [place])
  // A route typed into the address bar, or a link to another screen followed in this tab.
  const wideNow = useRef(wide)
  wideNow.current = wide
  useEffect(() => {
    const on = () => {
      const [id, v] = linkedScreen(protos)
      if (!id) return
      setProtoId(id)
      if (!v) { setOpen(null); setClosing(false); return }
      if (wideNow.current) openDesign(`${id}/${v}`); else setSel(`${id}/${v}`)
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [protos])

  // Comments: the link's, from its host; the bar grown into them; the one lit; pin mode and the pin being written.
  const { notes, add, retry, remove, fresh, told, edit } = useNotes(hosted, account.me)
  usePresencePing(account.me, cur.key)
  const message: OwnerMessage | null = account.message ? { text: account.message, login: facts.owner || t('The owner'), avatar: facts.avatar } : null
  const msg = useMessageRead(account.message)
  // Each pin layer's lost pins (`kind:design`); the cards say so for the view on screen.
  const [lostBy, setLostBy] = useState<Record<string, string[]>>({})
  const setLost = (layer: string, ids: string[]) => setLostBy(was => {
    const old = was[layer] ?? []
    if (old.length === ids.length && old.every((x, k) => x === ids[k])) return was
    const next = { ...was }
    if (ids.length) next[layer] = ids; else delete next[layer]
    return next
  })
  const [barOpen, setBarOpen] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [pinMode, setPinMode] = useState(false)
  const [placing, setPlacing] = useState<Placing | null>(null)
  const design = useRef<Talk['design']['current']>(null)
  const [preview, reveal] = useState<Talk['preview']>(null)
  const [thread, setThread] = useState<string | null>(null)
  const [quote, setQuote] = useState<string>()
  const [pickTag, tag] = useState<number>()
  const [expanded, expand] = useState(false)
  const stopPicking = () => { setPinMode(false); setPlacing(null); tag(undefined) }
  const reply = (id: string | null, ref?: string) => {
    reveal(null); setThread(id); setQuote(ref); stopPicking(); expand(!!id)
    if (id) { setActive(id); setBarOpen(true) }
  }
  const show = (open: boolean) => { reply(null); setBarOpen(open); setActive(null) }
  useEffect(() => { if (thread && !notes.some(n => n.id === thread)) reply(null) }, [notes, thread])
  const [reach, setReach] = useState(!wide)
  const [seek, setSeek] = useState<Talk['seek']>(null)
  const can: Talk['can'] = !account.comments ? 'off' : account.me ? 'write' : account.me === null ? 'signin' : 'off'
  const row = hosted && (account.comments || notes.length > 0)
  // Pins are placed in the full view and on a phone, by someone who can comment.
  const pinnable = can === 'write' && (wide ? full : true)
  useEffect(() => { if (!pinnable) { setPinMode(false); setPlacing(null) } }, [pinnable])
  useEffect(() => { reply(null) }, [cur.key, full])
  useEffect(() => { if (!wide) setReach(true) }, [wide])
  const barInset = () => bar.current?.offsetHeight ?? 0
  const talk: Talk = {
    hosted, can, google: account.google, signIn: signedIn.signIn, owner: account.owner || facts.owner, ownerAvatar: facts.avatar, message, me: account.me, notes, fresh, told, add, retry, remove,
    lost: new Set(Object.entries(lostBy).filter(([k]) => k.startsWith(`${full ? 'full' : wide ? 'desk' : 'phone'}:`)).flatMap(([, ids]) => ids)), setLost,
    design, preview, reveal, expanded, expand, edit, thread, reply, quote, pickTag, tag,
    open: barOpen, setOpen: show, active, setActive, pinMode,
    setPinMode: on => {
      if (!on) return stopPicking()
      reveal(null); setActive(null); setPinMode(true); setPlacing(null)
      if (!thread) setBarOpen(false)
    }, placing, setPlacing,
    reach: wide ? reach : true,
    onPin: (c: Note) => {
      show(true); setSel(c.variant); setActive(c.id)
      // Once grown, if the bar now covers the pin, bring the pin up into the open part of the desk.
      if (wide && !full) setTimeout(() => {
        const pin = document.querySelector(`[data-board] [data-pin="${CSS.escape(c.id)}"]`), b = bar.current
        if (pin && b && pin.getBoundingClientRect().bottom > b.getBoundingClientRect().top - 8) api.current?.toPin?.(c.id, b.offsetHeight)
      }, 260)
    },
    seek, seekTo: id => { setSeek({ id, at: Date.now() }); if (wide && !full) api.current?.toPin?.(id, barInset()) },
  }
  // Esc, before it goes back to the desk: the pin being written goes, then pin mode, then the grown bar folds.
  const talkEsc = () => {
    if (document.querySelector('[data-shot-editor], [data-image-view], [data-mentions]')) return true
    if (placing) { stopPicking(); return true }
    if (pinMode) { stopPicking(); return true }
    if (thread) { reply(null); return true }
    if (barOpen) { show(false); return true }
    if (preview) { reveal(null); return true }
    if (expanded) { expand(false); (document.activeElement as HTMLElement)?.blur(); return true }
    return false
  }
  const togglePins = () => { if (pinnable && talk.reach) { talk.setPinMode(!pinMode) } }
  // The grown bar is sized against the viewer, not the window: about 70 % of it on a phone.
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const ro = new ResizeObserver(() => el.style.setProperty('--rh', `${el.clientHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const go = (key: string) => { setSel(key); if (full) setOpen(key); else api.current?.show(key) }
  const step = (d: number) => {
    const n = i + d
    if (n < 0 || n >= screens.length) return
    if (full) { setSel(screens[n].key); setOpen(screens[n].key) } else go(screens[n].key)
  }

  now.current.talkEsc = talkEsc
  now.current.togglePins = togglePins
  now.current.step = step
  const here = { variant: cur.key, n: cur.n, name: cur.name, about: proto.about?.[cur.v.id] }

  return (
    <TalkCtx.Provider value={talk}>
    <div ref={root} data-viewer dir={rtl ? 'rtl' : 'ltr'} className={`${face} ${surface} relative flex h-full flex-col overflow-hidden text-zinc-900 antialiased dark:text-zinc-100`}>
      <Header protos={protos} cur={proto} choose={setProtoId} wide={wide} facts={facts} appearance={appearance} setAppearance={setAppearance} account={signedIn} root={root}
        center={devOn.mounted ? (
          <div className={presence(devOn.shown)} inert={!(full && !closing)}>
            <DeviceMenu device={device} set={patch} shown={shown.z} phone={proto.kind === 'phone'} open={full && !closing && menu} setOpen={setMenu} root={root} side="bottom" />
          </div>
        ) : undefined} />
      {isNewer && (
        <div className={`pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4 ${wide ? 'top-16' : 'top-14'} [&>*]:pointer-events-auto`}>
          <div role="status" data-newer dir={document.documentElement.dir} className="flex items-center gap-3 rounded-full border border-zinc-200 bg-white/95 py-1.5 ps-4 pe-1.5 text-[13px] shadow-lg backdrop-blur dark:border-white/10 dark:bg-zinc-900/95">
            <span className="text-zinc-700 dark:text-zinc-300">{t('There is a newer version')}</span>
            <button onClick={() => location.reload()} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-sky-500 px-3 text-[12px] font-medium text-white"><Icon name="reload" className="size-3.5" />{t('Reload')}</button>
          </div>
        </div>
      )}
      {message && !msg.read && (
        <div className={`pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4 ${wide ? 'top-16' : 'top-14'} [&>*]:pointer-events-auto`}>
          <section data-owner-message aria-label={t('A message from {owner}', { owner: message.login })} dir={document.documentElement.dir}
            className="flex w-full max-w-md items-start gap-3 rounded-2xl border border-zinc-200 bg-white/95 p-3 text-[13px] shadow-lg backdrop-blur dark:border-white/10 dark:bg-zinc-900/95">
            <Face who={{ login: message.login, name: message.login, avatar: message.avatar }} size={28} />
            <p dir="auto" className="min-w-0 flex-1 whitespace-pre-wrap break-words pt-1 leading-snug text-zinc-700 dark:text-zinc-300"><span className="font-semibold text-zinc-900 dark:text-zinc-100">{message.login}:</span> {message.text}</p>
            <button data-owner-message-fold onClick={msg.fold} className="h-8 shrink-0 rounded-lg px-2.5 text-[12.5px] font-medium text-zinc-600 hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white">{t('Got it')}</button>
          </section>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {wide
          ? <>
            <Desk key={proto.id} screens={screens} size={size} phone={proto.kind === 'phone'} sel={cur.key} store={store} api={api}
              onCentre={key => { if (!full && key !== cur.key) setSel(key) }} open={openDesign} hidden={full}
              onBadge={key => { go(key); setActive(null); setBarOpen(true) }} />
            {full && <Full screen={cur} phone={proto.kind === 'phone' ? proto.screen : null} device={device} dark={dark} closing={closing} onClosed={closed}
              report={(z, fit) => setShown(s => (s.z === z && s.fit === fit ? s : { z, fit }))} row={row} setReach={setReach} />}
          </>
          : <Phone key={proto.id} screens={screens} i={i} go={go} step={step} root={root} row={row} screen={proto.kind === 'phone' ? proto.screen : null} />}
      </div>
      <Bar screens={screens} i={i} go={go} step={step} store={store} api={api} root={root} back={back} wide={wide} row={row} here={here} barRef={bar}
        full={full && !closing ? { device, set: patch, shown: shown.z, phone: proto.kind === 'phone', menu, setMenu } : null} />
    </div>
    </TalkCtx.Provider>
  )
}

/**
 * Mounts the viewer into el. protos: the share's registry (only what was shared). Resolves the
 * page's ready mark (`data-ready`, which screenshots wait for) once the first designs are on it.
 * newer(): the host has a version above this page's; a quiet banner offers the reload.
 */
export function createViewer(el: HTMLElement, opts: { mount: Mount; protos: Proto[]; session: Session; designs?: Design[] }) {
  const order = shareScope?.protos.map(s => s.id) ?? []
  const protos = [...opts.protos].filter(p => p.variants.length)
    .sort((a, b) => (order.indexOf(a.id) + 1 || Infinity) - (order.indexOf(b.id) + 1 || Infinity))
  document.title = shareInfo?.title || protos[0]?.title || opts.session.name
  const loaded = new Map<string, Promise<unknown>>()
  let first: () => void = () => {}
  const mountedOnce = new Promise<void>(ok => { first = ok })
  const mounts: Mounts = {
    mount: opts.mount,
    load: (v: Variant) => { if (!loaded.has(v.file)) loaded.set(v.file, v.load()); return loaded.get(v.file)! },
    mounted: () => first(),
  }
  // In a frame of the full view: the one design, nothing else.
  if (frameKey) {
    const screen = protos.flatMap(screensOf).find(s => s.key === frameKey)
    createFramed(el, screen, mounts)
    return { newer: () => {}, framed: true }
  }
  const newer = makeFlag()
  const root = createRoot(el)
  root.render(protos.length
    ? <MountsCtx.Provider value={mounts}><Viewer protos={protos} newer={newer} designs={opts.designs ?? []} /></MountsCtx.Provider>
    : <p className={`${face} p-8 text-sm text-zinc-500`}>{t('Nothing was shared here.')}</p>)
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
  Promise.all([document.fonts.ready, Promise.race([mountedOnce, wait(5000)])])
    .then(() => requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.ready = '1' })))
  return { newer: newer.raise, framed: false }
}
