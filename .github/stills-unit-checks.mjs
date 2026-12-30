// The map's server stills (app/stills.mjs): what a still's name depends on, and what a request may ask.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { stillKey, stillServer } from '../app/stills.mjs'
import { stopWarmChrome } from '../scripts/chrome.mjs'
import { startWarmChrome } from './warm-chrome.mjs'

function webpDims(buf) {
  assert.ok(buf.length >= 30, `WebP too small: ${buf.length} bytes`)
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF')
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP')
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return { w: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)), h: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)) }
  if (chunk === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff }
  if (chunk === 'VP8L') { const bits = buf.readUInt32LE(21); return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 } }
  throw new Error(`Unknown WebP chunk: ${chunk}`)
}
const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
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

const app = () => {
  const root = mkdtempSync(join(tmpdir(), 'stills-'))
  for (const slug of ['home', 'about', 'hang', 'stall']) {
    mkdirSync(join(root, 'src', 'protos', slug), { recursive: true })
    writeFileSync(join(root, 'src', 'protos', slug, 'A.tsx'), 'export default () => null')
  }
  writeFileSync(join(root, 'src', 'theme.css'), '')
  return root
}
const touch = (path, s) => utimesSync(path, s, s)
const later = () => new Promise(r => setTimeout(r, 1100)) // the folders are walked once a second at most

