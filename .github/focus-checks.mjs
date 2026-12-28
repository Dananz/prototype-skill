// A screen in tree mode (Focus): the bar is the crumb (design › flow › ‹ screen n/N ›) with Jump and
// ⋯; the design's tools sit in the strip down the stage's side; ⌘K jumps anywhere; a <Go to> link
// asks first with a chip, and one to a screen not built yet asks the agent to build it.
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function focusChecks({ proto, app, local, openPage, fail }) {
  const assert = (ok, why) => { if (!ok) fail(`focus: ${why}`) }
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const until = async (page, expression, why) => {
    for (const end = Date.now() + 8000; Date.now() < end; await wait(50)) if (await page.run(expression)) return
    fail(`focus: ${why} (timed out: ${expression}; at ${await page.run('location.pathname')})`)
  }
  const variant = (slug, letter, body) => writeFileSync(join(app, 'src', 'protos', slug, `${letter}.tsx`), `import { Go } from '../../go'\nexport default function V() { return <main style={{ padding: 32 }}>${body}</main> }\n`)
  const inbox = join(app, '.proto', 'inbox', 'new')
  const batches = () => existsSync(inbox) ? readdirSync(inbox).filter(b => !b.startsWith('.')) : []

  proto(['add', 'fhome', '--title', 'Focus home', '--variants', 'A:One,B:Two'])
  proto(['design', 'fhome/B', '--title', 'Focus Acme', '--id', 'facme'])
  proto(['add', 'fabout', '--title', 'Focus about', '--design', 'facme', '--variants', 'A:One'])
  variant('fhome', 'B', `<h1>Home</h1><Go to="fabout" data-shoot="f-to-about">About</Go> <Go to="fnone" data-shoot="f-to-none">Nowhere</Go>`)
  variant('fhome', 'A', '<h1>Home A</h1><input data-shoot="f-field" />')
  variant('fabout', 'A', '<h1 data-shoot="f-about">About</h1>')
  for (const s of ['fhome', 'fabout']) proto(['done', s])
  // One state, so home has a states panel (with All states and Autoplay).
  const homeMeta = join(app, 'src', 'protos', 'fhome', 'meta.ts'), hm = JSON.parse(readFileSync(homeMeta, 'utf8').replace(/^[\s\S]*?export default /, ''))
  hm.states = [{ id: 'title', name: 'Title', click: ['h1'] }]
  writeFileSync(homeMeta, 'export default ' + JSON.stringify(hm))

  const page = await openPage(`${local}fhome/B?tree=1`)
  const click = sel => page.run(`(() => { const doc = document.querySelector('[data-view]:not([hidden]) iframe')?.contentDocument ?? document; const el = doc.querySelector('${sel}'); el?.click(); return !!el })()`)
  const back = async () => { await page.run(`history.pushState(null, '', '/fhome/B'); dispatchEvent(new PopStateEvent('popstate'))`); await until(page, `!!document.querySelector('[data-shoot="f-to-about"]')`, 'back on home') }
  try {
    await until(page, `!!document.querySelector('[data-crumb]')`, 'tree mode should draw the crumb')
    const crumb = await page.run(`document.querySelector('[data-crumb]').textContent.replace(/\\s+/g, ' ')`)
    assert(/Focus Acme/.test(crumb) && /Main/.test(crumb) && /Focus home/.test(crumb) && /1\/2/.test(crumb), `the crumb should say design, flow, screen and 1/2: ${crumb}`)
    assert(await page.run(`!document.querySelector('[data-bar] [data-shoot="switcher"]:not(.hidden)')?.offsetParent`), 'the switcher should give way to the crumb')
    assert(await page.run(`!document.querySelector('[data-strip]').hidden && !!document.querySelector('[data-strip] [data-shoot="strip-comment"]') && !!document.querySelector('[data-strip] [data-shoot="strip-decide"]')`), 'the strip should hold Comment and Decide')
    assert(await page.run(`/^(Decide|Picked)$/.test(document.querySelector('[data-strip] [data-shoot="strip-decide"]').innerText.trim())`), 'the strip should say Decide or Picked in words, not only as an icon')
    assert(await page.run(`!!document.querySelector('[data-strip] [data-shoot="strip-tour"]')`), 'a flow of two screens can be walked from the strip')
    await page.run(`document.querySelector('[data-strip] [data-shoot="strip-decide"]').click()`)
    await until(page, `!!document.querySelector('[data-pop][class*="fixed"]')`, 'Decide from the strip should open its menu')
    const beside = await page.run(`(() => { const m = document.querySelector('[data-pop][class*="fixed"]').getBoundingClientRect(), b = document.querySelector('[data-strip]').getBoundingClientRect(); return m.left >= b.right - 1 || m.right <= b.left + 1 })()`)
    assert(beside, 'the menu should open beside the strip, not over it')
    assert(await page.run(`!document.querySelector('[data-pop][class*="fixed"]').getAnimations().length`), 'the menu should open at once')
    const left = await page.run(`(async () => {
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      for (let i = 0; i < 40 && document.querySelector('[data-decide] [data-pop]'); i++) await new Promise(r => setTimeout(r, 5))
      const copy = document.querySelector('[data-leaving]')
      const opacity = copy ? +getComputedStyle(copy).opacity : -1, ms = copy?.getAnimations()[0]?.effect.getTiming().duration
      await new Promise(r => setTimeout(r, 300))
      return { gone: !document.querySelector('[data-decide] [data-pop]'), fading: !!copy?.inert && opacity > 0 && ms === 200, cleared: !document.querySelector('[data-leaving]') }
    })()`)
    assert(left.gone && left.fading && left.cleared, `the menu should leave with a 200ms fade: ${JSON.stringify(left)}`)

    // Tour walks the flow: from its first screen, a bar with where you are, next with → (or its button), End.
    await page.run(`history.pushState(null, '', '/fabout/A'); dispatchEvent(new PopStateEvent('popstate'))`)
    await until(page, `!!document.querySelector('[data-strip] [data-shoot="strip-tour"]')`, 'about should have Tour')
    await page.run(`document.querySelector('[data-strip] [data-shoot="strip-tour"]').click()`)
    await until(page, `location.pathname === '/fhome/B' && !document.querySelector('[data-tour]').hidden && document.querySelector('[data-tour]').textContent.includes('1/2')`, 'Tour should start at the flow\'s first screen with its bar')
    await page.run(`document.body.focus(); dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))`)
    await until(page, `location.pathname === '/fabout/A' && document.querySelector('[data-tour]').textContent.includes('2/2')`, '→ should go to the next screen of the flow, not the next option')
    await page.run(`document.querySelector('[data-tour] [data-act="tour:prev"]').click()`)
    await until(page, `location.pathname === '/fhome/B'`, 'the bar\'s previous should go back a screen')
    await page.run(`document.querySelector('[data-tour] [data-act="tour:end"]').click()`)
    await until(page, `document.querySelector('[data-tour]').hidden`, 'End should close the tour')

    // The strip as designed: Move and Comment, the three layouts, the states panel (with All states, since
    // home has a state), and nothing it had before is lost: the tree's rows keep the variant's menu.
    await page.run(`history.pushState(null, '', '/fhome/B'); dispatchEvent(new PopStateEvent('popstate'))`)
    await until(page, `!!document.querySelector('[data-tree-dock] [data-act="tool:fhome:B:all"]') && !document.querySelector('[data-strip] [data-shoot="strip-states"]')`, 'with the sidebar open, home B\'s states panel should be at the sidebar\'s foot, not in the strip')
    // The desktop pill opens the phone's layout and zoom rows over a stationary percentage.
    const toggle = '[data-zoom-toggle]', panel = '[data-zoom-more]'
    const box = sel => page.run(`document.querySelector('${sel}').getBoundingClientRect().toJSON()`)
    const opened = `document.querySelector('${toggle}').getAttribute('aria-expanded') === 'true' && !!document.querySelector('${panel}').offsetWidth`
    const pressZoom = async sel => {
      const r = await box(`${panel} ${sel}`)
      await page.press(r.x + r.width / 2, r.y + r.height / 2)
    }
    assert(await page.run(`!document.querySelector('[data-strip] [data-shoot^="strip-size-"]')`), 'the strip should no longer hold the layouts')
    assert(await page.run(`/^\\d+%$/.test(document.querySelector('[data-zoom-pct]')?.textContent ?? '') && document.querySelector('${panel}').hidden`), 'only the zoom toggle should be available at rest')
    const b = await box(toggle), x = b.x + b.width / 2, y = b.y + b.height / 2
    await page.hover(x, y)
    await until(page, opened, 'hover should show the zoom controls')
    assert(await page.run(`!document.querySelector('${panel}').getAnimations().length`), 'zoom should open immediately')
    const m = await box(panel)
    for (const [dx, dy] of [[x, b.bottom + 8], [x, (m.bottom + b.top) / 2], [m.left - 8, m.top + 20]]) {
      await page.hover(dx, dy)
      await wait(350)
      assert(await page.run(opened), 'a small overshoot or the gap above the button closed the controls')
    }
    await page.hover(500, 450)
    await wait(80)
    assert(await page.run(opened), 'a brief excursion should not collapse the card')
    await page.hover(m.left + 70, m.top + 20)
    await wait(300)
    assert(await page.run(opened), 'a quick return should cancel the pending close')
    await page.hover(500, 450)
    await until(page, `document.querySelector('${panel}').hidden`, 'leaving the controls should close a hover preview')
    assert(await page.run(`(() => {
      const copy = document.querySelector('[data-leaving]')
      return copy?.inert && copy.getAnimations()[0]?.effect.getTiming().duration === 200
    })()`), 'zoom should fade out over 200ms')
    await page.press(x, y)
    assert(await page.run(`!document.querySelector('[data-leaving]')`), 'reopening zoom should clear its fading copy')
    await page.hover(500, 450)
    await wait(350)
    assert(await page.run(opened), 'a click should keep the controls open')
    for (const sh of ['pill-size-desktop', 'pill-size-tablet', 'pill-size-phone']) assert(await page.run(`!!document.querySelector('${panel} [data-shoot="${sh}"]')`), `the zoom pill should hold ${sh}`)
    assert(await page.run(`[...document.querySelectorAll('${panel} [data-scale-seg]')].map(b => b.dataset.scaleSeg).join() === '0,50,75,100'`), 'the zoom pill should offer the phone presets')
    await pressZoom('[data-shoot="pill-size-phone"]')
    // The caption puts the percentage in a separate span from the size and device name.
    await until(page, `(() => { const p = document.querySelector('[data-zoom-pct]')?.textContent, c = document.querySelector('[data-view-line]')?.innerText.match(/\\d+%/)?.[0]; return !!c && p === c })()`, 'with the phone fitted, the pill should show its real zoom')
    await pressZoom('[data-scale-seg="75"]')
    await until(page, `document.querySelector('[data-zoom-pct]').textContent === '75%' && document.querySelector('${panel} [data-scale-range]').value === '75' && document.querySelector('[data-view-line]').textContent.includes('75%')`, 'the preset, slider and design should agree')
    await page.key('Escape')
    assert(await page.run(`document.querySelector('${panel}').hidden && document.activeElement.matches('${toggle}') && !!document.querySelector('[data-view-line]')`), 'Escape should return to the toggle without leaving the phone layout')
    await page.enter()
    await until(page, opened, 'Enter should open the zoom controls')
    await wait(200)
    await pressZoom('[data-shoot="pill-size-phone"]')
    await until(page, `document.querySelector('[data-zoom-pill] [data-shoot="pill-size-phone"]').getAttribute('aria-pressed') === 'false'`, 'the phone layout should toggle off again')
    await page.key('Escape')
    for (const sh of ['strip-move', 'strip-comment']) assert(await page.run(`!!document.querySelector('[data-strip] [data-shoot="${sh}"]:not([disabled])')`), `the strip should have ${sh}`)
    // The dock folds to one line and stays folded; with the sidebar hidden the strip's grid button holds the same list.
    await page.run(`document.querySelector('[data-tree-dock-head]').click()`)
    await until(page, `!document.querySelector('[data-tree-dock-list]') && localStorage.getItem('proto-tree-dock') === '0'`, 'the dock should fold')
    await page.run(`document.querySelector('[data-tree-dock-head]').click()`)
    await until(page, `!!document.querySelector('[data-tree-dock-list]')`, 'the dock should open again')
    await page.run(`document.querySelector('[data-tree-side] button[aria-label="Hide sidebar"]').click()`)
    await until(page, `!!document.querySelector('[data-strip] [data-shoot="strip-states"]')`, 'with the sidebar hidden, the strip should hold the states panel')
    await page.run(`document.querySelector('[data-strip] [data-shoot="strip-states"]').click()`)
    await until(page, `!!document.querySelector('[data-strip-states] [data-act="tool:fhome:B:all"]')`, 'the states panel should offer All states')
    const states = await page.run(`(() => { const p = document.querySelector('[data-strip-states]').getBoundingClientRect(), s = document.querySelector('[data-strip-tools]').getBoundingClientRect(); return p.left >= s.right - 1 || p.right <= s.left + 1 })()`)
    assert(states, 'the states panel should open beside the strip')
    await page.run(`document.querySelector('[data-strip-states] [data-act="tool:fhome:B:all"]').click()`)
    await until(page, `/~all/.test(location.pathname + location.search) || !!document.querySelector('[data-act="tool:fhome:B:all"][aria-pressed="true"]')`, 'All states from the strip should show every state')
    await page.run(`document.querySelector('[data-act="side:1"]').click()`)
    await until(page, `!!document.querySelector('[data-tree-dock]') && !document.querySelector('[data-strip] [data-shoot="strip-states"]')`, 'with the sidebar back, the states should return to its foot')
    await page.run(`history.pushState(null, '', '/fhome/B'); dispatchEvent(new PopStateEvent('popstate'))`)
    // A picked screen holds the winner's menu on its own row.
    await until(page, `!!document.querySelector('[data-tree-row="screen:fhome"] [data-act="vm:fhome:B"]')`, 'the picked screen should have its variant menu')
    await page.run(`document.querySelector('[data-tree-row="screen:fhome"] [data-act="vm:fhome:B"]').click()`)
    await until(page, `[...document.querySelectorAll('[data-pop], [role=menu]')].some(m => /Favorite|Share link/.test(m.textContent))`, 'the ⋯ should open the variant\'s menu (favorite, tools, share)')
    await page.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    // Over the gallery the strip stays, the screen's tools off, and there is nothing to zoom.
    await page.run(`history.pushState(null, '', '/'); dispatchEvent(new PopStateEvent('popstate'))`)
    await until(page, `!document.querySelector('[data-gallery-host]').hidden && !!document.querySelector('[data-strip] [data-shoot="strip-tweaks"][disabled]')`, 'over the gallery the strip should stay with the screen tools off')
    assert(await page.run(`document.querySelector('[data-zoom-pill]').hidden`), 'the gallery should have no zoom pill')
    assert(await page.run(`!!document.querySelector('[data-strip] [data-shoot="strip-focus"][disabled]')`), 'over the gallery Focus mode should be there, off')
    await page.run(`history.pushState(null, '', '/fhome/B'); dispatchEvent(new PopStateEvent('popstate'))`)
    await until(page, `!!document.querySelector('[data-shoot="f-to-about"]')`, 'back on home B after the gallery')
    // The strip's Focus mode button enters it; the strip goes with the chrome and comes back on the way out.
    await until(page, `!!document.querySelector('[data-strip] [data-shoot="strip-focus"]:not([disabled])')`, 'in a screen the strip should offer Focus mode')
    await page.run(`document.querySelector('[data-strip] [data-shoot="strip-focus"]').click()`)
    await until(page, `!!document.querySelector('[data-act="unfocus"]') && document.querySelector('[data-strip]').hidden`, "the strip's button should enter focus mode and hide the strip")
    await page.run(`document.querySelector('[data-act="unfocus"]').click()`)
    await until(page, `!document.querySelector('[data-act="unfocus"]') && !document.querySelector('[data-strip]').hidden`, 'leaving focus mode should bring the strip back')
    // A screen fills its stage, on no canvas: the pill's + zooms the layout.
    assert(await page.run(`!!document.querySelector('[data-layers] [data-shoot="f-to-about"]') && document.querySelector('[data-gallery-host]').hidden`), 'a screen should be in the stage, the gallery hidden')

    // The crumb's next arrow walks the flow.
    await page.run(`document.querySelector('[data-crumb-step="1"]').click()`)
    await until(page, `location.pathname === '/fabout/A'`, "the crumb's next should open the next screen")
    await page.run(`document.querySelector('[data-crumb-step="-1"]').click()`)
    await until(page, `location.pathname === '/fhome/B'`, "the crumb's previous should go back")

    // ⌘K in a design's own field, which the design takes, is the design's.
    await page.run(`history.pushState(null, '', '/fhome/A'); dispatchEvent(new PopStateEvent('popstate'))`)
    await until(page, `!!document.querySelector('[data-shoot="f-field"]')`, 'home A should draw its field')
    await page.run(`(() => { const f = document.querySelector('[data-shoot="f-field"]'); f.addEventListener('keydown', e => e.preventDefault()); f.focus(); f.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true })) })()`)
    await wait(400)
    assert(await page.run(`!document.querySelector('[data-jump]')`), '⌘K taken by the design should not open Jump')
    await page.run(`history.pushState(null, '', '/fhome/B'); dispatchEvent(new PopStateEvent('popstate'))`)
    await until(page, `!!document.querySelector('[data-shoot="f-to-about"]')`, 'back on home B')

    // Zooming out of a screen (⌘/Ctrl + wheel, a pinch) stays on the screen: only M or the crumb leave it.
    await page.run(`(() => { const l = document.querySelector('[data-layers]'); for (let i = 0; i < 4; i++) l.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, ctrlKey: true, bubbles: true, cancelable: true, clientX: 600, clientY: 400 })) })()`)
    await wait(400)
    assert(await page.run(`document.querySelector('[data-gallery-host]').hidden && location.pathname === '/fhome/B'`), 'zooming out of a screen should stay on the screen, not open the gallery')

    // ⌘K: Jump.
    await page.run(`document.body.focus(); dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))`)
    await until(page, `!!document.querySelector('[data-jump-field]')`, '⌘K should open Jump')
    await page.run(`(() => { const f = document.querySelector('[data-jump-field]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(f, 'focus about'); f.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await until(page, `document.querySelector('[data-jump-at="0"]')?.dataset.jumpItem === 'screen:fabout'`, 'Jump should find the about screen first')
    assert(await page.run(`(() => { document.querySelector('[data-jump-field]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return !!document.querySelector('[data-leaving]') })()`), 'Jump should fade as it closes')
    await until(page, `location.pathname === '/fabout/A' && !document.querySelector('[data-jump]')`, 'Enter in Jump should open it and close Jump')

    // A link asks first.
    await back()
    await wait(400)
    await click('[data-shoot="f-to-about"]')
    await until(page, `!!document.querySelector('[data-go-chip] [data-shoot="go-chip-go"]')`, 'a link should ask first with a chip')
    assert(await page.run(`location.pathname === '/fhome/B'`), 'the chip should not move yet')
    assert(await page.run(`/Focus about/.test(document.querySelector('[data-go-chip]').textContent)`), 'the chip should name the screen')
    await page.run(`document.querySelector('[data-shoot="go-chip-go"]').click()`)
    await until(page, `location.pathname === '/fabout/A' && document.querySelector('[data-go-chip]').hidden`, 'Go to should walk the link')

    // A link to a screen not built yet asks the agent.
    await back()
    await wait(400)
    const had = new Set(batches())
    await click('[data-shoot="f-to-none"]')
    await until(page, `!!document.querySelector('[data-go-chip] [data-shoot="go-chip-build"]')`, 'a link to a missing screen should offer to ask for it')
    await page.run(`document.querySelector('[data-shoot="go-chip-build"]').click()`)
    let sent = ''
    for (const end = Date.now() + 8000; !sent && Date.now() < end; await wait(100)) sent = batches().find(b => !had.has(b)) ?? ''
    assert(sent, 'Ask to build it should reach the inbox')
    if (sent) {
      const c = JSON.parse(readFileSync(join(inbox, sent, 'batch.json'), 'utf8')).comments[0]
      assert(c.action === 'build-screen' && c.route === 'fhome/B' && c.text.includes('fnone'), `the request should be a build-screen on fhome/B naming fnone: ${JSON.stringify(c).slice(0, 200)}`)
      rmSync(join(inbox, sent), { recursive: true, force: true })
    }
  } finally { page.close() }
  for (const s of ['fhome', 'fabout']) proto(['archive', s])
  console.log('OK: Focus in tree mode: the crumb walks the flow, the tool strip, ⌘K Jump, link chips and asking for a missing screen')
}
