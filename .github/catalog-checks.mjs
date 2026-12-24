import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const card = `import { useState } from 'react'
export function ReleaseCard({ title = 'Release 2.8' }) {
  const [live, publish] = useState(false)
  return <article data-release dir="ltr" style={{ width:'min(336px, 100%)', padding:22, background:'#fff', color:'#19232e', border:'1px solid #dce1e5', borderRadius:16, boxShadow:'0 6px 20px #19232e0a', fontFamily:'Arial, sans-serif', fontSize:14 }}>
    <div style={{display:'flex', alignItems:'center', justifyContent:'space-between'}}>
      <strong style={{fontSize:19, letterSpacing:'-0.5px'}}>{title}</strong>
      <span style={{background:'#e3f6ef', color:'#087455', padding:'4px 9px', fontSize:12, borderRadius:20}}>{live ? 'Live' : 'Ready'}</span>
    </div>
    <p style={{margin:'6px 0 20px', color:'#62707f'}}>Production · 12 changes</p>
    <div style={{display:'flex', gap:12}}>
      <button data-publish style={{background:'#087455', color:'white', padding:'10px 18px', fontWeight:600, lineHeight:'20px', borderRadius:9}} onClick={() => publish(!live)}>{live ? 'Roll back' : 'Publish'}</button>
      <button data-review style={{padding:'10px 14px', border:'1px solid #dce1e5', borderRadius:9}}>Review</button>
    </div>
  </article>
}`
const wait = ms => new Promise(r => setTimeout(r, ms))
export async function catalogChecks({ proto, project, local, openPage, fail, before, keepShots }) {
  const put = (path, body) => { const f = join(project, path); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body) }
  put('src/ui/ReleaseCard.tsx', card)
  put('src/theme.css', ':root { --color-brand: #087455; --color-ink: #19232e; --color-line: #dce1e5; --color-paper: #ffffff; --color-muted: #62707f; --radius-card: 16px; }')
  put('src/Releases.tsx', "import { ReleaseCard } from './ui/ReleaseCard.js'")
  put('src/Overview.tsx', "const { ReleaseCard: Card } = require('./ui/ReleaseCard')")
  put('src/Unrelated.cjs', "const { Icon } = require('./ui/ReleaseCard'); /* require('./ui/ReleaseCard') */")
  put('src/ui/Failure.tsx', 'export function Failure() { throw Error("missing provider") }')
  put('src/ui/Toggle.tsx', 'export function Toggle({checked, onChange}) { return <button data-switch onClick={() => onChange(!checked)}>{String(checked)}</button> }')
  put('src/ui/Empty.tsx', 'export default function Empty() { return null }')
  put('src/ui/Alert.tsx', 'export function Alert() { throw Error("needs provider") }')
  put('.prototypes/_design/copies/Alert.tsx', 'export function Alert() { return <div data-copy-preview>Alert</div> }')
  put('.prototypes/_design/DESIGN.md', '## Components\n\n- **Alert**: `@src/ui/Alert.tsx`\n  - Prototypes: copied\n  - Copy: `copies/Alert.tsx`\n- **Toggle**: `@src/ui/Toggle.tsx`\n  - Props: `checked`, `onChange`\n- **Empty**: `@src/ui/Empty.tsx`\n- **Failure**: `@src/ui/Failure.tsx`\n')
  put('DESIGN.md', '## Components\n\n- **ReleaseCard**: `@src/ui/ReleaseCard.tsx`\n  - Export: `ReleaseCard`\n  - Props: `title`\n')
  proto(['add', 'releases', '--title', 'Releases', '--variants', 'A:Overview,B:Timeline'])
  const screen = `import { ReleaseCard } from '@project/src/ui/ReleaseCard'
export default function Overview() {
  return <main dir="ltr" style={{background:'#f5f7f8',color:'#19232e',minHeight:'100%',padding:'clamp(16px,5vw,64px)'}}>
    <div style={{maxWidth:720,margin:'auto'}}>
      <div style={{fontSize:14,color:'#62707f',marginBottom:32}}>Kestrel / Workspace</div>
      <h1 style={{fontSize:30,fontWeight:600,letterSpacing:'-1px'}}>Releases</h1>
      <p style={{fontSize:15,color:'#62707f',margin:'4px 0 24px'}}>Review changes before publishing to production.</p>
      <ReleaseCard />
    </div>
  </main>
}`
  put('.prototypes/_project/src/protos/releases/A.tsx', screen)
  put('.prototypes/_project/src/protos/releases/B.tsx', `import { useState } from 'react'
import { useMotion } from '../../motion'
export default function Timeline() {
  const [on, set] = useState(false)
  useMotion({ start: () => set(true), reset: () => set(false) })
  return <h1 data-timeline style={{opacity: on ? 1 : 0.5, transition: 'opacity 220ms'}}>Releases</h1>
}`)
  proto(['done', 'releases'])
  const api = body => fetch(local + '__proto/catalog', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!before) {
    const list = await (await api({ op: 'list' })).json()
    const item = list.flatMap(a => a.entries).find(e => e.name === 'ReleaseCard')
    if (JSON.stringify(list).includes(project) || item?.uses.join(',') !== '.prototypes/_project/src/protos/releases/A.tsx,src/Overview.tsx,src/Releases.tsx' || !item.lines) fail('catalog source or uses')
    const weight = async () => (await (await api({ op: 'weight', id: item.id })).json()).bytes
    const bytes = await weight()
    if (!(bytes > 0) || await weight() !== bytes) fail('missing gzip estimate')
    put('src/ui/ReleaseCard.tsx', card.replace('Production', 'Staging with additional changes'))
    if (await weight() === bytes) fail('weight not invalidated')
    put('src/ui/ReleaseCard.tsx', card)
    if ((await api({ op: 'weight', id: '../package.json' })).status !== 404) fail('weight accepted a path')
    if ((await fetch(local + '__proto/catalog/preview.js?id=../package.json')).status !== 404) fail('preview accepted a path')
  }
  const until = async (page, expr) => {
    for (let n = 0; n < 140; n++) { if (await page.run(expr)) return; await wait(80) }
    fail(`catalog: ${expr} at ${await page.run('location.pathname+" "+document.body.innerText.slice(0,700)')} ${page.errors().slice(-3)}`)
  }
  for (const mode of ['desktop', 'phone', 'dark', 'he', 'phone-he', 'phone-dark', 'tablet']) {
    const phone = mode.startsWith('phone'), he = mode.includes('he'), dark = mode.includes('dark')
    const narrow = phone || mode === 'tablet'
    // Exercise reduced motion on both sizes while checking the dark surfaces.
    const reduced = dark
    const page = await openPage(`${local}releases/A?theme=${dark ? 'dark' : 'light'}&lang=${he ? 'he' : 'en'}`, {
      classic: false, errors: true, args: reduced ? ['--force-prefers-reduced-motion'] : [], ...(phone ? { width: 390, height: 844, phone } : { width: narrow ? 820 : 1360, height: 860 }),
    })
    try {
      const click = async sel => {
        await until(page, `!!document.querySelector('${sel}')`)
        await page.run(`document.querySelector('${sel}').click()`)
      }
      const shot = async name => { await wait(450); await page.screenshot(join(keepShots, `${name}-${mode}.png`)) }
      await until(page, '!!document.querySelector("[data-release]")')
      const center = async selector => {
        const expr = `(() => {
          const f = document.querySelector('[data-view]:not([hidden]) iframe')
          const el = (f?.contentDocument ?? document)?.querySelector('${selector}')
          if (!el) return
          const a = el.getBoundingClientRect(), b = f?.getBoundingClientRect(), k = f ? b.width / f.offsetWidth : 1
          return [(b?.x ?? 0) + (a.x + a.width / 2) * k, (b?.y ?? 0) + (a.y + a.height / 2) * k]
        })()`
        await until(page, expr)
        return page.run(expr)
      }
      // Record browser transitions as they start, even if CDP returns after a short exit.
      if (!before && !await page.run(`(() => {
        window.panelMotion = []
        document.addEventListener('transitionrun', e => {
          const el = e.target
          if (!el.matches('[data-catalog-details], [data-inspect-panel], [data-catalog-shade]')) return
          const animation = el.getAnimations().find(a => a.transitionProperty === e.propertyName)
          const frame = animation?.effect.getKeyframes().at(el.inert ? -1 : 0)
          panelMotion.push([el.inert, e.propertyName, frame?.translate])
        })
        return matchMedia('(prefers-reduced-motion: reduce)').matches === ${reduced}
      })()`)) fail('catalog motion preference: ' + mode)
      const motion = async (selector, toggle, opening, exitOffset) => {
        await page.run('panelMotion.length = 0')
        await toggle()
        await until(page, opening
          ? `document.querySelector('${selector}:not([inert])')?.getAnimations().length === 0`
          : `!document.querySelector('${selector}')`)
        const events = await page.run('panelMotion')
        const details = selector === '[data-catalog-details]'
        const slide = details && !narrow ? (he ? 'margin-left' : 'margin-right') : 'translate'
        const offset = exitOffset ?? (details ? '-100%' : phone ? '0px 100%' : he ? '-32px' : '32px')
        const moved = events.some(([out, prop, from]) => out !== opening && prop === slide && (slide !== 'translate' || from === offset))
        const fades = events.filter(([out, prop]) => out !== opening && prop === 'opacity').length
        if (reduced ? events.length : !moved || fades < ((details ? narrow : phone) ? 2 : 1)) fail(`${mode} ${selector} open=${opening}: ${JSON.stringify(events)}`)
      }
      const aligned = async selector => {
        if (!await page.run(`(() => {
          const panel = document.querySelector('${selector}')
          const rows = [...panel.querySelectorAll('section > [dir=ltr]:not(.relative), section:last-child button')]
          return rows.length >= 4 && rows.every(el => getComputedStyle(el).textAlign === 'left') &&
            [...panel.querySelectorAll('h3')].every(el => getComputedStyle(el).direction === '${he ? 'rtl' : 'ltr'}' && getComputedStyle(el).textAlign === 'start')
        })()`)) fail(mode + ' code alignment: ' + selector)
      }
      const reopen = async (selector, toggle) => {
        if (reduced) return
        await page.run(`window.firstPanel = document.querySelector('${selector}')`)
        await toggle()
        await until(page, 'firstPanel.inert')
        await toggle()
        await until(page, 'firstPanel.isConnected && !firstPanel.inert && !firstPanel.getAnimations().length')
      }
      // The selection moves as in Figma, and leaves the design and the page's own focus alone.
      const figmaKeys = async kind => {
        const size = '[...document.querySelectorAll("[data-inspect-panel] [data-inspect-copy]")][0]?.dataset.inspectCopy'
        const tag = 'document.querySelector("[data-inspect-panel] bdi")?.innerText'
        const picked = async (want, why) => until(page, `(${tag} + '|' + ${size}) ${want} /* ${why} */`)
        await page.hover(...await center('[data-publish]'))
        await until(page, '!document.querySelector("[data-guide]")')
        const publish = await page.run(`${tag} + '|' + ${size}`), is = v => `=== ${JSON.stringify(v)}`
        await page.key('Tab')
        await picked('!== ' + JSON.stringify(publish), 'Tab goes to Review')
        const review = await page.run(`${tag} + '|' + ${size}`)
        await page.key('Tab', ['Shift'])
        await picked(is(publish), 'Shift Tab goes back')
        await page.key('Tab', ['Shift'])
        await picked(is(review), 'Shift Tab goes around')
        await page.key('Enter', ['Shift'])
        await picked('.startsWith("div|")', 'Shift Enter goes out')
        await page.key('Enter')
        await picked(is(publish), 'Enter goes in to the first')
        await page.key('\\')
        await picked('.startsWith("div|")', 'backslash goes out')
        await page.key('Alt')
        if (!await page.run('!!document.querySelector("[data-inspect-panel]:not([inert])") && !!document.querySelector("[data-inspect-keys]")?.innerText.includes("Tab")')) fail(mode + ' keys closed Inspect')
        if (kind === 'component' && await page.run('[...document.querySelectorAll("[data-publish]")].some(b => b.innerText !== "Publish")')) fail(mode + ' Enter reached the design')
        await page.run(`document.querySelector('[data-inspect-panel] [data-inspect-copy]').focus()`)
        const kept = await page.run(`${tag} + '|' + ${size}`)
        await page.key('Tab')
        if (!await page.run(`document.activeElement !== document.body && (${tag} + '|' + ${size}) === ${JSON.stringify(kept)}`)) fail(mode + ' Tab was taken from the panel')
        if (!phone) {
          await page.press(...await page.run(`(() => { const r = document.querySelector('[data-inspect-panel] [data-inspect-copy]').getBoundingClientRect(); return [r.x + 20, r.y + r.height / 2] })()`))
          await until(page, '!!document.querySelector("[data-inspect-copy] [role=status]")')
          if (await page.run(`${tag} + '|' + ${size}`) !== kept) fail(mode + ' copying changed the selection')
        }
        await page.key('Escape')
        await until(page, '!!document.querySelector("[data-inspect-panel]:not([inert])") && !document.querySelector("[data-inspect-keys]").innerText.includes("Tab")')
        await page.key('Escape')
        await until(page, '!document.querySelector("[data-inspect-panel]")')
        await page.key('D', ['Shift'])
        await until(page, 'document.querySelector("[data-inspect-panel]:not([inert])")?.getAnimations().length === 0')
        await page.hover(...await center('[data-publish]'))
        await until(page, `(${tag}) === 'button'`)
      }
      const inspect = async kind => {
        await motion('[data-inspect-panel]', () => page.key('i'), true)
        if (kind === 'component') await reopen('[data-inspect-panel]', () => page.key('i'))
        await page.press(...await center('[data-publish]'))
        await page.hover(...await center('[data-review]'))
        // Figma's keys: the pointer alone outlines, and Alt measures.
        await until(page, '!!document.querySelector("[data-inspect-other]")')
        if (await page.run('!!document.querySelector("[data-guide]")')) fail(mode + ' measured without Alt')
        await page.mouse('mouseMoved', ...await center('[data-review]'), { button: 'none', modifiers: 1 })
        await until(page, `document.querySelector('[data-inspect-panel]')?.innerText.includes('--color-brand') && [...document.querySelectorAll('[data-guide]')].some(e => e.innerText === '12 px')`)
        if (mode === 'desktop') {
          if (await page.run(`[...document.querySelectorAll('[data-inspect-panel] section:last-child > div')].some(el => el.firstChild?.textContent === 'Border')`)) fail('phantom border')
          const blocked = await page.run(`(() => {
            const el = document.createElement('${kind === 'prototype' ? 'section' : 'vite-error-overlay'}')
            document.body.append(el)
            const event = new PointerEvent('pointerdown', { bubbles:true, cancelable:true })
            el.dispatchEvent(event)
            el.remove()
            return event.defaultPrevented
          })()`)
          if (blocked) fail('Inspect captured a non-design overlay')
        }
        await aligned('[data-inspect-panel]')
        if (phone && !await page.run(`(() => {
          const rect = document.querySelector('[data-inspect-panel]').getBoundingClientRect()
          return rect.left === 0 && rect.right === innerWidth && rect.bottom <= document.querySelector('[data-layers]').getBoundingClientRect().bottom
        })()`)) fail('Inspect overlaps phone controls')
        await page.mouse('mouseMoved', ...await center('[data-review]'), { button: 'none', modifiers: 1 })
        await until(page, '!!document.querySelector("[data-guide]")')
        await shot('inspect-' + kind)
        await figmaKeys(kind)
        const left = await page.run(`document.querySelector('[data-inspect-panel]').getBoundingClientRect().left < innerWidth / 2`)
        await motion('[data-inspect-panel]', () => page.key('Escape'), false, phone ? '0px 100%' : left ? '-32px' : '32px')
      }
      if (!narrow && !before) await inspect('prototype')
      if (phone) await click('[data-act="phone-tree"]')
      await shot(before ? 'before' : 'after')
      if (before) continue
      const side = phone ? '[data-tree-touch] ' : '[data-tree-side] '
      if (phone && !await page.run(`(() => {
        const grip = document.querySelector('[data-sheet-grip]'), strip = document.querySelector('[data-tree-touch] [data-catalog-strip]')
        return getComputedStyle(grip).backgroundColor === getComputedStyle(strip).backgroundColor &&
          grip.getBoundingClientRect().bottom === strip.getBoundingClientRect().top
      })()`)) fail(mode + ' sheet surface')
      await click(side + '[data-catalog-tab="catalog"]')
      await until(page, `!!document.querySelector('${side}[data-component="ReleaseCard"]')`)
      await shot('catalog')
      if (mode === 'desktop') {
        await click(side + '[data-catalog-filter="copied"]')
        await until(page, 'document.querySelectorAll("[data-component]").length === 1')
        await click(side + '[data-catalog-filter="all"]')
        await page.run(`document.querySelector('[data-catalog-sidebar] input').focus()`)
        await page.key('i')
        if (await page.run('!!document.querySelector("[data-inspect-panel]")')) fail('Inspect inside a search field')
        await page.run(`document.execCommand('selectAll'); document.execCommand('delete'); document.querySelector('[data-catalog-sidebar] input').blur()`)
      }
      await page.run('panelMotion.length = 0')
      await click(side + '[data-component="ReleaseCard"]')
      await until(page, 'location.pathname === "/__catalog/ReleaseCard" && !!document.querySelector("[data-mount] .app [data-publish]")')
      if (phone) {
        await shot('component')
        if (await page.run('document.querySelectorAll("[data-pill-bar] button").length > 4')) fail('too many phone actions')
        await click('[data-pill-menu]')
        await until(page, '!!document.querySelector("[data-menu-card]")')
        if (await page.run('!!document.querySelector("[data-menu-card] [data-act=sketch]")')) fail('sketch on component')
        await shot('menu')
        await click('[data-pill-menu]')
        await wait(350)
      }
      const toggleDetails = async () => page.press(...await center('[data-details-toggle]'))
      if (!narrow) {
        await until(page, 'document.querySelector("[data-catalog-details]")?.getAnimations().length === 0')
        if (await page.run('panelMotion.length')) fail('default Details shifted the preview on load')
        await motion('[data-catalog-details]', toggleDetails, false)
        // Selecting the full-width preview moves Inspect to the opposite edge.
        await motion('[data-inspect-panel]', () => page.key('i'), true)
        await page.press(he ? 60 : 1290, 450)
        await until(page, '!!document.querySelector("[data-inspect-panel][data-at-start]")')
        await motion('[data-inspect-panel]', () => page.key('i'), false, he ? '32px' : '-32px')
      } else {
        await page.run(`Object.assign(document.querySelector('[data-release]').style, { position: 'relative', zIndex: 50 })`)
      }
      await motion('[data-catalog-details]', toggleDetails, true)
      await until(page, 'document.querySelector("[data-catalog-details]")?.innerText.includes("--radius-card")')
      await aligned('[data-catalog-details]')
      if (!await page.run(`(() => {
        const panel = document.querySelector('[data-catalog-details]')
        const rows = [...panel.querySelectorAll('section:nth-last-child(2) > div > *, section:last-child button')]
        const rect = panel.getBoundingClientRect()
        return rows.length >= 5 && new Set(rows.map(el => el.getBoundingClientRect().left)).size === 1 &&
          (!${phone} || (rect.left === 0 && rect.bottom <= document.querySelector('[data-layers]').getBoundingClientRect().bottom))
      })()`)) fail(mode + ' token and path geometry')
      await shot('details')
      await reopen('[data-catalog-details]', toggleDetails)
      if (narrow) {
        const [x, y] = await center('[data-release]')
        if (!await page.run(`!!document.elementFromPoint(${x}, ${y})?.closest('[data-catalog-details]')`)) fail(mode + ' preview above Details')
        await motion('[data-catalog-details]', () => page.press(phone ? 380 : 810, y), false)
        await toggleDetails()
        await until(page, '!!document.querySelector("[data-catalog-details]")')
        await page.key('i')
        await until(page, '!document.querySelector("[data-catalog-details]") && !!document.querySelector("[data-inspect-panel]")')
        await toggleDetails()
        await until(page, '!!document.querySelector("[data-catalog-details]") && !document.querySelector("[data-inspect-panel]")')
        await toggleDetails()
        await until(page, '!document.querySelector("[data-catalog-details]")')
        if (phone) await inspect('component')
        if (mode === 'phone') {
          // A target low in the preview places the readout along the top.
          await page.run(`document.querySelector('[data-publish]').style.translate = '0 90px'`)
          await motion('[data-inspect-panel]', () => page.key('i'), true)
          await page.press(...await center('[data-publish]'))
          await until(page, 'document.querySelector("[data-inspect-panel][data-above]")?.getBoundingClientRect().top === 0')
          await motion('[data-inspect-panel]', () => page.key('i'), false, '0px -100%')
          // A finger has no Alt: what it picks shows its distances at once.
          await page.run(`document.querySelector('[data-publish]').style.translate = ''`)
          await page.key('i')
          await until(page, 'document.querySelector("[data-inspect-panel]:not([inert])")?.getAnimations().length === 0')
          await page.touch('touchStart', [await center('[data-publish]')])
          await page.touch('touchEnd', [])
          await until(page, '!!document.querySelector("[data-guide]")')
          await page.key('i')
          await until(page, '!document.querySelector("[data-inspect-panel]")')
        }
        continue
      }
      await until(page, `document.querySelector('[data-weight]')?.innerText.includes('KB') && document.querySelector('[data-catalog-details]')?.innerText.includes('releases/A.tsx')`)
      if (mode === 'desktop') {
        await click('[data-shoot="more"]')
        await until(page, '!!document.querySelector("[data-pop] [data-shoot=shortcuts]")')
        if (await page.run('!!document.querySelector("[data-pop] [data-act^=share]")')) fail('share on component')
        await shot('menu')
        await click('[data-pop] [data-shoot=shortcuts]')
        await until(page, '[...document.querySelectorAll("kbd")].some(k => k.textContent === "I / Shift D")')
        await shot('shortcuts')
        await page.key('Escape')
        await until(page, '!document.querySelector("[data-settings-ui] kbd")')
      }
      await inspect('component')
      await page.key('c')
      await until(page, '!!document.querySelector("[data-picking]")')
      await wait(200)
      await page.press(...await center('[data-publish]'))
      const write = async (selector, text) => {
        await until(page, `!!document.querySelector('${selector}')`)
        await page.run(`(() => {const e=document.querySelector('${selector}'); e.textContent='${text}'; e.dispatchEvent(new Event('input',{bubbles:true}))})()`)
      }
      await write('[data-composer] [role=textbox]', 'Keep this label short')
      if (await page.run('!!document.querySelector("[data-composer-ask]")')) fail('variant instructions on catalog pin')
      await shot('composer')
      await click('[data-shoot="composer-add"]')
      await until(page, '!!document.querySelector("[data-comment]")')
      await wait(400)
      await shot('component')
      if (mode !== 'desktop') continue
      await page.key('c')
      await until(page, '!!document.querySelector("[data-picking]")')
      const [x, y] = await center('[data-review]')
      await page.drag([x - 26, y - 12], [x + 26, y + 12])
      await write('[data-composer] [role=textbox]', 'Give this area more space')
      await until(page, '!!document.querySelector("[data-shoot=composer-add]:not(:disabled)")')
      await click('[data-shoot="composer-add"]')
      await until(page, '!document.querySelector("[data-composer]")')
      await page.key('c', ['Shift'])
      await write('[data-shoot=whole-input]', 'Check the full card')
      await click('[data-shoot=whole-add]')
      await click('[data-shoot=send]')
      const inbox = join(project, '.prototypes/_project/.proto/inbox/new')
      for (let i = 0; i < 50 && (!existsSync(inbox) || !readdirSync(inbox).length); i++) await wait(100)
      if (!existsSync(inbox)) fail('missing catalog inbox: ' + await page.run('document.body.innerText.slice(-650)'))
      const batch = readdirSync(inbox).flatMap(b => JSON.parse(readFileSync(join(inbox, b, 'batch.json'))).comments)
      if (!batch.some(c => c.region) || !batch.some(c => c.target?.whole) || !batch.some(c => c.target?.tag === 'button') ||
          !batch.every(c => c.route === '__catalog/ReleaseCard' && c.catalog?.source === 'src/ui/ReleaseCard.tsx')) fail('catalog pins: ' + JSON.stringify(batch).slice(0, 1800))
      const got = proto(['inbox'], { stdout: true })
      if (!got.includes('component: ReleaseCard') || !got.includes('src/ui/ReleaseCard.tsx') || !got.includes('/__catalog/ReleaseCard?c=')) fail('missing inbox context')
      await page.run('location.reload()')
      await wait(450)
      await until(page, '!!document.querySelector("[data-release]") && !!document.querySelector("[data-comment]")')
      await page.run(`document.querySelector('[data-publish]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:665,clientY:490}))`)
      await until(page, 'document.querySelector("[data-ctx]")?.innerText.includes("Comment on the entire component")')
      if (await page.run('/Pick|Favorite|Build it|Options for this element/.test(document.querySelector("[data-ctx]").innerText)')) fail('variant actions on component')
      await shot('context')
      await page.key('Escape')
      await wait(300)
      await click(side + '[data-component="Alert"]')
      await until(page, '!!document.querySelector("[data-copy-preview]")')
      await click(side + '[data-component="Toggle"]')
      await until(page, 'document.querySelector("[data-switch]")?.innerText === "true"')
      await click('[data-switch]')
      await until(page, 'document.querySelector("[data-switch]")?.innerText === "false"')
      await click(side + '[data-component="Failure"]')
      await until(page, 'document.querySelector("[data-layers] > :not([inert]) [data-story-request]")?.innerText.includes("Ask agent")')
      await click(side + '[data-component="Empty"]')
      await until(page, 'location.pathname.endsWith("/Empty") && document.querySelector("[data-layers] > :not([inert]) [data-story-request]")?.innerText.includes("Ask agent")')
      await click('[data-layers] > :not([inert]) [data-story-request]')
      await until(page, 'document.querySelector("[data-layers] > :not([inert]) [data-story-request]")?.innerText.includes("Request sent")')
      if (!proto(['inbox'], { stdout: true }).includes('.prototypes/_design/stories/Empty.tsx')) fail('story request')
      put('.prototypes/_design/stories/Empty.tsx', `import { createPortal } from 'react-dom'
export default function Story(){return <div data-story>Default</div>}
export function Ready(){return <div data-ready-story>Ready{createPortal(<button data-portal style={{position:'fixed',top:200,left:450,zIndex:100}}>Options</button>, document.body)}</div>}`)
      await until(page, '!!document.querySelector("[data-story]")')
      await page.run(`const choice = document.querySelector('select[aria-label="Story state"]'); choice.value = 'Ready'; choice.dispatchEvent(new Event('change',{bubbles:true}))`)
      await until(page, '!!document.querySelector("[data-ready-story]")')
      await page.key('i')
      await until(page, '!!document.querySelector("[data-inspect-panel]")')
      await wait(200)
      await page.press(...await center('[data-portal]'))
      await until(page, 'document.querySelector("[data-inspect-panel] bdi")?.innerText === "button"')
      await page.key('c')
      await until(page, '!!document.querySelector("[data-picking]") && !document.querySelector("[data-inspect-panel]")')
      await page.key('i')
      await until(page, '!document.querySelector("[data-picking]") && !!document.querySelector("[data-inspect-panel]")')
      await page.key('Escape')
      await page.key('m')
      await until(page, 'location.pathname === "/"')
    } finally { page.close() }
  }
  if (!before) {
    const phone = await openPage(local + 'releases/B?lang=en', { classic: false, width: 390, height: 844, phone: true })
    try {
      await until(phone, '!!document.querySelector("[data-timeline]")')
      for (const action of ['motion', 'inspect']) {
        await phone.run('document.querySelector("[data-pill-menu]").click()')
        await until(phone, `!!document.querySelector('[data-menu-card] [data-act=${action}]')`)
        await phone.run(`document.querySelector('[data-menu-card] [data-act=${action}]').click()`)
        await until(phone, '!document.querySelector("[data-menu-card]") && !!document.querySelector("[data-motion-bar]")')
      }
      await until(phone, 'document.querySelector("[data-inspect-panel]")?.getAnimations().length === 0')
      if (!await phone.run(`document.querySelector('[data-inspect-panel]').getBoundingClientRect().bottom <= document.querySelector('[data-motion-dock]').getBoundingClientRect().top`)) fail('Inspect covers Motion')
    } finally { phone.close() }
    put('src/ui/DatePicker.tsx', `import { Dialog } from '@base-ui/react/dialog'
import title from './title.txt?raw'
export function DatePicker(){return <Dialog.Root><Dialog.Trigger>{title}</Dialog.Trigger></Dialog.Root>}`)
    put('src/ui/title.txt', 'Pick a date')
    put('src/ui/Alert.tsx', 'export default function Alert(){}')
    put('src/Notices.tsx', "import Alert from './ui/Alert'")
    put('DESIGN.md', '## Components\n- **Date Picker**: `@src/ui/DatePicker.tsx`\n- **UI**: `@src/ui/Empty.tsx`')
    const entries = (await (await api({ op: 'list' })).json())[0].entries
    const picker = entries.find(e => e.name === 'Date Picker')
    if (!entries.find(e => e.name === 'Alert').uses.includes('src/Notices.tsx')) fail('original default import missing')
    const weight = async () => (await (await api({ op: 'weight', id: picker.id })).json()).bytes
    const size = await weight()
    put('src/ui/title.txt', 'Choose another day to reschedule this release')
    if (!(size > 0) || await weight() === size) fail('session package or raw asset weight')
    put(picker.story, `export const DATA = { day: 4 }
export const fixtures = {}
export function Monday(){return <button data-day>Monday</button>}`)
    const page = await openPage(local + '__catalog/' + picker.id + '?lang=en', { classic: false })
    try {
      await until(page, '!!document.querySelector("[data-day]") && !![...document.querySelectorAll("bdi")].find(b => b.textContent === "Date Picker" && !b.closest("[data-tree-side]"))')
      if (await page.run('!!document.querySelector("select[aria-label=\\"Story state\\"]")')) fail('data exports offered as stories')
      await page.screenshot(join(keepShots, 'named-story.png'))
    } finally { page.close() }
    const sent = await fetch(local + '__proto/comments', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ comments:[{ route:'__catalog/UI', text:'Review this component', story:true }] }) })
    if (!sent.ok || !proto(['inbox'], { stdout: true }).includes('__catalog/UI\n')) fail('catalog inbox added variant number')
  }
  console.log('OK: desktop, phone, dark and Hebrew catalog, comments, story requests and Inspect')
}
