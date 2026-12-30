// The map's stills (shell/map), taken by the dev server in headless Chrome: each screen at its own
// size and 2x, with reduced motion, once its entrance has settled, kept on disk until its prototype's
// files change. The page only shows images, so a map of hundreds of boards costs its tab nothing to
// fill, and a reload (or another device) gets them at once. A share is static and has no server: its
// map still takes them in the tab.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, relative } from 'node:path'

/** Bump when a capture would come out different for the same files: every still is taken again. */
const VERSION = 1
const DPR = 2, THUMB = 0.25
/** Stills taken at once, each in a tab of its own. */
const TABS = 3
/** A still taking longer than this is given up and its tab thrown away, so a page that hangs holds no tab. */
const JOB_MS = 20_000
/** Chrome stops after this long with nothing to take; the next still starts it again. */
const IDLE_MS = 60_000
/** The folder keeps at most this many files (a full and a small one per still), the oldest go first. */
const KEEP = 800
const ROUTE = /^[a-z0-9][a-z0-9-]*\/[A-Z]{1,2}$/

const alive = pid => {
  if (!pid) return false
  try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' }
}

let sharpCache = { tools: null, mod: undefined }
function getSharp() {
  const tools = process.env.PROTO_SHARE_TOOLS || join(homedir(), '.prototypes', 'share-tools')
  if (sharpCache.tools === tools && sharpCache.mod !== undefined) return sharpCache.mod
  let mod = null
  try { mod = createRequire(join(tools, 'index.js'))('sharp') } catch {}
  sharpCache = { tools, mod }
  return mod
}

function tryOpenWs(wsUrl, timeoutMs = 600) {
  return new Promise((ok, no) => {
    const ws = new WebSocket(wsUrl)
    const timer = setTimeout(() => { try { ws.close() } catch {}; no(new Error('ws timeout')) }, timeoutMs)
    ws.onopen = () => { clearTimeout(timer); ok(ws) }
    ws.onerror = () => { clearTimeout(timer); no(new Error('ws error')) }
  })
}

async function downscaleInTab(run, b64, tw, th) {
  const out = await run(`(async () => {
    const bin = atob(${JSON.stringify(b64)})
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }))
    try {
      const cv = new OffscreenCanvas(${tw}, ${th})
      const g = cv.getContext('2d')
      g.imageSmoothingEnabled = true
      g.imageSmoothingQuality = 'high'
      g.drawImage(bmp, 0, 0, ${tw}, ${th})
      const blob = await cv.convertToBlob({ type: 'image/webp', quality: 0.86 })
      const buf = new Uint8Array(await blob.arrayBuffer())
      let s = ''
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
      return btoa(s)
    } finally { bmp.close() }
  })()`)
  if (typeof out !== 'string' || !out) throw new Error('downscale failed')
  return Buffer.from(out, 'base64')
}

// The newest change under a path (a folder is walked; a missing one is 0).
const stat = path => { try { return statSync(path) } catch { return null } }
function newest(path, visit, st = stat(path)) {
  if (!st) return 0
  if (!st.isDirectory()) return st.mtimeMs
  let t = st.mtimeMs
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const file = join(path, entry.name), child = stat(file)
    visit?.(entry, child)
    t = Math.max(t, newest(file, null, child))
  }
  return t
}

// A star is drawn by the gallery, outside the still. Recognize only the plain meta.ts the page
// writes. Keep every other field, including picks, the theme and slot assignments.
function marks(file) {
  try {
    const text = readFileSync(file, 'utf8')
    const prefix = text.match(/^(?:\/\/[^\n]*\n)?export default /)?.[0]
    if (!prefix) return
    const meta = JSON.parse(text.slice(prefix.length))
    if (text !== prefix + JSON.stringify(meta, null, 2) + '\n' || !meta.variants || meta.slots) return
    const { favorites = [], ...rest } = meta
    if (!Array.isArray(favorites) || !favorites.every(id => typeof id === 'string' && /^[A-Z]{1,2}$/.test(id))) return
    return { other: prefix + JSON.stringify(rest), stars: favorites.join() }
  } catch { /* missing, being edited or not plain data */ }
}

