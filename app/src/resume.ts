// The page's side of resume.mjs: when the socket to the dev server comes back (Safari on a phone
// drops it in the background), the page catches up on what changed instead of reloading.
type Hello = { boot?: string; seq?: number; reload?: boolean }
type Resume = (connect: () => Promise<void>) => void

if (import.meta.hot) {
  const hot = import.meta.hot
  // The server this page knows, and the last change it has taken.
  let boot: string | undefined
  let seen: number | undefined
  let pending: number | undefined
  let waiting = 0
  const reload = () => location.reload()
  // Once when the page starts (its first socket opened before this module ran), and after each
  // reconnect; the answer is what stops the reload below.
  const hello = () => hot.send('proto:hello', { boot, seen })
  hello()
  hot.on('proto:hello', (d: Hello) => {
    if (d.reload) return reload()
    clearTimeout(waiting)
    boot = d.boot
    seen = d.seq
  })
  hot.on('proto:seq', (d: { seq: number }) => { pending = d.seq })
  hot.on('vite:afterUpdate', () => { if (seen !== undefined && pending !== undefined) seen = Math.max(seen, pending) })
  // Called by Vite's client (patched in resume.mjs) once the server answers again. A server that
  // never answered the hello, or a socket that doesn't open, is no way back: the page reloads.
  ;(globalThis as { __protoResume?: Resume }).__protoResume = connect => {
    if (boot === undefined) return reload()
    clearTimeout(waiting)
    waiting = window.setTimeout(reload, 8000)
    connect().then(hello, reload)
  }
}
