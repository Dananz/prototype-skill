import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

test('the inbox poll follows connected pages, even across a gap with no file events', async t => {
  const project = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'proto-broadcast-')))
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  const root = join(project, '.prototypes', '_project')
  fs.cpSync(new URL('../app', import.meta.url), root, { recursive: true })
  fs.writeFileSync(join(root, 'session.json'), '{}')
  const dir = join(root, '.proto', 'inbox', 'taken', 'one')
  fs.mkdirSync(dir, { recursive: true })
  const file = join(dir, 'batch.json')
  const write = reply => fs.writeFileSync(file, JSON.stringify({ comments: [], takenBy: { pid: process.pid }, reply }))
  write('first')
  const load = name => import(pathToFileURL(join(root, name)))
  // Finish loading the server's lazy imports before cleanup can remove their files.
  const [{ prototypeServer, inboxStatus }] = await Promise.all(['server.mjs', 'stills.mjs', 'share/routes.mjs'].map(load))
  const sent = [], ws = { clients: new Set(), send: message => sent.push(message) }
  let reads = 0, changed
  const read = fs.readFileSync
  t.mock.method(fs, 'readFileSync', (path, ...args) => {
    if (path === file) reads++
    return read(path, ...args)
  })
  t.mock.method(fs, 'watch', (path, ...args) => { changed = args.at(-1); return new EventEmitter() })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  const clock = t.mock.timers
  clock.enable({ apis: ['setInterval', 'setTimeout'] })
  const poll = () => { clock.tick(5000); clock.tick(100) }
  prototypeServer({}).configureServer({ ws, watcher: new EventEmitter(), middlewares: { use() {} } })
  poll()
  changed()
  clock.tick(100)
  assert.equal(reads, 0, 'no batch reads for a poll or file change without pages')
  assert.equal(inboxStatus().batches[0].reply, 'first', 'direct requests still get current status')
  assert.equal(reads, 1, 'the counter sees a direct read')

  ws.clients.add({})
  poll()
  assert.equal(sent.at(-1).data.batches[0].state, 'seen')
  t.mock.method(process, 'kill', () => { throw new Error('process exited') })
  poll()
  assert.equal(sent.at(-1).data.batches[0].state, 'lost', 'a taker can die without a file change')
  write('second')
  changed()
  ws.clients.clear()
  const before = reads
  poll()
  assert.equal(reads, before, 'last page left during the debounce')
  assert.equal(sent.length, 2)
  ws.clients.add({})
  poll()
  assert.equal(sent.at(-1).data.batches[0].reply, 'second', 'reconnect catches up even with the same batch state')
  write('third')
  changed()
  changed()
  clock.tick(100)
  poll()
  assert.deepEqual(sent.map(m => m.data.batches[0].reply), ['first', 'first', 'second', 'third'])
  assert.ok(sent.every(m => m.event === 'proto:inbox'))

  delete ws.clients
  write('fourth')
  changed()
  clock.tick(100)
  assert.equal(sent.at(-1).data.batches[0].reply, 'fourth', 'unknown client count still broadcasts')
})