// A design can read the marks itself, even through a helper in another folder. Ask Vite
// whether only the shell imports them. An incomplete graph (e.g. after a restart), extra
// readers, or a runtime lookup in the prototype all keep the usual folder timestamp.
function shellOnly(folder, files, modules) {
  if (!modules) return false
  try {
    const only = (file, reader) => {
      // Tailwind also watches each source through the shell stylesheet.
      const found = [...modules(file) ?? []]
      if (found.some(m => !m.importers.size)) return false
      const readers = found.flatMap(m => [...m.importers].map(i => i.url))
      return readers.includes(reader) && readers.every(url => url === reader || url === '/shell/shell.css')
    }
    if (!only(join(folder, 'meta.ts'), '/src/registry.ts') || !only(join(folder, '../../registry.ts'), '/src/main.ts')) return false
    // A shared helper can fetch the metadata without importing it. Check Vite's loaded
    // code even outside this folder, stopping at the shell and installed packages.
    const seen = new Set()
    const safe = m => {
      if (seen.has(m) || m.url.includes('/node_modules/') || /^\/(shell\/|@vite\/|@react-refresh$)/.test(m.url)) return true
      seen.add(m)
      const code = m.transformResult?.code
      if (typeof code !== 'string' || /\b(fetch|XMLHttpRequest|favorites|registry)\b|\/meta\b|\bimport\s*\(/.test(code)) return false
      return [...m.importedModules].every(safe)
    }
    return files.every(([name]) => {
      if (!/^[A-Z]{1,2}\.[jt]sx$/.test(name)) return true
      const loaded = [...modules(join(folder, name)) ?? []].filter(m => m.transformResult)
      return loaded.length === 1 && safe(loaded[0])
    })
  } catch { return false }
}

// Gallery cards arrive together. Each prototype and the files common to all of them have
// independent deadlines: a late card must never give an old shared walk another second.
const TTL = 1000
const walked = new Map()
const changed = (src, slug, modules, onReuse) => {
  const was = walked.get(`${src}|${slug}`)
  const at = Date.now()
  const shared = sharedTimes(src, slug, onReuse)
  if (was && at >= was.at && at - was.at < TTL && was.shared.every((t, i) => t === shared[i])) return was.t
  const folder = join(src, 'protos', slug), files = []
  // Replacing meta.ts by rename also touches the folder. Compare the other entries by name
  // and stat so a deletion or an edit just before the star cannot disappear behind that rename.
  let plain = !!modules
  const latest = newest(folder, (entry, st) => {
    if (!entry.isFile() || !st || !/^[\w-]+\.[jt]sx?$/.test(entry.name)) plain = false
    else if (entry.name !== 'meta.ts') files.push([entry.name, st.mtimeMs, st.ctimeMs, st.size, st.ino])
  })
  const raw = Math.max(latest, ...shared)
  const meta = plain && marks(join(folder, 'meta.ts'))
  const inputs = meta && JSON.stringify([shared, files, meta.other])
  let t = raw
  if (inputs && inputs === was?.inputs) {
    const starOnly = meta.stars !== was.stars && shellOnly(folder, files, modules)
    if (starOnly || (meta.stars === was.stars && raw === was.raw)) t = was.t
  }
  walked.set(`${src}|${slug}`, { t, raw, inputs, stars: meta?.stars, at, shared })
  return t
}

const shared = new Map()
const readShared = src => ['theme.css', 'designs', 'assets'].map(name => newest(join(src, name)))
function sharedTimes(src, slug, onReuse) {
  // A server that cannot tell the page about a late edit reads the files directly.
  if (onReuse === null) return readShared(src)
  const was = shared.get(src), at = Date.now()
  if (was && at >= was.at && at - was.at < TTL) {
    onReuse?.(was, slug)
    return was.times
  }
  const times = readShared(src)
  shared.set(src, { times, at })
  return times
}

/** What the still of a route depends on: its prototype's folder and the app's shared files. */
export function stillKey(root, { route, w, h, theme }, onReuse, modules) {
  const t = changed(join(root, 'src'), route.split('/')[0], modules, onReuse)
  return createHash('sha1').update(JSON.stringify([VERSION, route, w, h, theme, DPR, t])).digest('hex').slice(0, 20)
}

/**
 * root: the app's folder. origin(): where Chrome opens the page (the dev server's own address).
 * skill: the skill's folder, for its Chrome launcher (PROTO_SKILL); without one stills are unavailable
 * and the page takes them itself. emit(data): tells the page a still is ready (or failed).
 * modules(file): Vite's client modules for the file, when available.
 */
export function stillServer({ root, origin, skill = process.env.PROTO_SKILL, emit, modules, watcher, refresh }) {
  const src = join(root, 'src')
  const edited = (_, path) => {
    if (/^(theme\.css$|(?:assets|designs)(?:[/\\]|$))/.test(relative(src, path))) shared.delete(src)
  }
  watcher?.on('all', edited)

  // A card can beat the watcher (or the event can be lost). The page keeps its URL,
  // so verify a reused walk once at its deadline, or against the next walk if earlier.
  let check
  const finish = times => {
    const { was, slugs, timer } = check
    clearTimeout(timer)
    check = null
    if (was.times.some((t, i) => t !== times?.[i])) refresh([...slugs])
  }
  const verify = (was, slug) => {
    if (check && check.was !== was) finish(was.times)
    if (!check) {
      const timer = setTimeout(() => {
        if (shared.get(src) === was) shared.delete(src)
        let times
        try { times = readShared(src) } catch { /* uncertain: ask again */ }
        finish(times)
      }, TTL - (Date.now() - was.at))
      check = { was, timer, slugs: new Set() }
    }
    check.slugs.add(slug)
  }

  const dir = join(root, '.proto', 'stills')
  const queue = [], queued = new Set()
  let chrome = null, starting = null, running = 0, idle = null, closed = false

  const files = hash => ({ full: join(dir, `${hash}.webp`), thumb: join(dir, `${hash}-s.webp`) })
  const urls = hash => ({ url: `/__proto/stills/${hash}.webp`, thumb: `/__proto/stills/${hash}-s.webp` })
  const has = hash => { try { statSync(files(hash).full); statSync(files(hash).thumb); return true } catch { return false } }

  async function launch() {
    const { startChrome, stopChrome, waitReady } = await import(join(skill, 'scripts', 'chrome.mjs'))
    const build = async (ws, { shared, proc = null, touch = null }) => {
      let id = 0
      const wait = new Map()
      const openTabs = new Set()
      const idleTabs = []
      let browserContextId = null
      ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id) } }
      ws.onclose = () => {
        for (const r of wait.values()) r({ error: { message: 'closed' } })
        wait.clear(); openTabs.clear(); idleTabs.length = 0
        if (chrome?.ws === ws) chrome = null
        if (!shared && proc) stopChrome(proc)
      }
      const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
        if (ws.readyState !== WebSocket.OPEN) return no(new Error('closed'))
        const i = ++id
        wait.set(i, m => m.error ? no(new Error(m.error.message)) : ok(m.result))
        ws.send(JSON.stringify({ id: i, method, params, sessionId }))
      })
      // On the shared warm daemon, isolate stills in a dedicated browser context with disposeOnDetach
      // so localStorage/cookies stay clean and closing the socket atomically destroys even mid-flight targets.
      if (shared) {
        let ctxTimer
        const res = await Promise.race([
          send('Target.createBrowserContext', { disposeOnDetach: true }),
          new Promise((_, no) => { ctxTimer = setTimeout(() => no(new Error('browser context timeout')), 1500) }),
        ]).finally(() => clearTimeout(ctxTimer))
        browserContextId = res.browserContextId
      }
      const tab = async () => {
        // A window each: in one window only the front tab counts as seen, and the others' frames stall.
        const params = browserContextId ? { url: 'about:blank', newWindow: true, browserContextId } : { url: 'about:blank', newWindow: true }
        const { targetId } = await send('Target.createTarget', params)
        openTabs.add(targetId)
        try {
          const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
          await send('Page.enable', {}, sessionId)
          await send('Runtime.enable', {}, sessionId)
          await send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId)
          const run = async expression => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId))?.result?.value
          const close = () => {
            openTabs.delete(targetId)
            return ws.readyState === WebSocket.OPEN ? send('Target.closeTarget', { targetId }).catch(() => {}) : Promise.resolve()
          }
          return { send: (m, p) => send(m, p, sessionId), run, close }
        } catch (e) {
          openTabs.delete(targetId)
          if (ws.readyState === WebSocket.OPEN) send('Target.closeTarget', { targetId }).catch(() => {})
          throw e
        }
      }
      const stop = () => {
        idleTabs.length = 0
        if (ws.readyState === WebSocket.OPEN) {
          if (browserContextId) {
            try { send('Target.disposeBrowserContext', { browserContextId }).catch(() => {}) } catch {}
          } else {
            for (const targetId of openTabs) try { send('Target.closeTarget', { targetId }).catch(() => {}) } catch {}
          }
        }
        openTabs.clear()
        try { ws.close() } catch { /* gone */ }
        if (!shared && proc) stopChrome(proc)
      }
      return { proc, ws, tab, idleTabs, waitReady, shared, touch, stop }
    }

    // Reuse the session's warm headless Chrome daemon when already running (or mid-startup),
    // avoiding a second cold Chrome launch; never kills the shared daemon on idle or close.
    if (process.env.PROTO_NO_WARM_CHROME !== '1') {
      const stateFile = join(root, '.proto', 'chrome.json')
      const lockDir = join(root, '.proto', 'chrome-daemon.lock')
      const readWarm = () => {
        try {
          const cur = JSON.parse(readFileSync(stateFile, 'utf8'))
          return cur?.wsUrl && alive(cur.pid) ? cur : null
        } catch { return null }
      }
      let warm = readWarm()
      if (!warm && existsSync(lockDir)) {
        for (const end = Date.now() + 2500; Date.now() < end && !warm && existsSync(lockDir); ) {
          await new Promise(r => setTimeout(r, 25))
          warm = readWarm()
        }
      }
      if (warm) {
        let ws = null
        try {
          ws = await tryOpenWs(warm.wsUrl, 600)
          const touch = () => { try { const now = new Date(); utimesSync(stateFile, now, now) } catch {} }
          touch()
          return await build(ws, { shared: true, touch })
        } catch {
          try { ws?.close() } catch {}
          /* warm daemon unavailable, fall back to ephemeral Chrome */
        }
      }
    }

    const profile = mkdtempSync(join(tmpdir(), 'proto-stills-'))
    // Its tabs all work at once: none is put in the background and slowed.
    const proc = startChrome([`--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    try {
      const wsUrl = await new Promise((ok, no) => {
        let b = ''
        const timer = setTimeout(() => no(new Error('Chrome did not start')), 15_000)
        proc.stderr.on('data', d => { b += d; const m = b.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(timer); ok(m[1]) } })
        proc.on('exit', () => { clearTimeout(timer); no(new Error('Chrome exited')) })
      })
      const ws = await tryOpenWs(wsUrl, 3000)
      return await build(ws, { shared: false, proc })
    } catch (e) {
      stopChrome(proc)
      throw e
    }
  }

  async function take({ hash, route, w, h, theme }, { send, run }, owner) {
    owner.touch?.()
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: DPR, mobile: false })
    await send('Emulation.setEmulatedMedia', { media: '', features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: theme }] })
    // Clear any previous document's ready flag before navigating on a reused tab so fast waitReady polling
    // cannot observe the prior route's data-ready="1" before the new navigation commits.
    await run('try { delete document.documentElement.dataset.ready } catch {}').catch(() => {})
    await send('Page.navigate', { url: `${origin()}/${route}?dv=1&theme=${theme}&shot=1` })
    // A page that never says it's ready (a design that throws) is taken as it is after ~4 s, so it
    // doesn't hold a tab the others are waiting for.
    await owner.waitReady(run, { tries: 270, every: 15 })
    // The design alone: the shell's own controls and Vite's error overlay are hidden. Smart settle:
    // observes DOM mutations across the full mount subtree, waits for stylesheets + fonts + visible
    // images in parallel (capped at 2 s each), a brief grace floor (250 ms) for delayed reveals,
    // and until finite CSS/WAAPI animations and script-driven mutations stay quiet for 60 ms (cap 5 s).
    await run(`(async () => {
      const s = document.createElement('style'); s.textContent = '[data-proto-ui], vite-error-overlay { display: none !important }'; document.head.append(s)
      const sleep = ms => new Promise(r => setTimeout(r, ms)), frame = () => new Promise(r => requestAnimationFrame(r)), t0 = performance.now()
      const most = p => Promise.race([p, sleep(2000)])
      const root = document.querySelector('[data-mount]') ?? document.body
      let lastChange = t0
      const obs = new MutationObserver(() => { lastChange = performance.now() })
      obs.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
      try {
        await frame(); await frame()
        const pendingSheets = [...document.querySelectorAll('link[rel=stylesheet]')].filter(l => !l.sheet)
        const waitFonts = (pendingSheets.length
          ? Promise.all(pendingSheets.map(l => new Promise(r => { l.addEventListener('load', r, { once: true }); l.addEventListener('error', r, { once: true }); setTimeout(r, 2000) }))).then(frame)
          : Promise.resolve()
        ).then(() => most(document.fonts.ready))
        const visibleImgs = [...document.images].filter(i => i.complete || i.loading !== 'lazy' || i.getBoundingClientRect().top < innerHeight)
        const waitImgs = most(Promise.all(visibleImgs.map(i => i.decode().catch(() => {}))))
        await Promise.all([waitFonts, waitImgs])
        while (performance.now() - t0 < 5000) {
          const now = performance.now()
          const moving = document.getAnimations().some(a => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity)
          if (moving) lastChange = now
          if (now - t0 >= 250 && now - lastChange >= 60) break
          await frame()
        }
        await frame()
      } finally { obs.disconnect() }
    })()`)
    // Single capture at 1x, then downscale for the card thumbnail (sharp when installed, else OffscreenCanvas in the tab).
    const shot = async scale => (await send('Page.captureScreenshot', { format: 'webp', quality: 86, clip: { x: 0, y: 0, width: w, height: h, scale } })).data
    const fullB64 = await shot(1)
    const full = Buffer.from(fullB64, 'base64')
    const tw = Math.round(w * DPR * THUMB), th = Math.round(h * DPR * THUMB)
    let small = null
    const sharp = getSharp()
    if (sharp) {
      try { small = await sharp(full).resize(tw, th, { fit: 'fill' }).webp({ quality: 86 }).toBuffer() } catch {}
    }
    if (!small) {
      try { small = await downscaleInTab(run, fullB64, tw, th) } catch {}
    }
    if (!small) small = Buffer.from(await shot(THUMB), 'base64')
    mkdirSync(dir, { recursive: true })
    const f = files(hash)
    writeFileSync(f.thumb, small); writeFileSync(f.full, full)
  }

  function prune() {
    try {
      const all = readdirSync(dir).map(n => ({ n, t: statSync(join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t)
      for (const { n } of all.slice(KEEP)) rmSync(join(dir, n), { force: true })
    } catch { /* no folder yet */ }
  }

  // One worker per tab, each taking the next still waiting.
  async function work() {
    running++
    clearTimeout(idle)
    let tab = null, owner = null
    try {
      while (queue.length && !closed) {
        const job = queue.shift()
        let requeued = false
        try {
          if (!chrome) chrome = await (starting ??= launch().finally(() => { starting = null }))
          if (closed) { if (chrome) { chrome.stop(); chrome = null } break }
          let timer, gotTab = false
          const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('took too long')), JOB_MS) })
          try {
            if (owner !== chrome || !tab) {
              if (tab) { void tab.close(); tab = null }
              owner = chrome
              tab = owner.idleTabs.pop() ?? await Promise.race([owner.tab(), late])
            }
            gotTab = true
            await Promise.race([take(job, tab, owner), late])
          } catch (e) {
            // Discard the tab on any error (timeout, detached session, etc.) so a broken tab never returns to idleTabs.
            if (tab) { void tab.close(); tab = null }
            if (!gotTab && owner) {
              owner.stop()
              if (chrome === owner) chrome = null
              owner = null
            }
            throw e
          } finally { clearTimeout(timer) }
          emit({ hash: job.hash, ...urls(job.hash), tw: Math.round(job.w * DPR * THUMB) })
        } catch (e) {
          const disconnected = owner && owner.ws.readyState !== WebSocket.OPEN
          if (disconnected) {
            owner.stop()
            if (chrome === owner) chrome = null
            tab = null; owner = null
          }
          if (closed) break
          // If the shared warm daemon went away mid-job, retry once on fallback ephemeral Chrome.
          if (disconnected && !job.retried && !closed) {
            job.retried = true
            queue.unshift(job)
            requeued = true
            continue
          }
          emit({ hash: job.hash, error: String(e?.message || e).slice(0, 200) })
          console.error(`stills: ${job.route} (${job.w}x${job.h}) was not taken: ${e?.message || e}`)
          // A Chrome whose connection broke is started again for the next one; a page that failed
          // leaves it (and the other tabs' stills) be.
          if (chrome && chrome.ws.readyState !== WebSocket.OPEN) { chrome.stop(); chrome = null }
        } finally { if (!requeued) queued.delete(job.hash) }
      }
    } finally {
      if (tab) {
        if (!closed && owner === chrome && owner.ws.readyState === WebSocket.OPEN && owner.idleTabs.length < TABS) {
          owner.idleTabs.push(tab)
        } else {
          void tab.close()
        }
        tab = null
      }
      if (--running === 0) {
        if (closed) {
          if (chrome) { chrome.stop(); chrome = null }
        } else {
          prune()
          idle = setTimeout(() => { if (!running && chrome) { chrome.stop(); chrome = null } }, IDLE_MS)
        }
      }
    }
  }
  const drain = () => { while (!closed && running < TABS && queue.length) void work() }

  return {
    /** A still now ({url, thumb, tw}), or once it's taken ({pending, hash}, then the page hears `proto:still`). */
    ask(data) {
      const { route, theme = 'light' } = data
      const w = Math.round(Number(data.w)), h = Math.round(Number(data.h))
      if (typeof route !== 'string' || !ROUTE.test(route)) throw Object.assign(new Error('route is <slug>/<letter>'), { status: 400 })
      if (!(w >= 100 && w <= 4000 && h >= 100 && h <= 4000)) throw Object.assign(new Error('w and h are 100 to 4000'), { status: 400 })
      if (theme !== 'light' && theme !== 'dark') throw Object.assign(new Error('theme is light or dark'), { status: 400 })
      const hash = stillKey(root, { route, w, h, theme }, refresh ? verify : null, modules)
      const tw = Math.round(w * DPR * THUMB)
      if (has(hash)) return { hash, ...urls(hash), tw }
      if (!skill) return { unavailable: true }
      if (!queued.has(hash)) { queued.add(hash); queue.push({ hash, route, w, h, theme }) }
      drain()
      return { hash, pending: true }
    },
    /** The file behind a /__proto/stills/<name> URL, or null. */
    file(name) {
      if (!/^[0-9a-f]{20}(-s)?\.webp$/.test(name)) return null
      try { const path = join(dir, name); statSync(path); return path } catch { return null }
    },
    close() {
      watcher?.off?.('all', edited)
      clearTimeout(check?.timer)
      shared.delete(src)
      closed = true; clearTimeout(idle); queue.length = 0; if (chrome) { chrome.stop(); chrome = null }
    },
  }
}
