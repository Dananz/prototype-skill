// What the viewer's parts share: its materials (the reference's, viewer-board/C in session
// f64ced15), Phosphor's own icons, the zoom state the desk writes and the bar reads, and the one
// way a design is put on the page (Mounted), with the stack's own mount.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import pickElement from '@phosphor-icons/core/assets/regular/cursor-click.svg?raw'
import touchElement from '@phosphor-icons/core/assets/regular/hand-tap.svg?raw'
import tag from '@phosphor-icons/core/assets/regular/at.svg?raw'
import parent from '@phosphor-icons/core/assets/regular/arrow-up.svg?raw'
import child from '@phosphor-icons/core/assets/regular/arrow-down.svg?raw'
import pin from '@phosphor-icons/core/assets/regular/map-pin.svg?raw'
import picture from '@phosphor-icons/core/assets/regular/image-square.svg?raw'
import camera from '@phosphor-icons/core/assets/regular/camera.svg?raw'
import selection from '@phosphor-icons/core/assets/regular/selection.svg?raw'
import quote from '@phosphor-icons/core/assets/regular/quotes.svg?raw'
import caretDown from '@phosphor-icons/core/assets/bold/caret-down-bold.svg?raw'
import caretLeft from '@phosphor-icons/core/assets/bold/caret-left-bold.svg?raw'
import caretRight from '@phosphor-icons/core/assets/bold/caret-right-bold.svg?raw'
import check from '@phosphor-icons/core/assets/bold/check-bold.svg?raw'
import minus from '@phosphor-icons/core/assets/bold/minus-bold.svg?raw'
import plus from '@phosphor-icons/core/assets/bold/plus-bold.svg?raw'
import info from '@phosphor-icons/core/assets/bold/info-bold.svg?raw'
import reload from '@phosphor-icons/core/assets/bold/arrow-clockwise-bold.svg?raw'
import grid from '@phosphor-icons/core/assets/bold/squares-four-bold.svg?raw'
import eye from '@phosphor-icons/core/assets/regular/eye.svg?raw'
import x from '@phosphor-icons/core/assets/regular/x.svg?raw'
import userCircle from '@phosphor-icons/core/assets/regular/user-circle.svg?raw'
import google from '@phosphor-icons/core/assets/regular/google-logo.svg?raw'
import github from '@phosphor-icons/core/assets/regular/github-logo.svg?raw'
import signOut from '@phosphor-icons/core/assets/regular/sign-out.svg?raw'
import center from '@phosphor-icons/core/assets/regular/frame-corners.svg?raw'
import chat from '@phosphor-icons/core/assets/bold/chat-circle-bold.svg?raw'
import chatFill from '@phosphor-icons/core/assets/fill/chat-circle-fill.svg?raw'
import chatText from '@phosphor-icons/core/assets/bold/chat-circle-text-bold.svg?raw'
import chatDots from '@phosphor-icons/core/assets/bold/chat-circle-dots-bold.svg?raw'
import send from '@phosphor-icons/core/assets/fill/paper-plane-tilt-fill.svg?raw'
import circle from '@phosphor-icons/core/assets/bold/circle-bold.svg?raw'
import seen from '@phosphor-icons/core/assets/bold/eye-bold.svg?raw'
import working from '@phosphor-icons/core/assets/bold/circle-notch-bold.svg?raw'
import done from '@phosphor-icons/core/assets/fill/check-circle-fill.svg?raw'
import trash from '@phosphor-icons/core/assets/regular/trash.svg?raw'
import reply from '@phosphor-icons/core/assets/regular/arrow-bend-up-left.svg?raw'
import close from '@phosphor-icons/core/assets/bold/x-bold.svg?raw'
import flag from '@phosphor-icons/core/assets/regular/flag.svg?raw'
import gitFork from '@phosphor-icons/core/assets/regular/git-fork.svg?raw'
import pencil from '@phosphor-icons/core/assets/regular/pencil-simple.svg?raw'
import openOut from '@phosphor-icons/core/assets/regular/arrow-square-out.svg?raw'
import linkIcon from '@phosphor-icons/core/assets/regular/link-simple.svg?raw'
import copySimple from '@phosphor-icons/core/assets/regular/copy-simple.svg?raw'
import translate from '@phosphor-icons/core/assets/regular/translate.svg?raw'
import type { Variant } from '../shell'
import { ERROR_CLASS } from '../building'
import { SIZE_PATHS } from '../view/sizes'

export const face = "font-['Google_Sans','Google_Sans_Variable',ui-sans-serif,system-ui,sans-serif] font-[450]"
/** The desk: zinc with a quiet 16 px dot grid, in both themes. */
export const surface = 'bg-zinc-100 dark:bg-black bg-[radial-gradient(circle,rgba(0,0,0,.08)_1px,transparent_1.2px)] dark:bg-[radial-gradient(circle,rgba(255,255,255,.06)_1px,transparent_1.2px)] bg-[length:16px_16px]'
export const card = 'rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900'
export const iconBtn = 'inline-grid size-8 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-zinc-100'
/** A popup that opens from its anchor: scales and fades in 150 ms. */
export const popup = `${card} origin-[var(--transform-origin)] p-1 shadow-2xl outline-none transition-[opacity,scale] duration-150 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 motion-reduce:transition-none`

