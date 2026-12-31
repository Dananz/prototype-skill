// Drive the public Chrome connection with a socket whose event order we control.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { connectChrome, waitReady } from '../scripts/chrome.mjs'

function socket(t, first = 'open') {
  const original = globalThis.WebSocket
  t.after(() => { globalThis.WebSocket = original })
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 1
    sent = []
    closes = 0
    constructor() { queueMicrotask(() => this['on' + first]?.()) }
    send(data) { this.sent.push(JSON.parse(data)) }
    close() { this.closes++ }
    receive(msg) { this.onmessage({ data: JSON.stringify(msg) }) }
  }
}

async function warm(t) {
  socket(t)
  const dir = mkdtempSync(join(tmpdir(), 'proto-connection-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, '.proto'))
  writeFileSync(join(dir, '.proto/chrome.json'), JSON.stringify({ pid: process.pid, wsUrl: 'ws://localhost/' }))
  const conn = await connectChrome(dir)
  t.after(conn.close)
  return conn
}

const closed = /Chrome connection closed/
for (const event of ['close', 'error', 'explicit close']) {
  test(event + ' rejects all pending and future commands, even before readyState changes', { timeout: 1000 }, async t => {
    const { send, ws, close } = await warm(t)
    const a = send('Page.navigate', {}, 'a'), b = send('Page.navigate', {}, 'b')
    if (event === 'explicit close') close()
    else ws['on' + event]?.()
    await Promise.all([a, b, send('Target.closeTarget')].map(p => assert.rejects(p, closed)))
    ws.onclose?.()
    close()
    assert.equal(ws.closes, 1)
    assert.equal(ws.sent.length, 2)
  })
}

test('a closing socket cannot accept a command, and readiness stops polling on disconnect', { timeout: 1000 }, async t => {
  const { ws, send } = await warm(t)
  ws.readyState = 2
  await assert.rejects(send('Page.navigate'), closed)
  await assert.rejects(waitReady(() => send('Runtime.evaluate'), { tries: 2, every: 1 }), closed)
  assert.equal(ws.sent.length, 0)
})

test('a send failure stays local, and a late reply cannot revive a closed connection', { timeout: 1000 }, async t => {
  const { ws, send, onEvent } = await warm(t)
  await assert.rejects(send('Runtime.evaluate', { invalid: 1n }), TypeError)
  const pending = send('Page.navigate')
  onEvent(() => assert.fail('event delivered after disconnect'))
  ws.onerror()
  ws.receive({ id: ws.sent[0].id, result: {} })
  ws.receive({ method: 'Page.loadEventFired' })
  await assert.rejects(pending, closed)
  assert.equal(ws.sent.length, 1)
})

test('results, protocol errors, events and temporary navigation errors still work', async t => {
  const { send, ws, onEvent } = await warm(t)
  const seen = []
  const off = onEvent(m => seen.push(m.method))
  const a = send('Page.navigate'), b = send('Runtime.evaluate')
  ws.receive({ id: 2, error: { message: 'context lost' } })
  ws.receive({ method: 'Page.loadEventFired' })
  off()
  ws.receive({ id: 1, result: { frameId: 'page' } })
  assert.deepEqual(await a, { frameId: 'page' })
  await assert.rejects(b, /context lost/)
  assert.deepEqual(seen, ['Page.loadEventFired'])
  let tries = 0
  assert.ok(await waitReady(() => { if (!tries++) throw Error('context lost'); return true }, { tries: 2, every: 1 }))
})

// An ephemeral connection surfaces handshake failures directly, without warm Chrome's fallback.
const chromeFound = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(new URL('../scripts/chrome.mjs', import.meta.url).href)}).then(m => m.findChrome())`], { stdio: 'ignore' }).status === 0
for (const event of ['close', 'error']) {
  test(event + ' before open rejects without waiting for the handshake timeout', { skip: !chromeFound && 'no Chrome installed' }, async t => {
    socket(t, event)
    await assert.rejects(connectChrome(null), closed)
  })
}
