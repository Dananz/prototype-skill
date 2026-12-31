import '../shell/shell.css'
import { onSync } from './resume'
import { createSyncBar } from '../shell/sync-bar'
import { createShell } from '../shell/shell'
import { refOfPath } from '../shell/building'
import { SHARE, shareInfo } from '../shell/mode'
import { status } from '../shell/transport'
import { mount } from './mount'
import { designs, protos } from './registry'
import session from '../session.json'

const app = document.getElementById('app')!

// A share boots the viewer instead of the shell (the share build leaves the shell out, see
// app/share/plugin.mjs), and looks at its host for a newer version: every minute while the page
// is in view, and whenever it comes back to it. The copy in the full view's frame (one design) doesn't.
if (SHARE) {
  void import('../shell/viewer/index').then(({ createViewer }) => {
    const viewer = createViewer(app, { mount, protos, session, designs })
    if (viewer.framed) return
    const check = async () => {
      const state = await status()
      if (state && shareInfo && state.version > shareInfo.version) viewer.newer()
    }
    setInterval(() => { if (document.visibilityState === 'visible') void check() }, 60_000)
    window.addEventListener('focus', () => void check())
  })
}

const shell = SHARE ? null : createShell(app, { mount, protos, session, designs })
// The first paint's desk (index.html) gives way to the page, which draws its own. A share's viewer sets its own theme.
document.querySelector('style[data-boot]')?.remove()
if (SHARE) document.documentElement.classList.remove('dark')

if (import.meta.hot && shell) {
  // New or renamed prototype files re-run the registry; the shell takes the new list
  // without a page reload. Edits inside a variant are handled by the framework's own HMR.
  import.meta.hot.accept('./registry', mod => { if (!mod) return; shell.setDesigns(mod.designs); shell.setProtos(mod.protos) })
  import.meta.hot.accept('../session.json', mod => mod && shell.setSession(mod.default))
  // Sent by the dev server for any change under src/protos, shown or not (Vite itself only
  // reports modules the page has loaded).
  import.meta.hot.on('proto:edit', (data: { path: string }) => shell.edited([data.path]))
  // A syntax error in a variant that is still being written: no overlay over the page (the shell decides).
  import.meta.hot.on('vite:error', ({ err }: { err: { id?: string; loc?: { file?: string } } }) => shell.viteError(err.id || err.loc?.file || '', err))
  // A variant whose component got a new name (the placeholder's `Variant` becoming
  // `SplitMedia`) is a different component to React Fast Refresh, so nothing on screen
  // would redraw. Hand the shell the fresh module; it remounts only in that case.
  import.meta.hot.on('vite:beforeUpdate', payload => {
    shell.updating()
    // Which stylesheet this page has goes in the address Vite's client is about to load it from: when a
    // save left the sheet as it was, the answer is an empty module (same-sheet.mjs).
    const { __protoSheet: have } = globalThis as { __protoSheet?: string }
    if (have) for (const u of payload.updates) if (u.path === '/shell/shell.css') Object.assign(u, { timestamp: `${u.timestamp}&have=${have}` })
  })
  import.meta.hot.on('vite:afterUpdate', async payload => {
    for (const u of payload.updates) {
      shell.compiled(u.path)
      if (u.type !== 'js-update' || !refOfPath(u.path) || !shell.shows(u.path)) continue
      // The address Vite's client just loaded it from, whole: Vite adds `?import` to a bare path, and the
      // browser would download and run the file a second time.
      const mod = await import(/* @vite-ignore */ `${location.origin}${u.acceptedPath}?t=${u.timestamp}`)
      shell.replaceVariant(u.path, mod.default)
    }
  })
  // Comments taken, answered or marked done by the agent (the server watches .proto/inbox).
  import.meta.hot.on('proto:inbox', inbox => shell.setInbox(inbox))
  // Viewers' comments on this session's share links (the server polls the host, app/share/routes.mjs).
  import.meta.hot.on('proto:shares', tray => shell.setShares(tray))
  import.meta.hot.on('vite:ws:disconnect', () => shell.setLive(false))
  import.meta.hot.on('vite:ws:connect', () => shell.setLive(true))
  // The line at the top while the page is away or catching up; a device view's inner page leaves
  // it to the page around it.
  if (window.top === window) { const bar = createSyncBar(); onSync(bar.set) }
}
