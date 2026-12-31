// Send wakes the agent at once: the server that stored a batch delivers it itself, and `proto inbox
// --wait` takes it as it lands. The one-second poll is switched off wherever it would hide a missing
// wake, and is checked on its own as the retry and for batches another process stored.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs, { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { commentListener, listenerStatus } from '../app/listener.mjs'

process.env.PROTO_SHARE_POLL_MS = '0'
const skill = fileURLToPath(new URL('..', import.meta.url)), cli = join(skill, 'scripts', 'proto.mjs')
const sleep = ms => new Promise(ok => setTimeout(ok, ms))
const until = async (ok, why, ms = 10_000) => { for (const end = Date.now() + ms; !ok(); await sleep(5)) if (Date.now() > end) assert.fail(why) }

async function fixture(t, { listening = true } = {}) {
  const project = mkdtempSync(join(tmpdir(), 'proto-wake-'))
  t.after(() => rmSync(project, { recursive: true, force: true, maxRetries: 5 }))
  const app = join(project, '.prototypes', '_project'), inbox = join(app, '.proto', 'inbox')
  const put = (path, data) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, JSON.stringify(data)) }
  put(join(app, 'session.json'), { id: 'wake', stack: 'react', pid: process.pid, createdAt: new Date().toISOString() })
  mkdirSync(join(app, 'src', 'protos', 'one'), { recursive: true })
  writeFileSync(join(app, 'src', 'protos', 'one', 'meta.ts'), 'export default {"variants":{"A":{"name":"One"}}}\n')
  // A webhook that answers at once, late (held), or with an error.
  const hook = { hits: [], code: 200, held: null }
  const server = createServer((req, res) => {
    if (req.method === 'PATCH') return res.end(JSON.stringify({ ...hook.viewer, status: 'sent' }))
    let body = ''
    req.on('data', d => { body += d }).on('end', async () => { hook.hits.push(JSON.parse(body).batchIds); await hook.held; res.writeHead(hook.code); res.end() })
  })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  t.after(() => { server.closeAllConnections(); server.close() })
  const url = `http://127.0.0.1:${server.address().port}/`
  const register = (sid, fields) => put(join(inbox, 'listeners', `${sid}.json`), { url, id: sid, threadId: 'thread', session: sid, ...fields })
  if (listening) register('wake')
  // Written aside and renamed in, as the server and `proto share take` do.
  const store = (id, owner) => {
    put(join(inbox, '.incoming', id, 'batch.json'), { id, owner, at: new Date().toISOString(), comments: [{ n: 1, route: 'one/A', text: `Text of ${id}` }] })
    mkdirSync(join(inbox, 'new'), { recursive: true })
    renameSync(join(inbox, '.incoming', id), join(inbox, 'new', id))
  }
  const take = id => { mkdirSync(join(inbox, 'taken'), { recursive: true }); renameSync(join(inbox, 'new', id), join(inbox, 'taken', id)) }
  const env = { ...process.env, HOME: project, USERPROFILE: project, PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1' }
  const args = [cli, 'inbox', '--project', project, '--session', 'wake']
  const pump = options => { const p = commentListener(app, options); t.after(() => p.close()); return p }
  const hold = () => { let release; hook.held = new Promise(ok => { release = () => { hook.held = null; ok() } }); return release }
  return { app, inbox, put, hook, store, take, env, args, pump, hold, register, url, waiting: () => readdirSync(join(inbox, 'new')).sort() }
}

