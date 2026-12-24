// The daemon gets 15 s for DevTools, after it starts Node and sweeps old profiles.
// Wait for its atomic state-file rename, allowing for that setup as well.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureWarmChrome } from '../scripts/chrome.mjs'

export async function startWarmChrome(root) {
  const stateFile = join(root, '.proto', 'chrome.json')
  ensureWarmChrome(root)
  const end = Date.now() + 20_000
  while (!existsSync(stateFile)) {
    if (Date.now() >= end) throw new Error('Warm Chrome did not publish chrome.json within 20 s')
    await delay(50)
  }
  return JSON.parse(readFileSync(stateFile, 'utf8'))
}
