#!/usr/bin/env node
// Detached warm headless Chrome supervisor for a prototype session.
// Keeps one headless Chrome alive across `proto shoot`, `proto compare`, and `proto perf` calls
// so each shot avoids cold Chrome launch + cold Vite bundle fetch. Automatically exits and cleans
// up its profile when the session's Vite server stops or after 10 minutes idle.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startChrome, stopChrome } from './chrome.mjs'

const sessionDir = process.argv[2]
if (!sessionDir) process.exit(1)

const protoDir = join(sessionDir, '.proto')
const stateFile = join(protoDir, 'chrome.json')
const lockDir = join(protoDir, 'chrome-daemon.lock')
const IDLE_MS = 10 * 60_000

const alive = pid => {
  if (!pid) return false
  try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' }
}
const readJson = f => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }

// Ensure only one daemon starts per session.
mkdirSync(protoDir, { recursive: true })
let gotLock = false
try {
  mkdirSync(lockDir)
  gotLock = true
} catch {
  // Check if lock is stale (> 15s old) or existing daemon is already alive.
  const cur = readJson(stateFile)
  if (cur && alive(cur.pid) && alive(cur.daemonPid)) process.exit(0)
  try {
    if (Date.now() - statSync(lockDir).mtimeMs > 15_000) {
      rmSync(lockDir, { recursive: true, force: true })
      mkdirSync(lockDir)
      gotLock = true
    } else {
      process.exit(0)
    }
  } catch { process.exit(0) }
}

const existing = readJson(stateFile)
if (existing && alive(existing.pid) && alive(existing.daemonPid)) {
  if (gotLock) try { rmSync(lockDir, { recursive: true, force: true }) } catch {}
  process.exit(0)
}

const profile = mkdtempSync(join(tmpdir(), 'proto-shoot-warm-'))
const chrome = startChrome([
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--hide-scrollbars',
])

let cleaned = false
const cleanup = () => {
  if (cleaned) return
  cleaned = true
  stopChrome(chrome)
  const cur = readJson(stateFile)
  if (!cur || cur.daemonPid === process.pid) {
    try { rmSync(stateFile, { force: true }) } catch {}
  }
  if (gotLock) try { rmSync(lockDir, { recursive: true, force: true }) } catch {}
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { cleanup(); process.exit(0) })
process.on('exit', cleanup)

try {
  const wsUrl = await new Promise((ok, fail) => {
    let buf = ''
    const t = setTimeout(() => fail(new Error('Chrome DevTools timeout')), 15_000)
    chrome.stderr.on('data', d => {
      buf += d
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/)
      if (m) { clearTimeout(t); ok(m[1]) }
    })
    chrome.on('exit', () => { clearTimeout(t); fail(new Error('Chrome exited')) })
  })

  const tmp = `${stateFile}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({
    pid: chrome.pid,
    daemonPid: process.pid,
    wsUrl,
    profile,
    startedAt: Date.now(),
    touchedAt: Date.now(),
  }) + '\n')
  renameSync(tmp, stateFile)
  if (gotLock) { try { rmSync(lockDir, { recursive: true, force: true }) } catch {}; gotLock = false }

  // Pre-warm Vite's optimizeDeps & Chrome's HTTP/V8 cache in the background (non-blocking).
  ;(async () => {
    try {
      const sess = readJson(join(sessionDir, 'session.json'))
      if (!sess?.localUrl) return
      const ws = new WebSocket(wsUrl)
      await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; setTimeout(() => fail(new Error('timeout')), 3000) })
      let id = 0
      const pending = new Map()
      ws.onmessage = e => {
        const m = JSON.parse(e.data)
        if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.fail(new Error(m.error.message)) : p.ok(m.result) }
      }
      const send = (method, params = {}, sessionId) => new Promise((ok, fail) => { const n = ++id; pending.set(n, { ok, fail }); ws.send(JSON.stringify({ id: n, method, params, sessionId })) })
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      await send('Page.navigate', { url: `${sess.localUrl}?hints=0` }, sessionId)
      for (let i = 0; i < 150; i++) {
        const r = await send('Runtime.evaluate', { expression: 'document.documentElement?.dataset.ready === "1"', returnByValue: true }, sessionId).catch(() => null)
        if (r?.result?.value) break
        await new Promise(r => setTimeout(r, 30))
      }
      await send('Target.closeTarget', { targetId }).catch(() => {})
      ws.close()
    } catch { /* best-effort pre-warm */ }
  })()

  // Watchdog: exit cleanly if Chrome dies, chrome.json is removed, Vite server stops, or idle > 10m.
  chrome.on('exit', () => { cleanup(); process.exit(0) })
  const iv = setInterval(() => {
    if (!alive(chrome.pid)) { clearInterval(iv); cleanup(); process.exit(0) }
    const cur = readJson(stateFile)
    if (!cur || cur.daemonPid !== process.pid) { clearInterval(iv); cleanup(); process.exit(0) }
    const sess = readJson(join(sessionDir, 'session.json'))
    if (sess && sess.pid && !alive(sess.pid)) { clearInterval(iv); cleanup(); process.exit(0) }
    const mtime = (() => { try { return statSync(stateFile).mtimeMs } catch { return cur.touchedAt || 0 } })()
    const last = Math.max(cur.touchedAt || 0, mtime)
    if (Date.now() - last > IDLE_MS) { clearInterval(iv); cleanup(); process.exit(0) }
  }, 15_000)
} catch {
  cleanup()
  process.exit(1)
}
