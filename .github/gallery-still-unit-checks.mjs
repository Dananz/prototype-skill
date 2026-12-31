// Run the gallery's queue and cache without mounting React. Control the order of
// pending replies, HMR completions and deadlines without waiting 30 seconds.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'

const source = readFileSync(new URL('../app/shell/gallery/still.tsx', import.meta.url), 'utf8')
const code = source.slice(source.indexOf('type Shot ='), source.indexOf('export function Still(')).replaceAll('import.meta.hot', 'hot')
const load = new Function('hot', 'fetch', 'document', 'setTimeout', 'clearTimeout', `${stripTypeScriptTypes(code)}
  return { stillOf, served, active: () => taking, heard }`)

function gallery() {
  const timers = new Set(), calls = []
  let emit
  const hot = { on(name, fn) { assert.equal(name, 'proto:still'); emit = fn } }
  const fetch = async (_, { body }) => {
    const { route } = JSON.parse(body)
    calls.push(route)
    return { ok: true, json: async () => ({ pending: true, hash: route }) }
  }
  const document = { documentElement: { classList: { contains: () => false } } }
  const api = load(hot, fetch, document, fn => { timers.add(fn); return fn }, fn => timers.delete(fn))
  const ask = (route, stamp, wanted = () => true) => api.stillOf(`${route}|${stamp}`, route, {}, 1200, 750, 1, null, wanted)
  return { ...api, ask, calls, timers, emit }
}

test('one still completes every edit stamp and frees all three gallery slots', async () => {
  const { ask, calls, emit, active, timers, heard } = gallery()
  const results = []
  const first = ask('home/A', 1)
  assert.equal(ask('home/A', 1), first, 'the same key still shares its job')
  for (const job of [first, ask('home/A', 2), ask('home/A', 3), ask('about/B', 1)]) job.then(r => results.push(r))
  await flush()
  assert.deepEqual(calls, ['home/A', 'home/A', 'home/A'])
  const shot = { url: 'home.webp', thumb: 'home-s.webp' }
  emit({ hash: 'home/A', ...shot })
  await flush()
  assert.deepEqual(results, [shot, shot, shot])
  assert.equal(calls.at(-1), 'about/B')
  assert.equal(active(), 1)
  assert.equal(timers.size, 1)
  emit({ hash: 'about/B', url: 'about.webp' })
  await flush()
  assert.equal(results[3].url, 'about.webp')
  assert.equal(active(), 0)
  assert.equal(timers.size, 0)
  assert.equal(heard.size, 0)
})

test('dropped events release superseded jobs and a late still cannot satisfy a future request', async () => {
  const { ask, emit, active, timers, heard, calls } = gallery()
  const results = []
  let wanted = true
  for (const stamp of [1, 2]) ask('home/A', stamp, () => wanted).then(r => results.push(r))
  await flush()
  wanted = false
  for (const expire of timers) expire()
  await flush()
  assert.deepEqual(results, [null, null])
  assert.equal(active(), 0)
  assert.equal(heard.size, 0)
  emit({ hash: 'home/A', url: 'old.webp' })
  ask('home/A', 2).then(r => results.push(r))
  await flush()
  assert.equal(calls.length, 3)
  assert.equal(results.length, 2)
  emit({ hash: 'home/A', url: 'fresh.webp' })
  await flush()
  assert.equal(results[2].url, 'fresh.webp')
  assert.equal(timers.size, 0)
})

test('a missed completion times out only its own waiter, even across retries', async () => {
  const { served, emit, timers, heard } = gallery()
  const results = []
  const ask = () => served('home/A', 1200, 750, 'light').then(r => results.push(r))
  const error = { hash: 'home/A', error: 'failed' }, shot = { hash: 'home/A', url: 'home.webp' }
  emit(shot) // an earlier capture, before a pending reply
  ask(); ask()
  await flush()
  assert.deepEqual(results, [])
  const [expire, late] = timers
  expire()
  await flush()
  assert.deepEqual(results, [{ error: 'took too long' }])
  ask()
  await flush()
  emit(error)
  await flush()
  assert.deepEqual(results.slice(1), [error, error])
  assert.equal(timers.size, 0)
  assert.equal(heard.size, 0)
  ask()
  await flush()
  late() // a cancelled deadline must leave a new group with the same hash alone
  emit(shot)
  await flush()
  assert.deepEqual(results.slice(3), [shot])
  assert.equal(timers.size, 0)
  assert.equal(heard.size, 0)
})
