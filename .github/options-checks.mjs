// Options in place (app/shell/comments/options.tsx): dots on the elements a variant marks with
// data-tweak / data-copy, the panel of pictured tiles beside them, previewing, keeping, the panel
// staying put while an option resizes the element, property navigation, Esc, hold to see the original, Send as one
// batch read back with proto inbox, the applied state after the agent's reply, a variant without
// options, the phone sheet, and no dots in a shot unless asked.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function optionsChecks({ proto, app, local, openPage, fail }) {
  proto(['add', 'options-check', '--title', 'Options checks', '--variants', 'A:Marked,B:Unmarked,C:Conditional'])
  writeFileSync(join(app, 'src/protos/options-check', 'A.tsx'), `
import { useState } from 'react'
import { useTweaks } from '../../tweaks'
import { useCopy } from '../../copy'
const ICONS = { Drop: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z', Square: 'M5 5h14v14H5z', Ring: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', Bolt: 'M13 2 4 14h7l-1 8 9-12h-7z', Plus: 'M12 5v14M5 12h14' }
const SIZES = { Medium: 24, Small: 18, Large: 40 }
export default function Variant() {
  const [icon, setIcon] = useState('Drop')
  const [size, setSize] = useState('Medium')
  const [tone, setTone] = useState('#8b5cf6')
  const [style, setStyle] = useState('Filled')
  const [loose, setLoose] = useState('One')
  const [unread, setUnread] = useState(false)
  const [line, setLine] = useState(true)
  useTweaks([
    { id: 'row-icon', kind: 'select', label: 'Row icon', value: icon, defaultValue: 'Drop', options: Object.keys(ICONS), set: setIcon },
    { id: 'heading-size', kind: 'select', label: 'Heading size', value: size, defaultValue: 'Medium', options: Object.keys(SIZES), set: setSize },
    { id: 'tone', kind: 'color', label: 'Status color', value: tone, defaultValue: '#8b5cf6', presets: [{ name: 'Violet', value: '#8b5cf6' }, { name: 'Green', value: '#22c55e' }, { name: 'Amber', value: '#f59e0b' }], set: setTone },
    { id: 'cta', kind: 'select', label: 'Start button style', value: style, defaultValue: 'Filled', options: ['Filled', 'Soft', 'Outline'], set: setStyle },
    { id: 'divider', kind: 'toggle', label: 'Row divider', value: line, defaultValue: true, set: setLine },
    { id: 'loose', kind: 'select', label: 'Not on the design', value: loose, defaultValue: 'One', options: ['One', 'Two'], set: setLoose },
    { id: 'unread', kind: 'toggle', previewOnly: true, label: 'Unread', value: unread, defaultValue: false, set: setUnread },
  ])
  const copy = useCopy([{ id: 'heading', label: 'Heading', options: ['Three things waiting', 'You have three updates'] }])
  return <main className="p-10" data-round="off" data-opt-demo data-icon={icon} data-size={size} data-tone={tone} data-style={style}>
    <h1 data-copy="heading" data-tweak="heading-size unread" style={{ fontSize: SIZES[size], fontWeight: unread ? 800 : 700 }}>{copy.heading}</h1>
    <p className="mt-2">A line under the heading</p>
    <div className="mt-6 flex items-center gap-3">
      <span data-tweak="row-icon" className="inline-flex"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="url(#row-grad)" strokeWidth="2"><defs><linearGradient id="row-grad"><stop offset="0" stopColor="#7c3aed" /><stop offset="1" stopColor="#7c3aed" /></linearGradient></defs><path d={ICONS[icon]} /></svg></span>
      <span data-tweak="tone" style={{ color: tone }}>Changed</span>
    </div>
    {[1, 2].map(n => <div key={n} data-tweak="divider" className="my-3" style={{ height: 1, background: line ? '#d4d4d8' : 'transparent' }} />)}
    <button data-tweak="cta" className="mt-6 rounded-lg px-4 py-2 text-center" style={style === 'Filled' ? { background: '#7c3aed', color: 'white' } : style === 'Soft' ? { background: '#ede9fe', color: '#5b21b6' } : { border: '1px solid #7c3aed', color: '#5b21b6' }}><span dir="auto" className="text-balance">Start</span></button>
  </main>
}`)
  writeFileSync(join(app, 'src/protos/options-check', 'B.tsx'), `export default function Plain() { return <main className="p-10"><h1 data-tweak="row-icon">No options here</h1><p data-second className="mt-6">A second line</p></main> }`)
  const assert = (ok, why) => { if (!ok) fail(`options: ${why}`) }
  // The dev server picks a new prototype up from the disk a moment after it is written (its registry is
  // a glob, refreshed by the file watcher, slow on a busy machine): a page opened before then has no
  // such place. Opened once the registry served has it.
  const registered = async (route, ms = 30000) => {
    let last = ''
    for (const end = Date.now() + ms; Date.now() < end; await wait(150)) {
      try { last = await (await fetch(`${local}src/registry.ts`)).text(); if (last.includes(`/src/protos/${route}.tsx`)) return } catch (e) { last = String(e) }
    }
    const edits = await fetch(`${local}__proto/status`).then(r => r.json()).then(j => JSON.stringify(j.edits)).catch(e => String(e))
    fail(`options: the dev server never listed ${route}: ${[...last.matchAll(/protos\/[^"]+\.tsx/g)].map(m => m[0]).join(', ') || last.slice(0, 120)} (edits it saw: ${edits})`)
  }
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const until = async (page, expression, why, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await page.run(expression)) return
    fail(`options: ${why}`)
  }
  const design = k => `window.__protoDesign()?.querySelector('[data-opt-demo]')?.getAttribute('data-${k}')`
  // A box in the page's px, of the shell (sel) or of the design, through a device view's frame.
  const box = (page, sel) => page.run(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 } })()`)
  const dbox = (page, sel) => page.run(`(() => { const el = window.__protoDesign()?.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(), f = el.ownerDocument.defaultView.frameElement; const o = f ? f.getBoundingClientRect() : { left: 0, top: 0 }, s = f ? o.width / (f.offsetWidth || 1) : 1; return { x: o.left + r.x * s, y: o.top + r.y * s, w: r.width * s, h: r.height * s } })()`)
  const dots = `[...document.querySelectorAll('[data-option-dot]')].map(d => d.dataset.optionDot).sort().join('|')`
  const click = async (page, sel) => { const b = await box(page, sel); assert(b, `nothing to click at ${sel}`); await page.hover(b.cx, b.cy); await page.press(b.cx, b.cy) }

  const checkHint = async page => {
    assert(await page.run(`(() => {
      const field = document.activeElement, hint = document.querySelector('[data-option-more-hint]')
      if (!hint || hint.textContent !== field.getAttribute('aria-label')) return false
      const box = field.getBoundingClientRect(), range = document.createRange()
      range.selectNodeContents(hint)
      const text = range.getBoundingClientRect()
      return text.width > 0 && text.left >= box.left + 10 && text.right <= box.right - 10 &&
        text.top >= box.top && text.bottom <= box.bottom
    })()`), 'the More options hint is missing or clipped')
  }

  // A layout can replace its own marker. Switching the simulated state can hide it too.
  writeFileSync(join(app, 'src/protos/options-check', 'C.tsx'), `
