// The page's side of resume.mjs: when the socket to the dev server comes back (Safari on a phone
// drops it in the background), the page catches up on what changed instead of reloading.
type Hello = { boot?: string; seq?: number; reload?: boolean }
type Resume = (connect: (receivedHello: () => void) => Promise<void>) => void
export type Sync = 'offline' | 'syncing' | 'done' | 'live'

// Where the page stands with the server, for the line at the top of the screen
// (shell/sync-bar.ts): away, catching up, caught up a moment ago.
const listeners = new Set<(s: Sync) => void>()
export const onSync = (f: (s: Sync) => void) => { listeners.add(f) }
const tell = (s: Sync) => listeners.forEach(f => f(s))

if (import.meta.hot) {
  const hot = import.meta.hot
  // The server this page knows, and the last change it has taken.
  let boot: string | undefined
  let seen: number | undefined
  let pending: number | undefined
  let waiting = 0
  let resuming = false
  let reloading = false
  const reload = () => {
    if (reloading) return
    reloading = true
    clearTimeout(waiting)
    location.reload()
  }
  // Once when the page starts (its first socket opened before this module ran), and after each
  // reconnect; the answer is what stops the reload below.
  const sent = globalThis as { __protoBoot?: string; __protoPage?: number }
  const hello = () => hot.send('proto:hello', boot === undefined ? { boot: sent.__protoBoot, page: sent.__protoPage } : { boot, seen })
  hello()
  hot.on('proto:hello', (d: Hello) => {
    if (d.reload) return reload()
    clearTimeout(waiting)
    if (resuming) { resuming = false; tell('done') }
    boot = d.boot
    seen = d.seq
  })
  // Only a page that knows its server shows the line: before the first answer, a lost socket
  // reloads anyway.
  hot.on('vite:ws:disconnect', () => { if (boot !== undefined) tell('offline') })
  hot.on('proto:seq', (d: { seq: number }) => { pending = d.seq })
  hot.on('vite:afterUpdate', () => { if (seen !== undefined && pending !== undefined) seen = Math.max(seen, pending) })
  // Called by Vite's client (patched in resume.mjs) once the server answers again. A server that
  // never answered the hello, or a socket that doesn't open, is no way back: the page reloads.
  ;(globalThis as { __protoResume?: Resume }).__protoResume = connect => {
    if (boot === undefined) return reload()
    clearTimeout(waiting)
    resuming = true
    tell('syncing')
    const timeout = waiting = window.setTimeout(reload, 8000)
    // Stop the handshake timer when the socket receives the answer. The queued hello above
    // still runs after Vite applies the replay, so a slow import keeps the sync indicator active.
    connect(() => clearTimeout(timeout)).then(hello, reload)
  }
}
