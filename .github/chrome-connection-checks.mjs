// Drive the public Chrome connection with a socket whose event order we control.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { connectChrome, PageStuck, waitReady } from '../scripts/chrome.mjs'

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

async function warm(t, options) {
  socket(t)
  const dir = mkdtempSync(join(tmpdir(), 'proto-connection-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, '.proto'))
  writeFileSync(join(dir, '.proto/chrome.json'), JSON.stringify({ pid: process.pid, wsUrl: 'ws://localhost/' }))
  const conn = await connectChrome(dir, options)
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

const wait = ms => new Promise(r => setTimeout(r, ms))
const checks = ws => ws.sent.filter(m => m.method === 'Runtime.evaluate' && m.params.expression === '1')

test('a page that never answers fails alone and is closed; a slow command on a page that answers waits on', { timeout: 5000 }, async t => {
  const { ws, send } = await warm(t, { stuck: 3, every: 20 })
  const attach = send('Target.attachToTarget', { targetId: 'T1' })
  ws.receive({ id: 1, result: { sessionId: 'looping' } })
  await attach
  const hung = send('Page.navigate', {}, 'looping'), slow = send('Runtime.evaluate', { expression: 'take()' }, 'fine')
  let ended = false
  slow.finally(() => { ended = true })
  // The fine page answers its checks (an error is an answer too); the looping one answers nothing.
  let seen = 0
  const answer = setInterval(() => { for (const m of checks(ws).slice(seen)) { seen++; if (m.sessionId === 'fine') ws.receive(seen % 2 ? { id: m.id, result: {} } : { id: m.id, error: { message: 'navigated' } }) } }, 2)
  t.after(() => clearInterval(answer))
  await assert.rejects(hung, e => e instanceof PageStuck && /stopped answering/.test(e.message))
  await assert.rejects(waitReady(() => Promise.reject(new PageStuck(1)), { tries: 50, every: 100 }), PageStuck)
  assert.deepEqual(ws.sent.filter(m => m.method === 'Target.closeTarget').map(m => m.params.targetId), ['T1'])
  await wait(200)
  assert.equal(ended, false)
  ws.receive({ id: 3, result: { value: 1 } })
  assert.deepEqual(await slow, { value: 1 })
  const n = ws.sent.length
  await wait(80)
  assert.equal(ws.sent.length, n, 'nothing waits, so nothing is checked')
})

test('a dialog nobody can answer is cancelled and said once; leaving a page is let through', async t => {
  const { ws } = await warm(t)
  const said = t.mock.method(console, 'error', () => {})
  const open = (type, message) => ws.receive({ method: 'Page.javascriptDialogOpening', sessionId: 'p', params: { type, message } })
  open('confirm', 'Delete order?'); open('confirm', 'Delete order?'); open('beforeunload', '')
  assert.deepEqual(ws.sent.map(m => [m.method, m.sessionId, m.params.accept]), [['Page.handleJavaScriptDialog', 'p', false], ['Page.handleJavaScriptDialog', 'p', false], ['Page.handleJavaScriptDialog', 'p', true]])
  assert.equal(said.mock.callCount(), 1)
  assert.match(said.mock.calls[0].arguments[0], /confirm\("Delete order\?"\)/)
})

// An ephemeral connection surfaces handshake failures directly, without warm Chrome's fallback.
const chromeFound = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(new URL('../scripts/chrome.mjs', import.meta.url).href)}).then(m => m.findChrome())`], { stdio: 'ignore' }).status === 0
for (const event of ['close', 'error']) {
  test(event + ' before open rejects without waiting for the handshake timeout', { skip: !chromeFound && 'no Chrome installed' }, async t => {
    socket(t, event)
    await assert.rejects(connectChrome(null), closed)
  })
}

test('in a real browser an alert does not hold a page, and an endless loop does not hold the others', { skip: !chromeFound && 'no Chrome installed', timeout: 60_000 }, async t => {
  t.mock.method(console, 'error', () => {})
  const { send, close } = await connectChrome(null, { stuck: 4, every: 250 })
  t.after(close)
  const page = async html => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    await send('Page.enable', {}, sessionId)
    send('Page.setDocumentContent', { frameId: targetId, html }, sessionId).catch(() => {})
    const run = expression => send('Runtime.evaluate', { expression, returnByValue: true }, sessionId).then(r => r.result.value)
    return { targetId, run, ready: () => waitReady(run, { tries: 200 }) }
  }
  const ready = '<script>document.documentElement.dataset.ready = "1"</script>'
  const [asking, looping, fine] = [await page(`<script>window.said = confirm("Go?")</script>${ready}`), await page('<script>while (true) {}</script>'), await page(ready)]
  assert.equal(await asking.ready(), true)
  assert.equal(await asking.run('window.said'), false)
  await assert.rejects(looping.ready(), PageStuck)
  assert.equal(await fine.ready(), true)
  const open = async () => (await send('Target.getTargets')).targetInfos.some(i => i.targetId === looping.targetId)
  for (let i = 0; i < 100 && await open(); i++) await wait(50)
  assert.equal(await open(), false, 'the looping page is closed')
})
