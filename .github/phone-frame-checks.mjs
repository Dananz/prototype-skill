import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function phoneFrameChecks({ proto, app, local, openPage, fail }) {
  proto(['add', 'phoneframe', '--title', 'Phone frame', '--kind', 'phone', '--screen', '402x874', '--variants', 'A:Scrollable'])
  writeFileSync(join(app, 'src/protos/phoneframe/A.tsx'), `import { useState } from 'react'
export default function A() {
  const [n, setN] = useState(0)
  return <main style={{ height: 1800 }} className="bg-slate-100">
    <button data-shoot="phone-fixed" onClick={() => setN(n + 1)} className="fixed bottom-6 left-6 h-10 w-32 bg-slate-900 text-white">Clicked {n}</button>
  </main>
}`)
  proto(['done', 'phoneframe'])
  // Leave enough room for Fit to stay at 100%. Fractional CSS zoom rounds the bezel
  // before getComputedStyle reports the inner screen dimensions.
  const page = await openPage(`${local}phoneframe/A?theme=light`, { width: 1440, height: 1300 })
  const mount = '[data-layers] > :not([inert]) [data-phone] [data-mount]'
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const until = async expression => {
    for (const end = Date.now() + 5000; Date.now() < end; await wait(50)) if (await page.run(expression)) return
    fail(`phone frame: timed out waiting for ${expression}`)
  }
  try {
    for (const stack of [false, true]) {
      if (stack) {
        await page.run(`location.hash = '#/phoneframe'`)
        await until(`!!document.querySelector('[data-act="stack:1"]')`)
        await page.run(`document.querySelector('[data-act="stack:1"]').click()`)
      }
      await until(`!!document.querySelector('${mount} [data-shoot="phone-fixed"]')`)
      if (stack) await until(`!!document.querySelector('${mount}')?.closest('[data-stack-item]')`)
      const result = await page.run(`(() => {
        const m = document.querySelector('${mount}'), b = m.querySelector('[data-shoot="phone-fixed"]')
        m.scrollTop = 0
        const before = b.getBoundingClientRect().top, style = getComputedStyle(m)
        m.scrollTop = 100
        const r = b.getBoundingClientRect()
        return { delta: r.top - before, scroll: m.scrollTop, width: style.width, height: style.height, point: [r.left + r.width / 2, r.top + r.height / 2] }
      })()`)
      if (result.scroll !== 100 || Math.abs(result.delta) > 1) fail(`phone frame: fixed control moved ${result.delta}px after scrolling ${result.scroll}px (${stack ? 'stack' : 'variant'})`)
      if (result.width !== '402px' || result.height !== '874px') fail(`phone frame: screen dimensions changed to ${result.width} × ${result.height}`)
      await page.press(...result.point)
      await until(`document.querySelector('${mount} [data-shoot="phone-fixed"]').textContent === 'Clicked 1'`)
    }
  } finally { page.close() }
  proto(['archive', 'phoneframe'])
  console.log('OK: phone fixed controls remain pinned and clickable while variant and stacked screens scroll')
}

// A phone prototype designed on its side opens on its side, with the island down the left edge, and
// turns upright and back from the placard (wide window) or the menu card (phone-width window).
export async function phoneTurnChecks({ proto, app, local, openPage, fail }) {
  proto(['add', 'phoneturn', '--title', 'Phone turn', '--kind', 'phone', '--screen', '874x402', '--variants', 'A:Sideways'])
  writeFileSync(join(app, 'src/protos/phoneturn/A.tsx'), `export default function A() {
  return <main data-shoot="turn-screen" className="h-full bg-sky-100" />
}`)
  proto(['done', 'phoneturn'])
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const frame = `(() => { const p = document.querySelector('[data-layers] > :not([inert]) [data-phone]'); if (!p) return null
    const m = p.querySelector('[data-mount]'), after = getComputedStyle(p, '::after')
    return { land: p.hasAttribute('data-land'), w: m.clientWidth, h: m.clientHeight, islandW: parseFloat(after.width), islandH: parseFloat(after.height), islandLeft: after.left } })()`
  const until = async (page, test, what) => {
    let last
    for (const end = Date.now() + 5000; Date.now() < end; await wait(50)) { last = await page.run(frame); if (last && test(last)) return last }
    fail(`phone turn: timed out waiting for ${what}: ${JSON.stringify(last)}`)
  }
  for (const [width, height, how] of [[1440, 1000, 'placard'], [390, 844, 'menu']]) {
    const page = await openPage(`${local}phoneturn/A?theme=light`, { width, height, phone: how === 'menu' })
    try {
      const near = (a, b) => Math.abs(a - b) <= 2
      const side = await until(page, f => f.land && near(f.w, 874) && near(f.h, 402), 'the sideways screen')
      if (!(side.islandH > side.islandW) || side.islandLeft !== '14px') fail(`phone turn: the island is not down the left edge on its side: ${JSON.stringify(side)}`)
      const turn = how === 'placard'
        ? `document.querySelector('[data-phone-placard] [data-view-turn]').click()`
        : `document.querySelector('[data-pill-menu]').click(); setTimeout(() => document.querySelector('[data-menu-card] [data-phone-turn]').click(), 400)`
      await page.run(turn)
      const up = await until(page, f => !f.land && near(f.w, 402) && near(f.h, 874), `upright (${how})`)
      if (!(up.islandW > up.islandH)) fail(`phone turn: the island is not across the top upright: ${JSON.stringify(up)}`)
      if (!await page.run(`JSON.parse(localStorage.getItem('proto-phone-turn') || '{}').phoneturn === true`)) fail('phone turn: the turn was not kept')
      await page.run(how === 'placard' ? turn : `document.querySelector('[data-menu-card] [data-phone-turn]').click()`)
      await until(page, f => f.land && near(f.w, 874), `back on its side (${how})`)
    } finally { page.close() }
  }
  proto(['archive', 'phoneturn'])
  console.log('OK: a sideways phone prototype opens on its side with the island on the left, and turns both ways')
}

