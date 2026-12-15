// End-to-end unit checks for scripts/snap.mjs: parallel tab capture, smart settle (including
// rAF-driven entrances and infinite CSS animations), warm Chrome reuse with zero tab leaks on
// SIGTERM/error, isolated browser context, and mid-run daemon-death recovery.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ensureWarmChrome, stopWarmChrome } from '../scripts/chrome.mjs'

const skill = dirname(dirname(fileURLToPath(import.meta.url)))
const chrome = process.env.CHROME || (process.platform === 'darwin'
  ? ['Google Chrome', 'Chromium', 'Microsoft Edge'].map(a => `/Applications/${a}.app/Contents/MacOS/${a}`).find(p => existsSync(p))
  : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find(b => spawnSync('which', [b]).status === 0))
const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

const runAsync = (cmd, args, timeout = 30_000) => new Promise((ok, fail) => {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = '', stderr = ''
  child.stdout.on('data', d => { stdout += d })
  child.stderr.on('data', d => { stderr += d })
  const t = setTimeout(() => { child.kill('SIGKILL'); fail(new Error(`timed out after ${timeout}ms`)) }, timeout)
  child.on('exit', status => { clearTimeout(t); ok({ status, stdout, stderr }) })
  child.on('error', e => { clearTimeout(t); fail(e) })
})

async function pageTargetCount(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  try {
    const res = await new Promise((ok, no) => {
      ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id === 1) m.error ? no(new Error(m.error.message)) : ok(m.result) }
      ws.send(JSON.stringify({ id: 1, method: 'Target.getTargets', params: {} }))
    })
    return (res.targetInfos || []).filter(t => t.type === 'page').length
  } finally { ws.close() }
}

function startFixtureServer(onReq) {
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1')
    const route = u.pathname.replace(/^\//, '')
    onReq?.(route)
    const [proto, id] = route.split('/')
    res.setHeader('content-type', 'text/html')
    if (proto === 'broken') {
      res.end('<!doctype html><body><script>document.documentElement.dataset.ready = "1"</script></body>')
      return
    }
    const anim = id === 'C'
      ? '<style>@keyframes enter { from { opacity: 0; } to { opacity: 1; } } .box { animation: enter 140ms ease-out both; }</style>'
      : id === 'D'
        ? '<style>@keyframes spin { from { opacity: 1; } to { opacity: 0.6; } } .dot { animation: spin 1s linear infinite; }</style>'
        : ''
    // Variant E: rAF fade starting after 150 ms delay (450 ms fade)
    // Variant G: setTimeout reveal at 200 ms
    // Variant H: 400 ms count-up to 900
    // Variant I: rAF fade on element #150 (past any naive element cap)
    const extraNodes = id === 'I'
      ? Array.from({ length: 150 }, (_, i) => `<i data-pad="${i}" style="display:inline-block;width:1px;height:1px"></i>`).join('') + '<div class="deep-fade" style="opacity:0">Deep target</div>'
      : ''
    const rafScript = id === 'E'
      ? `<script>
          const box = document.querySelector('.box')
          box.style.opacity = '0'
          setTimeout(() => {
            const t0 = performance.now()
            const step = now => {
              const p = Math.min(1, (now - t0) / 450)
              box.style.opacity = String(p)
              if (p < 1) requestAnimationFrame(step)
            }
            requestAnimationFrame(step)
          }, 150)
        </script>`
      : id === 'G'
        ? `<script>
            const box = document.querySelector('.box')
            box.style.opacity = '0'
            setTimeout(() => { box.style.opacity = '1'; document.querySelector('h1').textContent = 'hero G revealed' }, 200)
          </script>`
        : id === 'H'
          ? `<script>
              const el = document.querySelector('h1')
              const t0 = performance.now()
              const tick = now => {
                const p = Math.min(1, (now - t0) / 400)
                el.textContent = 'hero H count=' + Math.round(p * 900)
                if (p < 1) requestAnimationFrame(tick)
              }
              requestAnimationFrame(tick)
            </script>`
          : id === 'I'
            ? `<script>
                const el = document.querySelector('.deep-fade')
                const t0 = performance.now()
                const step = now => {
                  const p = Math.min(1, (now - t0) / 350)
                  el.style.opacity = String(p)
                  if (p < 1) requestAnimationFrame(step)
                }
                requestAnimationFrame(step)
              </script>`
            : ''
    const storageRead = id === 'F'
      ? `<script>document.querySelector('h1').textContent += ' ls=' + (localStorage.getItem('polluted') || 'clean')</script>`
      : ''
    res.end(`<!doctype html><html><head>${anim}</head><body style="margin:0;font-family:sans-serif">
      <div data-layers><div><div data-mount>
        <section class="box" data-proto-src="${route}" style="padding:20px;background:#ffffff;color:#111827">
          <h1 style="margin:0;font-size:24px;font-weight:700">${proto} ${id}</h1>
          <span class="dot" style="display:inline-block;width:10px;height:10px;background:#10b981"></span>
          ${extraNodes}
        </section>
      </div></div></div>
      ${rafScript}${storageRead}
      <script>document.documentElement.dataset.ready = "1"</script>
    </body></html>`)
  })
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)))
}

