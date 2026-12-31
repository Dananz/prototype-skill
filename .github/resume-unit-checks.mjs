// Exercise the patched Vite client and the page together, without a browser or a real timer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import { createContext, runInContext } from 'node:vm'
import { resumeHmr } from '../app/resume.mjs'

const page = stripTypeScriptTypes(readFileSync(new URL('../app/src/resume.ts', import.meta.url), 'utf8'))
const client = resumeHmr('.').transform('await waitForSuccessfulPing(url.href); location.reload();', '/vite/dist/client/client.mjs').code
const flush = () => new Promise(resolve => setImmediate(resolve))

function setup() {
  const handlers = {}, sent = [], timers = new Set(), states = []
  let reloads = 0, receive
  const context = createContext({
    hotApi: { on: (name, fn) => { handlers[name] = fn }, send: (name, data) => sent.push({ name, data: { ...data } }) },
    location: { reload: () => reloads++ },
    window: { setTimeout(fn, ms) { assert.equal(ms, 8000); timers.add(fn); return fn } },
    clearTimeout: fn => timers.delete(fn),
    waitForSuccessfulPing: async () => {}, url: {},
    createHMRHandler: fn => fn, handleMessage: () => {},
  })
  const onSync = runInContext(page.replaceAll('import.meta.hot', 'hotApi').replace('export const', 'const') + '\nonSync', context)
  onSync(state => states.push(state))
  const reconnect = async connect => {
    handlers['vite:ws:disconnect']()
    context.transport = { connect: fn => { receive = fn; return connect(fn) } }
    await runInContext(`(async () => { ${client} })()`, context)
    await flush()
  }
  return {
    handlers, sent, states, reconnect, reloads: () => reloads,
    receive: event => receive({ type: 'custom', event }),
    expire() { for (const timer of timers) timer() },
  }
}

const opened = async receive => receive({ type: 'custom', event: 'vite:ws:connect' })
const boot = { boot: 'one', seq: 1 }

test('a restart refuses the old socket and Vite resolves without opening either connection', async () => {
  const p = setup()
  p.handlers['proto:hello'](boot)
  await p.reconnect(async () => {})
  assert.equal(p.reloads(), 1, 'reload as soon as both attempts failed')
  assert.equal(p.sent.length, 1, 'only the original hello was sent')
  p.expire()
  assert.equal(p.reloads(), 1)
})

test('a slow connection and replay keep the page and its last applied change', async () => {
  const p = setup()
  p.handlers['proto:hello'](boot)
  p.handlers['proto:seq']({ seq: 2 })
  let open
  await p.reconnect(receive => new Promise(resolve => { open = () => resolve(opened(receive)) }))
  assert.equal(p.reloads(), 0)
  open()
  await flush()
  assert.deepEqual(p.sent.at(-1), { name: 'proto:hello', data: { boot: 'one', seen: 1 } })
  p.receive('proto:hello')
  p.expire()
  assert.deepEqual(p.states, ['offline', 'syncing'])
  p.handlers['proto:hello']({ boot: 'one', seq: 2 })
  assert.equal(p.states.at(-1), 'done')
  p.handlers['proto:seq']({ seq: 3 })
  p.handlers['vite:afterUpdate']()
  await p.reconnect(opened)
  assert.equal(p.sent.at(-1).data.seen, 3)
  assert.equal(p.reloads(), 0)
})

test('an open socket still gets the full handshake timeout, and a late reply cannot reload twice', async () => {
  const p = setup()
  p.handlers['proto:hello'](boot)
  await p.reconnect(opened)
  assert.equal(p.reloads(), 0)
  p.expire()
  assert.equal(p.reloads(), 1)
  p.handlers['proto:hello']({ reload: true })
  assert.equal(p.reloads(), 1)
})

test('a rejected connection also reloads once without sending another hello', async () => {
  const p = setup()
  p.handlers['proto:hello'](boot)
  await p.reconnect(async () => { throw new Error('closed') })
  assert.equal(p.reloads(), 1)
  p.expire()
  assert.equal(p.reloads(), 1)
  assert.equal(p.sent.length, 1)
})
