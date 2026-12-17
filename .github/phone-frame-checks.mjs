import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function phoneFrameChecks({ proto, app, local, openPage, fail }) {
  proto(['add', 'phoneframe', '--title', 'Phone frame', '--kind', 'phone', '--screen', '402x874', '--variants', 'A:Scrollable'])
  writeFileSync(join(app, 'src/protos/phoneframe/A.tsx'), `import { useState } from 'react'
export default function A() {
  const [n, setN] = useState(0)
  return <main className="h-[1800px] bg-slate-100">
    <button data-shoot="phone-fixed" onClick={() => setN(n + 1)} className="fixed bottom-6 left-6 h-10 w-32 bg-slate-900 text-white">Clicked {n}</button>
  </main>
}`)
  proto(['done', 'phoneframe'])
  const page = await openPage(`${local}phoneframe/A?theme=light`, { width: 1440, height: 1100 })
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
