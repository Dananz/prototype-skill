// The actual share build under the host's CSP. Once loaded, device frames must still
// switch when the host refuses further page downloads.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildShare } from '../app/share/build.mjs'
import { host } from './share-link-checks.mjs'

const sleep = ms => new Promise(ok => setTimeout(ok, ms))
async function until(read, ms = 4000) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const value = await read()
    if (value) return value
    await sleep(40)
  }
  return false
}

// A phone prototype keeps its own screen in a link opened on a phone, and the Share sheet's pictures of
// it are drawn there: laid out at 402x874 in the phone, never in the space the viewer has left.
async function phonePrototype({ proto, app, openPage, assert, shots }) {
  proto(['add', 'phone-screen', '--title', 'Phone screen', '--kind', 'phone', '--screen', '402x874', '--variants', 'A:Set,B:Rest'])
  for (const id of ['A', 'B']) writeFileSync(join(app, 'src/protos/phone-screen', `${id}.tsx`), `export default function ${id}() {
    return <main data-design="${id}" className="flex h-full flex-col justify-end text-white" style={{ background: '#2563eb', minHeight: '100%' }}>
      <button data-spot className="m-5 h-14 rounded-full bg-white text-black">Done</button>
    </main>
  }`)
  const built = await buildShare({ sessionDir: app, scope: { protos: [{ id: 'phone-screen', variants: ['A', 'B'] }], start: 'phone-screen/A' }, info: { title: 'Phone screen', owner: 'Smoke', version: 1 } })
  const site = await host(built.html)
  try {
    for (const [width, height] of [[390, 760], [320, 568], [600, 380]]) {
      const phone = await openPage(`${site.url}s/smk123/?theme=dark`, { width, height, phone: true })
      try {
        const at = `at ${width}x${height}`
        assert(await until(() => phone.run(`!!document.querySelector('[data-phone-screen] [data-design="A"]')`), 8000), `phone prototype ${at}: not drawn in its phone`)
        await sleep(400)
        const m = await phone.run(`(() => { const d = document.querySelector('[data-design]'), r = document.querySelector('[data-device-frame]').getBoundingClientRect(), s = document.querySelector('[data-switcher]').getBoundingClientRect(); return { w: d.offsetWidth, h: d.offsetHeight, in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= s.top, page: document.documentElement.scrollWidth <= innerWidth } })()`)
        assert(Math.abs(m.w - 402) <= 1 && Math.abs(m.h - 874) <= 2, `phone prototype ${at}: laid out at ${m.w}x${m.h}, not 402x874`)
        assert(m.in && m.page, `phone prototype ${at}: the phone is cut off (${JSON.stringify(m)})`)
        if (shots) await phone.screenshot(join(shots, `phone-prototype-${width}.png`))
      } finally { phone.close() }
    }
  } finally { site.close() }
  // The capture the Share sheet's pictures and the exported screenshots use. Its frame is in the window
  // (Safari never runs a frame outside it), doesn't widen the page, and the design starts at the corner.
  const port = JSON.parse(readFileSync(join(app, 'session.json'), 'utf8')).port
  const page = await openPage(`http://127.0.0.1:${port}/phone-screen/A?theme=dark`, { width: 390, height: 760, phone: true })
  try {
    assert(await until(() => page.run(`document.documentElement.dataset.ready === '1'`), 20_000), 'the session page did not open')
    await page.run(`import('/shell/share-capture.ts').then(m => m.captureRoute('/phone-screen/A', { id: 'stage', label: '', w: 1280, h: 800 }, true, new AbortController().signal)).then(c => { const g = c.getContext('2d'); window.__shot = [[1, 1], [c.width - 2, 1], [1, c.height - 2]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].join()) }, e => { window.__shot = String(e) }); 0`)
    const frame = await until(() => page.run(`(() => { const r = document.querySelector('[data-capture] iframe')?.getBoundingClientRect(); return r ? { seen: r.left < innerWidth && r.right > 0 && r.top < innerHeight && r.bottom > 0, page: document.documentElement.scrollWidth <= innerWidth } : null })()`))
    assert(frame && frame.seen && frame.page, `capture: its frame is ${JSON.stringify(frame)}`)
    const shot = await until(() => page.run(`window.__shot ?? null`), 25_000)
    assert(Array.isArray(shot) && shot.every(c => c === '37,99,235,255'), `capture: the corners are ${JSON.stringify(shot)}, not the design's blue`)
    assert(await page.run(`!document.querySelector('[data-capture]')`), 'capture: its frame was left behind')
  } finally { page.close() }
}