import { useState } from 'react'
import { useTweaks } from '../../tweaks'
export default function Conditional() {
  const [link, setLink] = useState('Compact button')
  const [online, setOnline] = useState(false)
  const [layout, setLayout] = useState('Wide')
  const [state, setState] = useState('Idle')
  const [motion, setMotion] = useState('Fade')
  const [accent, setAccent] = useState('#334455')
  useTweaks([
    { id: 'motion', kind: 'select', label: 'Title animation', value: motion, defaultValue: 'Fade',
      options: ['Fade', 'Rise', 'Slide', 'Cascade', 'Lift', 'FADE'], set: setMotion },
    { id: 'link', kind: 'select', label: 'Project link', value: link, defaultValue: 'Compact button',
      options: ['Compact button', 'Inline link', 'Clickable title', 'Wide button'], set: setLink },
    { id: 'online', kind: 'toggle', label: 'Online', value: online, defaultValue: false, previewOnly: true, set: setOnline },
    { id: 'layout', kind: 'select', label: 'Layout', value: layout, defaultValue: 'Wide', previewOnly: false, options: ['Wide', 'Narrow'], set: setLayout },
    { id: 'state', kind: 'select', label: 'Legacy state', value: state, defaultValue: 'Idle', options: ['Idle', 'Loading'], set: setState },
    { id: 'accent', kind: 'color', label: 'Custom accent', value: accent, defaultValue: '#334455', set: setAccent },
  ])
  return <main data-link={link} data-online={online} data-state={state} data-layout={layout}>
    {!online && link !== 'Clickable title' && <button data-tweak="link">Open project</button>}
    <h1 data-motion={motion} style={{ color: accent }}>{link}</h1>
  </main>
}`)
  for (const v of ['A', 'B', 'C']) await registered(`options-check/${v}`)
  const page = await openPage(`${local}options-check/A`, { errors: true })
  try {
    // Dots on the marked elements only: the control with no element on the design has none.
    const want = ['copy:heading tweak:heading-size', 'tweak:cta', 'tweak:divider', 'tweak:row-icon', 'tweak:tone'].sort().join('|')
    for (const end = Date.now() + 12000; Date.now() < end && await page.run(dots) !== want;) await wait(80)
    const got = await page.run(dots)
    // What the page had, when not: its address, the design, what the options layer knows of it.
    const had = got === want ? '' : await page.run(`JSON.stringify((() => { const d = window.__protoDesign?.(), o = document.__prototypeComments?.options, st = o?.store.get(); return { at: location.pathname, design: d ? d.textContent.slice(0, 60) : null, marked: d?.querySelectorAll('[data-tweak], [data-copy]').length ?? 0, stage: st?.stage ? (st.stage === d ? 'design' : st.stage.isConnected ? 'other' : 'gone') : null, route: st?.route, spots: o?.spots().map(s => s.key), mode: document.__prototypeComments?.store.get().mode.kind, layer: !!document.querySelector('[data-options-layer]'), hosts: [...document.querySelectorAll('[data-layers] [data-route]')].map(h => h.dataset.route + ':' + (h.hasAttribute('data-building') ? 'building:' : '') + h.textContent.slice(0, 40)), tree: !!document.querySelector('[href="/options-check/A"], [data-act*="options-check"]'), reloaded: sessionStorage.getItem('proto-awaited-/options-check/A') } })())`)
    assert(got === want, `the dots are not exactly on the marked elements: ${got} (${had})`)

    // A click on a marked element that is no control of its own opens its panel (again: closes it); a
    // control (the button) keeps its own click and opens from its dot.
    const hd = await dbox(page, '[data-copy=heading]')
    await page.hover(hd.x + 20, hd.y + hd.h / 2); await page.press(hd.x + 20, hd.y + hd.h / 2)
    await until(page, `!!document.querySelector('[data-options-pop] [data-option-facet-stepper]')`, 'a click on the heading did not open its panel')
    await page.press(hd.x + 20, hd.y + hd.h / 2)
    await until(page, `!document.querySelector('[data-options-pop]')`, 'a second click on the heading did not close its panel')
    // Selecting the heading's words ends with a click on it: no panel.
    await page.drag([hd.x + 2, hd.y + hd.h / 2], [hd.x + Math.min(hd.w, 160) - 2, hd.y + hd.h / 2])
    await wait(500)
    assert(await page.run(`!document.querySelector('[data-options-pop]') && !!window.__protoDesign()?.ownerDocument.getSelection()?.toString()`), 'selecting the heading\'s words opened its panel (or selected nothing)')
    await page.run(`(() => { window.__protoDesign()?.ownerDocument.getSelection()?.removeAllRanges(); getSelection()?.removeAllRanges() })()`)
    const bt = await dbox(page, '[data-tweak=cta]')
    await page.hover(bt.x + bt.w / 2, bt.y + bt.h / 2); await page.press(bt.x + bt.w / 2, bt.y + bt.h / 2)
    await wait(400)
    assert(await page.run(`!document.querySelector('[data-options-pop]')`), 'a click on a button with options opened its panel instead of being its own')
    await page.press(20, 880)

    // The panel opens beside the element, never over it, with a picture per option.
    await click(page, '[data-option-dot="tweak:row-icon"]')
    await until(page, `document.querySelectorAll('[data-options-pop] [data-option-tile]').length === 5`, 'the row icon panel did not open with its five tiles')
    assert(await page.run(`!document.querySelector('[data-options-pop] [data-option-facet-stepper]')`), 'one property shows the stepper')
    const el = await dbox(page, '[data-tweak=row-icon]'), pop = await box(page, '[data-options-pop]')
    assert(pop.x >= el.x + el.w || pop.x + pop.w <= el.x || pop.y >= el.y + el.h || pop.y + pop.h <= el.y, `the panel covers its element: ${JSON.stringify({ el, pop })}`)
    await until(page, `document.querySelectorAll('[data-options-pop] [data-option-picture]').length === 5 && !document.querySelector('[data-option-cover]')`, 'the tiles have no pictures of the element')
    const pics = await page.run(`[...document.querySelectorAll('[data-options-pop] [data-option-picture]')].map(p => p.innerHTML)`)
    assert(pics.every(h => /<svg/.test(h) && /<path/.test(h)) && new Set(pics).size === 5, 'the pictures are not five different copies of the element')
    assert(await page.run(`${design('icon')} === 'Drop'`), 'drawing the pictures left another option on the design')
    // The copies are stills: inert, with no field names or ids of the design's, and an SVG's ids renamed
    // per copy with what points at them.
    const leaks = await page.run(`(() => {
      const pics = [...document.querySelectorAll('[data-options-pop] [data-option-picture] > span > span')]
      const roots = pics.map(p => p.firstElementChild)
      if (roots.length !== 5 || !roots.every(r => r?.hasAttribute('inert'))) return 'the copies are not inert'
      const ids = [...document.querySelectorAll('[data-options-pop] [data-option-picture] [id]')].map(e => e.id)
      if (ids.length !== 5 || new Set(ids).size !== 5 || ids.some(id => id === 'row-grad' || !id.endsWith('row-grad'))) return 'the SVG ids are not renamed per copy: ' + ids.join(',')
      const html = pics.map(p => p.innerHTML).join('')
      if (/#row-grad/.test(html)) return 'a copy still points at the gradient of the design'
      if (pics.some(p => p.innerHTML.length > 8000)) return 'a copy serialized default styles instead of staying lean: ' + Math.max(...pics.map(p => p.innerHTML.length)) + ' bytes'
      if (/--color-/.test(html)) return 'a copy leaked inherited custom properties into inline styles'
      if ([...document.body.children].some(el => el.getAttribute('aria-hidden') === 'true' && el.style.display === 'none' && !el.hasAttribute('data-proto-ui'))) return 'the still probe host is missing data-proto-ui'
      return 'ok'
    })()`)
    assert(leaks === 'ok', leaks)

    // Pointing at a tile shows it; leaving puts the choice back; a click keeps it, the panel open.
    const t1 = await box(page, '[data-options-pop] [data-option-tile="1"]')
    await page.hover(t1.cx - 2, t1.cy); await page.hover(t1.cx, t1.cy)
    await until(page, `${design('icon')} === 'Square'`, 'pointing at a tile did not show it on the design')
    await page.hover(20, 880)
    await until(page, `${design('icon')} === 'Drop'`, 'leaving the tiles did not put the design back')
    await click(page, '[data-options-pop] [data-option-tile="3"]')
    await until(page, `${design('icon')} === 'Bolt'`, 'a click on a tile did not keep it')
    assert(await page.run(`!!document.querySelector('[data-options-pop]')`), 'the panel closed on a click')
    await page.key('Escape')
    await until(page, `!document.querySelector('[data-options-pop]') && ${design('icon')} === 'Bolt'`, 'Esc did not close the panel, or lost the choice')


    const rowDot = '[data-option-dot="tweak:row-icon"]'
    await until(page, `!document.querySelector('${rowDot}') && !document.querySelector('[data-options-chip]')`, 'a reviewed marker or choice was left on screen')
    assert(await page.run(`['[data-options-send]', '[data-option-original]'].every(sel => document.querySelector('[data-options-tray] ' + sel)?.getClientRects().length)`), 'the compact tray hid the send or original action')
    await page.press(el.cx, el.cy)
    assert(await page.run(`!document.querySelector('[data-options-pop]')`), 'a click on the reviewed element reopened the options')
    const showMarker = async id => {
      await click(page, '[data-bar] [data-act="open:tweaks"]')
      const eye = `[data-tweaks-pop]:not([hidden]) [data-tweak-marker="${id}"]`
      await until(page, `document.querySelector('${eye}')?.getAttribute('aria-label') === 'Show dot on design'`, `Tweaks has no eye for the hidden ${id} marker`)
      assert(await page.run(`!document.querySelector('[data-tweak-marker="loose"]')`), 'a tweak without a canvas marker has an eye')
      await page.run(`document.querySelector('${eye}').scrollIntoView({ block: 'nearest' })`)
      await until(page, `(() => {
        const el = document.querySelector('${eye}'), r = el?.getBoundingClientRect()
        return r && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      })()`, `the ${id} eye is not reachable`)
      await click(page, eye)
      await until(page, `document.querySelector('${eye}')?.getAttribute('aria-label') === 'Hide dot on design'`, `the ${id} eye did not update`)
      await page.key('Escape')
      await until(page, `!document.querySelector('[data-tweaks-pop]:not([hidden])')`, 'Escape did not close Tweaks')
    }
    await showMarker('row-icon')
    await until(page, `!!document.querySelector('${rowDot}') && !!document.querySelector('[data-options-chip]')`, 'the eye did not restore the selected marker')

    // The keyboard: arrows move between tiles and show each (never the variants), Enter keeps.
    await click(page, '[data-option-dot="tweak:row-icon"]')
    await until(page, `document.querySelectorAll('[data-options-pop] [data-option-picture]').length === 5 && !document.querySelector('[data-option-cover]')`, 'the panel did not open again')
    const path = await page.run('location.pathname')
    await page.key('ArrowRight')
    await until(page, `${design('icon')} === 'Plus' && document.activeElement?.dataset.optionTile === '4'`, 'ArrowRight did not move to the next tile and show it')
    await page.key('ArrowLeft'); await page.key('ArrowLeft')
    await until(page, `${design('icon')} === 'Ring' && document.activeElement?.dataset.optionTile === '2'`, 'ArrowLeft did not move back')
    await page.enter()
    await until(page, `${design('icon')} === 'Ring' && document.querySelector('[data-options-pop] [data-option-tile="2"]')?.getAttribute('aria-pressed') === 'true'`, 'Enter did not keep the tile')
    await page.key('ArrowRight'); await page.enter()
    await until(page, `${design('icon')} === 'Bolt'`, 'Enter on the next tile did not keep it')
    assert(await page.run('location.pathname') === path, 'the arrows moved to another variant')
    await page.key('Escape')
    await until(page, `!document.querySelector('[data-options-pop]') && ${design('icon')} === 'Bolt'`, 'Esc after the keys lost the choice')

    // A toggle on a repeated hairline: Shown pictured, Hidden as an empty mark, both rows together.
    await click(page, '[data-option-dot="tweak:divider"]')
    await until(page, `document.querySelectorAll('[data-options-pop] [data-option-tile]').length === 2 && !document.querySelector('[data-option-cover]') && !!document.querySelector('[data-options-pop] [data-option-tile="0"] [data-option-picture]')`, 'the divider panel has no picture of the line')
    assert(await page.run(`/2/.test(document.querySelector('[data-options-pop]')?.textContent ?? '') && !document.querySelector('[data-options-pop] [data-option-tile="1"] [data-option-picture]')`), 'the divider panel does not say both rows change, or pictures Hidden')
    await page.key('Escape')
    await until(page, `!document.querySelector('[data-options-pop]')`, 'Esc did not close the divider panel')

    // Words: the heading's first property.
    await click(page, '[data-option-dot="copy:heading tweak:heading-size"]')
    await until(page, `document.querySelectorAll('[data-options-pop] [data-option-tile]').length === 2`, 'the heading words are not listed')
    await click(page, '[data-options-pop] [data-option-tile="1"]')
    await until(page, `window.__protoDesign()?.querySelector('[data-copy=heading]')?.textContent === 'You have three updates'`, 'choosing words did not change the heading')
    await page.key('Escape')

    // Move between two properties. Resizing the element moves neither the panel nor its dot.
    await showMarker('heading-size')
    await until(page, `!!document.querySelector('[data-option-dot="copy:heading tweak:heading-size"]')`, 'the heading eye did not restore its dot')
    await click(page, '[data-option-dot="copy:heading tweak:heading-size"]')
    await until(page, `document.querySelector('[data-options-pop] [data-option-facet-stepper]')?.textContent.includes('1 of 2')`, 'the heading did not show the first of two properties')
    const previous = '[data-options-pop] [data-option-facet-prev]', next = '[data-options-pop] [data-option-facet-next]'
    assert(await page.run(`document.querySelector('${previous}').getAttribute('aria-disabled') === 'true'`), 'previous is enabled on the first property')
    await click(page, next)
    await until(page, `document.querySelector('${next}').getAttribute('aria-disabled') === 'true'`, 'next is enabled on the last property')
    await page.key('ArrowLeft')
    await until(page, `document.querySelector('[data-options-pop] [data-option-tile="1"]')?.getAttribute('aria-pressed') === 'true'`, 'moving back with the keyboard lost the selected words')
    await page.key('ArrowRight')
    await until(page, `document.querySelectorAll('[data-options-pop] [data-option-picture]').length === 3 && !document.querySelector('[data-option-cover]')`, 'the size property has no pictures')
    await wait(200)
    const pop0 = await box(page, '[data-options-pop]'), dot0 = await box(page, '[data-option-dot="copy:heading tweak:heading-size"]'), h0 = await dbox(page, '[data-copy=heading]')
    const large = await box(page, '[data-options-pop] [data-option-tile="2"]')
    await page.hover(large.cx - 2, large.cy); await page.hover(large.cx, large.cy)
    await until(page, `${design('size')} === 'Large'`, 'pointing at Large did not show it')
    await wait(300)
    const pop1 = await box(page, '[data-options-pop]'), dot1 = await box(page, '[data-option-dot="copy:heading tweak:heading-size"]'), h1 = await dbox(page, '[data-copy=heading]')
    assert(h1.h > h0.h + 4, 'the bigger heading did not grow, so the check proves nothing')
    assert(Math.abs(pop0.x - pop1.x) < 1 && Math.abs(pop0.y - pop1.y) < 1 && Math.abs(dot0.x - dot1.x) < 1 && Math.abs(dot0.y - dot1.y) < 1, `the panel or its dot moved with the preview: ${JSON.stringify({ pop0, pop1, dot0, dot1 })}`)
    await page.key('Escape')
    await until(page, `!document.querySelector('[data-options-pop]') && ${design('size')} === 'Medium'`, 'Esc after a preview did not put the size back')

    // A choice that changes the element's own width (an outlined button is wider) keeps its pictures:
    // opening the panel again draws nothing.
    await click(page, '[data-option-dot="tweak:cta"]')
    await until(page, `document.querySelectorAll('[data-options-pop] [data-option-picture]').length === 3 && !document.querySelector('[data-option-cover]')`, 'the button style panel has no pictures')
    assert(await page.run(`[...document.querySelectorAll('[data-options-pop] [data-option-picture] [dir="auto"]')].every(el => getComputedStyle(el).textAlign === 'center' && getComputedStyle(el).textWrapStyle === 'balance')`), 'the button tile lost its dir="auto" text alignment or text-balance wrap style')
    const w0 = (await dbox(page, '[data-tweak=cta]')).w
    await click(page, '[data-options-pop] [data-option-tile="2"]')
    await until(page, `${design('style')} === 'Outline'`, 'Outline was not kept')
    assert((await dbox(page, '[data-tweak=cta]')).w !== w0, 'the outlined button is as wide as the filled one, so the check proves nothing')
    await page.key('Escape')
    await until(page, `!document.querySelector('[data-options-pop]')`, 'Esc did not close the button style panel')
    await showMarker('cta')
    await until(page, `!!document.querySelector('[data-option-dot="tweak:cta"]')`, 'the button eye did not restore its dot')
    await click(page, '[data-option-dot="tweak:cta"]')
    await until(page, `document.querySelectorAll('[data-options-pop] [data-option-tile]').length === 3`, 'the button style panel did not open again')
    for (let i = 0; i < 12; i++) { assert(await page.run(`!document.querySelector('[data-option-cover]')`), 'the pictures were drawn again after the element\'s own option changed its width'); await wait(60) }
    await click(page, '[data-options-pop] [data-option-tile="0"]')
    await until(page, `${design('style')} === 'Filled'`, 'Filled was not put back')
    await page.key('Escape')
    await until(page, `!document.querySelector('[data-options-pop]')`, 'Esc did not close the button style panel')

    // Shift-click on a dot steps to the next option without opening anything.
    const cd = await box(page, '[data-option-dot="tweak:cta"]')
    await page.mouse('mouseMoved', cd.cx, cd.cy, { button: 'none' })
    await page.mouse('mousePressed', cd.cx, cd.cy, { clickCount: 1, buttons: 1, modifiers: 8 })
    await page.mouse('mouseReleased', cd.cx, cd.cy, { clickCount: 1, modifiers: 8 })
    await until(page, `${design('style')} === 'Soft' && !document.querySelector('[data-options-pop]')`, 'Shift-click on the dot did not step to the next option')

    // The changes wait in the island; holding Original shows the design as it was.
    await page.run(`window.__proto.tweaks.change(window.__protoDesign(), 'unread', true)`)
    const unread = `window.__protoDesign().querySelector('[data-copy=heading]').style.fontWeight === '800'`
    await until(page, unread, 'the preview on a shared region did not update')
    await until(page, `!!document.querySelector('[data-options-tray] [data-options-send]')`, 'the island has no changes to send')
    assert(await page.run(`document.querySelectorAll('[data-options-chip]').length === 3`), 'the island does not list the three changed elements')
    // The island grows to fit the tray (a 500 ms transition): pressed once it has.
    await wait(700)
    const orig = await box(page, '[data-options-tray] [data-option-original]')
    await page.mouse('mouseMoved', orig.cx, orig.cy, { button: 'none' })
    await page.mouse('mousePressed', orig.cx, orig.cy, { clickCount: 1, buttons: 1 })
    await until(page, `${design('style')} === 'Filled' && ${design('icon')} === 'Drop'`, 'holding Original did not show the original')
    assert(await page.run(unread), 'holding Original changed the simulated state')
    await page.mouse('mouseReleased', orig.cx, orig.cy, { clickCount: 1 })
    await until(page, `${design('style')} === 'Soft' && ${design('icon')} === 'Bolt'`, 'letting go of Original did not bring the choices back')
    // \\ is read by the key's place: a keyboard in another language types another character there.
    const slash = type => `document.dispatchEvent(new KeyboardEvent('${type}', { key: '§', code: 'Backslash', bubbles: true, cancelable: true }))`
    await page.run(slash('keydown'))
    await until(page, `${design('style')} === 'Filled'`, 'holding the \\\\ key (another layout) did not show the original')
    await page.run(slash('keyup'))
    await until(page, `${design('style')} === 'Soft'`, 'letting go of the \\\\ key (another layout) did not bring the choices back')
    // Held in the panel while the panel closes: the original does not stick.
    await click(page, '[data-option-dot="tweak:row-icon"]')
    await until(page, `!!document.querySelector('[data-options-pop] [data-option-original]') && !document.querySelector('[data-option-cover]')`, 'the row icon panel did not open')
    const po = await box(page, '[data-options-pop] [data-option-original]')
    await page.mouse('mouseMoved', po.cx, po.cy, { button: 'none' })
    await page.mouse('mousePressed', po.cx, po.cy, { clickCount: 1, buttons: 1 })
    await until(page, `${design('icon')} === 'Drop'`, 'holding Original in the panel did not show the original')
    await page.key('Escape')
    await until(page, `!document.querySelector('[data-options-pop]')`, 'Esc did not close the panel while Original was held')
    await page.mouse('mouseReleased', 20, 880, { clickCount: 1 })
    await until(page, `${design('icon')} === 'Bolt' && ${design('style')} === 'Soft'`, 'the original stuck after its panel closed while it was held')

    // Send: one batch, one comment per changed value on its element, read back with proto inbox.
    await click(page, '[data-options-tray] [data-options-send]')
    await until(page, `!!document.querySelector('[data-options-sending]') && document.querySelectorAll('[data-option-waiting]').length === 3`, 'after Send the elements do not wait for the agent')
    let inbox = ''
    for (let i = 0; i < 40 && !/action: option/.test(inbox); i++) { inbox = proto(['inbox'], { stdout: true }); if (!/action: option/.test(inbox)) await wait(250) }
    assert(/Row icon \(useTweaks row-icon\): “Bolt”, option 4 of 5/.test(inbox), 'the inbox has no option comment for the row icon')
    assert(/Start button style \(useTweaks cta\): “Soft”, option 2 of 3/.test(inbox), 'the inbox has no option comment for the button style')
    assert((inbox.match(/action: option/g) || []).length === 2, 'the batch does not have exactly the two changed values')
    assert(!inbox.includes('useTweaks unread'), 'Send included the preview state as a decision')
    assert(/Heading \(heading\): “You have three updates”, option 2 of 2/.test(inbox) && /action: copy/.test(inbox), 'the batch has no copy comment for the heading words')
    const batch = inbox.match(/^batch (\S+) ·/m)?.[1]
    assert(batch, 'no batch id in the inbox')
    proto(['reply', batch, 'Set both as the defaults', '--done'])
    await until(page, `!!document.querySelector('[data-options-tray] [data-options-undo]')`, 'the agent\'s reply did not show as applied', 15000)

    // More options: a box for the user's words, sent at once, waited for, and settled by the agent's reply.
    const seen = new Set([batch])
    let read = ''
    const latest = () => { read = proto(['inbox'], { stdout: true }); const id = [...read.matchAll(/^batch (\S+) ·/gm)].map(m => m[1]).find(x => !seen.has(x)); if (id) seen.add(id); return id }
    await click(page, '[data-option-dot="tweak:cta"]')
    await until(page, `!!document.querySelector('[data-options-pop] [data-option-more]')`, 'the button style panel did not open')
    assert(await page.run(`!document.querySelector('[data-option-promote]')`), 'the panel still offers To prototype')
    await click(page, '[data-options-pop] [data-option-more]')
    await until(page, `document.activeElement?.matches?.('[data-options-pop] [data-option-more-note]')`, 'More options did not open a focused text box')
    await page.key('Escape')
    await until(page, `document.activeElement?.matches?.('[data-options-pop] [data-option-more]') && !!document.querySelector('[data-option-more-box][inert]')`, 'Escape did not close the text box and return focus to More options')
    await until(page, `document.querySelector('[data-option-more-box]').offsetHeight === 0`, 'the footer did not finish collapsing the text box')
    await page.enter()
    await until(page, `document.activeElement?.matches?.('[data-options-pop] [data-option-more-note]') && document.querySelector('[data-option-more-box]').getAnimations().length === 0`, 'More options did not finish opening the text box with the keyboard')
    await checkHint(page)
    await page.run(`(() => { const a = document.querySelector('[data-option-more-note]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(a, 'rounder, softer'); a.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    assert(await page.run(`!document.querySelector('[data-option-more-hint]')`), 'the More options hint overlaps the note')
    await click(page, '[data-options-pop] [data-option-more-send]')
    await until(page, `!!document.querySelector('[data-options-pop] [data-option-asking="more"]') && !!document.querySelector('[data-option-more-box][inert]')`, 'More options does not wait for the agent')
    let more
    for (let i = 0; i < 40 && !more; i++) { more = latest(); if (!more) await wait(250) }
    assert(more, 'More options sent nothing')
    assert(/The user asks: “rounder, softer”/.test(read), `More options did not send the user's words: ${read.slice(0, 800)}`)
    proto(['reply', more, 'Added three', '--done'])
    await until(page, `!document.querySelector('[data-options-pop] [data-option-asking="more"]')`, 'the More options wait did not end with the reply', 15000)
    await page.key('Escape')
    await until(page, `!!document.querySelector('[data-option-dot="tweak:cta"] [class*="proto-option-pulse"]') || !!document.querySelector('[data-option-dot="tweak:cta"] span[class*=pulse]')`, 'the dot whose options arrived does not pulse')

    // A sent choice waits however many batches come after it: the page lists it beyond the last 20
    // until the agent is done, so it never reads as applied before then.
    await click(page, '[data-option-dot="tweak:row-icon"]')
    await until(page, `document.querySelectorAll('[data-options-pop] [data-option-picture]').length === 5 && !document.querySelector('[data-option-cover]')`, 'the row icon panel did not open for a second send')
    await click(page, '[data-options-pop] [data-option-tile="2"]')
    await until(page, `${design('icon')} === 'Ring'`, 'Ring was not kept')
    await page.key('Escape')
    await until(page, `!!document.querySelector('[data-options-tray] [data-options-send]')`, 'the second change is not in the tray')
    await click(page, '[data-options-tray] [data-options-send]')
    await until(page, `!!document.querySelector('[data-options-sending]')`, 'the second send does not wait for the agent')
    let second
    for (let i = 0; i < 40 && !second; i++) { second = latest(); if (!second) await wait(250) }
    assert(second, 'the second send made no batch')
    for (let i = 0; i < 21; i++) {
      const r = await fetch(`${local}__proto/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ theme: 'light', viewport: { w: 1440, h: 900 }, comments: [{ route: 'options-check/A', text: `filler ${i}` }] }) })
      assert(r.ok, `a filler batch was refused: ${r.status}`)
    }
    const listed = await (await fetch(`${local}__proto/status`)).json()
    assert(listed.inbox.batches.length > 20 && listed.inbox.batches.some(b => b.id === second), 'a choice still waiting is no longer listed once 20 batches came after it')
    await wait(800)
    assert(await page.run(`!!document.querySelector('[data-options-sending]') && !document.querySelector('[data-options-undo]')`), 'the waiting choice reads as applied once 20 batches came after it')
    // The fillers are answered, so no later check finds them waiting.
    for (const id of [...proto(['inbox'], { stdout: true }).matchAll(/^batch (\S+) ·/gm)].map(m => m[1])) { seen.add(id); if (id !== second) proto(['reply', id, 'Noted', '--done']) }
    // The page has heard it listed (so once done and past the last 20, it reads as applied).
    await until(page, `Object.keys(sessionStorage).filter(k => k.startsWith('proto-options-')).some(k => Object.values(JSON.parse(sessionStorage.getItem(k))).some(r => r?.sent?.batch === ${JSON.stringify(second)} && r.sent.listed))`, 'the page never heard the waiting choice listed', 15000)
    proto(['reply', second, 'Set', '--done'])
    // (Its tray still lists the first send's values, which the agent never wrote in here: no Undo row.)
    await until(page, `!document.querySelector('[data-options-sending]')`, 'the second send still waits after the reply', 15000)
  } finally { page.close() }

  // A variant whose elements carry data-tweak but declare no controls has no dots. Options asked for on
  // two of its elements both wait (one does not replace the other).
  const plain = await openPage(`${local}options-check/B`)
  try {
    await wait(1500)
    assert(await plain.run(`document.querySelectorAll('[data-option-dot]').length === 0`), 'a variant without options has dots')
    // Nothing to measure: the dots' measuring asks for no frames (counted by where each request comes from).
    const frames = await plain.run(`(async () => {
      const raf = window.requestAnimationFrame, from = []
      window.requestAnimationFrame = f => { from.push(new Error().stack ?? ''); return raf.call(window, f) }
      await new Promise(r => setTimeout(r, 1000))
      window.requestAnimationFrame = raf
      return from.filter(s => /comments[/]options[.]tsx/.test(s)).length
    })()`)
    assert(frames < 3, `the dots are measured every frame on a variant with none: ${frames} frames in a second`)
    for (const sel of ['h1', '[data-second]']) {
      const asked = await plain.run(`(async () => {
        const until = async f => { for (const end = Date.now() + 6000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (f()) return true; return false }
        const el = window.__protoDesign()?.querySelector(${JSON.stringify(sel)})
        if (!el) return 'no element'
        const r = el.getBoundingClientRect()
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, button: 2, clientX: r.left + 4, clientY: r.top + r.height / 2 }))
        if (!await until(() => [...document.querySelectorAll('[data-context-menu] [role=menuitem]')].some(x => /Options for this element/.test(x.textContent)))) return 'its menu has no Options for this element'
        ;[...document.querySelectorAll('[data-context-menu] [role=menuitem]')].find(x => /Options for this element/.test(x.textContent)).click()
        if (!await until(() => document.querySelector('[data-options-pop] [data-option-ask]'))) return 'the ask panel did not open'
        document.querySelector('[data-options-pop] [data-option-ask]').click()
        return await until(() => !document.querySelector('[data-options-pop]')) ? 'ok' : 'the ask panel stayed open'
      })()`)
      assert(asked === 'ok', `asking for options on ${sel}: ${asked}`)
    }
    await until(plain, `document.querySelectorAll('[data-option-asking="ask"]').length === 2`, 'asking on a second element dropped the first one\'s wait')
    for (const id of [...proto(['inbox'], { stdout: true }).matchAll(/^batch (\S+) ·/gm)].map(m => m[1])) proto(['reply', id, 'Added', '--done'])
  } finally { plain.close() }
  // ?options=0 has no dots, even on the design's own page.
  const off = await openPage(`${local}options-check/A?options=0`)
  try {
    await wait(1500)
    assert(await off.run(`document.querySelectorAll('[data-option-dot]').length === 0`), '?options=0 shows the dots')
  } finally { off.close() }
  // A shot with the dots is named apart from the plain one, so neither overwrites the other.
  const shotOut = proto(['shoot', 'options-check/A', '--options'], { stdout: true })
  assert(/options-check-A-desktop-options\.png/.test(shotOut), `proto shoot --options did not name its file apart: ${shotOut.slice(0, 400)}`)

  // A shot has no dots, unless it asks.
  const shot = await openPage(`${local}options-check/A?hints=0`)
  try {
    await wait(1500)
    assert(await shot.run(`document.querySelectorAll('[data-option-dot]').length === 0`), 'a shot (?hints=0) shows the dots')
  } finally { shot.close() }
  const asked = await openPage(`${local}options-check/A?hints=0&options=1`)
  try {
    await until(asked, `document.querySelectorAll('[data-option-dot]').length >= 4`, '?options=1 did not bring the dots into a shot')
  } finally { asked.close() }

  // A phone: a tap on a dot opens the sheet with the same tiles.
  const phone = await openPage(`${local}options-check/A?lang=he`, { width: 390, height: 844, phone: true })
  try {
    await until(phone, `document.querySelectorAll('[data-option-dot]').length >= 4`, 'the phone has no dots')
    const d = await box(phone, '[data-option-dot="tweak:row-icon"]')
    await phone.touch('touchStart', [[d.cx, d.cy]]); await phone.touch('touchEnd', [])
    await until(phone, `document.querySelectorAll('[data-options-sheet] [data-option-tile]').length === 5`, 'the phone sheet did not open with the tiles')
    await until(phone, `document.querySelectorAll('[data-options-sheet] [data-option-picture]').length === 5`, 'the phone sheet tiles have no pictures')
    const sheet = '[data-options-sheet]'
    assert(await phone.run(`!document.querySelector('${sheet} [data-option-facet-stepper]')`), 'one property shows the phone stepper')
    const tap = async sel => {
      const b = await box(phone, `${sheet} ${sel}`)
      assert(b, `nothing to tap at ${sel}`)
      await phone.touch('touchStart', [[b.cx, b.cy]])
      await phone.touch('touchEnd', [])
    }
    await until(phone, `document.querySelector('${sheet}').getAnimations().length === 0`, 'the phone sheet did not finish opening')
    const closed = await box(phone, sheet)
    const preview = await box(phone, '[data-layers]')
    assert(Math.abs(preview.y + preview.h - closed.y) < 2, 'the phone preview should end at the open options drawer')
    await phone.run(`(() => {
      const noteBox = document.querySelector('[data-option-more-box]')
      window.noteTransitions = []
      noteBox.addEventListener('transitionrun', e => window.noteTransitions.push(e.propertyName))
    })()`)
    await tap('[data-option-more]')
    await until(phone, `document.activeElement?.matches?.('${sheet} [data-option-more-note]') && document.querySelector('[data-option-more-box]').getAnimations().length === 0`, 'the phone text box did not open and receive focus')
    await checkHint(phone)
    const expanded = await box(phone, sheet)
    assert(expanded.h > closed.h && Math.abs(expanded.y + expanded.h - closed.y - closed.h) < 1, 'the phone sheet did not grow up from its bottom edge')
    assert(await phone.run(`!!document.querySelector('[data-option-more]').closest('[inert]') && (
      matchMedia('(prefers-reduced-motion: reduce)').matches
        ? window.noteTransitions.length === 0
        : window.noteTransitions.includes('grid-template-rows') && window.noteTransitions.includes('opacity')
    )`), 'the text box did not replace the buttons with the expected motion preference')
    await tap('[data-option-more-cancel]')
    await until(phone, `document.activeElement?.matches?.('${sheet} [data-option-more]') && document.querySelector('[data-option-more-box]').offsetHeight === 0`, 'Cancel did not restore the phone buttons')
    const t2 = await box(phone, '[data-options-sheet] [data-option-tile="2"]')
    await phone.touch('touchStart', [[t2.cx, t2.cy]]); await phone.touch('touchEnd', [])
    await until(phone, `${design('icon')} === 'Ring'`, 'a tap on a tile in the sheet did not keep it')
    await until(phone, `!!document.querySelector('[data-options-sheet] [data-options-keep]')`, 'a changed element has no Keep button in the sheet')
    const kb = await box(phone, '[data-options-sheet] [data-options-keep]')
    await phone.touch('touchStart', [[kb.cx, kb.cy]]); await phone.touch('touchEnd', [])
    await until(phone, `!document.querySelector('[data-options-sheet]') && ${design('icon')} === 'Ring'`, 'Keep did not close the sheet with the choice kept')
    const tray = '[data-options-tray]'
    const toggle = `${tray} [data-options-tray-toggle]`
    const expandedTo = open => `document.querySelector('${toggle}')?.getAttribute('aria-expanded') === '${open}'`
    await until(phone, expandedTo(false), 'the phone changes tray should start compact')
    const compact = await box(phone, tray)
    assert(compact.h <= 56 && await box(phone, `${tray} [data-options-send]`), 'the compact tray should fit on one row with Send available')
    const title = await box(phone, toggle)
    await phone.touch('touchStart', [[title.cx, title.cy]]); await phone.touch('touchEnd', [])
    await until(phone, expandedTo(true), 'tapping the count should expand the changes')
    const dragTray = async dy => {
      const grip = await box(phone, `${tray} [data-options-tray-grip]`)
      await phone.touch('touchStart', [[grip.cx, grip.cy]])
      for (let i = 1; i <= 6; i++) await phone.touch('touchMove', [[grip.cx, grip.cy + dy * i / 6]])
      await phone.touch('touchEnd', [])
    }
    await dragTray(42)
    await until(phone, expandedTo(false), 'dragging the grip down should collapse the tray')
    await dragTray(-60)
    await until(phone, expandedTo(true), 'dragging the grip up should expand the tray')
    assert(await phone.run(design('icon')) === 'Ring', 'folding and dragging should preserve the pending choice')
    const openedTitle = await box(phone, toggle)
    await phone.touch('touchStart', [[openedTitle.cx, openedTitle.cy]]); await phone.touch('touchEnd', [])
    await until(phone, expandedTo(false), 'tapping the count again should restore the compact tray')
    await until(phone, `!document.querySelector('[data-option-dot="tweak:row-icon"]') && !document.querySelector('[data-options-chip]')?.offsetParent`, 'Keep left the reviewed dot or choice on the phone')
    const heading = await box(phone, '[data-option-dot="copy:heading tweak:heading-size"]')
    await phone.touch('touchStart', [[heading.cx, heading.cy]]); await phone.touch('touchEnd', [])
    await until(phone, `document.querySelector('${sheet} [data-option-facet-stepper]')?.textContent.includes('1 מתוך 2')`, 'the phone sheet has no localized position')
    await until(phone, `document.querySelector('${sheet}').getAnimations().length === 0`, 'the multi-property sheet did not finish opening')
    const prevBox = await box(phone, `${sheet} [data-option-facet-prev]`), nextBox = await box(phone, `${sheet} [data-option-facet-next]`)
    assert(prevBox.x > nextBox.x, 'the previous button should be on the right in Hebrew')
    await until(phone, `document.querySelectorAll('${sheet} [data-option-tile]').length === 2 && !document.querySelector('[data-option-cover]')`, 'the first phone property did not finish drawing')
    await until(phone, `(() => {
      const next = document.querySelector('${sheet} [data-option-facet-next]')
      const r = next?.getBoundingClientRect(), popup = next?.closest('${sheet}')
      const host = document.querySelector('[data-copy-sheet]')
      return r && Math.abs(popup.getBoundingClientRect().bottom - host.getBoundingClientRect().bottom) < 1
        && next.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })()`, 'the next property button was not reachable by touch')
    await tap('[data-option-facet-next]')
    await until(phone, `document.querySelector('${sheet} [data-option-facet-stepper]')?.textContent.includes('2 מתוך 2')`, 'the phone next button did not switch to the second property')
    await until(phone, `document.querySelectorAll('${sheet} [data-option-picture]').length === 3 && !document.querySelector('[data-option-cover]')`, 'the second phone property did not finish drawing')
    await tap('[data-option-facet-prev]')
    await until(phone, `document.querySelector('${sheet} [data-option-facet-stepper]')?.textContent.includes('1 מתוך 2')`, 'the phone previous button did not return to the first property')
  } finally { phone.close() }
  // A copy-only design has no useTweaks controls. The line still belongs in Tweaks,
  // including after the agent makes the chosen words the default in a new tab.
  proto(['add', 'wording', '--title', 'Wording', '--variants', 'A:Words'])
  writeFileSync(join(app, 'src/protos/wording/A.tsx'), `
import { useCopy } from '../../copy'
export default function Words() {
  const text = useCopy([
    { id: 'title', label: 'Title', options: ['News', 'Updates', 'Activity'] },
    { id: 'done', label: 'Action', options: ['Start', 'Go'], settled: true },
  ])
  return <main data-round="off" className="p-12"><h1 data-copy="title">{text.title}</h1>
    <button className="mt-8" data-copy="done">{text.done}</button></main>
}`)
  await registered('wording/A')
  for (const mobile of [false, true]) {
    const words = await openPage(`${local}wording/A`, mobile ? { phone: true, width: 390, height: 844 } : {})
    try {
      const dot = '[data-option-dot="copy:title"]'
      const panel = mobile ? '[data-options-sheet]' : '[data-options-pop]'
      const inspector = mobile ? '[data-tweaks-drawer]' : '[data-tweaks-pop]:not([hidden])'
      const eye = `${inspector} [data-tweak-marker="copy:title"]`
      const title = `window.__protoDesign()?.querySelector('[data-copy=title]')?.textContent`
      await until(words, `${dots} === 'copy:title'`, 'a settled line should stay quiet and a new one should be marked')
      await click(words, dot)
      await until(words, `!!document.querySelector('${panel} [data-option-tile="1"]:enabled')`, 'no wording tiles')
      await wait(350)
      await click(words, `${panel} [data-option-tile="1"]`)
      await until(words, `${title} === 'Updates' && !document.querySelector('${dot}')`, 'the words changed but their dot stayed')
      if (mobile) await click(words, '[data-options-keep]')
      else await words.key('Escape')
      await until(words, `!document.querySelector('${panel}')`, 'wording panel remained open')
      await words.run('location.reload()')
      await until(words, `${title} === 'Updates' && !!document.querySelector('[data-shoot=tweaks]') && !document.querySelector('${dot}')`, 'reloading lost the pick or its review')
      await click(words, mobile ? '[data-act=tweaks]' : '[data-bar] [data-act="open:tweaks"]')
      await until(words, `!!document.querySelector('${eye}') && !!document.querySelector('${inspector} [data-tweak-marker="copy:done"]')`, 'copy-only eyes missing')
      await wait(450)
      await click(words, eye)
      await until(words, `!!document.querySelector('${dot}')`, 'the eye did not restore a wording dot')
      await click(words, `${inspector} [data-tweak-option="Activity"]`)
      await until(words, `${title} === 'Activity' && !document.querySelector('${dot}') && document.querySelector('${inspector} [data-tweak-option="Activity"]')?.getAttribute('aria-pressed') === 'true'`, 'a second choice did not refresh Tweaks or hide the restored dot')
      await click(words, `${inspector} [data-tweak-reset="copy:title"]`)
      await until(words, `${title} === 'News' && !document.querySelector('${dot}')`, 'reset did not restore the original words quietly')
      if (!mobile) {
        await click(words, `${inspector} [data-tweak-option="Go"]`)
        const send = `${inspector} [data-tweak-send="copy:done"]`
        await until(words, `!!document.querySelector('${send}:enabled')`, 'no way to send a settled line from Tweaks')
        await click(words, send)
        await until(words, `!!document.querySelector('${send}:disabled') && !document.querySelector('[data-option-dot="copy:done"]')`, 'sending a line restored its dot')
        const inbox = proto(['inbox'], { stdout: true })
        assert(inbox.includes('Action (done): “Go”, option 2 of 2') && inbox.includes('action: copy'), 'Tweaks sent the wording as a design value')
      }
    } finally { words.close() }
  }

  proto(['add', 'quiet-chart', '--title', 'Chart', '--variants', 'A:Scrollable'])
  const chartPath = join(app, 'src/protos/quiet-chart', 'A.tsx')
  const chartDesign = `
import { useState } from 'react'
import { useTweaks } from '../../tweaks'
export default function Scrollable() {
  const [layout, setLayout] = useState('Spacious')
  const [labels, setLabels] = useState(true)
  useTweaks([
    { id: 'layout', kind: 'select', label: 'מרווח בין עמודות', value: layout,
      defaultValue: 'Spacious', options: ['Compact', 'Spacious'], set: setLayout, settled: true },
    { id: 'labels', kind: 'toggle', label: 'מספרים על העמודות', value: labels,
      defaultValue: true, set: setLabels, settled: true },
  ])
  return <main className="p-8" data-round="off" dir="ltr">
    <h1 className="mb-6 font-semibold">Steps this month</h1>
    <div data-tweak="layout labels" data-chart className="overflow-x-auto" aria-label="Chart">
      <div className={layout === 'Spacious' ? 'flex w-[1200px] gap-8' : 'flex w-[1000px] gap-4'}>
        {Array.from({ length: 16 }, (_, i) => <div key={i} className="grid h-32 min-w-12 place-items-center rounded-md bg-emerald-700 text-white">{labels ? i + 1 : null}</div>)}
      </div>
    </div>
    <div className="h-[1100px]" data-page-scroll />
  </main>
}`
  writeFileSync(chartPath, chartDesign)
  await registered('quiet-chart/A')
  const chart = await openPage(`${local}quiet-chart/A?lang=he`, { width: 390, height: 844, phone: true })
  try {
    const dot = '[data-option-dot="tweak:layout tweak:labels"]'
    const sheet = '[data-options-sheet]'
    const current = `${sheet} [data-option-tile][aria-pressed="true"]`
    const drawer = '[data-tweaks-drawer]'
    const eye = `${drawer} [data-tweak-marker="layout"]`
    const otherEye = `${drawer} [data-tweak-marker="labels"]`
    const dock = '[data-act="tweaks"]'
    const eyesSay = label => `[document.querySelector('${eye}'), document.querySelector('${otherEye}')].every(el => el?.getAttribute('aria-label') === '${label}')`
    const drawerSettled = `(() => {
      const el = document.querySelector('${eye}'), r = el?.getBoundingClientRect()
      return r && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) && !el.closest('${drawer}').getAnimations().length
    })()`
    const scroller = "window.__protoDesign()?.querySelector('[data-chart]')"
    const touch = async sel => {
      const b = await box(chart, sel)
      assert(b, `nothing to tap at ${sel}`)
      await chart.touch('touchStart', [[b.cx, b.cy]])
      await chart.touch('touchEnd', [])
    }
    await until(chart, `!!${scroller}`, 'the settled chart did not mount')
    assert(await chart.run(`!document.querySelector('${dot}')`), 'an authored settled control showed a dot')
    const b = await dbox(chart, '[data-chart]')
    const y = b.y + 18
    await chart.touch('touchStart', [[b.x + 150, y]])
    for (const offset of [130, 105, 80, 55, 30]) {
      await chart.touch('touchMove', [[b.x + offset, y]])
      await wait(35)
    }
    await chart.touch('touchEnd', [])
    await until(chart, `${scroller}.scrollLeft > 40 && !document.querySelector('${sheet}')`, 'a horizontal swipe on the settled chart did not scroll freely')
    await touch(dock)
    await until(chart, `document.querySelector('[data-tweak-option="Spacious"]')?.getAttribute('aria-pressed') === 'true'`, 'settled value is missing from Tweaks')
    await until(chart, eyesSay('הצגת נקודה על העיצוב'), 'the shared marker does not have a show action next to each tweak')
    await until(chart, drawerSettled, 'the eye is out of reach in the phone drawer')
    assert(await chart.run(`['${eye}', '${otherEye}'].every(selector => {
      const marker = document.querySelector(selector), label = document.getElementById(marker.getAttribute('aria-describedby'))
      return marker.getBoundingClientRect().left >= label.getBoundingClientRect().right
    })`), 'the Hebrew eyes must sit to the right of their tweak names')
    await touch(eye)
    await until(chart, `${eyesSay('הסתרת נקודה מהעיצוב')} && !!document.querySelector('${dot}')`, 'the eyes or the shared marker did not update')
    await touch(dock)
    await until(chart, `!document.querySelector('${drawer}')`, 'Tweaks did not close')
    await until(chart, `(() => {
      const button = document.querySelector('${dot}'), r = button?.getBoundingClientRect()
      return r && button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })()`, 'the restored marker was not reachable by touch')
    // At the wide option's end, drawing the narrower option clamps the chart's scroll position.
    const chartLimit = await chart.run(`(() => {
      const el = ${scroller}
      el.scrollLeft = el.scrollWidth
      return el.scrollLeft
    })()`)
    assert(chartLimit > 40, `the wide chart did not reach its scroll limit (${chartLimit}px)`)
    const chartEnd = await dbox(chart, '[data-chart]')
    await chart.touch('touchStart', [[chartEnd.x + chartEnd.w / 2, chartEnd.y + 18]])
    await chart.touch('touchEnd', [])
    await until(chart, `document.querySelector('${current}')?.dataset.optionTile === '1'`, 'tapping the scrolled chart did not open its retained choice')
    await until(chart, `(() => {
      const popup = document.querySelector('${sheet}'), host = document.querySelector('[data-copy-sheet]')
      return popup && Math.abs(popup.getBoundingClientRect().bottom - host.getBoundingClientRect().bottom) < 1
    })()`, 'the restored sheet did not settle')
    await until(chart, `!document.querySelector('[data-option-cover]') && document.querySelectorAll('${sheet} [data-option-picture]').length === 2`, 'drawing the narrower option closed the sheet')
    assert(await chart.run(`${scroller}.scrollLeft < ${chartLimit}`), 'drawing the narrow option did not clamp the chart scroll')
    await chart.run(`${scroller}.scrollLeft = 120`)
    const scrollBefore = await chart.run(`${scroller}.scrollLeft`)
    const exposed = await dbox(chart, '[data-chart]')
    await chart.touch('touchStart', [[exposed.x + 195, exposed.y + 18]])
    for (const offset of [170, 145, 120, 95, 70]) {
      await chart.touch('touchMove', [[exposed.x + offset, exposed.y + 18]])
      await wait(35)
    }
    await chart.touch('touchEnd', [])
    await until(chart, `!!document.querySelector('${sheet}') && ${scroller}.scrollLeft > ${scrollBefore} + 40`, 'the chart swipe should scroll with options open')
    const scrollSurface = await dbox(chart, '[data-page-scroll]')
    const fingerX = scrollSurface.x + 50, fingerY = scrollSurface.y + 55
    await chart.touch('touchStart', [[fingerX, fingerY]])
    await chart.touch('touchEnd', [])
    assert(await chart.run(`!!document.querySelector('${sheet}')`), 'an outside tap should keep reviewed options open')
    await chart.touch('touchStart', [[fingerX, fingerY]])
    for (const offset of [22, 44, 66, 88, 110]) {
      await chart.touch('touchMove', [[fingerX, fingerY - offset]])
      await wait(35)
    }
    await chart.touch('touchEnd', [])
    await until(chart, `window.__protoDesign().parentElement.scrollTop > 30 && !!document.querySelector('${sheet}')`, 'the page swipe should scroll with options open')
    await chart.key('Escape')
    await until(chart, `!document.querySelector('${sheet}')`, 'Escape should close options')
    await chart.run(`window.__protoDesign().parentElement.scrollTop = 0`)
    await touch(dock)
    await until(chart, drawerSettled, 'the phone drawer did not reopen')
    await touch(eye)
    await until(chart, `${eyesSay('הצגת נקודה על העיצוב')} && !document.querySelector('${dot}')`, 'the eyes could not hide the shared marker again')
    await touch(dock)
    const reordered = chartDesign.replace('settled: true', 'settled: false').replace("'Compact', 'Spacious'", "'Spacious', 'Compact'")
    writeFileSync(chartPath, reordered)
    await until(chart, `document.__prototypeComments.options.spots()[0]?.facets[0].options[0].value === 'Spacious'`, 'the reordered options did not load')
    assert(await chart.run(`!document.querySelector('${dot}')`), 'reordering existing alternatives unhid the marker')
    writeFileSync(chartPath, reordered.replace("'Spacious', 'Compact'", "'Spacious', 'Compact', 'Wide'"))
    await until(chart, `!!document.querySelector('${dot}')`, 'new options on the chart did not bring its marker back')
  } finally { chart.close() }
  const conditional = await openPage(`${local}options-check/C`)
  try {
    const chosen = name => `window.__protoDesign()?.querySelector('[data-link="${name}"]')`
    const send = `document.querySelector('[data-options-tray] [data-options-send]')`
    const one = `document.__prototypeComments.options.pending().map(p => p.facet.id).join(',') === 'link'`
    const step = '[data-tweak-body] [data-tweak=link] [data-tweak-step=next]'
    await until(conditional, `!!document.querySelector('[data-option-dot="tweak:link"]')`, 'the conditional marker did not mount')
    await click(conditional, '[data-bar] [data-act="open:tweaks"]')
    await until(conditional, `!!document.querySelector('${step}')?.offsetWidth`, 'no layout stepper')
    await click(conditional, step)
    await until(conditional, `${chosen('Inline link')} && ${one} && !!${send}`, 'marked choice missing')
    await click(conditional, step)
    await until(conditional, `${chosen('Clickable title')} && ${one} && !!${send}?.offsetWidth && !document.querySelector('[data-option-dot]')`, 'replacing the marked element lost Send')
    await conditional.key('Escape')
    await until(conditional, `document.querySelector('[data-options-tray]')?.textContent.includes('Clickable title')`, 'the tray lost the choice label')
    const slash = type => conditional.run(`document.dispatchEvent(new KeyboardEvent('${type}', { code: 'Backslash', bubbles: true }))`)
    await slash('keydown')
    await until(conditional, `${chosen('Compact button')} && ${one}`, 'Original lost the pending choice when the marker returned')
    await slash('keyup')
    await until(conditional, `${chosen('Clickable title')} && ${one}`, 'Original did not restore the layout')
    const change = (id, value) => conditional.run(`window.__proto.tweaks.change(window.__protoDesign(), '${id}', ${JSON.stringify(value)})`)
    await change('link', 'Compact button')
    await until(conditional, `${chosen('Compact button')} && !${send}`, 'reset did not clear Send')
    await change('online', true)
    await until(conditional, `window.__protoDesign()?.querySelector('[data-online=true]') && !${send}`, 'preview state asked for approval')
    await change('state', 'Loading')
    await until(conditional, `window.__protoDesign()?.querySelector('[data-state=Loading]') && !${send}`, 'an unmarked legacy simulation asked for approval')
    await change('layout', 'Narrow')
    await until(conditional, `document.querySelector('[data-options-tray]')?.textContent.includes('Narrow') && !!${send}`, 'an explicit design choice needed a previous marker')
    await change('layout', 'Wide')
    await until(conditional, `window.__protoDesign()?.querySelector('[data-layout=Wide]') && !${send}`, 'resetting a hidden choice left Send')
    await change('link', 'Clickable title')
    await until(conditional, `${chosen('Clickable title')} && ${one} && !!${send}?.offsetWidth`, 'no Send while the preview hides the target')
    await wait(650)
    await click(conditional, '[data-options-tray] [data-options-send]')
    await until(conditional, `!!document.querySelector('[data-options-sending]') && !${send}`, 'the unmounted choice did not send')
    const inbox = proto(['inbox'], { stdout: true })
    assert(inbox.includes('Project link (useTweaks link): “Clickable title”, option 3 of 4') && !/useTweaks (online|state|layout)\)/.test(inbox), 'Send did not deliver just the layout')
    // A legacy animation has never had a marker or metadata. Its own Send is explicit:
    // it cannot invite a round, pick up the simulated state or submit another pending field.
    await change('layout', 'Narrow')
    await click(conditional, '[data-bar] [data-act="open:tweaks"]')
    const row = '[data-tweak-body] [data-tweak=motion]'
    const direct = `${row} [data-tweak-send=motion]`
    await until(conditional, `!!document.querySelector('${row}')?.offsetWidth`, 'missing motion controls')
    assert(await conditional.run(`!document.querySelector('[data-tweak-send=online], ${direct}')`), 'a preview or a default offered Send')
    for (const expected of ['Rise', 'Slide', 'Cascade']) {
      await click(conditional, `${row} [data-tweak-step=next]`)
      await until(conditional, `!!window.__protoDesign()?.querySelector('[data-motion=${expected}]') && document.querySelector('${row}').textContent.includes('${expected}')`, `stepper did not show ${expected}`)
    }
    const pending = `document.__prototypeComments.options.pending().map(p => p.facet.id).join(',')`
    await until(conditional, `!!document.querySelector('${direct}:enabled')?.offsetWidth && ${pending} === 'layout'`, 'an unmarked choice had no direct Send or changed the tray')
    await click(conditional, direct)
    await until(conditional, `document.querySelector('${direct}:disabled')?.textContent.includes('Sent') && ${pending} === 'layout'`, 'single send lost the other pending choice or revived a sent one')
    const single = proto(['inbox'], { stdout: true })
    assert(single.includes('Title animation (useTweaks motion): “Cascade”, option 4 of 6') && !/useTweaks (online|state|layout)\)/.test(single), 'single Send delivered the wrong choices')
    await change('motion', 'FADE')
    await until(conditional, `!!document.querySelector('${direct}:enabled')`, 'a choice differing from the default only by case could not be sent')
    await click(conditional, `${row} [data-tweak-reset=motion]`)
    await until(conditional, `!document.querySelector('${direct}')`, 'Reset left the direct action')
    await change('accent', '#123456')
    const color = '[data-tweak-body] [data-tweak-send=accent]'
    await until(conditional, `!!document.querySelector('${color}:enabled')`, 'custom color with no presets has no Send')
    await conditional.run(`document.querySelector('${color}').click()`)
    await until(conditional, `document.querySelector('${color}:disabled')?.textContent.includes('Sent')`, 'custom color did not send')
    const custom = proto(['inbox'], { stdout: true })
    assert(custom.includes('Custom accent (useTweaks accent): “#123456”') && !custom.includes('option 0 of'), 'incorrect custom color in inbox')
    await change('layout', 'Wide')
    await change('online', false)
    await until(conditional, `!!window.__protoDesign()?.querySelector('[data-online=false]') && !${send}`, 'preview changed a sent choice')
  } finally { conditional.close() }
  console.log('OK: options in place')
}
