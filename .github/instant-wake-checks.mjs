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
    let body = ''
    req.on('data', d => { body += d }).on('end', async () => { hook.hits.push(JSON.parse(body).batchIds); await hook.held; res.writeHead(hook.code); res.end() })
  })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  t.after(() => { server.closeAllConnections(); server.close() })
  if (listening) put(join(inbox, 'listeners', 'wake.json'), { url: `http://127.0.0.1:${server.address().port}/`, id: 'task', threadId: 'thread', session: 'wake' })
  // Written aside and renamed in, as the server and `proto share take` do.
  const store = id => {
    put(join(inbox, '.incoming', id, 'batch.json'), { id, at: new Date().toISOString(), comments: [{ n: 1, route: 'one/A', text: `Text of ${id}` }] })
    mkdirSync(join(inbox, 'new'), { recursive: true })
    renameSync(join(inbox, '.incoming', id), join(inbox, 'new', id))
  }
  const take = id => { mkdirSync(join(inbox, 'taken'), { recursive: true }); renameSync(join(inbox, 'new', id), join(inbox, 'taken', id)) }
  const env = { ...process.env, HOME: project, USERPROFILE: project, PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1' }
  const args = [cli, 'inbox', '--project', project, '--session', 'wake']
  const pump = options => { const p = commentListener(app, options); t.after(() => p.close()); return p }
  const hold = () => { let release; hook.held = new Promise(ok => { release = () => { hook.held = null; ok() } }); return release }
  return { app, inbox, put, hook, store, take, env, args, pump, hold, waiting: () => readdirSync(join(inbox, 'new')).sort() }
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
    return answer.sent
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
  // What the links tray's Send calls with the host's rows (app/share/routes.mjs).
  await heard(s.receive(comment('From the tray')).batch.id)
})

test('the page is answered while the webhook still hangs, and quick sends share its wake', async t => {
  const f = await fixture(t), s = await serve(t, f), release = f.hold()
  const ids = [await s.post('comments', comment('First'))]
  await until(() => f.hook.hits.length, 'the webhook was never called')
  ids.push(...await Promise.all(Array.from({ length: 20 }, (_, i) => s.post('comments', comment(`Quick ${i}`)))))
  release()
  await sleep(300)
  assert.deepEqual(f.hook.hits, [[ids[0]]], 'one wake covers every batch still waiting')
  assert.deepEqual(f.waiting(), ids.sort())
})

test('a batch that lands during a delivery is woken for when the agent already took the first', async t => {
  const f = await fixture(t), pump = f.pump({ intervalMs: 0 }), release = f.hold()
  f.store('b1'); pump.wake()
  await until(() => f.hook.hits.length === 1, 'no first wake')
  f.take('b1'); f.store('b2'); pump.wake(); pump.wake()
  await sleep(50); release()
  await until(() => f.hook.hits.length === 2, 'the second batch was lost')
  await sleep(100)
  assert.deepEqual(f.hook.hits, [['b1'], ['b2']])
})

test('a webhook that is down is left to the poll, however many sends come', async t => {
  const f = await fixture(t), pump = f.pump({ intervalMs: 50, retryMs: 600 })
  f.hook.code = 503
  for (const id of ['b1', 'b2', 'b3', 'b4']) { f.store(id); pump.wake(); await sleep(20) }
  assert.equal(f.hook.hits.length, 1, 'sends must respect the retry delay')
  await until(() => listenerStatus(f.app).error, 'the failure is not reported')
  f.hook.code = 200
  await until(() => f.hook.hits.length === 2, 'the poll never retried')
  await sleep(700)
  assert.deepEqual(f.hook.hits[1], ['b1', 'b2', 'b3', 'b4'])
  assert.equal(f.hook.hits.length, 2)
  assert.equal(listenerStatus(f.app).error, null)
})

test('the poll finds a batch another process stored, and a closed listener wakes nobody', async t => {
  const f = await fixture(t), pump = f.pump({ intervalMs: 50 })
  f.store('b1')
  await until(() => f.hook.hits.length === 1, 'the poll missed it')
  await sleep(100); f.take('b1'); f.store('b2'); pump.close(); pump.wake()
  await sleep(150)
  assert.deepEqual(f.hook.hits, [['b1']])
})

// A background `proto inbox --wait` that is listening (or already ended), with its output so far.
async function waiter(t, f) {
  const p = spawn(process.execPath, [...f.args, '--wait', '--timeout', '1'], { env: f.env, stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => p.kill())
  const w = { out: '' }
  p.stdout.on('data', d => { w.out += d })
  w.ended = new Promise(ok => p.on('exit', ok))
  await until(() => w.out.includes('listening for') || p.exitCode !== null, 'never listened', 20_000)
  return w
}

test('--wait takes a batch as it lands, and the next one takes what came in between', async t => {
  const f = await fixture(t, { listening: false }), took = []
  // The best of three: a busy machine is slow once, a fixed wait every time.
  for (let i = 0; i < 3; i++) {
    const w = await waiter(t, f)
    await sleep(200)
    const at = performance.now()
    f.store(`b${i}`)
    await until(() => w.out.includes(`Text of b${i}`), 'the batch was not printed')
    took.push(performance.now() - at)
    await w.ended
  }
  assert.ok(Math.min(...took) < 1200, `took ${took.map(Math.round)} ms`)
  f.store('between')
  const next = await waiter(t, f)
  await next.ended
  assert.match(next.out, /Text of between/)
  assert.equal(next.out.match(/^batch /gm).length, 1, 'only the new batch is handed over')
  assert.deepEqual(f.waiting(), [])
})

test('--wait gives a batch that is still being copied in time to be whole', async t => {
  const f = await fixture(t, { listening: false }), w = await waiter(t, f)
  mkdirSync(join(f.inbox, 'new', 'slow'), { recursive: true })
  await sleep(300)
  f.put(join(f.inbox, 'new', 'slow', 'batch.json'), { id: 'slow', comments: [{ n: 1, route: 'one/A', text: 'Text of slow' }] })
  await w.ended
  assert.match(w.out, /Text of slow/)
})
