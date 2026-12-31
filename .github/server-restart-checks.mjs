// `proto up` beside a dev server that is busy, or that another `proto up` just started. The real CLI
// and real processes, with a stand-in for Vite that keeps its rule: one server per project.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = join(dirname(dirname(fileURLToPath(import.meta.url))), 'scripts', 'proto.mjs')
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
const vite = `
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
const notes = 'node_modules/.vite/lock', { port } = JSON.parse(readFileSync('session.json', 'utf8'))
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
mkdirSync(notes, { recursive: true })
for (const f of readdirSync(notes)) if (alive(JSON.parse(readFileSync(notes + '/' + f, 'utf8')).pid)) { console.error('Found another Vite dev process'); process.exit(1) }
const note = urls => writeFileSync(notes + '/' + process.pid + '.json', JSON.stringify({ command: 'dev', pid: process.pid, urls }))
note(null)
createServer((req, res) => {
  const answer = () => existsSync('busy') ? setTimeout(answer, 50) : res.end(JSON.stringify({ pid: process.pid }))
  answer()
}).listen(port, '127.0.0.1', () => note({ local: ['http://127.0.0.1:' + port + '/'], network: [] }))
`

async function fixture(fn) {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'proto server '))), app = join(project, '.prototypes', '_project'), bin = join(project, 'bin'), pids = new Set()
  const env = { ...process.env, HOME: project, USERPROFILE: project, PATH: bin + delimiter + process.env.PATH, PROTO_NO_UPDATE: '1', PROTO_NO_GC: '1', PROTO_NO_WARM_CHROME: '1', PROTO_SESSION_ID: 'one' }
  mkdirSync(bin)
  writeFileSync(join(bin, 'tailscale'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const session = () => JSON.parse(readFileSync(join(app, 'session.json'), 'utf8'))
  const call = (...args) => new Promise(done => {
    const child = spawn(process.execPath, [cli, ...args, '--project', project], { env }), said = []
    for (const out of [child.stdout, child.stderr]) out.on('data', d => said.push(d))
    child.on('close', status => { if (existsSync(join(app, 'session.json')) && session().pid) pids.add(session().pid); done({ status, said: said.join('') }) })
  })
  const ok = r => assert.equal(r.status, 0, r.said)
  try {
    ok(await call('up', '--no-serve'))
    mkdirSync(join(app, 'node_modules', 'vite', 'bin'), { recursive: true })
    writeFileSync(join(app, 'node_modules', 'vite', 'package.json'), '{"type":"module"}')
    writeFileSync(join(app, 'node_modules', 'vite', 'bin', 'vite.js'), vite)
    await fn({ app, call, ok, session })
  } finally {
    const notes = join(app, 'node_modules', '.vite', 'lock')
    for (const f of existsSync(notes) ? readdirSync(notes) : []) pids.add(parseInt(f))
    for (const pid of pids) try { process.kill(pid, 'SIGKILL') } catch { /* stopped */ }
    rmSync(project, { recursive: true, force: true, maxRetries: 5 })
  }
}

test('a server that was busy for a while is kept, and stop still stops it', () => fixture(async ({ app, call, ok, session }) => {
  ok(await call('up'))
  const { pid, port } = session()
  writeFileSync(join(app, 'busy'), '')
  const free = setTimeout(() => rmSync(join(app, 'busy')), 5000)
  ok(await call('up'))
  clearTimeout(free)
  assert.deepEqual([session().pid, session().port], [pid, port])
  ok(await call('up'))
  assert.equal(session().pid, pid)
  ok(await call('stop'))
  assert.equal(alive(pid), false)
}))

test('a session left with a pid that is gone finds its running server again', () => fixture(async ({ app, call, ok, session }) => {
  ok(await call('up'))
  const { pid, port } = session()
  writeFileSync(join(app, 'session.json'), JSON.stringify({ ...session(), pid: 2 ** 30, port: null }))
  ok(await call('up'))
  assert.deepEqual([session().pid, session().port], [pid, port])
}))

test('two conversations starting the app at once share one server', () => fixture(async ({ call, ok, session }) => {
  const both = await Promise.all([call('up'), call('up')])
  both.forEach(ok)
  const { pid } = session()
  assert.equal(alive(pid), true)
  ok(await call('up'))
  assert.equal(session().pid, pid)
}))

test('a server that took the port another start wrote meanwhile is found there', () => fixture(async ({ app, call, ok, session }) => {
  const moved = `
import { readFileSync as read, writeFileSync as write } from 'node:fs'
import { createServer as probe } from 'node:net'
const s = JSON.parse(read('session.json', 'utf8')), free = probe()
await new Promise(ok => free.listen(0, '127.0.0.1', ok))
s.port = free.address().port
await new Promise(ok => free.close(ok))
write('session.json', JSON.stringify(s))
await import('./real.js')
`
  const bin = join(app, 'node_modules', 'vite', 'bin')
  writeFileSync(join(bin, 'real.js'), vite)
  writeFileSync(join(bin, 'vite.js'), moved)
  const r = await call('up')
  ok(r)
  const { pid, port } = session()
  assert.equal((await (await fetch(`http://127.0.0.1:${port}/`)).json()).pid, pid)
  assert.match(r.said, new RegExp(`127\\.0\\.0\\.1:${port}/`))
}))

test('a server that stops for another reason is still an error', () => fixture(async ({ app, call }) => {
  writeFileSync(join(app, 'node_modules', 'vite', 'bin', 'vite.js'), 'process.exit(1)')
  const r = await call('up')
  assert.equal(r.status, 1)
  assert.match(r.said, /the dev server did not start/)
}))
