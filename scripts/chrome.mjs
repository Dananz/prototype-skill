// Finds a Chromium browser for the headless screenshots: Chrome first, then Chromium, then
// Edge (on every Windows machine). Set CHROME to a browser's executable to choose one.
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, existsSync, lstatSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, unlinkSync, utimesSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { dirname, join, relative, resolve, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The browser's executable, or undefined when this machine has none. */
export function chromePath() {
  if (process.env.CHROME) return process.env.CHROME
  const env = process.env
  const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
  const paths = {
    darwin: ['Google Chrome', 'Chromium', 'Microsoft Edge'].map(app => `/Applications/${app}.app/Contents/MacOS/${app}`),
    win32: ['Google/Chrome/Application/chrome.exe', 'Chromium/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].flatMap(p => roots.map(r => join(r, p))),
  }[process.platform] ?? []
  const found = paths.find(p => existsSync(p))
  if (found) return found
  for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [bin], { encoding: 'utf8', windowsHide: true })
    if (r.status === 0) return r.stdout.split(/\r?\n/)[0].trim()
  }
}
export function findChrome() {
  const found = chromePath()
  if (found) return found
  console.error('No Chrome, Chromium or Edge found. Install Chrome, or set CHROME to a Chromium browser\'s executable.')
  process.exit(1)
}

// Headless, in a process group of its own, so stopping it stops its helpers too (renderers, the
// crash handler). A helper left running keeps the script's pipe open, so the script never
// exits, and keeps its memory.
// The --user-data-dir profile in args belongs to this Chrome: stopChrome deletes it, and so does the
// script's exit (process.exit, an error, Ctrl+C) when the script never stopped Chrome itself.
// On Windows Chrome's own temp files (a 160 KB GUID.tmp or two per run) go in the profile too, so they
// leave with it.
export function startChrome(args) {
  sweepProfiles()
  const profile = args.find(a => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length)
  const env = profile && process.platform === 'win32' ? { ...process.env, TEMP: profile, TMP: profile } : process.env
  const chrome = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=0', ...args, 'about:blank'], { env, stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32', windowsHide: true })
  chrome.profile = profile
  track(chrome)
  return chrome
}
// Also stops a Chrome this file did not start (a script's own copy of the launch code), and deletes the
// --user-data-dir it was spawned with, as long as that profile is in the temp folder.
export function stopChrome(chrome) {
  if (chrome.stopped) return
  chrome.stopped = true
  live.delete(chrome)
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { windowsHide: true })
  else try { process.kill(-chrome.pid, 'SIGKILL') } catch { /* already gone */ }
  chrome.kill('SIGKILL')
  chrome.stderr?.destroy()
  // Windows keeps the profile's files locked until Chrome has really exited, a moment after taskkill
  // returns. (Elsewhere open files delete fine, and the killed child stays a zombie until the event loop
  // reaps it, so waiting would only stall.)
  if (process.platform === 'win32') for (const t0 = Date.now(); alive(chrome.pid) && Date.now() - t0 < 3000;) sleep(25)
  const profile = chrome.profile ?? chrome.spawnargs?.find(a => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length)
  if (profile && inTemp(profile)) removeProfile(profile)
}
// Only a folder inside the temp folder is a throwaway profile; a real one elsewhere is never deleted.
// Both sides are resolved, so a short (8.3) and a long spelling of the same folder agree.
const inTemp = dir => {
  try { const r = relative(realpathSync.native(tmpdir()), realpathSync.native(resolve(dir))); return !!r && !r.startsWith('..') && !isAbsolute(r) } catch { return false }
}

// Deletes a profile, retrying while Chrome's helpers still hold files. rmSync's own maxRetries is no help
// here: on Node 24 it gave up on Windows' EPERM at once, which leaked every profile (2,600 folders, 93 GB
// in a week). Says so on stderr when the profile stays.
export function removeProfile(dir, { budget = 5000 } = {}) {
  const t0 = Date.now()
  for (let wait = 25; ; wait = Math.min(wait * 2, 800)) {
    try { rmSync(dir, { recursive: true, force: true }); return true } catch (e) {
      if (Date.now() - t0 + wait > budget) { console.error(`chrome: could not delete the profile ${dir}: ${e.code || e.message}`); return false }
    }
    sleep(wait)
  }
}

