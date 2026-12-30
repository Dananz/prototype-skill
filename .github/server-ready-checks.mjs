import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { waitForServer } from '../scripts/server-ready.mjs'

test('a dead child skips the status request', async () => {
  assert.equal(await waitForServer(() => false, () => assert.fail('probed a dead child')), false)
})

test('retries a refused request and stops on the first success', async () => {
  let attempts = 0
  const live = await waitForServer(() => true, async ms => {
    assert.equal(ms, 1000)
    return ++attempts === 2
  })
  assert.equal(live, true)
  assert.equal(attempts, 2)
})

test('a stalled status request consumes the remaining budget', { timeout: 2000 }, async () => {
  let probes = 0
  const live = await waitForServer(() => true, async ms => {
    probes++
    assert.ok(ms > 0 && ms <= 150)
    await sleep(ms + 5)
    return false
  }, 150)
  assert.equal(live, false)
  assert.equal(probes, 1)
})
