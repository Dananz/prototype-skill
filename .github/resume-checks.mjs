import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function resumeChecks({ proto, app, local, openPage, fail }) {
  proto(['add', 'resume-check', '--title', 'Resume check', '--variants', 'A:One'])
  const file = join(app, 'src/protos/resume-check/A.tsx')
  const write = version => writeFileSync(file, `
if (window.resumeCheckDocument && ${version === 2}) {
  window.resumeCheckGate ??= new Promise(resolve => { window.releaseResumeCheck = resolve })
  await window.resumeCheckGate
}
export default function Variant() { return <main data-resume-version="${version}">Version ${version}</main> }
`)
  write(1)
  const page = await openPage(`${local}resume-check/A`, { width: 402, height: 874, phone: true, init: `
    // Keep Vite's ping socket in this document so this check can hold it closed.
    window.SharedWorker = undefined
    window.resumeCheckSockets = []
    window.WebSocket = class extends WebSocket {
      constructor(url, protocol) {
        super(window.blockResumeCheck && protocol === 'vite-ping' ? 'ws://127.0.0.1:1/' : url, protocol)
        if (protocol === 'vite-hmr') window.resumeCheckSockets.push(this)
      }
    }
  ` })
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (expression, why) => {
    for (const end = Date.now() + 10_000; Date.now() < end; await wait(50)) {
      if (await page.run(expression)) return
    }
    fail(`resume: ${why}`)
  }
  const state = 'document.querySelector("[data-sync-bar]")?.dataset.syncBar'
  const version = 'document.querySelector("[data-resume-version]")?.dataset.resumeVersion'
  try {
    await until(`${version} === "1"`, 'initial variant failed to load')
    await page.run(`
      window.resumeCheckDocument = true
      window.blockResumeCheck = true
      window.resumeCheckSockets.forEach(socket => socket.close())
    `)
    await until(`${state} === "offline"`, 'socket loss was not detected')
    write(2)
    // Confirm the watcher has seen the edit before letting the socket reconnect.
    await until('fetch("/src/protos/resume-check/A.tsx", { cache: "no-store" }).then(r => r.text()).then(source => source.includes("Version 2"))', 'the dev server did not pick up the edit')
    await page.run('window.blockResumeCheck = false')
    await until('typeof window.releaseResumeCheck === "function"', 'the replay did not reach the held module')
    // A slow module must not exercise the timeout for an unanswered handshake.
    await wait(8_250)
    if (!await page.run(`window.resumeCheckDocument && ${state} === "syncing" && ${version} === "1"`)) {
      fail('resume: the page reloaded or reported completion while the replay was still held')
    }
    await page.run('window.releaseResumeCheck()')
    await until(`window.resumeCheckDocument && ${version} === "2"`, 'the held edit did not apply without a reload')
    await until(`${state} === "live"`, 'the sync indicator stayed on after the replay')
    write(3)
    await until(`window.resumeCheckDocument && ${version} === "3"`, 'live edits failed after reconnect')
    console.log('OK: slow replay preserves the phone document and continues to receive live edits')
  } finally {
    page.close()
  }
}