// A script killed outright (a tool's timeout, Task Manager) runs no handler and leaves its profile, so each
// start deletes, from the temp folder's top level, the skill's own profiles that are more than a day old.
// With PROTO_CHROME_SWEEP_ALL=1, Windows also sweeps other programs' Chrome leftovers. This is opt-in:
// another program may retain a profile for later reuse even without an active browser. It deletes what is more than a day old and shaped like Chrome's: a folder with a profile's
// files (DevToolsActivePort, Crashpad, or Local State beside Default), whatever its name; the folders Chrome
// and Playwright name scoped_dir*, chrome_chrome_Unpacker* and playwright_chromiumdev_profile-*; and the
// <GUID>.tmp files that are Chrome's component downloads (they start with "Cr24", a CRX package). Elsewhere
// open files delete fine, so nothing leaks there, and the sweep stays on the skill's own names.
// A folder's age says little about whether a browser still runs in it (its time changes only when an entry
// right inside it comes or goes), so a profile a browser has open is never touched: see inUse. And on Windows a
// folder is renamed before it is deleted, which Windows refuses while a program holds a file in it, so a
// folder goes whole or stays whole, never half-deleted.
// Anything newer, any link (a link at the top is never entered), the claude folder and everything else stay.
// It spends about 2 s at most, so a backlog goes over several starts, and skips what it can't delete yet.
const OWN = /^(proto-(shoot|compare|perf|snap|smoke)|panel-verify)-/
const NAMED = /^(scoped_dir|chrome_chrome_Unpacker|playwright_chromiumdev_profile-)/
const GUID_TMP = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/i
const profileShaped = dir => existsSync(join(dir, 'DevToolsActivePort')) || existsSync(join(dir, 'Crashpad')) || (existsSync(join(dir, 'Local State')) && existsSync(join(dir, 'Default')))
const isCrx = file => {
  const head = Buffer.alloc(4), fd = openSync(file, 'r')
  try { return readSync(fd, head, 0, 4, 0) === 4 && head.toString('latin1') === 'Cr24' } finally { closeSync(fd) }
}
// Whether a browser has this profile open, by the mark Chrome itself checks before it shares a profile. On
// Windows a running Chrome holds <profile>/lockfile open, so deleting it fails (a free one goes now, as its
// folder is about to). Elsewhere SingletonLock is a link to "<host>-<pid>": in use while that process runs,
// and taken as in use when it names another machine or can't be read.
export function inUse(dir, platform = process.platform) {
  if (platform === 'win32') {
    try { unlinkSync(join(dir, 'lockfile')); return false } catch (e) { return e.code !== 'ENOENT' }
  }
  let target
  try { target = readlinkSync(join(dir, 'SingletonLock')) } catch (e) { return e.code !== 'ENOENT' }
  const at = target.lastIndexOf('-'), pid = Number(target.slice(at + 1))
  return at < 1 || target.slice(0, at) !== hostname() || !Number.isInteger(pid) || alive(pid)
}
export function sweepProfiles({ budget = 2000, age = 86_400_000, root = tmpdir(), platform = process.platform, broad = process.env.PROTO_CHROME_SWEEP_ALL === '1' } = {}) {
  const t0 = Date.now(), win = platform === 'win32', all = win && broad
  let names
  try { names = readdirSync(root) } catch { return }
  for (const name of names) {
    if (Date.now() - t0 > budget) return
    if (name.toLowerCase() === 'claude') continue
    const path = join(root, name)
    try {
      const s = lstatSync(path)
      if (s.isSymbolicLink() || Date.now() - s.mtimeMs <= age) continue
      if (s.isDirectory()) {
        if (!(OWN.test(name) || all && (NAMED.test(name) || profileShaped(path))) || inUse(path, platform)) continue
        if (!win) { rmSync(path, { recursive: true, force: true }); continue }
        const gone = `${path}.sweep-${process.pid}` // keeps its name's start, so a later sweep finishes it
        renameSync(path, gone)
        rmSync(gone, { recursive: true, force: true })
      } else if (all && s.isFile() && GUID_TMP.test(name) && isCrx(path)) rmSync(path, { force: true })
    } catch { /* in use, or gone */ }
  }
}

// Chromes not stopped yet. The script's exit stops them; Ctrl+C, a closed console and SIGTERM exit the
// script (with 1, as the scripts' own handlers do) so that runs too. A kill that ends the script outright
// runs nothing, which the sweep covers.
const live = new Set()
let hooked = false
function track(chrome) {
  if (!hooked) {
    hooked = true
    process.on('exit', () => { for (const c of [...live]) stopChrome(c) })
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', ...(process.platform === 'win32' ? ['SIGBREAK'] : [])]) process.on(sig, () => process.exit(1))
  }
  live.add(chrome)
}
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
// Signal 0 only asks whether the process still runs; on Windows libuv checks its exit code.
const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

