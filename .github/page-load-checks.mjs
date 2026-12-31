// How a prototype opens: the shell arrives as a few files and the list of prototypes as one, everybody
// shares the shell's modules, and what is edited by hand (a half-written meta.ts, one with code in it, the
// shell itself) still reaches the open page.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function pageLoadChecks({ proto, app, openPage, fail }) {
  proto(['add', 'loadfx', '--title', 'Load check', '--variants', 'A:Calm,B:Bold'])
  const protos = join(app, 'src/protos'), meta = join(protos, 'loadfx/meta.ts'), written = readFileSync(meta, 'utf8')
  writeFileSync(join(protos, 'loadfx/A.tsx'), `import { useState } from 'react'
import { useTweaks } from '../../tweaks'
import { note } from './note'
export default function Calm() {
  const [on, setOn] = useState(false)
  useTweaks([{ id: 'on', kind: 'toggle', label: 'On', value: on, defaultValue: false, set: setOn }])
  return <main data-loadfx={String(on)}>{note}</main>
}
`)
  writeFileSync(join(protos, 'loadfx/note.ts'), "export const note = 'Kestrel'\n")
  const local = JSON.parse(readFileSync(join(app, 'session.json'), 'utf8')).localUrl
  const page = await openPage(`${local}loadfx/A?theme=light`, { width: 402, height: 874, phone: true })
  const until = async (expression, why, ms = 10_000) => {
    let last
    for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) {
      last = await page.run(`(async () => { try { return !!(${expression}) } catch (e) { return String(e) } })()`)
      if (last === true) return
    }
    fail(`page load: ${why} (${last})`)
  }
  const title = t => `document.documentElement.innerHTML.includes(${JSON.stringify(t)})`
  const shell = join(app, 'shell/sync-bar.ts'), source = readFileSync(shell, 'utf8')
  try {
    await until(`document.querySelector('[data-loadfx]')?.textContent === 'Kestrel'`, 'the design was not drawn')
    const asked = await page.run(`performance.getEntriesByType('resource').map(e => new URL(e.name).pathname)`)
    const files = asked.filter(p => p.startsWith('/shell/')), metas = asked.filter(p => p.endsWith('/meta.ts'))
    if (files.length > 40) fail(`page load: ${files.length} shell files were asked for`)
    if (metas.length) fail(`page load: ${metas.join()} asked for one by one`)
    // What the page needs from the start was named in the page.
    const first = await page.run(`(() => { const named = new Set([...document.querySelectorAll('link[rel=modulepreload]')].map(l => l.getAttribute('href').split('?')[0])); return ['/src/main.ts', '/src/registry.ts', '/shell/shell.ts'].filter(f => !named.has(f)).join() })()`)
    if (first) fail(`page load: ${first} not named in the page`)
    const maps = await page.run(`(async () => { const code = await (await fetch('/src/protos/loadfx/A.tsx')).text(); const at = code.match(/sourceMappingURL=(.*)/)?.[1] ?? ''; return at.startsWith('data:') ? 'inline' : (await (await fetch(at)).json()).sourcesContent[0].includes('useTweaks([') })()`)
    if (maps !== true) fail(`page load: source map: ${maps}`)
    // The design's tweak is in the registry the shell reads, and turning it redraws the design.
    await until(`(await import('/shell/tweaks.ts')).tweaks.change(window.__protoDesign(), 'on', true)`, 'the shell and the design have a tweaks registry each')
    await until(`document.querySelector('[data-loadfx="true"]')`, 'the tweak did not reach the design')

    await page.run('window.loadfxPage = 1')
    const same = async what => { if (await page.run('window.loadfxPage') !== 1) fail(`page load: ${what} reloaded the page`) }
    const rename = t => written.replace('"Load check"', JSON.stringify(t))
    writeFileSync(meta, rename('Renamed by hand'))
    await until(title('Renamed by hand'), 'a new title did not arrive')
    writeFileSync(meta, 'export default { "title": "Hal')
    await new Promise(r => setTimeout(r, 400))
    writeFileSync(meta, `const title = 'Made ' + 'by code'\n${rename('x').replace('"x"', 'title')}`)
    await until(title('Made by code'), 'a meta.ts with code in it did not arrive after a half-written one')
    writeFileSync(meta, written)
    await until(title('Load check'), 'the plain meta.ts did not come back')
    await same('a meta.ts edit')
    writeFileSync(join(protos, 'loadfx/note.ts'), "export const note = 'Merlin'\n")
    await until(`document.querySelector('[data-loadfx="true"]')?.textContent === 'Merlin'`, 'an edit did not keep the design\'s state')
    await same('an edit in the design')

    // Working on the shell: the page takes the edit, and nothing of the bundle stays.
    writeFileSync(shell, source.replace("box.dataset.syncBar = ''", "box.dataset.syncBar = ''; box.dataset.loadfx = 'edited'"))
    await until(`document.querySelector('[data-sync-bar][data-loadfx="edited"]')`, 'an edit in the shell did not arrive')
    await until(`(await (await fetch('/shell/tweaks.ts')).text()).includes('subscribe')`, 'the shell is still served from the bundle')
    await until(`(await import('/shell/tweaks.ts')).tweaks.change(window.__protoDesign(), 'on', true)`, 'after the edit the shell and the design have a tweaks registry each')
    // An update (here back to the template's own file) starts the server again, which bundles the shell anew.
    page.close()
    proto(['up'])
    const { localUrl } = JSON.parse(readFileSync(join(app, 'session.json'), 'utf8'))
    let code = ''
    // The first try can meet the connection kept open to the server that ended.
    for (let i = 0; i < 20 && !code; i++) code = await fetch(`${localUrl}shell/tweaks.ts`).then(r => r.text(), () => new Promise(r => setTimeout(r, 100, '')))
    if (!code.includes('/shell/~')) fail('page load: after an update the shell is still served file by file')
    console.log(`OK: a prototype opens with ${asked.length} requests, and hand edits of its meta.ts and of the shell arrive`)
  } finally {
    writeFileSync(shell, source)
    writeFileSync(meta, written)
    page.close()
  }
}
