// A page whose socket to the dev server closed comes back without reloading. Safari on a phone
// closes it whenever it leaves the page in the background, and Vite's client then reloads the
// page the moment the server answers again, so every return to the page was a reload.
//
// The client's reload is swapped for a reconnect (src/resume.ts). The page then says which
// server it knew and the last change it took; the server sends the files that changed since
// through Vite's own hot update, as if they had just been saved. A page from another server
// (one started again), or one that missed more changes than are kept, still reloads.
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

const CLIENT = /[/\\]vite[/\\]dist[/\\]client[/\\]client\.mjs$/
const RELOAD = /(await waitForSuccessfulPing\(url\.href\);\s*)location\.reload\(\);/
// After a restart Vite refuses the old token. Even when both sockets fail, its direct
// fallback resolves connect(). Only an open socket emits vite:ws:connect before that
// promise settles. Treat a missing socket like a rejected connect, without waiting for hello.
const RECONNECT = `$1(globalThis.__protoResume ?? (() => location.reload()))(async receivedHello => {
  const queued = createHMRHandler(handleMessage);
  let opened = false;
  await transport.connect(payload => {
    if (payload.type === "custom" && payload.event === "vite:ws:connect") opened = true;
    if (payload.type === "custom" && payload.event === "proto:hello") receivedHello();
    return queued(payload);
  });
  if (!opened) throw new Error("HMR socket did not open");
});`
const KEEP = 2000
// Two files saved together can have their numbers sent before either update, so the page may
// count one it never got. Changes this close to the last one the page took are sent again.
const MARGIN_MS = 3000
// A design edited this lately isn't sent ahead of its page (preload.mjs), so a page that loads again for
// an edit isn't sent back once more by the next one.
const QUIET_MS = 15_000
// Written whole by a rename, which the watcher can report as a new file; neither adds a prototype.
const REWRITTEN = /[/\\](session\.json|meta\.ts)$/
// Read into registry.ts (registry-data.mjs), so a change to one is a change to that.
const LISTED = /[/\\](meta\.ts|version\.json)$/
// Compared with forward slashes: the module graph's paths and join's differ on Windows.
const slash = p => p.replaceAll('\\', '/')

export function resumeHmr(dir) {
  let boot = randomBytes(8).toString('hex')
  const log = []
  let seq = 0
  // The pages sent, by number: the last change before their modules were read, and their design's files
  // when those came along.
  const pages = new Map()
  let page = 0
  let server
  const protos = slash(join(dir, 'src', 'protos')) + '/'
  // A file added or removed changes the registry's globs and the classes Tailwind finds, as
  // server.mjs's hotUpdate does for a new file.
  const structural = [slash(join(dir, 'src', 'registry.ts')), slash(join(dir, 'shell', 'shell.css'))]
  // The missed files' updates, through Vite's own hot update, sent to this page alone: other
  // pages got them when they happened. False when only a reload catches the page up.
  function replay(missed, client) {
    const env = server.environments.client
    const graph = env.moduleGraph
    const mods = new Set()
    let added = false
    for (const { file, type } of missed) {
      if (type === 'update' && file.endsWith('.html')) return false
      // One written and gone again (a temporary file of a save) has nothing importing it, and Vite would
      // answer its update with a reload: while files come and go, a page would never get past loading.
      if (type !== 'delete') for (const m of graph.getModulesByFile(file) ?? []) if (m.importers.size || !slash(file).startsWith(protos)) mods.add(m)
      if (LISTED.test(file)) for (const m of graph.getModulesByFile(structural[0]) ?? []) mods.add(m)
      if (type !== 'update' && !REWRITTEN.test(file)) added = true
      if (slash(file).startsWith(protos)) client.send({ type: 'custom', event: 'proto:edit', data: { path: slash(file).slice(slash(dir).length - 1) } })
    }
    if (added) for (const f of structural) for (const m of graph.getModulesByFile(f) ?? []) if (!f.endsWith('.css') || m.isSelfAccepting) mods.add(m)
    // reloadModule sends its update before it returns, so nothing else is sent while the
    // channel points at this page.
    const hot = env.hot, send = hot.send
    hot.send = (...a) => client.send(...a)
    try { for (const m of mods) void env.reloadModule(m) } finally { hot.send = send }
    return true
  }
  return {
    name: 'prototype-resume',
    apply: 'serve',
    api: {
      // Every page known so far is to load again: the ones away find out when they come back.
      renew: () => { boot = randomBytes(8).toString('hex') },
      now: () => seq,
      quiet: files => !log.some(e => files.has(e.file) && Date.now() - e.at < QUIET_MS),
      sent(since, files) {
        pages.set(++page, { since, files: new Set(files) })
        pages.delete(page - 200)
        return page
      },
    },
    // Which server this page's modules come from, for one that changed or ended while they loaded.
    transformIndexHtml: () => [{ tag: 'script', children: `globalThis.__protoBoot = '${boot}'`, injectTo: 'head-prepend' }],
    configureServer(s) {
      server = s
      s.ws.on('proto:hello', (data, client) => {
        const reply = d => client.send({ type: 'custom', event: 'proto:hello', data: d })
        if (data?.boot && data.boot !== boot) return reply({ reload: true })
        // A page that just started was told of nothing that changed since it was sent.
        const fresh = data?.seen === undefined ? pages.get(data?.page) : undefined, seen = fresh ? fresh.since : data?.seen
        if (data?.boot && typeof seen === 'number' && seen < seq) {
          if (!log.length || seen < log[0].seq - 1) return reply({ reload: true })
          const last = fresh ? null : log.find(e => e.seq === seen)
          const missed = log.filter(e => e.seq > seen || (last && e.at > last.at - MARGIN_MS))
          // The copy of its design it has is an old one.
          if (fresh && missed.some(e => fresh.files.has(e.file))) return reply({ reload: true })
          let ok = false
          try { ok = replay(missed, client) } catch (e) {
            s.config.logger.warn(`[prototype] catching a page up failed, it reloads: ${e?.message ?? e}`)
          }
          if (!ok) return reply({ reload: true })
        }
        reply({ boot, seq })
      })
    },
    transform(code, id) {
      if (!CLIENT.test(id.split('?')[0])) return
      if (!RELOAD.test(code)) {
        this.warn('Vite\'s client changed: a page that loses its socket reloads when it comes back')
        return
      }
      return { code: code.replace(RELOAD, RECONNECT), map: null }
    },
    // Each change, numbered, before Vite sends its update: the page counts it as taken once that
    // update is applied.
    // A change the page has no module for sends nothing, unless it is the page itself.
    hotUpdate({ type, file, modules }) {
      if (this.environment.name !== 'client') return
      if (type === 'update' && !modules.length && !file.endsWith('.html')) return
      log.push({ seq: ++seq, file: slash(file), type, at: Date.now() })
      if (log.length > KEEP) log.shift()
      server.ws.send({ type: 'custom', event: 'proto:seq', data: { seq } })
    },
  }
}