class ChromeDisconnected extends Error {
  constructor() { super('Chrome connection closed') }
}
/** A page whose script never yields (an endless loop in the design) answers nothing, ever. */
export class PageStuck extends Error {
  constructor(seconds) { super(`the page stopped answering for ${seconds} s (an endless loop in the design?)`) }
}

// The page marks <html data-ready="1"> once the shell has drawn. Mid-navigation documentElement can be
// null and a page error is only "not yet". A lost connection or a stuck page is final. `evaluate` runs an expression in
// the page and resolves to its value. False if the page wasn't ready within tries × every ms.
export async function waitReady(evaluate, { tries = 700, every = 15 } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await evaluate('document.documentElement?.dataset.ready === "1"')) return true
    } catch (e) {
      if (e instanceof ChromeDisconnected || e instanceof PageStuck) throw e
    }
    await new Promise(r => setTimeout(r, every))
  }
  return false
}

const THIS_DIR = dirname(fileURLToPath(import.meta.url))

/** Fire-and-forget warm headless Chrome startup for a session (returns immediately, ~2 ms). */
export function ensureWarmChrome(sessionDir) {
  if (!sessionDir || process.env.PROTO_NO_WARM_CHROME === '1') return
  const stateFile = join(sessionDir, '.proto', 'chrome.json')
  try {
    const cur = JSON.parse(readFileSync(stateFile, 'utf8'))
    if (cur?.pid && alive(cur.pid) && cur?.daemonPid && alive(cur.daemonPid)) return
  } catch { /* not started yet */ }
  try {
    const child = spawn(process.execPath, [join(THIS_DIR, 'chrome-daemon.mjs'), sessionDir], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    })
    child.unref()
  } catch { /* non-fatal */ }
}

/** Stops a session's warm headless Chrome daemon and deletes its state & profile. */
export function stopWarmChrome(sessionDir) {
  if (!sessionDir) return
  const stateFile = join(sessionDir, '.proto', 'chrome.json')
  let cur = null
  try { cur = JSON.parse(readFileSync(stateFile, 'utf8')) } catch {}
  try { rmSync(stateFile, { force: true }) } catch {}
  if (!cur) return
  if (cur.daemonPid && alive(cur.daemonPid)) {
    try { process.kill(cur.daemonPid, 'SIGTERM') } catch {}
  }
  if (cur.pid && alive(cur.pid)) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(cur.pid), '/T', '/F'], { windowsHide: true })
    else try { process.kill(-cur.pid, 'SIGKILL') } catch { try { process.kill(cur.pid, 'SIGKILL') } catch {} }
  }
  if (cur.profile && inTemp(cur.profile)) removeProfile(cur.profile)
}

function tryOpenWs(wsUrl, timeoutMs = 400) {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(wsUrl)
    const t = setTimeout(() => { try { ws.close() } catch {}; fail(new Error('ws timeout')) }, timeoutMs)
    ws.onopen = () => { clearTimeout(t); ok(ws) }
    ws.onclose = ws.onerror = () => { clearTimeout(t); fail(new ChromeDisconnected()) }
  })
}

/**
 * Connects to a session's warm headless Chrome (starting the background daemon if needed),
 * or falls back to an ephemeral Chrome instance. Returns `{ ws, send, onEvent, close }`.
 * Nobody is there to answer a page's alert, confirm or prompt, which blocks it: each is cancelled.
 * A page that leaves `stuck` checks in a row (one every `every` ms) unanswered while a command waits
 * on it is closed and its commands fail with PageStuck; other pages go on.
 */