test('a still is named by its route, size, theme and its prototype\'s files', async () => {
  const root = app()
  try {
    const at = { route: 'home/A', w: 1200, h: 750, theme: 'light' }
    const k = stillKey(root, at)
    assert.equal(stillKey(root, at), k)
    assert.notEqual(stillKey(root, { ...at, w: 390 }), k)
    assert.notEqual(stillKey(root, { ...at, theme: 'dark' }), k)
    // Another prototype's change leaves it alone; its own file, or the shared theme, makes a new one.
    touch(join(root, 'src', 'protos', 'about', 'A.tsx'), Date.now() / 1000 + 50)
    await later()
    assert.equal(stillKey(root, at), k)
    touch(join(root, 'src', 'protos', 'home', 'A.tsx'), Date.now() / 1000 + 100)
    await later()
    const k2 = stillKey(root, at)
    assert.notEqual(k2, k)
    touch(join(root, 'src', 'theme.css'), Date.now() / 1000 + 200)
    await later()
    assert.notEqual(stillKey(root, at), k2)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('a star alone keeps the gallery still, including after an atomic meta.ts replacement', t => {
  const root = app(), folder = join(root, 'src/protos/home'), meta = join(folder, 'meta.ts')
  const at = { route: 'home/A', w: 1200, h: 750, theme: 'light' }
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const readers = new Set([{ url: '/src/registry.ts' }]), main = new Set([{ url: '/src/main.ts' }])
  const sheet = { importers: new Set([{ url: '/shell/shell.css' }]) }
  const shared = { url: '/src/protos/about/parts.tsx', importedModules: new Set(), transformResult: { code: 'export const Tile = () => null' } }
  const variant = { url: '/src/protos/home/A.tsx', importedModules: new Set([shared]), transformResult: { code: "import { Tile } from '../about/parts'" } }
  variant.importedModules.add(variant) // React refresh can add a self-import
  const modules = file => {
    if (file === meta) return new Set([sheet, { importers: readers }])
    if (file.endsWith('registry.ts')) return new Set([sheet, { importers: main }])
    return new Set([sheet, variant])
  }
  const key = (lookup = modules) => { now += 2000; return stillKey(root, at, undefined, lookup) } // past the one-second walk cache
  const replace = (fields, raw) => {
    const tmp = join(root, 'next')
    writeFileSync(tmp, raw ?? `// Prototype: Home.\nexport default ${JSON.stringify({ variants: { A: 'One', B: 'Two' }, ...fields }, null, 2)}\n`)
    touch(tmp, now / 1000 + 1)
    renameSync(tmp, meta)
  }
  try {
    const helper = join(folder, 'parts.tsx'), star = { favorites: ['A'] }
    writeFileSync(join(folder, 'B.tsx'), "import { Tile } from './parts'\nexport default () => <Tile />")
    writeFileSync(helper, 'export const Tile = () => <p>Home</p>')
    replace({})
    const first = key()
    replace(star)
    assert.equal(key(), first)
    assert.equal(key(), first, 'the next walk still sees the same picture')
    replace({})
    assert.equal(key(), first, 'unstar')
    // A fresh shared walk can land while the prototype's own walk is still cached.
    touch(join(root, 'src/theme.css'), now / 1000 + 0.25)
    assert.notEqual(stillKey(root, at, null, modules), first, 'a shared edit takes precedence over a reused star')
    now += 2000
    for (const [what, change] of [
      ['theme scope', () => replace({ ...star, theme: 'night' })],
      ['slot', () => replace({ ...star, slots: { tile: { use: 'about/A' } } })],
      ['pick', () => replace({ ...star, picked: 'A' })],
      ['unknown field', () => replace({ ...star, future: 1 })],
      ['malformed favorites', () => replace({ favorites: 'A' })],
      ['handwritten module', () => replace({}, 'run()\nexport default {"favorites":["A"]}')],
      ['partial write', () => replace({}, 'export default {')],
      ['helper edit', () => { writeFileSync(helper, 'export const Tile = () => null'); replace(star) }],
      ['helper replaced with the same mtime', () => {
        const mtime = statSync(helper).mtime
        writeFileSync(helper, 'export const Tile = () => <p>New</p>')
        utimesSync(helper, mtime, mtime)
        replace(star)
      }],
      ['helper removed', () => { rmSync(helper); replace(star) }],
      ['shared theme', () => { touch(join(root, 'src/theme.css'), now / 1000 + 0.5); replace(star) }],
    ]) {
      replace({})
      const before = key()
      change()
      assert.notEqual(key(), before, what)
    }
    writeFileSync(helper, "export { Tile } from '../about/parts'")
    for (const set of [readers, main]) {
      const extra = { url: '/src/protos/about/parts.tsx' }
      set.add(extra)
      replace({})
      const before = key()
      replace(star)
      assert.notEqual(key(), before, 'an indirect reader of the marks')
      set.delete(extra)
    }
    replace({})
    const base = key()
    variant.transformResult = null
    replace(star)
    assert.notEqual(key(), base, 'a variant has not loaded yet')
    variant.transformResult = { code: 'export default () => null' }
    const missing = key()
    replace({})
    assert.notEqual(key(() => undefined), missing, 'missing graph')
    const previous = key()
    replace(star)
    assert.notEqual(key(file => new Set([...modules(file), { importers: new Set() }])), previous, 'an unexplained request for metadata')
    for (const code of [null, "import m from './meta'", "export { protos } from '../../registry'", "import('./' + file)", "fetch(url)", "new XMLHttpRequest()"]) {
      shared.transformResult = code && { code }
      replace({})
      const before = key()
      replace(star)
      assert.notEqual(key(), before, code ?? 'a helper is still loading')
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('a gallery shares one asset walk across prototypes, with independent one-second deadlines', t => {
  const root = app(), other = app()
  const asset = join(root, 'src', 'assets', 'nested', 'cover.svg')
  const key = (slug, dir = root) => stillKey(dir, { route: `${slug}/A`, w: 1200, h: 750, theme: 'light' })
  const start = Date.now()
  t.mock.timers.enable({ apis: ['Date'], now: start })
  const stat = t.mock.method(fs, 'statSync')
  syncBuiltinESMExports()
  try {
    mkdirSync(dirname(asset), { recursive: true })
    writeFileSync(asset, 'one')
    touch(asset, start / 1000 + 10)
    key('home')
    t.mock.timers.tick(990)
    const before = key('about')
    assert.notEqual(key('about', other), before)
    const reads = () => stat.mock.calls.filter(c => c.arguments[0] === asset).length
    assert.equal(reads(), 1)
    touch(asset, start / 1000 + 20)
    t.mock.timers.tick(10)
    assert.notEqual(key('about'), before, 'the late slug must not keep old shared files alive')
    assert.equal(reads(), 2)
  } finally {
    stat.mock.restore()
    syncBuiltinESMExports()
    for (const dir of [root, other]) rmSync(dir, { recursive: true, force: true })
  }
})

test('an edit invalidates new and already requested cards, even if the watcher is late', t => {
  const root = app(), src = join(root, 'src'), watcher = new EventEmitter()
  const start = Date.now()
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start })
  const updates = []
  const s = stillServer({ root, skill: '', watcher, refresh: slugs => updates.push(slugs) })
  const req = slug => ({ route: `${slug}/A`, w: 1200, h: 750, theme: 'light' })
  const ask = slug => s.ask(req(slug))
  const asset = join(src, 'assets', 'nested', 'file.svg'), moved = join(dirname(asset), 'new.svg')
  const design = join(src, 'designs', 'nested', 'design.ts'), theme = join(src, 'theme.css')
  const disk = join(root, '.proto', 'stills')
  const seed = slug => {
    const hash = stillKey(root, req(slug))
    for (const ext of ['.webp', '-s.webp']) writeFileSync(join(disk, hash + ext), '')
    return hash
  }
  try {
    mkdirSync(disk, { recursive: true })
    for (const f of [asset, design]) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, '') }
    let sec = start / 1000 + 10
    touch(asset, sec)
    for (const [kind, file, edit] of [
      ['change', asset, () => touch(asset, ++sec)],
      ['unlink', asset, () => { renameSync(asset, moved); touch(dirname(asset), ++sec) }],
      ['unlink', moved, () => { rmSync(moved); touch(dirname(asset), ++sec) }],
      ['change', design, () => touch(design, ++sec)],
      ['change', theme, () => touch(theme, ++sec)],
      ['unlink', theme, () => rmSync(theme)],
      ['add', theme, () => { writeFileSync(theme, ''); touch(theme, ++sec) }],
    ]) {
      const hash = seed('about')
      ask('home')
      edit()
      watcher.emit('all', kind, file)
      assert.equal(ask('about').unavailable, true, `${kind} ${file} should retire ${hash}`)
      t.mock.timers.tick(1000)
      assert.deepEqual(updates.splice(0), [['home']])
      for (const ext of ['.webp', '-s.webp']) rmSync(join(disk, hash + ext))
    }
    const old = seed('about')
    ask('home')
    touch(design, ++sec)
    watcher.emit('all', 'change', join(src, 'assets-old', 'file.svg'))
    assert.equal(ask('about').hash, old, 'a response can race a watcher event')
    t.mock.timers.tick(1000)
    assert.deepEqual(updates.splice(0), [['home', 'about']], 'refresh even when the event never arrived')
    assert.equal(ask('about').unavailable, true)
    ask('home')
    t.mock.timers.tick(1000)
    assert.deepEqual(updates, [], 'an unchanged burst must not refresh the gallery')

    const standalone = stillServer({ root, skill: '' })
    try {
      seed('stall')
      touch(theme, ++sec)
      assert.equal(standalone.ask(req('stall')).unavailable, true, 'without a refresh channel, read directly')
    } finally { standalone.close() }

    ask('home')
    ask('about')
    touch(theme, ++sec)
    watcher.emit('all', 'change', theme)
    ask('hang')
    ask('stall')
    assert.deepEqual(updates.splice(0), [['about']], 'a new burst verifies the previous one only once')
    touch(theme, ++sec)
    s.close()
    t.mock.timers.tick(1000)
    assert.deepEqual(updates, [], 'closing cancels the pending check')
  } finally { s.close(); rmSync(root, { recursive: true, force: true }) }
  assert.equal(watcher.listenerCount('all'), 0)
})

test('a still server can close with a watcher that has no off method', () => {
  const watcher = { on() {}, emit() {} }
  const s = stillServer({ root: tmpdir(), watcher })
  assert.doesNotThrow(() => s.close())
})

test('a request names a variant, a sane size and a theme; without the skill nothing is taken', () => {
  const root = app()
  const s = stillServer({ root, origin: () => 'http://127.0.0.1:1', skill: '', emit: () => {} })
  try {
    assert.throws(() => s.ask({ route: '../x', w: 1200, h: 750 }), /route/)
    assert.throws(() => s.ask({ route: 'home/A', w: 20, h: 750 }), /w and h/)
    assert.throws(() => s.ask({ route: 'home/A', w: 1200, h: 750, theme: 'blue' }), /theme/)
    assert.deepEqual(s.ask({ route: 'home/A', w: 1200, h: 750 }), { unavailable: true })
    assert.equal(s.file('../../session.json'), null)
    assert.equal(s.file('0123456789abcdef0123.webp'), null)
  } finally { s.close(); rmSync(root, { recursive: true, force: true }) }
})

// Chrome as scripts/chrome.mjs finds it (it exits the process when there is none, so look first).
const skill = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME || (process.platform === 'darwin'
  ? ['Google Chrome', 'Chromium', 'Microsoft Edge'].map(a => `/Applications/${a}.app/Contents/MacOS/${a}`).find(p => existsSync(p))
  : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find(b => spawnSync('which', [b]).status === 0))

test('a design whose page never settles is taken as it is, and the stills after it still come', { skip: !chrome && 'no Chrome', timeout: 90_000 }, async () => {
  const root = app()
  // A page that says it's ready; hang/ keeps an image decoding for ever when it's shot (like a design
  // waiting on something that never comes).
  const site = createServer((req, res) => {
    if (req.url.startsWith('/stall/')) return // never answers
    const hang = req.url.startsWith('/hang/')
    res.setHeader('content-type', 'text/html')
    res.end(`<!doctype html><body style="margin:0;background:#2563eb"><main>${hang ? 'Waiting' : 'Ready'}</main>${hang ? `<img alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E"><script>HTMLImageElement.prototype.decode = () => new Promise(() => {})</script>` : ''}<script>document.documentElement.dataset.ready = '1'</script></body>`)
  })
  await new Promise(r => site.listen(0, '127.0.0.1', r))
  const heard = new Map()
  const s = stillServer({ root, origin: () => `http://127.0.0.1:${site.address().port}`, skill, emit: d => heard.set(d.hash, d) })
  const done = async (hash, ms) => { for (const end = Date.now() + ms; Date.now() < end && !heard.has(hash); await new Promise(r => setTimeout(r, 100))) {} return heard.get(hash) }
  try {
    // One for each of the three tabs, then one that must not wait for ever behind them.
    const hung = [400, 500, 600].map(w => s.ask({ route: 'hang/A', w, h: 400 }).hash)
    const ok = s.ask({ route: 'home/A', w: 400, h: 400 }).hash
    const got = await done(ok, 45_000)
    assert.ok(got?.url, `the still after three that never settle should come (${JSON.stringify(got)})`)
    for (const h of hung) {
      const result = await done(h, 5_000)
      assert.ok(result?.url, `a page that never settles is taken as it is (${JSON.stringify(result)})`)
    }
    // A page that never even loads is given up, and its tab with it: the next still is taken all the same.
    const stall = s.ask({ route: 'stall/A', w: 400, h: 400 }).hash
    assert.match((await done(stall, 30_000))?.error ?? '', /too long/, 'a page that never loads should be given up')
    const after = [700, 800, 900].map(w => s.ask({ route: 'home/A', w, h: 400 }).hash)
    for (const h of after) assert.ok((await done(h, 20_000))?.url, 'the stills after a given-up page should come')
  } finally { s.close(); site.close(); rmSync(root, { recursive: true, force: true }) }
})

test('single-capture downscale produces exact WebP dimensions with and without sharp, including odd phone sizes', { skip: !chrome && 'no Chrome', timeout: 60_000 }, async () => {
  const root = app()
  const site = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<!doctype html><body style="margin:0;background:#10b981"><main style="padding:24px;font:600 24px sans-serif;color:#fff">${req.url}</main><script>document.documentElement.dataset.ready = '1'</script></body>`)
  })
  await new Promise(r => site.listen(0, '127.0.0.1', r))
  const heard = new Map()
  const s = stillServer({ root, origin: () => `http://127.0.0.1:${site.address().port}`, skill, emit: d => heard.set(d.hash, d) })
  const done = async (hash, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end && !heard.has(hash); await new Promise(r => setTimeout(r, 25))) {} return heard.get(hash) }
  const prevTools = process.env.PROTO_SHARE_TOOLS
  try {
    // Path 1: default (uses sharp if installed in share-tools, else OffscreenCanvas)
    const h1 = s.ask({ route: 'home/A', w: 393, h: 852, theme: 'light' }).hash
    const r1 = await done(h1)
    assert.ok(r1?.url, `expected still url: ${JSON.stringify(r1)}`)
    assert.deepEqual(webpDims(readFileSync(s.file(`${h1}.webp`))), { w: 786, h: 1704 })
    assert.deepEqual(webpDims(readFileSync(s.file(`${h1}-s.webp`))), { w: 197, h: 426 })

    // Path 2: force OffscreenCanvas fallback (no sharp)
    process.env.PROTO_SHARE_TOOLS = join(root, 'no-such-tools')
    const h2 = s.ask({ route: 'about/A', w: 393, h: 852, theme: 'dark' }).hash
    const r2 = await done(h2)
    assert.ok(r2?.url, `expected OffscreenCanvas fallback still url: ${JSON.stringify(r2)}`)
    assert.deepEqual(webpDims(readFileSync(s.file(`${h2}.webp`))), { w: 786, h: 1704 })
    assert.deepEqual(webpDims(readFileSync(s.file(`${h2}-s.webp`))), { w: 197, h: 426 })
  } finally {
    if (prevTools === undefined) delete process.env.PROTO_SHARE_TOOLS
    else process.env.PROTO_SHARE_TOOLS = prevTools
    s.close(); site.close(); rmSync(root, { recursive: true, force: true })
  }
})

test('reuses warm Chrome daemon without killing it on close, and falls back cleanly if the warm daemon dies', { skip: !chrome && 'no Chrome', timeout: 60_000 }, async () => {
  const root = app()
  const site = createServer((req, res) => {
    const delayed = req.url.startsWith('/about/')
    res.setHeader('content-type', 'text/html')
    res.end(`<!doctype html><body style="margin:0;background:${delayed ? '#ef4444' : '#2563eb'}"><main>${req.url}</main><script>${delayed ? 'setTimeout(() => { document.documentElement.dataset.ready = "1" }, 120)' : 'document.documentElement.dataset.ready = "1"'}</script></body>`)
  })
  await new Promise(r => site.listen(0, '127.0.0.1', r))
  const heard = new Map()
  const s = stillServer({ root, origin: () => `http://127.0.0.1:${site.address().port}`, skill, emit: d => heard.set(d.hash, d) })
  const done = async (hash, ms = 25_000) => { for (const end = Date.now() + ms; Date.now() < end && !heard.has(hash); await new Promise(r => setTimeout(r, 25))) {} return heard.get(hash) }
  try {
    const stateFile = join(root, '.proto', 'chrome.json')
    const warm = await startWarmChrome(root)
    assert.ok(alive(warm.pid), 'warm Chrome should be alive')
    const baseTargets = await pageTargetCount(warm.wsUrl)
    // Backdate chrome.json so we can verify stillServer actually attached and touched it.
    const past = new Date(Date.now() - 60_000)
    utimesSync(stateFile, past, past)

    // Batch 1 uses the warm daemon
    const h1 = s.ask({ route: 'home/A', w: 400, h: 300 }).hash
    assert.ok((await done(h1))?.url, 'still should succeed on warm daemon')
    assert.ok(alive(warm.pid), 'warm Chrome should stay alive while used')
    assert.ok(statSync(stateFile).mtimeMs > past.getTime() + 1000, 'stillServer should have attached to and touched the warm daemon')

    // Closing stillServer mid-createTarget (20ms after ask) must not leak windows on the warm daemon.
    for (const delay of [15, 50]) {
      const sLeak = stillServer({ root, origin: () => `http://127.0.0.1:${site.address().port}`, skill, emit: () => {} })
      sLeak.ask({ route: 'home/A', w: 410 + delay, h: 300 })
      sLeak.ask({ route: 'home/A', w: 420 + delay, h: 300 })
      sLeak.ask({ route: 'home/A', w: 430 + delay, h: 300 })
      await new Promise(r => setTimeout(r, delay))
      sLeak.close()
    }
    await new Promise(r => setTimeout(r, 300))
    // s still holds 1 idle tab in its own context; closing s should drop targets back to baseline.
    s.close()
    await new Promise(r => setTimeout(r, 250))
    assert.equal(await pageTargetCount(warm.wsUrl), baseTargets, 'closing stillServer (even mid-createTarget) must leak 0 tabs on warm Chrome')

    // Kill the warm daemon; a live stillServer should transparently fall back to ephemeral Chrome
    const heardFb = new Map()
    const sFb = stillServer({ root, origin: () => `http://127.0.0.1:${site.address().port}`, skill, emit: d => heardFb.set(d.hash, d) })
    const doneFb = async (hash, ms = 25_000) => { for (const end = Date.now() + ms; Date.now() < end && !heardFb.has(hash); await new Promise(r => setTimeout(r, 25))) {} return heardFb.get(hash) }
    try {
      const hWarm = sFb.ask({ route: 'home/A', w: 450, h: 300 }).hash
      assert.ok((await doneFb(hWarm))?.url)
      stopWarmChrome(root)
      const h2 = sFb.ask({ route: 'about/A', w: 400, h: 300 }).hash
      const r2 = await doneFb(h2)
      assert.ok(r2?.url, `still should recover via ephemeral Chrome after warm daemon exits (${JSON.stringify(r2)})`)
      assert.deepEqual(webpDims(readFileSync(sFb.file(`${h2}.webp`))), { w: 800, h: 600 })
      assert.deepEqual(webpDims(readFileSync(sFb.file(`${h2}-s.webp`))), { w: 200, h: 150 })
    } finally { sFb.close() }

    // Restart warm daemon, take a still with a fresh server, and verify s2.close() leaves warm daemon alive
    const warm2 = await startWarmChrome(root)
    const baseTargets2 = await pageTargetCount(warm2.wsUrl)
    const heard2 = new Map()
    const s2 = stillServer({ root, origin: () => `http://127.0.0.1:${site.address().port}`, skill, emit: d => heard2.set(d.hash, d) })
    try {
      const h3 = s2.ask({ route: 'home/A', w: 500, h: 300 }).hash
      for (const end = Date.now() + 20_000; Date.now() < end && !heard2.has(h3); await new Promise(r => setTimeout(r, 25))) {}
      assert.ok(heard2.get(h3)?.url, 'fresh stillServer should capture on warm daemon')
    } finally { s2.close() }
    await new Promise(r => setTimeout(r, 250))
    assert.ok(alive(warm2.pid), 'stillServer.close() must not kill the shared warm Chrome daemon')
    assert.equal(await pageTargetCount(warm2.wsUrl), baseTargets2, 'warm daemon should have 0 leaked tabs after s2.close()')
  } finally {
    s.close()
    stopWarmChrome(root)
    site.close()
    rmSync(root, { recursive: true, force: true })
  }
})