const ICONS = { pickElement, touchElement, tag, parent, child, pin, picture, camera, selection, quote, translate, grid, 'caret-down': caretDown, 'caret-left': caretLeft, 'caret-right': caretRight, check, minus, plus, info, reload, eye, x, github, google, userCircle, 'sign-out': signOut, center, chat, 'chat-fill': chatFill, 'chat-text': chatText, 'chat-dots': chatDots, send, circle, seen, working, done, trash, reply, close, flag, 'git-fork': gitFork, 'copy-simple': copySimple, pencil, 'open-out': openOut, link: linkIcon }
export type IconName = keyof typeof ICONS
/** One of Phosphor's own files, at the size the class gives. Carets along the line (and the send arrow) mirror in a right-to-left page. */
export function Icon({ name, className = 'size-4' }: { name: IconName; className?: string }) {
  const along = name === 'caret-left' || name === 'caret-right' || name === 'send' || name === 'reply' ? ' rtl:-scale-x-100' : ''
  return <span aria-hidden="true" className={`inline-grid shrink-0 place-items-center [&>svg]:size-full ${className}${along}`} dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
}

/** A device of the owner's device view (view/sizes.ts), drawn as the owner's layout menu draws it. */
export function SizeIcon({ name, className = 'size-4' }: { name: keyof typeof SIZE_PATHS; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
      <path d={SIZE_PATHS[name]} />
    </svg>
  )
}

/* ---------------------------------------------------------------- the viewer's open popups */

// Each open popup of the viewer (a list, About, the account menu, the device menu), with its close.
// A press or Esc in the full view's frame stays in the frame's document, where Base UI never hears
// it; the viewer closes them from here instead (index.tsx).
const closers = new Set<() => void>()
/** Keeps a controlled popup's close at hand while it is open. */
export function useClosable(open: boolean, setOpen: (o: boolean) => void) {
  const set = useRef(setOpen)
  set.current = setOpen
  useEffect(() => {
    if (!open) return
    const close = () => set.current(false)
    closers.add(close)
    return () => { closers.delete(close) }
  }, [open])
}
/** Closes every open popup of the viewer; whether there was one. */
export function closePopups() {
  const any = closers.size > 0
  ;[...closers].forEach(f => f())
  return any
}

/** One shared design: its route (`pricing/B`), its number and name, and its module. */
export type Screen = { key: string; n: number; name: string; v: Variant }
/** What the desk can be asked to do: fly to a design, Fit, 100 %, zoom by a factor, or bring a
 *  pin into the part of the view a grown bar leaves open (inset: the bar's height). */
export type Api = { show: (key: string) => void; fit?: () => void; actual?: () => void; by?: (f: number) => void; toPin?: (id: string, inset?: number) => void }

/* ---------------------------------------------------------------- zoom state, outside React */

export type ZoomState = { z: number; fit: boolean }
export function makeStore() {
  let s: ZoomState = { z: 1, fit: true }
  const subs = new Set<() => void>()
  return {
    get: () => s,
    set: (n: ZoomState) => { if (n.z !== s.z || n.fit !== s.fit) { s = n; subs.forEach(f => f()) } },
    sub: (f: () => void) => { subs.add(f); return () => { subs.delete(f) } },
  }
}
export type Store = ReturnType<typeof makeStore>

/* ---------------------------------------------------------------- a design on the page */

type Mount = (el: HTMLElement, component: unknown) => () => void
export type Mounts = { mount: Mount; load: (v: Variant) => Promise<unknown>; mounted: () => void }
export const MountsCtx = createContext<Mounts | null>(null)

/**
 * A design, mounted with the stack's own mount while `live`, else nothing. Each mount gets a box of
 * its own, so a root on its way out (unmounted after React's commit, never during it) and the next
 * one never share an element. inert: a preview on the desk, which nothing inside reacts in.
 */
export function Mounted({ v, live, inert = false, className = 'h-full' }: { v: Variant; live: boolean; inert?: boolean; className?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const ctx = useContext(MountsCtx)!
  useEffect(() => {
    if (!live) return
    const box = document.createElement('div')
    box.dataset.mount = ''
    box.dataset.live = ''
    if (inert) { box.inert = true; box.dataset.preview = '' }
    box.dir = 'ltr'
    box.className = className
    host.current!.append(box)
    let off: (() => void) | null = null, gone = false
    ctx.load(v).then(
      c => { if (!gone) { off = ctx.mount(box, c); ctx.mounted() } },
      e => { if (!gone) { const pre = document.createElement('pre'); pre.className = ERROR_CLASS; pre.textContent = String(e?.stack || e); box.replaceChildren(pre); ctx.mounted() } })
    return () => {
      gone = true
      box.remove()
      if (off) { const o = off; setTimeout(() => { try { o() } catch { /* already gone */ } }) }
    }
  }, [v, live, inert, ctx, className])
  return <div ref={host} data-host className="contents" />
}

/**
 * A part that comes and goes softly: mounted while on and for `ms` after (so it can fade out), and
 * `shown` a frame after it mounts (so it can fade in). Off and gone, it is not in the page at all.
 */
export function usePresence(on: boolean, ms = 200) {
  const [mounted, setMounted] = useState(on)
  const [shown, setShown] = useState(on)
  useEffect(() => {
    if (on) {
      setMounted(true)
      let r2 = 0
      const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setShown(true)) })
      return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2) }
    }
    setShown(false)
    const t = setTimeout(() => setMounted(false), ms)
    return () => clearTimeout(t)
  }, [on, ms])
  return { mounted, shown }
}
/** The classes of a part that fades and rises in as it shows, and the reverse as it goes. */
// Going: quick, so the two never read as one; coming: a beat later, longer, settling from a soft blur.
export const presence = (shown: boolean) =>
  `transition-[opacity,translate,filter] motion-reduce:transition-none ${shown
    ? 'opacity-100 translate-y-0 blur-0 duration-[340ms] delay-[110ms] ease-[cubic-bezier(.25,1,.5,1)]'
    : 'pointer-events-none opacity-0 translate-y-1 blur-[2px] duration-[150ms] ease-in'}`