export async function shareFrameChecks({ proto, app, openPage, fail }) {
  const assert = (ok, why) => { if (!ok) fail(`share frames: ${why}`) }
  const shots = process.env.PROTO_SHARE_FRAME_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  proto(['add', 'frame-switch', '--title', 'Shared designs', '--variants', 'A:Ink,B:Violet,C:Halo'])
  for (const [id, color, name] of [['A', '#222222', 'Ink'], ['B', '#7126d9', 'Violet'], ['C', '#0f766e', 'Halo']]) {
    writeFileSync(join(app, 'src/protos/frame-switch', `${id}.tsx`), `import { useEffect } from 'react'
      export default function ${id}() {
      useEffect(() => { if (parent !== window) parent.postMessage({testFrameDesign:'${id}'}, '*') }, [])
      return <main data-design="${id}" className="min-h-screen bg-white p-10 text-zinc-900">
        <p className="text-sm text-zinc-500">Shared design ${id} · שלום</p>
        <h1 className="mt-3 text-4xl font-semibold">${name}</h1>
        <p className="mt-4 text-lg">The selected design stays interactive at every device size.</p>
        <button className="mt-8 rounded-xl px-5 py-3 text-white" style={{background:'${color}'}}>${name} action</button>
        <label className="mt-8 block">Your note<input className="ms-3 rounded border p-2" defaultValue="Keep this text" /></label>
        <a href="#details" className="mt-6 block underline">Jump to details</a>
        <div className="h-[1000px]" /><h2 id="details">${name} details</h2>
      </main>
    }`)
  }
  const scope = { protos: [{ id: 'frame-switch', variants: ['A', 'B', 'C'] }], start: 'frame-switch/A' }
  const built = await buildShare({ sessionDir: app, scope, info: { title: 'Shared designs', owner: 'Smoke', version: 1 } })
  if (shots) writeFileSync(join(shots, 'share.html'), built.html)
  const site = await host(built.html)
  const page = await openPage(`${site.url}s/smk123/?theme=light&lang=he`)
  const click = async (selector, at = page) => {
    const p = await until(() => at.run(`(() => { const e=document.querySelector(${JSON.stringify(selector)}); const r=e?.getBoundingClientRect(); return r && r.width ? [r.x+r.width/2,r.y+r.height/2] : null })()`))
    assert(p, `missing control ${selector}`)
    await at.press(...p)
  }
  const current = () => page.run(`(() => { const d=document.querySelector('[data-full] iframe')?.contentDocument; return d?.documentElement.dataset.ready === '1' ? d.querySelector('[data-design]')?.getAttribute('data-design') : null })()`)
  try {
    assert(await until(() => page.run(`document.querySelectorAll('[data-board] [data-design]').length === 3`)), 'the three desk previews did not mount')
    if (shots) await page.screenshot(join(shots, 'desktop-desk.png'))
    await page.key('ArrowLeft')
    assert(await until(() => page.run(`document.querySelector('[data-viewer-bar] p:has(> .tabular-nums)')?.textContent.includes('Violet')`)), 'RTL Left should select the next shared design on the desk')
    await page.key('ArrowRight')
    assert(await until(() => page.run(`document.querySelector('[data-viewer-bar] p:has(> .tabular-nums)')?.textContent.includes('Ink')`)), 'RTL Right should select the previous shared design')
    await click('[data-viewer-bar] [data-switcher]')
    assert(await until(() => page.run(`document.querySelectorAll('[data-design-list] button').length === 3`)), 'even three designs need a named variant list')
    await page.key('ArrowLeft')
    assert(await page.run(`document.querySelector('[data-viewer-bar] p:has(> .tabular-nums)')?.textContent.includes('Ink')`), 'an open variants popup must keep its arrow keys')
    if (shots) { await sleep(250); await page.screenshot(join(shots, 'desktop-variants.png')) }
    await page.key('Escape')
    await sleep(250)
    await click('[data-viewer-language]')
    assert(await until(() => page.run(`document.querySelectorAll('[data-viewer-lang]').length === 3`)), 'the viewer needs browser, English and Hebrew choices without signing in')
    if (shots) { await sleep(250); await page.screenshot(join(shots, 'desktop-language.png')) }
    await page.key('Escape')
    await sleep(250)

    const phone = await openPage(`${site.url}s/smk123/?theme=light`, { width: 390, height: 844, phone: true })
    try {
      assert(await until(() => phone.run(`!!document.querySelector('[data-design="A"]')`)), 'phone design did not mount')
      assert(await phone.run(`document.documentElement.lang === (navigator.languages[0].startsWith('he') ? 'he' : 'en')`), 'a fresh viewer should use the browser language')
      if (shots) await phone.screenshot(join(shots, 'phone.png'))
      await click('[data-viewer-language]', phone)
      await click('[data-viewer-lang="he"]', phone)
      assert(await until(() => phone.run(`document.documentElement.lang === 'he' && document.querySelector('[data-viewer]')?.dir === 'rtl'`)), 'the phone language picker did not switch to Hebrew')
      await click('[data-switcher]', phone)
      if (shots) { await sleep(250); await phone.screenshot(join(shots, 'phone-variants-he.png')) }
      await phone.key('Escape')
      await sleep(250)
      await phone.key('ArrowLeft')
      assert(await until(() => phone.run(`!!document.querySelector('[data-design="B"]')`)), 'RTL phone Left did not select B')
      await click('[data-viewer-language]', phone)
      await click('[data-viewer-lang="en"]', phone)
      assert(await until(() => phone.run(`document.documentElement.lang === 'en' && document.querySelector('[data-viewer]')?.dir === 'ltr'`)), 'an explicit URL language must not lock the language picker')
      // The address keeps the screen in view, so the new language opens on B.
      await phone.key('ArrowRight')
      assert(await until(() => phone.run(`!!document.querySelector('[data-design="C"]')`)), 'LTR phone Right did not go on from B to C')
      await click('[data-viewer-language]', phone)
      await click('[data-viewer-lang="auto"]', phone)
      assert(await until(() => phone.run(`!new URL(location.href).searchParams.has('lang') && !localStorage.getItem('proto-viewer-lang')`)), 'browser language could not be restored')
    } finally { phone.close() }
    await phonePrototype({ proto, app, openPage, assert, shots })
    await click('[data-board="frame-switch/A"] [data-frame]')
    assert(await until(async () => await current() === 'A'), 'opening the first design failed')
    await sleep(500)
    if (shots) await page.screenshot(join(shots, 'desktop-full.png'))
    await page.run(`document.querySelector('[data-full] iframe').contentDocument.querySelector('input').focus()`)
    await page.key('ArrowLeft')
    assert(await current() === 'A', 'arrow keys in a design text field must stay in that field')
    await page.run(`document.querySelector('[data-full] iframe').contentDocument.querySelector('input').blur()`)
    await page.key('ArrowLeft')
    assert(await until(async () => await current() === 'B'), 'an unclaimed arrow inside the full design frame should select B')
    await page.key('ArrowRight')
    assert(await until(async () => await current() === 'A'), 'an arrow inside the next frame should return to A')
    await click('[data-viewer-bar] [data-switcher]')
    await click('[data-design-list] button:nth-child(3)')
    assert(await until(async () => await current() === 'C'), 'the variants list must switch the actual full-size design')
    await click('[data-viewer-bar] [data-prev]')
    assert(await until(async () => await current() === 'B'), 'previous from C must select B')
    await click('[data-viewer-bar] [data-prev]')
    assert(await until(async () => await current() === 'A'), 'previous from B must select A')


    // This is the original failure: the old frame stays on screen while a new page
    // request hangs or fails. A self-contained share already has every design.
    site.state.failFrames = true
    const start = site.state.paths.length
    await click('[data-viewer-bar] [data-next]')
    const changed = await until(async () => await current() === 'B')
    await sleep(350)
    if (shots) await page.screenshot(join(shots, 'desktop-switch.png'))
    assert(changed, 'Next did not show B when the host refused another page download')
    await click('[data-viewer-bar] [data-prev]')
    assert(await until(async () => await current() === 'A'), 'Previous did not show A')
    const requests = site.state.paths.slice(start).filter(p => /[?&]frame=/.test(p))
    assert(requests.length === 0, `switching fetched ${requests.length} complete pages`)
    assert(await page.run(`document.querySelector('[data-full] iframe').contentDocument.documentElement.lang === 'he'`), 'the frame lost the requested language')
    assert(await page.run(`document.querySelector('[data-full] iframe').contentDocument.querySelector('[data-viewer]') === null`), 'the frame recursively booted another viewer')

    await page.run(`document.querySelector('[data-full] iframe').contentDocument.querySelector('a[href="#details"]').click()`)
    assert(await until(() => page.run(`document.querySelector('[data-full] iframe')?.contentWindow.location.hash === '#details'`)), 'the design fragment link did not navigate within its document')
    assert(await current() === 'A' && await page.run(`document.querySelector('[data-full] iframe').contentDocument.querySelector('[data-viewer]') === null`), 'the fragment link loaded a nested viewer')
    assert(site.state.paths.slice(start).filter(p => /[?&]frame=/.test(p)).length === 0, 'a fragment link downloaded another page')

    // A normal navigation remains available when the share is framed by URL.
    site.state.failFrames = false
    const direct = await openPage(`${site.url}s/smk123/?frame=frame-switch%2FC&theme=dark&device=phone&lang=en&v=1`)
    try {
      assert(await until(() => direct.run(`document.querySelector('[data-design="C"]') && !document.querySelector('[data-viewer]') && document.documentElement.classList.contains('dark') && document.documentElement.lang === 'en'`)), 'a direct frame URL lost its design, theme or language')
    } finally { direct.close() }

    const file = join(app, '.proto', 'frame-share.html')
    writeFileSync(file, built.html)
    const disk = await openPage(pathToFileURL(file).href)
    try {
      // file:// frames have opaque origins, so prove the mounted design through
      // its own message rather than assuming contentDocument is reachable.
      await disk.run(`window.__mountedDesigns=[]; addEventListener('message', e => { if(e.source === document.querySelector('[data-full] iframe')?.contentWindow && e.data?.testFrameDesign) window.__mountedDesigns.push(e.data.testFrameDesign) })`)
      await click('[data-board="frame-switch/A"] [data-frame]', disk)
      assert(await until(() => disk.run(`window.__mountedDesigns.at(-1) === 'A'`)), 'the file share did not open A')
      await click('[data-viewer-bar] [data-next]', disk)
      assert(await until(() => disk.run(`window.__mountedDesigns.at(-1) === 'B'`)), 'the file share did not switch to B')
    } finally { disk.close() }
    const faces = [...built.html.matchAll(/@font-face\s*\{[^{}]*\}/gi)].map(m => m[0]).filter(face => face.includes('Google Sans Variable'))
    assert(faces.length > 0 && !faces.some(face => /U\+0?980/i.test(face)), 'the English/Hebrew share kept the unused Bengali font subset')
    console.log('OK: share frames switch without page downloads; direct URLs, language and phone layout preserved')
  } finally { page.close(); site.close() }
}