// The session's own server module, on a bare HTTP server, with every timer and file watcher left out:
// what wakes the agent here is the send itself.
async function serve(t, f) {
  cpSync(join(skill, 'app'), f.app, { recursive: true, force: false, filter: from => !/[/\\](node_modules|src|shell)$/.test(from) })
  const { prototypeServer, receive } = await import(pathToFileURL(join(f.app, 'server.mjs')))
  const routes = []
  const http = createServer((req, res) => {
    const at = routes.find(r => req.url.startsWith(`${r.path}/`))
    if (!at) { res.statusCode = 404; return res.end() }
    req.url = req.url.slice(at.path.length); at.fn(req, res)
  })
  const setInterval = globalThis.setInterval, watch = fs.watch
  fs.watch = () => ({ on() {} })
  globalThis.setInterval = () => setTimeout(() => {}, 0)
  syncBuiltinESMExports()
  try {
    prototypeServer({ project: f.app }).configureServer({
      middlewares: { use: (path, fn) => { if (typeof path === 'string') routes.push({ path, fn }) } },
      watcher: { on() {}, emit() {} }, ws: { send() {} }, httpServer: http, config: { server: {} },
    })
  } finally { globalThis.setInterval = setInterval; fs.watch = watch; syncBuiltinESMExports() }
  await new Promise(ok => http.listen(0, '127.0.0.1', ok))
  t.after(async () => { http.closeAllConnections(); await new Promise(ok => http.close(ok)) })
  const post = async (path, body) => {
    const r = await fetch(`http://127.0.0.1:${http.address().port}/__proto/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const answer = await r.json()
    assert.equal(r.status, 200, JSON.stringify(answer))
    return answer.sent ?? answer.batch
  }
  return { post, receive }
}
const comment = text => ({ comments: [{ route: 'one/A', text }] })

test('comments, intake answers and comments from links wake the agent without the poll', async t => {
  const f = await fixture(t), s = await serve(t, f)
  const receipts = join(f.inbox, 'listeners', 'wake-notified.json')
  const heard = async id => {
    await until(() => f.hook.hits.length, `no wake for ${id}`)
    assert.deepEqual(f.hook.hits, [[id]])
    await until(() => existsSync(receipts) && readFileSync(receipts, 'utf8').includes(id), 'no receipt')
    f.take(id); f.hook.hits.length = 0
  }
  await heard(await s.post('comments', comment('Taller')))
  f.put(join(f.app, '.proto', 'intake', 'current.json'), { id: 'q1', status: 'open', questions: [{ id: 'job', kind: 'text', title: 'Job?' }] })
  await heard(await s.post('intake', { id: 'q1', answers: { job: ['Bookings'] } }))
  // Exercise the real tray route with a loopback owner API and a private file token.
  for (const [key, value] of Object.entries({ HOME: f.env.HOME, USERPROFILE: f.env.HOME, PROTO_SHARE_TOKEN_STORE: 'file' })) {
    const before = process.env[key]
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before })
    process.env[key] = value
  }
  const config = join(f.env.HOME, '.config', 'prototype')
  f.put(join(config, 'hosts.json'), [{ name: 'local', url: f.url, stage: 'local' }])
  writeFileSync(join(config, 'token-local'), 'test')
  const id = '00000000-0000-4000-8000-000000000001', share = 'abcdefghjk'
  f.hook.viewer = { id, share: { id: share, version: 1 }, version: 1, variant: 'one/A', author: { login: 'viewer' }, status: 'new', body: 'From the tray', created_at: 1, updated_at: 1 }
  f.put(join(f.app, '.proto', 'shares.json'), [{ id: share, host: 'local' }])
  f.put(join(f.app, '.proto', 'shares', 'tray.json'), { items: { [`${share}/${id}`]: f.hook.viewer } })
  await heard(await s.post('share/send', { ids: [id] }))
})

test('a refused folder rename copies every attachment before exposing batch.json', async t => {
  const f = await fixture(t), { receive } = await serve(t, f)
  const rename = fs.renameSync, copy = fs.cpSync, wait = Atomics.wait
  let published = false
  try {
    // Force the Windows sharing violation fallback, skipping its forty sleeps.
    Atomics.wait = () => {}
    fs.renameSync = () => { throw Object.assign(Error('busy'), { code: 'EBUSY' }) }
    fs.cpSync = (from, to, options) => {
      copy(from, to, options)
      if (to.endsWith('batch.json')) {
        const image = JSON.parse(readFileSync(to)).comments[0].images[0].file
        assert.equal(readFileSync(join(to, '..', image), 'utf8'), 'abc')
        published = true
      } else assert.equal(existsSync(join(to, 'batch.json')), false)
    }
    syncBuiltinESMExports()
    receive({ comments: [{ route: 'one/A', text: 'Image', images: [{ dataUrl: 'data:image/png;base64,YWJj' }] }] })
  } finally { fs.renameSync = rename; fs.cpSync = copy; Atomics.wait = wait; syncBuiltinESMExports() }
  assert.ok(published)
})

test('the page is answered while the webhook still hangs, and quick sends share its wake', async t => {
  const f = await fixture(t), s = await serve(t, f), release = f.hold()
  const ids = [await s.post('comments', comment('First'))]
  await until(() => f.hook.hits.length, 'the webhook was never called')
  ids.push(...await Promise.all(Array.from({ length: 20 }, (_, i) => s.post('comments', comment(`Quick ${i}`)))))
  release()
  await until(() => existsSync(join(f.inbox, 'listeners', 'wake-notified.json')), 'webhook not recorded')
  await sleep(30)
  assert.deepEqual(f.hook.hits, [[ids[0]]], 'one wake covers every batch still waiting')
  assert.deepEqual(f.waiting(), ids.sort())
})

test('sends queued together share one scan and one webhook payload', async t => {
  const f = await fixture(t), pump = f.pump({ intervalMs: 0 })
  const timer = t.mock.method(globalThis, 'setTimeout')
  f.store('b1'); pump.wake()
  f.store('b2'); pump.wake()
  assert.equal(timer.mock.callCount(), 1, 'a second send must not extend the window')
  timer.mock.restore()
  await until(() => f.hook.hits.length, 'no wake for the burst')
  await pump.flush()
  assert.deepEqual(f.hook.hits, [['b1', 'b2']])
})

test('a batch that lands during a delivery is woken for when the agent already took the first', async t => {
  const f = await fixture(t), pump = f.pump({ intervalMs: 0 }), release = f.hold()
  f.store('b1'); pump.wake()
  await until(() => f.hook.hits.length === 1, 'no first wake')
  f.take('b1'); f.store('b2'); pump.wake(); pump.wake()
  await sleep(30)
  assert.deepEqual(f.hook.hits, [['b1']])
  release()
  await until(() => f.hook.hits.length === 2, 'the second batch was lost')
  await pump.flush()
  assert.deepEqual(f.hook.hits, [['b1'], ['b2']])
})

test('a live waiter gets its own batch without waking the fallback listener', async t => {
  const f = await fixture(t), pump = f.pump({ intervalMs: 0 })
  const waiter = join(f.inbox, 'waiters', 'other.json')
  f.put(waiter, { pid: process.pid })
  f.store('b1', 'other')
  await pump.flush()
  assert.deepEqual(f.hook.hits, [])
  rmSync(waiter)
  await pump.flush()
  assert.deepEqual(f.hook.hits, [['b1']])
})

test('while another owner is being notified, a pickup or opt-out cancels the stale delivery', async t => {
  const f = await fixture(t), pump = f.pump({ intervalMs: 0 }), release = f.hold()
  f.register('x'); f.register('y')
  for (const sid of ['wake', 'x', 'y']) f.store(sid, sid)
  const sending = pump.flush()
  await until(() => f.hook.hits.length, 'no wake')
  const [taken, closed] = f.waiting().filter(id => id !== f.hook.hits[0][0])
  f.take(taken); f.register(closed, { lifecycle: 'closed' })
  release(); await sending
  assert.equal(f.hook.hits.length, 1)
})

test('a webhook that is down is left to the poll, however many sends come', async t => {
  let now = Date.now()
  const f = await fixture(t), pump = f.pump({ intervalMs: 50, retryMs: 600, now: () => now })
  f.hook.code = 503
  f.store('b1'); pump.wake()
  await until(() => listenerStatus(f.app).error, 'the failure is not reported')
  f.hook.code = 200
  for (const id of ['b2', 'b3', 'b4']) { f.store(id); pump.wake() }
  await sleep(30)
  await pump.flush()
  assert.equal(f.hook.hits.length, 1, 'sends must respect the retry delay')
  now += 600
  await until(() => !listenerStatus(f.app).error, 'the poll never retried')
  await pump.flush()
  assert.deepEqual(f.hook.hits[1], ['b1', 'b2', 'b3', 'b4'])
  assert.equal(f.hook.hits.length, 2)
  assert.equal(listenerStatus(f.app).error, null)
})

test('the poll finds a batch another process stored, and a closed listener wakes nobody', async t => {
  const f = await fixture(t), pump = f.pump({ intervalMs: 50 })
  f.store('b1')
  await until(() => f.hook.hits.length === 1, 'the poll missed it')
  await pump.flush()
  f.take('b1'); f.store('b2'); pump.wake(); pump.close(); pump.wake()
  await sleep(30)
  await pump.flush()
  assert.deepEqual(f.hook.hits, [['b1']])
  const restarted = f.pump({ intervalMs: 0 })
  await restarted.flush()
  await restarted.flush()
  assert.deepEqual(f.hook.hits, [['b1'], ['b2']])
})

// A background `proto inbox --wait` that is listening (or already ended), with its output so far.
async function waiter(t, f, preload = '') {
  const args = preload ? ['--import', 'data:text/javascript,' + encodeURIComponent(preload)] : []
  const p = spawn(process.execPath, [...args, ...f.args, '--wait', '--timeout', '1'], { env: f.env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000 })
  t.after(() => { if (p.exitCode === null) p.kill() })
  const w = { out: '' }
  p.stdout.on('data', d => { w.out += d })
  p.stderr.on('data', d => { w.out += d })
  w.ended = new Promise(ok => p.on('close', ok))
  await until(() => w.out.includes('listening for') || p.exitCode !== null, 'never listened', 20_000)
  return w
}

test('--wait closes the watch registration gap, then takes later sends together on rearm', async t => {
  const f = await fixture(t, { listening: false })
  // Land between listing and watch(). Neither the poll nor a fixed grace period may be needed.
  const w = await waiter(t, f, `
    import fs from 'node:fs'
    import { join } from 'node:path'
    import { syncBuiltinESMExports } from 'node:module'
    const watch = fs.watch, timer = setTimeout
    fs.watch = (dir, fn) => {
      fs.mkdirSync(join(dir, 'gap'))
      fs.writeFileSync(join(dir, 'gap', 'batch.json'), JSON.stringify({ id: 'gap', comments: [{ n: 1, route: 'one/A', text: 'In the gap' }] }))
      return watch(dir, fn)
    }
    syncBuiltinESMExports()
    globalThis.setTimeout = (fn, ms, ...args) => timer(() => {
      if (ms >= 1000) console.log('delayed pickup')
      fn(...args)
    }, ms)
  `)
  assert.equal(await w.ended, 0, w.out)
  assert.match(w.out, /In the gap/)
  assert.doesNotMatch(w.out, /delayed pickup/)
  f.store('between'); f.store('second')
  const next = await waiter(t, f)
  assert.equal(await next.ended, 0, next.out)
  assert.match(next.out, /Text of between/)
  assert.match(next.out, /Text of second/)
  assert.equal(next.out.match(/^batch /gm).length, 2)
  assert.deepEqual(f.waiting(), [])
})

test('--wait falls back to the poll on a watcher error and closes the watch before pickup', async t => {
  const f = await fixture(t, { listening: false })
  const w = await waiter(t, f, `
    import fs from 'node:fs'
    import { syncBuiltinESMExports } from 'node:module'
    const watch = fs.watch
    fs.watch = dir => {
      const w = watch(dir, () => {})
      w.on('close', () => console.log('watch closed'))
      queueMicrotask(() => w.emit('error', Error('watch unavailable')))
      return w
    }
    syncBuiltinESMExports()
  `)
  await until(() => w.out.includes('watch closed') || w.out.includes('watch unavailable'), 'watch leaked after error')
  assert.match(w.out, /watch closed/)
  f.store('after')
  assert.equal(await w.ended, 0, w.out)
  assert.match(w.out, /Text of after/)
})

test('a partial copy stays in new/ and does not block other sends', async t => {
  const f = await fixture(t, { listening: false })
  mkdirSync(join(f.inbox, 'new', 'slow'), { recursive: true })
  f.store('ready')
  const first = await waiter(t, f)
  assert.equal(await first.ended, 0, first.out)
  assert.match(first.out, /Text of ready/)
  assert.deepEqual(f.waiting(), ['slow'])
  const w = await waiter(t, f)
  f.put(join(f.inbox, 'new', 'slow', 'batch.json'), { id: 'slow', comments: [{ n: 1, route: 'one/A', text: 'Text of slow' }] })
  assert.equal(await w.ended, 0, w.out)
  assert.match(w.out, /Text of slow/)
})