test('snap.mjs captures in parallel, settles rAF entrances, isolates browser context, leaks 0 tabs on SIGTERM, and recovers if warm daemon dies', { skip: !chrome && 'no Chrome', timeout: 90_000 }, async () => {
  let onReq = null
  const site = await startFixtureServer(route => onReq?.(route))
  const sessionDir = mkdtempSync(join(tmpdir(), 'snap-unit-sess-'))
  const outsideDir = mkdtempSync(join(tmpdir(), 'snap-unit-out-'))
  const url = `http://127.0.0.1:${site.address().port}/`
  const spec = [
    { route: 'hero/A', proto: 'hero', id: 'A', name: 'Static', title: 'Hero', kind: 'web' },
    { route: 'hero/B', proto: 'hero', id: 'B', name: 'Second', title: 'Hero', kind: 'web' },
    { route: 'hero/C', proto: 'hero', id: 'C', name: 'Finite anim', title: 'Hero', kind: 'web' },
    { route: 'hero/D', proto: 'hero', id: 'D', name: 'Infinite anim', title: 'Hero', kind: 'web' },
    { route: 'hero/E', proto: 'hero', id: 'E', name: 'Delayed rAF fade', title: 'Hero', kind: 'web' },
    { route: 'hero/F', proto: 'hero', id: 'F', name: 'Isolated storage', title: 'Hero', kind: 'web' },
    { route: 'hero/G', proto: 'hero', id: 'G', name: 'Delayed reveal', title: 'Hero', kind: 'web' },
    { route: 'hero/H', proto: 'hero', id: 'H', name: 'Count-up', title: 'Hero', kind: 'web' },
    { route: 'hero/I', proto: 'hero', id: 'I', name: 'Deep rAF fade', title: 'Hero', kind: 'web' },
    { route: 'phone/A', proto: 'phone', id: 'A', name: 'Mobile', title: 'Phone', kind: 'phone', screen: [393, 852] },
  ]
  try {
    // 1. Start warm Chrome daemon and pollute default context localStorage to verify context isolation.
    ensureWarmChrome(sessionDir)
    const stateFile = join(sessionDir, '.proto', 'chrome.json')
    for (let i = 0; i < 200 && !existsSync(stateFile); i++) await new Promise(r => setTimeout(r, 50))
    assert.ok(existsSync(stateFile), 'warm Chrome daemon should start')
    const warm = JSON.parse(readFileSync(stateFile, 'utf8'))
    assert.ok(alive(warm.pid), 'warm Chrome should be running')
    {
      const ws = new WebSocket(warm.wsUrl)
      await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
      let cid = 0
      const pending = new Map()
      ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } }
      const cdp = (method, params = {}, sessionId) => new Promise((ok, no) => { const i = ++cid; pending.set(i, m => m.error ? no(new Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id: i, method, params, sessionId })) })
      const { targetId } = await cdp('Target.createTarget', { url })
      const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true })
      for (let i = 0; i < 60; i++) {
        const r = await cdp('Runtime.evaluate', { expression: 'document.readyState === "complete"', returnByValue: true }, sessionId).catch(() => null)
        if (r?.result?.value) break
        await new Promise(r => setTimeout(r, 25))
      }
      await cdp('Runtime.evaluate', { expression: 'localStorage.setItem("polluted", "dirty")' }, sessionId)
      await cdp('Target.closeTarget', { targetId })
      ws.close()
    }
    await new Promise(r => setTimeout(r, 150))
    const baseTargets = await pageTargetCount(warm.wsUrl)
    const past = new Date(Date.now() - 60_000)
    utimesSync(stateFile, past, past)

    // 2. Warm Chrome reuse when outDir is <sessionDir>/.proto/snaps
    const snapDir = join(sessionDir, '.proto', 'snaps')
    mkdirSync(snapDir, { recursive: true })
    const specFile = join(snapDir, 'spec.json')
    writeFileSync(specFile, JSON.stringify(spec))
    const r1 = await runAsync(process.execPath, [join(skill, 'scripts', 'snap.mjs'), url, snapDir, '672', specFile])
    assert.equal(r1.status, 0, `snap.mjs failed: ${r1.stderr}`)
    assert.ok(alive(warm.pid), 'snap.mjs must leave the shared warm Chrome daemon running')
    assert.ok(statSync(stateFile).mtimeMs > past.getTime() + 1000, 'snap.mjs should have attached to and touched warm Chrome')
    await new Promise(r => setTimeout(r, 200))
    assert.equal(await pageTargetCount(warm.wsUrl), baseTargets, 'snap.mjs must leak 0 tabs on warm Chrome')

    const index = JSON.parse(readFileSync(join(snapDir, 'index.json'), 'utf8'))
    assert.deepEqual(index.map(x => x.route), spec.map(x => x.route), 'index.json should preserve spec order')
    for (const v of spec) {
      const jsx = readFileSync(join(snapDir, `${v.proto}-${v.id}.jsx`), 'utf8')
      assert.ok(jsx.startsWith('export default () => <'), `${v.route} should export a JSX component`)
      assert.ok(!jsx.includes('data-proto-'), `${v.route} must strip data-proto- attributes`)
      assert.ok(jsx.includes(`${v.proto} ${v.id}`), `${v.route} should contain rendered text`)
      if (v.kind === 'phone') assert.ok(jsx.includes('393px') && jsx.includes('852px'), 'phone variant should include phone frame')
      if (v.id === 'C') assert.ok(!jsx.includes('"opacity": "0"'), 'finite CSS animation should have settled before capture')
      if (v.id === 'E') assert.ok(!/"opacity": "0(\.\d+)?"/.test(jsx), `delayed rAF entrance should settle to opacity 1, got: ${jsx.slice(0, 300)}`)
      if (v.id === 'F') assert.ok(jsx.includes('ls=clean'), 'isolated browser context must not inherit polluted localStorage')
      if (v.id === 'G') assert.ok(jsx.includes('revealed') && !/"opacity": "0(\.\d+)?"/.test(jsx), `200ms setTimeout reveal should settle visible, got: ${jsx.slice(0, 300)}`)
      if (v.id === 'H') assert.ok(jsx.includes('count=900'), `400ms count-up should settle at 900, got: ${jsx.slice(0, 300)}`)
      if (v.id === 'I') assert.ok(jsx.includes('Deep target') && !/"opacity": "0(\.\d+)?"/.test(jsx), `deep rAF fade past element 150 should settle to opacity 1`)
    }

    // 3. SIGTERM overlapping createTarget must leak 0 tabs on the warm daemon (disposeOnDetach)
    const sigChild = spawn(process.execPath, [join(skill, 'scripts', 'snap.mjs'), url, snapDir, '672', specFile], { stdio: 'ignore' })
    await new Promise(r => setTimeout(r, 110))
    sigChild.kill('SIGTERM')
    await new Promise(r => sigChild.on('exit', r))
    await new Promise(r => setTimeout(r, 300))
    assert.equal(await pageTargetCount(warm.wsUrl), baseTargets, 'SIGTERM mid-snap must leak 0 tabs on warm Chrome')

    // 4. Ephemeral Chrome fallback when outDir is outside .proto/
    const outSpec = join(outsideDir, 'spec.json')
    writeFileSync(outSpec, JSON.stringify([spec[0], spec.at(-1)]))
    const r2 = await runAsync(process.execPath, [join(skill, 'scripts', 'snap.mjs'), url, outsideDir, '672', outSpec])
    assert.equal(r2.status, 0, `ephemeral snap.mjs failed: ${r2.stderr}`)
    assert.equal(readFileSync(join(outsideDir, 'hero-A.jsx'), 'utf8'), readFileSync(join(snapDir, 'hero-A.jsx'), 'utf8'), 'ephemeral and warm JSX output should match')

    // 5. Error path exits non-zero and leaves warm Chrome alive with 0 leaked tabs
    const badSpec = join(snapDir, 'bad-spec.json')
    writeFileSync(badSpec, JSON.stringify([{ route: 'broken/A', proto: 'broken', id: 'A', name: 'Broken', title: 'Broken', kind: 'web' }]))
    const r3 = await runAsync(process.execPath, [join(skill, 'scripts', 'snap.mjs'), url, snapDir, '672', badSpec])
    assert.notEqual(r3.status, 0, 'broken mount should fail snap.mjs')
    assert.ok(alive(warm.pid), 'failing snap.mjs must still leave warm Chrome alive')
    await new Promise(r => setTimeout(r, 200))
    assert.equal(await pageTargetCount(warm.wsUrl), baseTargets, 'failing snap.mjs must leak 0 tabs on warm Chrome')

    // 6. Warm daemon killed mid-run: snap.mjs fails fast on closed socket and recovers on ephemeral Chrome
    let killed = false
    onReq = route => {
      if (!killed && route === 'hero/E') {
        killed = true
        setTimeout(() => stopWarmChrome(sessionDir), 20)
      }
    }
    const midDir = join(sessionDir, '.proto', 'snaps-mid')
    mkdirSync(midDir, { recursive: true })
    const midSpec = join(midDir, 'spec.json')
    writeFileSync(midSpec, JSON.stringify([spec[0], spec[4]]))
    const r4 = await runAsync(process.execPath, [join(skill, 'scripts', 'snap.mjs'), url, midDir, '672', midSpec], 25_000)
    onReq = null
    assert.equal(r4.status, 0, `snap.mjs should recover via ephemeral Chrome when warm daemon dies mid-run: ${r4.stderr}`)
    assert.ok(existsSync(join(midDir, 'hero-A.jsx')) && existsSync(join(midDir, 'hero-E.jsx')), 'all variants should be written after recovery')
  } finally {
    onReq = null
    stopWarmChrome(sessionDir)
    site.close()
    rmSync(sessionDir, { recursive: true, force: true })
    rmSync(outsideDir, { recursive: true, force: true })
  }
})
