// Sketch mode in a real browser (app/shell/sketch/): open it from a variant's menu, drag a knob out
// of the panel that clips it, resize it, copy it, hide the meter, recolor, reload and get the draft
// back, cancel to the variant exactly as it was, and send: the request carries the sketch and both
// pictures. Run alone with `node .github/smoke.mjs --sketch-only`.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DESIGN = `import { useEffect, useRef } from 'react'
function Knob({ label }: { label: string }) {
  return <div className="knob" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
    <svg width="56" height="56" viewBox="0 0 56 56"><circle cx="28" cy="28" r="24" fill="#1f2430" stroke="#3a4152" strokeWidth="2" /><line x1="28" y1="28" x2="28" y2="10" stroke="#e8b04a" strokeWidth="3" /></svg>
    <span style={{ fontSize: 11, color: '#9aa3b5' }}>{label}</span>
  </div>
}
function Meter() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => { const c = ref.current!.getContext('2d')!; c.fillStyle = '#3fbf7f'; c.fillRect(0, 40, 18, 80) }, [])
  return <canvas className="meter" ref={ref} width={18} height={120} />
}
export default function Panel() {
  return <div style={{ minHeight: '100%', background: '#0c0e13', color: '#e6e9ef', padding: 32 }}>
    <h1 style={{ margin: 0, fontSize: 22 }}>NOVA</h1>
    <div style={{ marginTop: 24, display: 'flex', gap: 24 }}>
      <section className="osc" style={{ background: '#151922', borderRadius: 12, padding: 20, overflow: 'hidden' }}>
        <div style={{ display: 'flex', gap: 20 }}><Knob label="PITCH" /><Knob label="DETUNE" /></div>
      </section>
      <section style={{ background: '#151922', borderRadius: 12, padding: 20 }}><Meter /></section>
    </div>
  </div>
}
`

export async function sketchSmoke({ proto, app, local, openPage, evidence }) {
  mkdirSync(evidence, { recursive: true })
  proto(['add', 'sketchy', '--title', 'Synth', '--variants', 'A:Panel'])
  writeFileSync(join(app, 'src/protos/sketchy/A.tsx'), DESIGN)
  proto(['done', 'sketchy/A'])
  const page = await openPage(`${local}sketchy/A`, { width: 1280, height: 800, errors: true })
  const wait = `const wait = async f => { for (let i = 0; i < 160; i++) { const r = f(); if (r) return r; await new Promise(r => setTimeout(r, 60)) } throw new Error('Sketch condition timed out') }`
  const run = async code => {
    const r = await page.run(`(async () => { ${wait}; try { return { value: await (async () => { ${code} })() } } catch (e) { return { error: e.message } } })()`)
    assert(r && !r.error, r?.error || page.errors().join('\n'))
    return r.value
  }
  // Where a design element is drawn on the page, a device view's frame included.
  const boxOf = sel => run(`
    const c = document.__prototypeComments, m = await wait(() => c.mount())
    const el = await wait(() => m.querySelector(${JSON.stringify(sel)}))
    const r = el.getBoundingClientRect(), f = m.ownerDocument !== document ? m.ownerDocument.defaultView.frameElement : null
    if (!f) return { x: r.left, y: r.top, w: r.width, h: r.height }
    const o = f.getBoundingClientRect(), k = o.width / f.offsetWidth
    return { x: o.left + r.left * k, y: o.top + r.top * k, w: r.width * k, h: r.height * k }`)
  const sketch = () => run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => ({ id: i.id, kind: i.kind, text: i.el.text, to: i.to, colors: i.colors }))`)
  try {
    // Opened from the variant's menu.
    // Each step is also kept as a picture in the evidence folder (the PR's screenshots and recording).
    const shot = name => page.screenshot(join(evidence, `sketch-${name}.png`))
    await run(`(await wait(() => document.querySelector('[data-bar] [data-decide-btn]'))).click()
      await wait(() => document.querySelector('[role=menu] [role=menuitem]'))`)
    await shot('1-menu')
    await run(`(await wait(() => document.querySelector('[data-request-extra="sketch"]'))).click()
      await wait(() => document.querySelector('[data-sketch-bar]'))`)
    await shot('2-open')
    // Drag the first knob's dial out of the panel that clips it: it shows where it was dropped.
    const k = await boxOf('.knob svg')
    await page.drag([k.x + k.w / 2, k.y + k.h / 2], [k.x + k.w / 2 + 420, k.y + k.h / 2 + 260])
    await shot('3-moved')
    let items = await sketch()
    assert.equal(items.length, 1)
    assert.equal(items[0].kind, 'move')
    assert.ok(items[0].to.x > 300, JSON.stringify(items[0]))
    assert.equal(await run(`const m = document.__prototypeComments.mount(); return [m.querySelectorAll('[data-sketch-layer] > *').length, !!m.querySelector('[data-sketch-hidden] circle, svg[data-sketch-hidden]')]`).then(JSON.stringify), '[1,true]')
    // Resize from the corner: the knob (an SVG part is picked as the element drawing it) keeps its proportions.
    const was = items[0].to
    const h = await run(`const r = document.querySelector('[data-sketch-handle=se]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }`)
    await page.drag([h.x, h.y], [h.x + 40, h.y + 10])
    await shot('4-resized')
    items = await sketch()
    assert.ok(items[0].to.w > was.w * 1.2 && Math.abs(items[0].to.w / items[0].to.h - was.w / was.h) < 0.02, JSON.stringify([was, items[0].to]))
    // Copy it, hide the meter, recolor the dial's line.
    await page.key('d', ['Control'])
    const meter = await boxOf('.meter')
    await page.press(meter.x + meter.w / 2, meter.y + meter.h / 2)
    await run(`(await wait(() => document.querySelector('[data-sketch-act=hide]:not([disabled])'))).click()`)
    await run(`const c = document.__prototypeComments.sketch; c.select({ item: 's1' }); c.recolor('#e8b04a', '#4ac1e8')`)
    items = await sketch()
    assert.deepEqual(items.map(i => i.kind).sort(), ['copy', 'hide', 'move'])
    assert.deepEqual(items.find(i => i.kind === 'move').colors, [{ from: '#e8b04a', to: '#4ac1e8' }])
    await shot('5-edited')
    // Reload: the draft comes back.
    await run(`location.reload()`).catch(() => {})
    await run(`await wait(() => document.__prototypeComments?.mount()); document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    assert.equal((await sketch()).length, 3)
    // Cancel: the variant is as it was, and the draft is gone.
    assert.equal(await run(`const c = document.__prototypeComments; c.sketch.cancel(); const m = c.mount()
      return JSON.stringify([!!m.querySelector('[data-sketch-layer]'), m.ownerDocument.querySelectorAll('[data-sketch-hidden]').length, Object.keys(localStorage).filter(k => k.startsWith('proto-sketch:')).length])`), '[false,0,0]')
    // A moved group is one thing; a double-click goes in and takes one part of it out.
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    const osc = await boxOf('.osc'), dial = await boxOf('.knob svg')
    await page.drag([osc.x + 6, osc.y + 6], [osc.x + 6, osc.y + 306])
    items = await sketch()
    assert.deepEqual(items.map(i => i.kind), ['move'], JSON.stringify(items))
    const g = { x: osc.x, y: osc.y + 300 }, dx = dial.x + dial.w / 2 - osc.x, dy = dial.y + dial.h / 2 - osc.y
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, g.x + dx, g.y + dy, { clickCount, buttons: type === 'mousePressed' ? 1 : 0 })
    assert.equal(await run(`const s = document.__prototypeComments.sketch.get().sel; await wait(() => document.querySelector('[data-sketch-group]')); return s && 'el' in s ? s.inside : 'none'`), items[0].id)
    await shot('9-inside')
    await page.drag([g.x + dx, g.y + dy], [g.x + dx + 300, g.y + dy])
    items = await sketch()
    assert.equal(items.length, 2, JSON.stringify(items))
    assert.ok(items[1].to.x > items[0].to.x + items[0].to.w, 'the part is outside its group now')
    assert.equal(await run(`const m = document.__prototypeComments.mount(); return m.querySelector('[data-sketch-item="s1"]').querySelectorAll('[style*="visibility: hidden"]').length > 0`), true, 'the group picture leaves its spot empty')
    await shot('10-part-out')
    await run(`document.__prototypeComments.sketch.cancel()`)

    // Again, and send: one request with the sketch and both pictures.
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A')`)
    const k2 = await boxOf('.knob svg')
    await page.drag([k2.x + k2.w / 2, k2.y + k2.h / 2], [k2.x + k2.w / 2 + 300, k2.y + k2.h / 2 + 200])
    await run(`(await wait(() => document.querySelector('[data-sketch-build]:not([disabled])'))).click()
      await wait(() => document.querySelector('[data-sketch-send]'))`)
    await shot('6-note')
    await run(`document.querySelector('[data-sketch-send]').click()
      await wait(() => document.querySelector('[data-sketch] [role=status]'))`)
    await shot('7-sent')
    const inbox = proto(['inbox'])
    assert.match(inbox, /action: sketch/)
    assert.match(inbox, /\(before\.png\)[\s\S]*\(after\.png\)/)
    assert.match(proto(['sketch', 'sketchy/A', '--request', inbox.match(/^batch (\S+)/m)[1] + '/1']), /s1 <(?:Knob|svg)>/)
    // The page follows the new copy; back on #1, its menu says it is requested until it is answered.
    await run(`location.href = ${JSON.stringify(`${local}sketchy/A`)}`).catch(() => {})
    await run(`await wait(() => document.__prototypeComments?.mount()?.dataset.route === 'sketchy/A')
      ;(await wait(() => document.querySelector('[data-bar] [data-decide-btn]'))).click()
      await wait(() => document.querySelector('[data-request-extra="sketch"][disabled]'))`)
    await shot('8-requested')
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    // The canvas still pans with the middle button and zooms with Ctrl + wheel while sketching.
    const frameAt = () => run(`const r = document.querySelector('[data-view] iframe').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]`)
    const z0 = (await frameAt())[2]
    await page.mouse('mouseWheel', 640, 420, { deltaX: 0, deltaY: -240, modifiers: 2 })
    await run(`await wait(() => true)`)
    const z1 = (await frameAt())[2]
    assert.ok(z1 > z0 * 1.05, `Ctrl + wheel zooms: ${z0} -> ${z1}`)
    const f0 = await frameAt()
    await page.mouse('mouseMoved', 900, 600, { button: 'none' })
    await page.mouse('mousePressed', 900, 600, { button: 'middle', buttons: 4, clickCount: 1 })
    for (let i = 1; i <= 6; i++) await page.mouse('mouseMoved', 900 - 20 * i, 600 - 10 * i, { button: 'middle', buttons: 4 })
    await page.mouse('mouseReleased', 780, 540, { button: 'middle', clickCount: 1 })
    const f1 = await frameAt()
    assert.ok(Math.abs(f1[0] - f0[0] + 120) <= 2 && Math.abs(f1[1] - f0[1] + 60) <= 2, `the middle button drags the canvas: ${f0} -> ${f1}`)
    assert.equal(await run(`return document.__prototypeComments.sketch.get().on`), true, 'panning and zooming stay in sketch mode')
    console.log('OK: sketch mode')
  } finally { page.close() }
}