// The wide phone stage is not the iframe used to preview a web design at another size.
export async function tabletTouchChecks({ proto, app, local, openPage, fail }) {
  proto(['add', 'tabletpan', '--title', 'Kestrel', '--kind', 'phone', '--screen', '440x956', '--variants', 'A:Overview'])
  writeFileSync(join(app, 'src/protos/tabletpan/A.tsx'), `export default function A() {
    return <main style={{ height: 1800, padding: 100 }}><button style={{ width: 180, height: 80 }} data-test-tap onClick={e => e.currentTarget.textContent = 'Tapped'}>Tap</button></main>
  }`)
  proto(['done', 'tabletpan'])
  const tablet = await openPage(`${local}tabletpan/A?theme=light&tree=1&lang=he`, { width: 1366, height: 960, phone: true })
  try { await tabletTouch(tablet, fail) } finally { tablet.close() }
  proto(['archive', 'tabletpan'])
}

async function tabletTouch(page, fail) {
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const ready = "!!document.querySelector('[data-test-tap]') && !!document.querySelector('[data-island]')"
  for (let i = 0; i < 100 && !await page.run(ready); i++) await wait(50)
  if (!await page.run(ready)) fail('tablet touch: missing phone or comments')
  await wait(500)
  const rect = sel => page.run(`document.querySelector('${sel}').getBoundingClientRect().toJSON()`)
  const center = r => [r.x + r.width / 2, r.y + r.height / 2]
  const phone = '[data-layers] > :not([inert]) [data-phone]', count = '[data-island] [data-shoot=island-open]'
  const near = (x, y) => Math.abs(x - y) < 4
  const move = async (points, dx, dy, scale = 1) => {
    await page.touch('touchStart', points)
    for (let i = 1; i <= 10; i++) {
      const t = i / 10
      await page.touch('touchMove', points.map(([x, y], j) => [x + dx * t, y + (dy + (j ? 50 : -50) * (scale - 1)) * t]))
      await wait(22)
    }
    await page.touch('touchEnd', [])
    await wait(400)
  }
  const check = (ok, why) => { if (!ok) fail('tablet touch: ' + why) }
  const start = await rect(phone), bar = center(await rect(count))
  await move([bar], 110, 0)
  const end = center(await rect(count))
  check(near(end[0] - bar[0], 110), `comments moved ${end[0] - bar[0]}px for 110px`)
  check(!await page.run(`document.querySelector('[data-island]').hasAttribute('data-open')`), 'drag opened comments')
  const [x, y] = center(start)
  await move([[x, y - 50], [x, y + 50]], -100, -30)
  const p = await rect(phone)
  check(near(p.x - start.x, -100) && near(p.y - start.y, -30) && near(p.width, start.width), 'two fingers did not move the phone at Fit')
  await move([[p.right + 75, y]], 80, 25)
  const q = await rect(phone)
  check(near(q.x - p.x, 80) && near(q.y - p.y, 25), 'one finger beside the phone did not move it')
  const [u, v] = center(q)
  await move([[u, v - 50], [u, v + 50]], -45, 20, 0.7)
  const z = await rect(phone)
  check(near(z.width, q.width * .7) && near(center(z)[0], u - 45) && near(center(z)[1], v + 20), 'pinch lost its moving centre')
  await page.touch('touchStart', [center(await rect('[data-test-tap]'))])
  await page.touch('touchEnd', [])
  await wait(150)
  check(await page.run("document.querySelector('[data-test-tap]').textContent === 'Tapped'"), 'tap missed the moved design')
  await move([[u, v]], 0, -90)
  check(await page.run(`document.querySelector('${phone} [data-mount]').scrollTop > 0`) && near((await rect(phone)).y, z.y), 'one finger inside should scroll the design')
  await page.run(`document.querySelector('[data-zoom-toggle]').click()
    document.querySelector('[data-zoom-more] [data-act="scale:0"]').click()`)
  await wait(500)
  const home = await rect(phone)
  check(near(home.x, start.x) && near(home.y, start.y) && near(home.width, start.width), 'Fit did not restore the phone')
  await page.touch('touchStart', [end])
  await page.touch('touchEnd', [])
  await wait(400)
  check(await page.run(`document.querySelector('[data-island]').hasAttribute('data-open')`), 'tap after a drag did not open comments')
}
