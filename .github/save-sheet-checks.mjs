// What a save costs an open page: the design once, and the stylesheet only when it came out different.
// And that no page is left with an old sheet: a class removed or from a file it doesn't show, a theme
// changed and changed back, a class saved while the page was away.
// Run: node .github/smoke.mjs --save-sheet-only
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function saveSheetChecks({ proto, app, local, openPage, fail }) {
  proto(['add', 'save-sheet', '--title', 'Save sheet', '--variants', 'A:One|B:Two'])
  const dir = join(app, 'src/protos/save-sheet'), theme = join(app, 'src/theme.css'), was = readFileSync(theme, 'utf8')
  const write = (letter, words, cls = '') => writeFileSync(join(dir, `${letter}.tsx`), `export default function Variant() { return <main data-save-sheet="${words}" className="p-4 ${cls}">${words}</main> }\n`)
  write('A', 'one'); write('B', 'other')
  const page = await openPage(`${local}save-sheet/A`, { init: `
    window.SharedWorker = undefined
    window.saveSheetSockets = []
    window.WebSocket = class extends WebSocket {
      constructor(url, protocol) {
        super(window.saveSheetAway && protocol === 'vite-ping' ? 'ws://127.0.0.1:1/' : url, protocol)
        if (protocol === 'vite-hmr') window.saveSheetSockets.push(this)
      }
    }
  ` })
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const until = async (expression, why) => {
    for (const end = Date.now() + 10_000; Date.now() < end; await wait(50)) if (await page.run(expression)) return
    fail(`save sheet: ${why}`)
  }
  const el = 'document.querySelector("[data-save-sheet]")'
  const shows = (words, prop, value) => until(`${el}?.dataset.saveSheet === ${JSON.stringify(words)} && (${!prop} || getComputedStyle(${el}).${prop} === ${JSON.stringify(value)})`, `"${words}" did not show${prop ? ` with ${prop} ${value}` : ''}`)
  // The bytes of stylesheet and the copies of a design asked for since the last call.
  const asked = async () => {
    await wait(700)
    return JSON.parse(await page.run(`(() => {
      const all = performance.getEntriesByType('resource').map(e => [new URL(e.name).pathname, e.decodedBodySize]); performance.clearResourceTimings()
      return JSON.stringify({ sheet: all.filter(([p]) => p === '/shell/shell.css').reduce((n, [, size]) => n + size, 0), designs: all.filter(([p]) => /save-sheet\\/[A-Z]\\.tsx$/.test(p)).length })
    })()`))
  }
  try {
    await shows('one')
    await page.run('window.saveSheetPage = 1; performance.setResourceTimingBufferSize(5000)')
    await asked()
    write('A', 'two'); await shows('two')
    let cost = await asked()
    if (cost.designs !== 1) fail(`save sheet: a save loaded its design ${cost.designs} times`)
    if (cost.sheet > 1000) fail(`save sheet: a save with no new class sent ${cost.sheet} bytes of stylesheet`)
    write('B', 'other two')
    cost = await asked()
    if (cost.designs || cost.sheet > 1000) fail(`save sheet: a save of a design that isn't open cost ${JSON.stringify(cost)}`)

    write('A', 'three', 'pt-[137px]'); await shows('three', 'paddingTop', '137px')
    cost = await asked()
    if (cost.sheet < 10_000) fail('save sheet: a new class did not bring the stylesheet')
    write('A', 'four'); await shows('four', 'paddingTop', '16px')
    write('B', 'other three', 'pt-[139px]'); await wait(500)
    write('A', 'five', 'pt-[139px]'); await shows('five', 'paddingTop', '139px')
    writeFileSync(join(dir, 'extra.ts'), 'export const extra = "pt-[141px]"\n'); await wait(500)
    write('A', 'six', 'pt-[141px]'); await shows('six', 'paddingTop', '141px')

    write('A', 'seven', 'text-savesheet')
    for (const color of ['rgb(1, 2, 3)', 'rgb(4, 5, 6)', 'rgb(1, 2, 3)']) {
      writeFileSync(theme, `${was}\n@theme { --color-savesheet: ${color}; }\n`); await shows('seven', 'color', color)
    }
    writeFileSync(theme, was)

    // A page with another sheet than the server's, and a save that adds nothing to it.
    await page.run('globalThis.__protoSheet = "another"')
    write('A', 'eight', 'pt-[139px]'); await shows('eight', 'paddingTop', '139px')
    if ((await asked()).sheet < 10_000) fail('save sheet: a page with another sheet was told it has this one')

    await page.run('window.saveSheetAway = true; window.saveSheetSockets.forEach(s => s.close())')
    await until('document.querySelector("[data-sync-bar]")?.dataset.syncBar === "offline"', 'socket loss was not detected')
    write('A', 'nine', 'pt-[143px]'); await wait(700)
    write('A', 'ten', 'pt-[143px]'); await wait(700)
    await page.run('window.saveSheetAway = false')
    await shows('ten', 'paddingTop', '143px')
    if (await page.run('window.saveSheetPage') !== 1) fail('save sheet: the page reloaded')
    console.log('OK: a save sends its design once and the stylesheet only when it changed, and no page keeps an old one')
  } finally {
    writeFileSync(theme, was)
    rmSync(join(dir, 'extra.ts'), { force: true })
    page.close()
  }
}