export async function connectChrome(sessionDir, { prefix = 'proto-chrome-', extraArgs = [], stuck = 15, every = 1000 } = {}) {
  const wrap = (ws, onClose) => {
    let nextId = 0
    const pending = new Map()
    const listeners = new Set()
    const targets = new Map(), missed = new Map() // by session: its target, its checks not answered yet
    const said = new Set()
    const post = (method, params, sessionId) => { const id = ++nextId; ws.send(JSON.stringify({ id, method, params, sessionId })); return id }
    const cancel = ({ type, message }, sessionId) => {
      // A page left through beforeunload is let go; any other dialog gets the answer that changes nothing.
      post('Page.handleJavaScriptDialog', { accept: type === 'beforeunload' }, sessionId)
      const line = `chrome: the page opened ${type === 'alert' ? 'an' : 'a'} ${type}(${JSON.stringify(String(message).slice(0, 80))}): cancelled, nobody is there to answer it`
      if (type !== 'beforeunload' && !said.has(line)) { said.add(line); console.error(line) }
    }
    // Checks, not time: a Mac that slept, or a busy script, counts none.
    const watch = setInterval(() => {
      const waiting = new Set([...pending.values()].filter(p => p.sessionId && !p.check).map(p => p.sessionId))
      for (const sessionId of missed.keys()) if (!waiting.has(sessionId)) missed.delete(sessionId)
      for (const sessionId of waiting) {
        const n = missed.get(sessionId) ?? 0
        if (n >= stuck) {
          if (targets.has(sessionId)) post('Target.closeTarget', { targetId: targets.get(sessionId) }) // else it keeps a core busy in the warm Chrome
          for (const [id, p] of pending) if (p.sessionId === sessionId) { pending.delete(id); p.fail(new PageStuck(Math.round(stuck * every / 1000))) }
          missed.delete(sessionId)
          continue
        }
        missed.set(sessionId, n + 1)
        const answered = () => missed.set(sessionId, 0)
        try { pending.set(post('Runtime.evaluate', { expression: '1' }, sessionId), { ok: answered, fail: answered, sessionId, check: true }) } catch { /* closing */ }
      }
    }, every)
    watch.unref?.()
    ws.onmessage = e => {
      const msg = JSON.parse(e.data)
      if (msg.id && pending.has(msg.id)) {
        const { ok, fail } = pending.get(msg.id)
        pending.delete(msg.id)
        msg.error ? fail(new Error(msg.error.message)) : ok(msg.result)
      } else if (msg.method) {
        if (msg.method === 'Page.javascriptDialogOpening') cancel(msg.params, msg.sessionId)
        for (const fn of listeners) fn(msg)
      }
    }
    let closed = false
    const send = (method, params = {}, sessionId) => new Promise((ok, fail) => {
      if (closed || ws.readyState !== WebSocket.OPEN) return fail(new ChromeDisconnected())
      const id = ++nextId
      if (method === 'Target.attachToTarget') { const done = ok; ok = r => { targets.set(r.sessionId, params.targetId); done(r) } }
      pending.set(id, { ok, fail, sessionId })
      try { ws.send(JSON.stringify({ id, method, params, sessionId })) }
      catch (e) { pending.delete(id); fail(e) }
    })
    const onEvent = fn => { listeners.add(fn); return () => listeners.delete(fn) }
    const close = () => {
      if (closed) return
      closed = true
      clearInterval(watch)
      // No reply can arrive now. Wake every tab, including callers waiting to clean up.
      for (const { fail } of pending.values()) fail(new ChromeDisconnected())
      pending.clear()
      listeners.clear()
      try { ws.close() } catch {}
      onClose()
    }
    ws.onclose = ws.onerror = close
    return { ws, send, onEvent, close }
  }

  if (sessionDir && process.env.PROTO_NO_WARM_CHROME !== '1' && extraArgs.length === 0) {
    const stateFile = join(sessionDir, '.proto', 'chrome.json')
    const readLive = () => {
      try {
        const cur = JSON.parse(readFileSync(stateFile, 'utf8'))
        return cur?.wsUrl && alive(cur.pid) ? cur : null
      } catch { return null }
    }
    let cur = readLive()
    if (!cur) {
      ensureWarmChrome(sessionDir)
      for (const end = Date.now() + 5000; Date.now() < end && !cur; ) {
        await new Promise(r => setTimeout(r, 25))
        cur = readLive()
      }
    }
    if (cur) {
      try {
        const ws = await tryOpenWs(cur.wsUrl, 600)
        try { const now = new Date(); utimesSync(stateFile, now, now) } catch {}
        return wrap(ws, () => {})
      } catch { /* fall through to ephemeral */ }
    }
  }

  const profile = mkdtempSync(join(tmpdir(), prefix))
  const chrome = startChrome([`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', ...extraArgs])
  const cleanup = () => {
    stopChrome(chrome)
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } catch {}
  }
  try {
    const wsUrl = await new Promise((ok, fail) => {
      let buf = ''
      chrome.stderr.on('data', d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) ok(m[1]) })
      chrome.on('exit', () => fail(new Error('Chrome exited before DevTools was ready')))
    })
    const ws = await tryOpenWs(wsUrl, 3000)
    return wrap(ws, cleanup)
  } catch (e) {
    cleanup()
    throw e
  }
}

/** The page's tools capture the classic stage (the design full size in [data-layers] [data-mount]):
 *  open a page as a browser that turned the project tree off, unless the address asks for it
 *  (?tree=1). Call right after attaching to the page, before navigating. */
export async function classicShell(send, sessionId) {
  await send('Page.enable', {}, sessionId) // the script below only runs on a page whose Page domain is on
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { if (localStorage.getItem('proto-tree') === null) localStorage.setItem('proto-tree', '0') } catch {}",
  }, sessionId)
}
