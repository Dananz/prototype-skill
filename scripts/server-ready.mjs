import { setTimeout as sleep } from 'node:timers/promises'

// Keep the original fast-refusal retry limit. A port that accepts TCP but
// never answers HTTP must also pay for probe time from the startup budget.
export async function waitForServer(alive, probe, budget = 30_000) {
  const deadline = performance.now() + budget
  for (let attempt = 0; attempt < 375 && alive(); attempt++) {
    const remaining = Math.floor(deadline - performance.now())
    if (remaining < 1) return false
    if (await probe(Math.min(1000, remaining))) return true
    const pause = deadline - performance.now()
    if (pause <= 0) return false
    await sleep(Math.min(40, pause))
  }
  return false
}
