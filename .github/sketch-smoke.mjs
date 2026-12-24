// Sketch mode in a real browser (app/shell/sketch/): open it from a variant's menu, drag a knob out
// of the panel that clips it, resize it, copy it, hide the meter, recolor, reload and get the draft
// back, cancel to the variant exactly as it was, and send: the request carries the sketch and both
// pictures. Run alone with `node .github/smoke.mjs --sketch-only`.
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DESIGN = `import { useEffect, useRef, useState } from 'react'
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
// A level drawn as a gradient, as a real meter is.
function Level() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!.getContext('2d')!, g = c.createLinearGradient(0, 60, 0, 0)
    g.addColorStop(0, '#3fbf7f'); g.addColorStop(0.7, '#e8b04a'); g.addColorStop(1, '#e05a4a')
    c.fillStyle = g; c.fillRect(0, 0, 18, 60)
  }, [])
  return <canvas className="level" ref={ref} width={18} height={60} />
}
// A part that runs: a readout and a dot that move, and a spinner, in a drawing with parts of its own.
function Scope() {
  const [n, setN] = useState(0), raw = useRef<HTMLSpanElement>(null)
  useEffect(() => { const t = setInterval(() => setN(v => v + 1), 50); return () => clearInterval(t) }, [])
  // A readout a script writes whole, as many meters do.
  useEffect(() => { raw.current!.textContent = (n / 10).toFixed(1) + ' dB' }, [n])
  return <div className="scope" style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
    <svg className="plot" width="160" height="80" viewBox="0 0 160 80">
      <rect width="160" height="80" fill="#151922" />
      <circle className="dot" cx={20 + (n % 100)} cy="40" r="6" fill="#e8b04a" />
      <rect className="tab" x="114" y="3" width="44" height="20" rx="4" fill="#1b2030" />
      <rect className="hit" x="110" y="0" width="50" height="26" fill="none" />
      <g className="flag"><rect x="120" y="6" width="34" height="14" rx="3" fill="#2a3040" /><text x="124" y="17" fontSize="10" fill="#e6e9ef">GAIN</text></g>
    </svg>
    <span className="count" style={{ fontSize: 12 }}>{n}</span>
    <span className="raw" ref={raw} style={{ fontSize: 12 }} />
    <div className="spin" style={{ width: 12, height: 12, borderRadius: 6, border: '2px solid #7c5cff', borderTopColor: 'transparent', animation: 'spin 1s linear infinite' }} />
  </div>
}
const CSS = '@keyframes spin{to{transform:rotate(360deg)}}'
  + '.thumb{-webkit-appearance:none;appearance:none;height:6px;background:#2a3040;border-radius:3px}'
  + '.thumb::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;border-radius:7px;background:#e05a4a}'
  + '.tag::before{content:"";display:inline-block;width:10px;height:10px;margin-right:6px;background:#7c5cff}'
export default function Panel() {
  return <div style={{ minHeight: '100%', background: '#0c0e13', color: '#e6e9ef', padding: 32 }}>
    <h1 style={{ margin: 0, fontSize: 22 }}>NOVA</h1>
    <div style={{ marginTop: 24, display: 'flex', gap: 24 }}>
      <section className="osc" style={{ background: '#151922', borderRadius: 12, padding: 20, overflow: 'hidden' }}>
        <div style={{ display: 'flex', gap: 20, marginTop: 8 }}><Knob label="PITCH" /><Knob label="DETUNE" /></div>
      </section>
      <section style={{ background: '#151922', borderRadius: 12, padding: 20 }}><Meter /></section>
      <Scope />
    </div>
    <div style={{ marginTop: 360, display: 'flex', gap: 24, alignItems: 'center' }}>
      <input className="fad" type="range" defaultValue={60} style={{ accentColor: '#e8b04a' }} />
      <div className="grad" style={{ width: 120, height: 14, borderRadius: 7, background: 'linear-gradient(90deg, #3fbf7f, #e05a4a)' }} />
      <input className="auto" type="range" defaultValue={30} />
      <input className="thumb" type="range" defaultValue={50} />
      <span className="tag" style={{ fontSize: 12, color: 'oklch(0.72 0.17 150)' }}>LIVE</span>
      <Level />
    </div>
    <style dangerouslySetInnerHTML={{ __html: CSS }} />
  </div>
}
`

async function sketchHebrew({ local, openPage, evidence }) {
  const page = await openPage(`${local}sketchy/A?lang=he`, { width: 1280, height: 800, errors: true })
  try {
    const point = await page.run(`(async () => {
      const comments = () => document.__prototypeComments
      for (let n = 0; n < 160 && !comments()?.mount()?.querySelector('.meter'); n++) await new Promise(r => setTimeout(r, 60))
      const m = comments().mount()
      comments().sketch.start('sketchy', 'A')
      const r = m.querySelector('.meter').getBoundingClientRect(), f = m.ownerDocument.defaultView.frameElement
      if (!f) return [r.left + r.width / 2, r.top + r.height / 2]
      const o = f.getBoundingClientRect(), k = o.width / f.offsetWidth
      return [o.left + (r.left + r.width / 2) * k, o.top + (r.top + r.height / 2) * k]
    })()`)
    assert.ok(point, page.errors().join('\n') || 'the Hebrew artboard mounted')
    await page.press(...point)
    const labels = await page.run(`(() => {
      const hide = document.querySelector('[data-sketch-selection-bar] [data-sketch-act=hide]')
      return [hide.getAttribute('aria-label'), hide.title]
    })()`)
    assert.deepEqual(labels, ['להסתיר', 'להסתיר (Delete)'])
    await page.key('Delete')
    await page.screenshot(join(evidence, 'sketch-he-hidden.png'))
    await page.run(`document.querySelector('[data-sketch-menu=tools]').click()`)
    assert.equal(await page.run(`document.querySelector('[data-sketch-restore]')?.textContent`), 'מוסתר אחד')
    await page.key('Escape')
    await page.run('document.__prototypeComments.sketch.done()')
    await page.screenshot(join(evidence, 'sketch-he-kept.png'))
    assert.equal(await page.run("document.querySelector('[data-sketch-edit]').textContent"), 'ערוך את הסקיצה')
  } finally { page.close() }
}

// The cases from the review of the copy and color fixes (Dananz/prototype-skill#281), on a design of
// their own so nothing above moves: a part deleted from a copy, a row taken out of a copy, a color
// picked after a pick that ended with no change, a static card with a badge placed from outside it,
// a part read while its element has `transition: all`, and a picture of one with a transition by class.
const REVIEW = `export default function Card() {
  return <div style={{ minHeight: '100%', background: '#0c0e13', color: '#e6e9ef', padding: 32 }}>
    <section className="pane" style={{ background: '#151922', padding: 16, width: 260 }}>
      <div className="row" style={{ display: 'flex', gap: 12, background: '#1b2030', padding: 8 }}>
        <div className="kn a" style={{ width: 40, height: 40, background: '#e8b04a' }} />
        <div className="kn b" style={{ width: 40, height: 40, background: '#3fbf7f' }} />
      </div>
    </section>
    <div style={{ display: 'flex', gap: 24, marginTop: 24 }}>
      <div className="sw x" style={{ width: 60, height: 40, background: '#224466' }} />
      <div className="sw y" style={{ width: 60, height: 40, background: '#664422' }} />
      <div className="sw z slow" style={{ width: 60, height: 40, background: '#446622' }} />
    </div>
    <style>{'.slow{transition:all 400ms}'}</style>
    <div className="frame" style={{ position: 'relative', marginTop: 24, padding: 40, width: 400, height: 120 }}>
      <div className="card" style={{ marginLeft: 300, width: 80, height: 80, background: '#2a3040' }}>
        <span className="badge" style={{ position: 'absolute', left: 368, top: 68, width: 16, height: 16, background: '#e05a4a', transform: 'translate(-50%, -50%)' }} />
      </div>
    </div>
    <div className="fade" style={{ transition: 'all 400ms', marginTop: 24, background: '#1b2030', padding: 12, width: 200 }}>
      <div className="label" style={{ transition: 'all 400ms', background: '#2a3040', padding: 6 }}><span className="word">HELLO</span></div>
    </div>
  </div>
}
`

async function sketchReview({ proto, app, local, openPage }) {
  proto(['add', 'review', '--title', 'Review', '--variants', 'A:Card'])
  writeFileSync(join(app, 'src/protos/review/A.tsx'), REVIEW)
  proto(['done', 'review/A'])
  const page = await openPage(`${local}review/A`, { width: 1280, height: 800, errors: true })
  const wait = `const wait = async f => { for (let i = 0; i < 160; i++) { const r = f(); if (r) return r; await new Promise(r => setTimeout(r, 60)) } throw new Error('Sketch condition timed out') }`
  const run = async code => {
    const r = await page.run(`(async () => { ${wait}; try { return { value: await (async () => { ${code} })() } } catch (e) { return { error: e.message } } })()`)
    assert(r && !r.error, r?.error || page.errors().join('\n'))
    return r.value
  }
  const boxOf = sel => run(`
    const c = document.__prototypeComments, m = await wait(() => c.mount())
    const el = await wait(() => m.querySelector(${JSON.stringify(sel)}))
    const r = el.getBoundingClientRect(), f = m.ownerDocument !== document ? m.ownerDocument.defaultView.frameElement : null
    if (!f) return { x: r.left, y: r.top, w: r.width, h: r.height }
    const o = f.getBoundingClientRect(), k = o.width / f.offsetWidth
    return { x: o.left + r.left * k, y: o.top + r.top * k, w: r.width * k, h: r.height * k }`)
  const dbl = async (x, y) => { for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, x, y, { clickCount, buttons: type === 'mousePressed' ? 1 : 0 }) }
  const items = () => run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => ({ id: i.id, kind: i.kind, sel: i.el.selector, text: i.el.text, in: i.in, holes: (i.holes ?? []).map(h => h.selector), colors: i.colors }))`)
  const restart = () => run(`const k = document.__prototypeComments.sketch; k.cancel(); k.start('review', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
  const fails = []
  // Each case runs on its own, so one that fails does not hide the others.
  const check = async (name, body) => { try { await restart(); await body() } catch (e) { fails.push(`${name}: ${e.message.split("\n")[0]}`) } }
  try {
    await check("copy parts", async () => {
    // 1. Deleting a part inside a copy takes it out of the copy only: the original keeps it.
    const pane = await boxOf('.pane')
    await page.press(pane.x + 6, pane.y + 6)
    await page.key('d', ['Control'])
    let list = await items()
    const copy = list.find(i => i.kind === 'copy')
    assert.ok(copy, JSON.stringify(list))
    const a = await boxOf(`[data-sketch-item="${copy.id}"] .kn.a`)
    await dbl(a.x + a.w / 2, a.y + a.h / 2)
    const aSel = await run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'el' in s ? [s.inside, s.el.selector] : JSON.stringify(s)`)
    assert.equal(aSel[0], copy.id, 'a double-click goes into the copy: ' + JSON.stringify(aSel))
    await page.key('Delete')
    list = await items()
    assert.equal(list.filter(i => i.kind === 'hide').length, 0, 'deleting a part of a copy hides nothing in the design: ' + JSON.stringify(list))
    assert.deepEqual(list.find(i => i.id === copy.id).holes, [aSel[1]], 'the copy leaves the deleted part empty')
    assert.equal(list.length, 2, 'only the pane and its copy: ' + JSON.stringify(list))
    // 2. A part taken out of the copy and kept, then the row around it taken out: the row keeps the
    // deleted part empty, and the kept part moves with the row.
    const b = await boxOf(`[data-sketch-item="${copy.id}"] .kn.b`)
    await dbl(b.x + b.w / 2, b.y + b.h / 2)
    await page.key('ArrowRight')
    await page.key('Escape')
    const row = await boxOf(`[data-sketch-item="${copy.id}"] .row`)
    await dbl(row.x + 4, row.y + 4)
    assert.match(await run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'el' in s ? s.el.selector : JSON.stringify(s)`), /div/, 'the row is picked')
    await page.key('ArrowRight')
    list = await items()
    const rowItem = list.find(i => i.kind === 'copy' && i.in === copy.id && i.holes.includes(aSel[1]))
    assert.ok(rowItem, 'the row taken out of the copy keeps the deleted part empty: ' + JSON.stringify(list))
    const kept = list.find(i => i.kind === 'copy' && i.sel !== rowItem.sel && i.in && i.id !== rowItem.id)
    assert.equal(kept?.in, rowItem.id, 'the part kept from the copy moves with the row now: ' + JSON.stringify(list))
    assert.equal(await run(`return document.__prototypeComments.mount().querySelector('[data-sketch-item="${rowItem.id}"]').querySelectorAll('[style*="visibility: hidden"]').length >= 2`), true, "the row's picture leaves both parts' spots empty")
    })
    await check("color", async () => {
    // 3. A pick that ends with no change event (back to the color it opened with) leaves the next
    // pick, on another element, on that element, and adds no undo step of its own.
    const x = await boxOf('.sw.x'), y = await boxOf('.sw.y')
    await page.press(x.x + x.w / 2, x.y + x.h / 2)
    const past0 = await run(`return document.__prototypeComments.sketch.get().h.past.length`)
    await run(`const k = document.__prototypeComments.sketch; k.recolorLive('#224466', '#ff0000'); await new Promise(requestAnimationFrame); k.recolorLive('#224466', '#224466'); await new Promise(requestAnimationFrame)`)
    await page.press(y.x + y.w / 2, y.y + y.h / 2)
    const ySel = await run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'el' in s ? s.el.selector : JSON.stringify(s)`)
    await run(`const k = document.__prototypeComments.sketch; k.recolorLive('#664422', '#00ff00'); await new Promise(requestAnimationFrame); k.recolorEnd()`)
    const list = await items()
    assert.deepEqual(list.map(i => [i.sel, i.colors]), [[ySel, [{ from: '#664422', to: '#00ff00' }]]], 'the color is on the element picked: ' + JSON.stringify(list))
    assert.equal(await run(`return document.__prototypeComments.sketch.get().h.past.length`), past0 + 1, 'one undo step, for the color that changed')
    })
    await check("badge", async () => {
    // 4. A static card whose badge is placed by a box outside it: the picture keeps the badge where it is on the card.
    const card = await boxOf('.card')
    await page.press(card.x + 8, card.y + 8)
    await page.key('ArrowRight')
    const off = await run(`const m = document.__prototypeComments.mount(), k = document.__prototypeComments.sketch, id = k.get().h.now.items[0].id
      const d = (p, c) => { const a = p.getBoundingClientRect(), b = c.getBoundingClientRect(); return [Math.round(b.left - a.left), Math.round(b.top - a.top)] }
      const pic = m.querySelector('[data-sketch-item="' + id + '"]')
      return [d(m.querySelector('.card:not([data-sketch-item] *)'), m.querySelector('.badge:not([data-sketch-item] *)')), d(pic.querySelector('.card'), pic.querySelector('.badge'))]`)
    assert.deepEqual(off[1], off[0], 'the badge sits where it does on the card: ' + JSON.stringify(off))
    })
    await check("picture transition", async () => {
    // A transition set by a class would apply to the picture too (it keeps its classes).
    const z = await boxOf('.sw.z')
    await page.press(z.x + z.w / 2, z.y + z.h / 2)
    await page.key('ArrowRight')
    assert.equal(await run(`const id = document.__prototypeComments.sketch.get().h.now.items[0].id; return getComputedStyle(document.__prototypeComments.mount().querySelector('[data-sketch-item="' + id + '"] .slow')).transitionDuration`), '0s', 'the picture has no transition')
    })
    await check("transition", async () => {
    // 5. With \`transition: all\`, a lifted element hides at once, and a part picked in it has its text.
    const fade = await boxOf('.fade')
    await page.press(fade.x + 4, fade.y + 4)
    await page.key('ArrowRight')
    assert.equal(await run(`return getComputedStyle(document.__prototypeComments.mount().querySelector('.fade:not([data-sketch-item] *)')).visibility`), 'hidden', 'the lifted element is hidden at once')
    const label = await run(`const k = document.__prototypeComments.sketch, id = k.get().h.now.items[0].id, m = document.__prototypeComments.mount(), r = m.querySelector('[data-sketch-item="' + id + '"] .label').getBoundingClientRect(), f = m.ownerDocument.defaultView.frameElement, o = f.getBoundingClientRect(), z = o.width / f.offsetWidth
      return { x: o.left + (r.left + 3) * z, y: o.top + (r.top + 3) * z }`)
    await dbl(label.x, label.y)
    assert.equal(await run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'el' in s ? s.el.text : JSON.stringify(s)`), 'HELLO', 'a part picked in it reads its text')
    assert.equal(await run(`return getComputedStyle(document.__prototypeComments.mount().querySelector('.fade:not([data-sketch-item] *)')).visibility`), 'hidden', 'and the element stays hidden')
    })
    await run(`document.__prototypeComments.sketch.cancel()`)
    assert.deepEqual(fails, [], "review cases")
  } finally { page.close() }
}

export async function sketchSmoke({ proto, app, local, openPage, evidence }) {
  mkdirSync(evidence, { recursive: true })
  proto(['add', 'sketchy', '--title', 'Synth', '--variants', 'A:Panel'])
  writeFileSync(join(app, 'src/protos/sketchy/A.tsx'), DESIGN)
  proto(['done', 'sketchy/A'])
  await sketchHebrew({ local, openPage, evidence })
  await sketchReview({ proto, app, local, openPage })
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
  const sketch = () => run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => ({ id: i.id, kind: i.kind, text: i.el.text, to: i.to, colors: i.colors, in: i.in, set: i.set }))`)
  try {
    // Opened from the variant's menu.
    // Each step is also kept as a picture in the evidence folder (the PR's screenshots and recording).
    const shot = name => page.screenshot(join(evidence, `sketch-${name}.png`))
    await run(`(await wait(() => document.querySelector('[data-bar] [data-decide-btn]'))).click()
      ;(await wait(() => document.querySelector('[data-group=ask]'))).click()
      await wait(() => document.querySelector('[data-submenu=ask]'))`)
    await shot('1-menu')
    await run(`(await wait(() => document.querySelector('[data-request-extra="sketch"]'))).click()
      await wait(() => document.querySelector('[data-sketch-bar]'))`)
    await shot('2-open')
    assert.equal(await run(`return !!document.querySelector('[data-sketch-selection-bar]')`), false)
    const toolbarMeter = await boxOf('.meter')
    await page.press(toolbarMeter.x + toolbarMeter.w / 2, toolbarMeter.y + 10)
    assert.ok(await run(`return !!document.querySelector('[data-sketch-selection-bar] [data-sketch-act=duplicate]')`))
    await run(`document.querySelector('[data-sketch-menu=arrange]').click(); await wait(() => document.querySelector('[data-sketch-menu=arrange][aria-expanded=true]'))`)
    await page.key('Escape')
    assert.deepEqual(await run(`return [!!document.querySelector('[data-sketch-selection-bar]'), document.querySelector('[data-sketch-menu=arrange]').getAttribute('aria-expanded')]`), [true, 'false'])
    await run(`document.__prototypeComments.sketch.select(null)`)
    // With nothing moving, geometry checks shouldn't render the toolbar on every frame.
    const idleRenders = await run(`const api = document.__prototypeComments.sketch, pending = api.pending
      let calls = 0
      api.pending = () => { calls++; return pending() }
      try { for (let n = 0; n < 10; n++) await new Promise(requestAnimationFrame); return calls }
      finally { api.pending = pending }`)
    assert.ok(idleRenders < 3, `idle toolbar rendered ${idleRenders} times in ten frames`)
    // These checks exercise free pictures. Opt in explicitly, including after a reload.
    const absolute = () => run(`(await wait(() => document.querySelector('[data-sketch-mode=absolute][aria-pressed=false]'))).click()
      await wait(() => document.__prototypeComments.sketch.get().absolute)`)
    await absolute()
    // Drag the first knob's dial out of the panel that clips it: it shows where it was dropped.
    const k = await boxOf('.knob svg')
    await page.drag([k.x + k.w / 2, k.y + k.h / 2], [k.x + k.w / 2 + 420, k.y + k.h / 2 + 260])
    await shot('3-moved')
    let items = await sketch()
    assert.equal(items.length, 1)
    assert.equal(items[0].kind, 'move')
    assert.ok(items[0].to.x > 300, JSON.stringify(items[0]))
    assert.equal(await run(`const m = document.__prototypeComments.mount(); return [m.querySelectorAll('[data-sketch-layer] > *').length, !!m.querySelector('[data-sketch-hidden] circle, svg[data-sketch-hidden]')]`).then(JSON.stringify), '[1,true]')
    const hoverReads = await run(`const m = document.__prototypeComments.mount()
      const node = m.querySelector('[data-sketch-hidden]'), clone = m.querySelector('[data-sketch-item]')
      const rect = node.getBoundingClientRect, f = m.ownerDocument.defaultView.frameElement, o = f.getBoundingClientRect(), k = o.width / f.offsetWidth
      const b = clone.getBoundingClientRect()
      const e = { bubbles: true, clientX: o.left + (b.left + b.width / 2) * k, clientY: o.top + (b.top + b.height / 2) * k }
      await new Promise(requestAnimationFrame)
      let calls = 0
      node.getBoundingClientRect = function () { calls++; return rect.call(this) }
      try {
        for (let n = 0; n < 20; n++) document.querySelector('[data-sketch]').dispatchEvent(new PointerEvent('pointermove', e))
        const immediate = calls
        await new Promise(requestAnimationFrame)
        return [immediate, calls]
      } finally { node.getBoundingClientRect = rect }`)
    assert.equal(hoverReads[0], 0, 'pointermove defers the geometry work')
    assert.ok(hoverReads[1] > 0 && hoverReads[1] < 10, `twenty pointermoves resolved as one hit test (${hoverReads[1]} reads)`)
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
    await absolute()
    // A part that misses the retry window is left out of the live sketch. Its saved edit survives.
    assert.deepEqual(await run(`const c = document.__prototypeComments, api = c.sketch
      const key = Object.keys(localStorage).find(k => k.startsWith('proto-sketch:'))
      const draft = localStorage.getItem(key)
      api.stop()
      const meter = c.mount().querySelector('.meter')
      meter.style.width = '0'
      api.start('sketchy', 'A')
      await wait(() => api.get().lost)
      const result = [api.get().h.now.items.length, localStorage.getItem(key) === draft]
      meter.style.width = ''
      api.stop()
      api.start('sketchy', 'A')
      await wait(() => api.get().h.now.items.length === 3)
      return result`), [2, true])
    // Cancel: the variant is as it was, and the draft is gone.
    assert.equal(await run(`const c = document.__prototypeComments; c.sketch.cancel(); const m = c.mount()
      return JSON.stringify([!!m.querySelector('[data-sketch-layer]'), m.ownerDocument.querySelectorAll('[data-sketch-hidden]').length, Object.keys(localStorage).filter(k => k.startsWith('proto-sketch:')).length])`), '[false,0,0]')
    // A moved group is one thing; a double-click goes in and takes one part of it out.
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    const osc = await boxOf('.osc'), dial = await boxOf('.knob svg')
    await page.drag([osc.x + 6, osc.y + 6], [osc.x + 6, osc.y + 306])
    items = await sketch()
    assert.deepEqual(items.map(i => i.kind), ['move'], JSON.stringify(items))
    // The group's picture lays its parts out as the design does: a part's margin is kept in it.
    assert.equal(await run(`const m = document.__prototypeComments.mount(), at = (a, b) => { const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); return [p.x - q.x, p.y - q.y].map(Math.round).join() }
      const pic = m.ownerDocument.querySelector('[data-sketch-item="s1"]'), osc = m.querySelector('.osc')
      return at(pic.querySelector('.knob'), pic.firstElementChild) === at(osc.querySelector('.knob'), osc) || at(pic.querySelector('.knob'), pic.firstElementChild) + ' vs ' + at(osc.querySelector('.knob'), osc)`), true, 'a part sits in the group picture where it sits in the design')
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
    // Dropped back on its group, the part is in it again, where it was dropped, and moves with it.
    await page.drag([g.x + dx + 300, g.y + dy], [g.x + dx + 24, g.y + dy])
    items = await sketch()
    assert.equal(items[1].in, items[0].id, JSON.stringify(items))
    const before = items
    await page.drag([g.x + 6, g.y + 6], [g.x + 6, g.y - 94])
    items = await sketch()
    assert.equal(items[0].to.y - before[0].to.y, items[1].to.y - before[1].to.y, 'the part moved with its group')
    assert.ok(items[0].to.y < before[0].to.y, JSON.stringify([before, items]))
    // Going in again picks the part put back, and it can be dragged on its own, still in its group.
    const back = { x: g.x + dx + 24, y: g.y + dy - 100 }
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, back.x, back.y, { clickCount, buttons: type === 'mousePressed' ? 1 : 0 })
    assert.deepEqual(await run(`return document.__prototypeComments.sketch.get().sel`), { item: items[1].id }, 'a double-click picks the part again')
    const prior = items
    await page.drag([back.x, back.y], [back.x + 12, back.y])
    items = await sketch()
    assert.ok(items[1].to.x > prior[1].to.x && items[1].in === items[0].id, JSON.stringify(items))
    assert.deepEqual(items[0].to, prior[0].to, 'the group stays put')
    await page.press(back.x + 12, back.y)
    assert.deepEqual(await run(`return document.__prototypeComments.sketch.get().sel`), { item: items[1].id }, 'a click stays on it while it is selected')
    await shot('11-regrouped')
    // Copying the group copies the part put back in it, in the same place on the copy.
    await page.press(g.x + 6, g.y - 94)
    assert.deepEqual(await run(`return document.__prototypeComments.sketch.get().sel`), { item: items[0].id })
    await page.key('d', ['Control'])
    items = await sketch()
    const gc = items.find(i => i.kind === 'copy' && !i.in), pc = items.find(i => i.kind === 'copy' && i.in)
    assert.ok(gc && pc && pc.in === gc.id, JSON.stringify(items))
    assert.deepEqual([pc.to.x - gc.to.x, pc.to.y - gc.to.y], [items[1].to.x - items[0].to.x, items[1].to.y - items[0].to.y])
    assert.equal(await run(`const m = document.__prototypeComments.mount(); return m.querySelector('[data-sketch-item="${gc.id}"]').querySelectorAll('[style*="visibility: hidden"]').length > 0`), true, "the copy's picture leaves the part's spot to the copied part")
    await shot('11b-group-copied')
    // The copy can be gone into, like its group: a part taken out of it is another copy, and the copy
    // keeps the part's spot empty when it is dragged away and when it is deleted.
    const dbl = async (x, y) => { for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, x, y, { clickCount, buttons: type === 'mousePressed' ? 1 : 0 }) }
    const cb = await boxOf(`[data-sketch-item="${gc.id}"]`)
    await page.drag([cb.x + cb.w - 8, cb.y + 8], [cb.x + cb.w - 8 + 420, cb.y + 8])
    const cd = await boxOf(`[data-sketch-item="${gc.id}"] .knob:nth-child(2) svg`)
    await dbl(cd.x + cd.w / 2, cd.y + cd.h / 2)
    assert.deepEqual(await run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'el' in s ? [s.inside, s.el.text] : JSON.stringify(s)`), [gc.id, 'DETUNE'], 'a double-click goes into a copied group')
    await page.drag([cd.x + cd.w / 2, cd.y + cd.h / 2], [cd.x + cd.w / 2, cd.y + cd.h / 2 + 220])
    const holes = () => run(`const k = document.__prototypeComments.sketch.get(), m = document.__prototypeComments.mount(), c = k.h.now.items.find(i => i.id === ${JSON.stringify(gc.id)})
      return [(c.holes ?? []).map(h => h.text).join(), m.querySelector('[data-sketch-item="${gc.id}"]').querySelectorAll('[style*="visibility: hidden"]').length]`)
    items = await sketch()
    const cut = items.find(i => i.kind === 'copy' && i.text === 'DETUNE')
    assert.ok(cut && !cut.in && cut.to.y > cb.y, 'the part taken out of the copy is its own copy, dropped outside: ' + JSON.stringify(items))
    const [names, empty] = await holes()
    assert.equal(names, 'DETUNE', 'the copy names the part taken out')
    assert.ok(empty >= 2, 'the copy draws both parts taken out of it empty')
    await shot('11c-copy-part-out')
    assert.ok(await run(`return await wait(() => { const s = document.__prototypeComments.sketch.get().sel; return s && s.item === ${JSON.stringify(cut.id)} }, 2000)`), 'the dropped part is selected')
    await page.key('Delete')
    assert.equal((await sketch()).some(i => i.id === cut.id), false, 'Delete takes the part away')
    assert.deepEqual(await holes(), [names, empty], 'deleted, the part is still gone from the copy')
    // Hiding the group hides its part; showing it again shows both.
    await run(`document.__prototypeComments.sketch.select({ item: ${JSON.stringify(items[0].id)} })`)
    await page.key('Delete')
    items = await sketch()
    assert.deepEqual(items.filter(i => i.kind === 'hide').map(i => i.id).sort(), [items[0].id, items[1].id].sort(), JSON.stringify(items))
    assert.equal(await run(`document.querySelector('[data-sketch-menu=tools]').click(); return (await wait(() => document.querySelector('[data-sketch-restore]'))).textContent`), '1 hidden')
    await run(`document.querySelector('[data-sketch-restore]').click()`)
    items = await sketch()
    assert.equal(items.some(i => i.kind === 'hide'), false, JSON.stringify(items))
    await run(`document.__prototypeComments.sketch.cancel()`)

    // A row that only lays out the panels is as wide as them, not as the page.
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    const osc2 = await boxOf('.osc'), lastBox = await boxOf('.scope')
    await page.press(osc2.x + 6, osc2.y + 6)
    const selW = () => run(`const r = document.querySelector('[data-sketch-sel]')?.getBoundingClientRect(); return r ? Math.round(r.width) : 0`)
    for (let i = 0; i < 4 && await selW() < osc2.w * 1.3; i++) await run(`document.querySelector('[data-sketch-menu=selection]').click(); (await wait(() => document.querySelector('[data-sketch-parent]'))).click()`)
    const rowW = await selW(), rowFull = await run(`const r = document.__prototypeComments.mount().querySelector('.osc').parentElement.getBoundingClientRect(), f = document.querySelector('[data-view] iframe'); return r.width * f.getBoundingClientRect().width / f.offsetWidth`)
    assert.ok(rowW > osc2.w * 1.3 && rowW < lastBox.x + lastBox.w + 4 - osc2.x + 6, `the row's box is what it draws: ${rowW} of ${rowFull}`)
    assert.ok(rowW < rowFull * 0.6, `not the row's whole width: ${rowW} of ${rowFull}`)
    // The middle of an edge changes one side only.
    const e = await run(`const r = document.querySelector('[data-sketch-handle=e]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }`)
    // With Alt, so no edge it passes on the way snaps it.
    await page.mouse('mousePressed', e.x, e.y, { clickCount: 1, buttons: 1, modifiers: 1 })
    for (let i = 1; i <= 6; i++) await page.mouse('mouseMoved', e.x - 10 * i, e.y, { buttons: 1, modifiers: 1 })
    await page.mouse('mouseReleased', e.x - 60, e.y, { clickCount: 1, modifiers: 1 })
    items = await sketch()
    assert.ok(items[0].to.w < items[0].to.h * 10 && Math.abs(items[0].to.w - (rowW - 60) / (rowW / (await run(`return document.__prototypeComments.sketch.get().h.now.items[0].el.rect.w`)))) < 4, JSON.stringify(items[0]))
    assert.equal(items[0].to.h, await run(`return document.__prototypeComments.sketch.get().h.now.items[0].el.rect.h`), 'the height stays')
    await shot('12-edge')
    await run(`document.__prototypeComments.sketch.cancel()`)

    // A box dragged from the page around the design selects what is wholly in it: here the title and
    // the first panel (the row they are in only partly). They move together, as one undo step.
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    const title = await boxOf('h1'), osc4 = await boxOf('.osc'), meter4 = await boxOf('.meter')
    await page.drag([title.x - 12, title.y - 12], [osc4.x + osc4.w + 6, osc4.y + osc4.h + 6])
    const many = () => run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'items' in s ? [...s.items, ...s.els.map(e => e.tag)] : JSON.stringify(s)`)
    assert.deepEqual(await many(), ['h1', 'section'])
    assert.equal(await run(`return document.querySelectorAll('[data-sketch-many]').length + ' ' + document.querySelector('[data-sketch-name]')?.textContent`), '2 2 selected')
    await shot('14-box-selected')
    await page.drag([osc4.x + 6, osc4.y + 6], [osc4.x + 206, osc4.y + 106])
    items = await sketch()
    assert.equal(items.length, 2, JSON.stringify(items))
    const moved4 = await run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => [i.to.x - i.el.rect.x, i.to.y - i.el.rect.y])`)
    assert.ok(moved4[0][0] > 50 && moved4[0][0] === moved4[1][0] && moved4[0][1] === moved4[1][1], 'both moved the same way: ' + JSON.stringify(moved4))
    assert.equal((await many()).length, 2, 'still both selected')
    await shot('15-moved-together')
    // Shift+click adds one more; a Shift+drag that starts on a part still draws a box.
    for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, meter4.x + meter4.w / 2, meter4.y + meter4.h / 2, { clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0, modifiers: 8 })
    assert.equal((await many()).length, 3)
    for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, meter4.x + meter4.w / 2, meter4.y + meter4.h / 2, { clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0, modifiers: 8 })
    assert.equal((await many()).length, 2, 'a second Shift+click takes it out')
    await page.mouse('mousePressed', meter4.x + 2, meter4.y + 2, { clickCount: 1, buttons: 1, modifiers: 8 })
    for (let i = 1; i <= 6; i++) await page.mouse('mouseMoved', meter4.x + 2 + i * 8, meter4.y + 2 + i * 8, { buttons: 1, modifiers: 8 })
    assert.equal(await run(`return !!document.querySelector('[data-sketch-band]')`), true, 'a Shift+drag on a part draws a box')
    await page.mouse('mouseReleased', meter4.x + 50, meter4.y + 50, { clickCount: 1, modifiers: 8 })
    assert.equal((await sketch()).length, 2, 'a box drawn moves nothing')
    // One undo puts both back; Delete hides every one selected.
    await page.key('z', ['Control'])
    assert.equal((await sketch()).length, 0, 'one undo for the drag')
    await page.drag([title.x - 12, title.y - 12], [osc4.x + osc4.w + 6, osc4.y + osc4.h + 6])
    await page.key('Delete')
    items = await sketch()
    assert.deepEqual(items.map(i => i.kind), ['hide', 'hide'], JSON.stringify(items))
    // A box around a row that only lays out knobs picks the knobs, not the row.
    await page.key('z', ['Control'])
    const row = await run(`const m = document.__prototypeComments.mount(), r = m.querySelector('.knob').parentElement.getBoundingClientRect(), f = m.ownerDocument.defaultView.frameElement, o = f.getBoundingClientRect(), k = o.width / f.offsetWidth
      return { x: o.left + r.left * k, y: o.top + r.top * k, w: r.width * k, h: r.height * k }`)
    await page.mouse('mousePressed', row.x - 4, row.y - 4, { clickCount: 1, buttons: 1, modifiers: 8 })
    for (let i = 1; i <= 6; i++) await page.mouse('mouseMoved', row.x - 4 + (row.w + 8) * i / 6, row.y - 4 + (row.h + 8) * i / 6, { buttons: 1, modifiers: 8 })
    await page.mouse('mouseReleased', row.x + row.w + 4, row.y + row.h + 4, { clickCount: 1, modifiers: 8 })
    assert.deepEqual(await run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'items' in s ? s.els.map(e => e.component + ':' + e.text) : JSON.stringify(s)`), ['Knob:PITCH', 'Knob:DETUNE'])
    // Ctrl+G saves the title and the panel as a group: a click on one selects both, a drag moves both,
    // Ctrl+click picks one alone, and Ctrl+Shift+G breaks the group up.
    await page.key('Escape')
    await page.drag([title.x - 12, title.y - 12], [osc4.x + osc4.w + 6, osc4.y + osc4.h + 6])
    // Ctrl+G as a Hebrew layout sends it (G types 'ע'): still a group, and not the browser's find.
    assert.equal(await run(`return !window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ע', code: 'KeyG', ctrlKey: true, bubbles: true, cancelable: true }))`), true, 'Ctrl+G is taken in any layout')
    const sets = () => run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => i.set ?? null)`)
    const [set] = await sets()
    assert.ok(set && (await sets()).every(x => x === set), JSON.stringify(await sets()))
    assert.equal(await run(`return document.querySelector('[data-sketch-name]')?.textContent`), 'Group of 2')
    await page.key('Escape')
    assert.equal(await run(`return document.__prototypeComments.sketch.get().sel`), null)
    for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, title.x + 12, title.y + title.h / 2, { clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 })
    assert.equal((await many()).length, 2, 'a click on one of a saved group selects all of it: ' + JSON.stringify(await run(`const s = document.__prototypeComments.sketch.get(); return [s.sel, s.h.now.items.map(i => [i.id, i.kind, i.set, i.el.tag])]`)))
    await shot('16-group')
    await page.drag([title.x + 12, title.y + title.h / 2], [title.x + 132, title.y + title.h / 2 + 300])
    const moved5 = await run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => [i.to.x - i.el.rect.x, i.to.y - i.el.rect.y])`)
    assert.ok(moved5[0][0] > 50 && moved5[0][0] === moved5[1][0] && moved5[0][1] === moved5[1][1], 'the group moved as one: ' + JSON.stringify(moved5))
    assert.deepEqual((await sketch()).map(i => i.set), [set, set], 'the request says they are one group')
    await page.key('Escape')
    const t5 = await run(`const r = document.__prototypeComments.mount().querySelector('[data-sketch-item="${(await run(`return document.__prototypeComments.sketch.get().h.now.items[0].id`))}"]').getBoundingClientRect(), f = document.querySelector('[data-view] iframe'), o = f.getBoundingClientRect(), k = o.width / f.offsetWidth; return { x: o.left + (r.left + 12) * k, y: o.top + (r.top + r.height / 2) * k }`)
    for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, t5.x, t5.y, { clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0, modifiers: 2 })
    assert.equal(typeof (await run(`return document.__prototypeComments.sketch.get().sel?.item`)), 'string', 'Ctrl+click picks one alone')
    await page.key('g', ['Control', 'Shift'])
    assert.deepEqual(await sets(), [null, null], 'Ctrl+Shift+G ungroups')
    // Done keeps the sketch drawn on the variant (not editable), with Edit and Show original.
    const kept = () => run(`const m = document.__prototypeComments.mount(); return [document.__prototypeComments.sketch.get().on, !!document.querySelector('[data-sketch-kept]'), m.querySelectorAll('[data-sketch-item]').length, !!document.querySelector('[data-sketch-bar]')]`)
    await run(`[...document.querySelectorAll('[data-sketch-bar] button')].find(b => b.textContent === 'Done').click()`)
    assert.deepEqual(await kept(), [false, true, 2, false], 'Done leaves the sketch on the variant')
    await shot('17-done-kept')
    await run(`document.querySelector('[data-sketch-original]').click()`)
    assert.deepEqual(await kept(), [false, false, 0, false], 'Show original takes it off')
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.__prototypeComments.sketch.get().h.now.items.length === 2)`)
    await run(`[...document.querySelectorAll('[data-sketch-bar] button')].find(b => b.textContent === 'Done').click()`)
    await run(`document.querySelector('[data-sketch-edit]').click(); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    assert.equal((await sketch()).length, 2, 'Edit opens it again as it was')
    await run(`document.__prototypeComments.sketch.cancel()`)
    // Knobs grouped first, then their panel moved: the panel goes under them, and carries them along.
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    await page.mouse('mousePressed', row.x - 4, row.y - 4, { clickCount: 1, buttons: 1, modifiers: 8 })
    for (let i = 1; i <= 6; i++) await page.mouse('mouseMoved', row.x - 4 + (row.w + 8) * i / 6, row.y - 4 + (row.h + 8) * i / 6, { buttons: 1, modifiers: 8 })
    await page.mouse('mouseReleased', row.x + row.w + 4, row.y + row.h + 4, { clickCount: 1, modifiers: 8 })
    await page.key('g', ['Control'])
    await page.key('Escape')
    await page.drag([osc4.x + 6, osc4.y + 6], [osc4.x + 106, osc4.y + 66])
    const nest = await run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => ({ tag: i.el.tag, z: i.z, in: i.in ?? null, set: i.set ?? null, dx: i.to.x - i.el.rect.x, dy: i.to.y - i.el.rect.y }))`)
    const sec = nest.find(i => i.tag === 'section'), knobs = nest.filter(i => i !== sec)
    assert.ok(sec && knobs.length === 2 && knobs.every(k => k.z > sec.z && k.set && k.dx === sec.dx && k.dy === sec.dy && k.dy > 20), 'the panel moved under its grouped knobs and took them along: ' + JSON.stringify(nest))
    await shot('18-group-in-moved-panel')
    // A double-click on one of a saved group picks that one.
    const kid1 = await run(`return document.__prototypeComments.sketch.get().h.now.items.find(i => i.el.tag !== 'section').id`)
    const kd = await boxOf(`[data-sketch-item="${kid1}"] svg`)
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, kd.x + kd.w / 2, kd.y + kd.h / 2, { clickCount, buttons: type === 'mousePressed' ? 1 : 0 })
    assert.deepEqual(await run(`return document.__prototypeComments.sketch.get().sel`), { item: kid1 }, 'a double-click picks one of a saved group')
    await page.key('Escape')
    // Ctrl+click on a label goes into a knob lifted on the lifted panel: the panel around it is no hole.
    const kid = await run(`return document.__prototypeComments.sketch.get().h.now.items.find(i => i.el.tag !== 'section').id`)
    const kp6 = await run(`const r = document.__prototypeComments.mount().querySelector('[data-sketch-item="${kid}"]').getBoundingClientRect(), f = document.querySelector('[data-view] iframe'), o = f.getBoundingClientRect(), k = o.width / f.offsetWidth; return { x: o.left + (r.left + r.width / 2) * k, y: o.top + (r.top + r.height * 0.88) * k }`)
    for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, kp6.x, kp6.y, { clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0, modifiers: 2 })
    assert.equal(await run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'el' in s ? s.inside : JSON.stringify(s)`), kid, 'a part of a knob on a moved panel can be picked')
    await page.key('Escape'); await page.key('Escape')
    // The panel was lifted while its knobs were hidden by the sketch: its draft still matches the design.
    await run(`const k = document.__prototypeComments.sketch; k.stop(); k.start('sketchy', 'A'); await wait(() => k.get().h.now.items.length)`)
    assert.deepEqual(await run(`const s = document.__prototypeComments.sketch.get(); return [s.h.now.items.length, s.lost]`), [3, 0], 'nothing is dropped when the sketch opens again')
    await run(`document.__prototypeComments.sketch.cancel()`)

    // Smart guides: a knob dragged a few px off its neighbor's row snaps back onto it, with a line
    // shown while dragging; with Alt held it goes where it is dropped.
    for (const alt of [false, true]) {
      await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
      const kb = await boxOf('.knob:nth-child(2)'), at = [kb.x + kb.w / 2, kb.y + kb.h / 2], to = [at[0] + 560, at[1] - 3]
      const modifiers = alt ? 1 : 0
      await page.mouse('mousePressed', at[0], at[1], { clickCount: 1, buttons: 1, modifiers })
      for (let i = 1; i <= 8; i++) await page.mouse('mouseMoved', at[0] + (to[0] - at[0]) * i / 8, at[1] + (to[1] - at[1]) * i / 8, { buttons: 1, modifiers })
      const lines = await run(`return document.querySelectorAll('[data-sketch-guide=""]').length`)
      if (!alt) await shot('20-guides')
      await page.mouse('mouseReleased', to[0], to[1], { clickCount: 1, modifiers })
      const it = (await run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => ({ dy: i.to.y - i.el.rect.y, text: i.el.text }))`))[0]
      if (!alt) {
        assert.ok(lines > 0, 'a guide shows while the knob lines up with its neighbor')
        assert.deepEqual(it, { dy: 0, text: 'DETUNE' }, 'the knob snapped back onto its row')
        assert.equal(await run(`return document.querySelectorAll('[data-sketch-guide]').length`), 0, 'the guides go when the drag ends')
      } else assert.ok(it.dy < 0, 'with Alt it does not snap: ' + JSON.stringify(it))
      await run(`document.__prototypeComments.sketch.cancel()`)
    }

    // A picture stands still while the sketch is edited (dragging stays smooth) and once it is done
    // (following the running design cost every frame): the readout and the dot stop, the spinner pauses.
    {
      await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
      // Picked by the gap between the drawing and the readout, which is the row's own.
      const pl = await boxOf('.scope .plot'), gap = [pl.x + pl.w + 8, pl.y + pl.h / 2]
      await page.drag(gap, [gap[0] - 200, gap[1] + 200])
      assert.equal(await run(`const it = document.__prototypeComments.sketch.get().h.now.items[0], p = it && document.__prototypeComments.mount().querySelector('[data-sketch-item="' + it.id + '"]'); return it && p ? it.el.tag + ':' + !!p.querySelector('circle') : null`), 'div:true', 'the row was picked')
      const watch = () => run(`const p = document.__prototypeComments.mount().querySelector('[data-sketch-item="s1"]')
        const read = () => [p.querySelector('.count').textContent, p.querySelector('circle').getAttribute('cx'), p.querySelector('.raw')]
        const a = read()
        await new Promise(r => setTimeout(r, 400))
        const b = read()
        return [a[0] !== b[0], a[1] !== b[1], b[2].isConnected && a[2] === b[2], getComputedStyle(p.querySelector('.spin')).animationName, getComputedStyle(p.querySelector('.spin')).animationPlayState]`)
      assert.deepEqual(await watch(), [false, false, true, 'spin', 'paused'], 'while editing, the picture stands still')
      await run(`[...document.querySelectorAll('[data-sketch-bar] button')].find(b => b.textContent === 'Done').click()`)
      assert.deepEqual(await watch(), [false, false, true, 'spin', 'paused'], 'done, the picture still stands still')
      await run(`document.__prototypeComments.sketch.cancel()`)
      await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
      await page.drag(gap, [gap[0] - 200, gap[1] + 200])
      // A double-click goes into the drawing in the moved row, then into the dot in it; the dot is
      // taken out of the picture and moved alone.
      const dblAt = async (x, y) => { for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, x, y, { clickCount, buttons: type === 'mousePressed' ? 1 : 0 }) }
      const picked = () => run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'el' in s ? [s.el.tag, s.inside ?? null] : JSON.stringify(s)`)
      const fl = await boxOf('[data-sketch-item="s1"] .flag')
      await dblAt(fl.x + fl.w / 2, fl.y + fl.h / 2)
      assert.deepEqual(await picked(), ['svg', 's1'], 'a double-click picks the drawing in the moved row')
      await dblAt(fl.x + fl.w / 2, fl.y + fl.h / 2)
      assert.deepEqual(await picked(), ['g', 's1'], 'a second one picks the part of the drawing there')
      await page.drag([fl.x + fl.w / 2, fl.y + fl.h / 2], [fl.x + fl.w / 2, fl.y + fl.h / 2 + 60])
      const out = await run(`const s = document.__prototypeComments.sketch.get(), it = s.h.now.items.find(i => i.el.tag === 'g')
        const p = it && document.__prototypeComments.mount().querySelector('[data-sketch-item="' + it.id + '"]')
        return it && p ? [it.to.y - it.el.rect.y > 0, p.querySelector('svg > g text')?.textContent ?? null, p.getBoundingClientRect().height > 4] : null`)
      assert.deepEqual(out, [true, 'GAIN', true], 'the part of the drawing moved alone, drawn as in its drawing')
      await run(`document.__prototypeComments.sketch.cancel()`)
      // On the design, not moved: a double-click picks the drawing alone, the next one the dot.
      await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
      const fd = await boxOf('.scope .flag')
      await dblAt(fd.x + fd.w / 2, fd.y + fd.h / 2)
      assert.deepEqual(await picked(), ['svg', null], 'a double-click on a drawing picks it alone')
      await dblAt(fd.x + fd.w / 2, fd.y + fd.h / 2)
      assert.deepEqual(await picked(), ['g', null], 'the next one picks its part')
      await dblAt(fd.x + fd.w / 2, fd.y + fd.h / 2)
      assert.deepEqual(await picked(), ['text', null], 'and the next one a part of that part')
      await page.drag([fd.x + fd.w / 2, fd.y + fd.h / 2], [fd.x + fd.w / 2 + 80, fd.y + fd.h / 2])
      assert.deepEqual(await run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => i.el.tag)`), ['text'], 'a drag moves the part picked')
      await shot('21-drawing-part')
      await run(`document.__prototypeComments.sketch.cancel()`)
      const restart = () => run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
      const mid = b => [b.x + b.w / 2, b.y + b.h / 2]
      // Moved, a drawing is still gone into one level at a time: the flag in it, then its label.
      await restart()
      await dblAt(...mid(fd))
      await page.drag(mid(fd), [mid(fd)[0], mid(fd)[1] + 60])
      let fm = await boxOf('[data-sketch-item="s1"] .flag')
      await dblAt(...mid(fm))
      assert.deepEqual(await picked(), ['g', 's1'], 'a double-click on a moved drawing picks its part there')
      await dblAt(...mid(fm))
      assert.deepEqual(await picked(), ['text', 's1'], 'and the next one a part of that part')
      await run(`document.__prototypeComments.sketch.cancel()`)
      // A moved part of a drawing is gone into too.
      await restart()
      await dblAt(...mid(fd)); await dblAt(...mid(fd))
      await page.drag(mid(fd), [mid(fd)[0], mid(fd)[1] + 60])
      fm = await boxOf('[data-sketch-item="s1"]')
      await dblAt(...mid(fm))
      assert.deepEqual(await picked(), ['text', 's1'], 'a double-click on a moved part of a drawing picks the part in it')
      await run(`document.__prototypeComments.sketch.cancel()`)
      // A part moved within its moved group (it stays in it) is gone into once it is selected.
      await restart()
      await page.drag(gap, [gap[0] - 200, gap[1] + 200])
      fm = await boxOf('[data-sketch-item="s1"] .flag')
      await dblAt(...mid(fm))
      const once = await picked()
      await dblAt(...mid(fm))
      assert.deepEqual([once, await picked()], [['svg', 's1'], ['g', 's1']], 'two double-clicks reach the flag in the moved row')
      assert.equal(await run(`return !!document.elementFromPoint(${mid(fm)[0]}, ${mid(fm)[1]})?.closest('[data-sketch-handle]')`), false, 'no resize handle covers a small part')
      await page.drag(mid(fm), [mid(fm)[0] + 6, mid(fm)[1]])
      assert.equal(await run(`return JSON.stringify(document.__prototypeComments.sketch.get().h.now.items.map(i => [i.el.tag, i.in ?? null]))`), '[["div",null],["g","s1"]]', 'the flag stayed in its row')
      await dblAt(mid(fm)[0] + 6, mid(fm)[1])
      assert.deepEqual(await picked(), ['text', 's2'], 'a double-click on the selected part in a group goes into it')
      await run(`document.__prototypeComments.sketch.cancel()`)
      // A box dragged inside a drawing (Shift: it starts on the design) picks the parts it holds, and
      // they move together.
      await restart()
      // The whole window selected first: a Shift box inside it still picks the parts, in place of it.
      await run(`const k = document.__prototypeComments.sketch, m = document.__prototypeComments.mount(), r = m.firstElementChild.getBoundingClientRect(); k.select({ el: { selector: ':scope > div:nth-child(1)', tag: 'div', text: '', rect: { x: 0, y: 0, w: Math.round(r.width), h: Math.round(r.height) } } }); await wait(() => document.querySelector('[data-sketch-name]'))`)
      const k = pl.w / 160, from = [pl.x + 4 * k, pl.y + 2 * k], to = [pl.x + pl.w - 2 * k, pl.y + 50 * k]
      await page.mouse('mousePressed', ...from, { clickCount: 1, buttons: 1, modifiers: 8 })
      for (let i = 1; i <= 6; i++) await page.mouse('mouseMoved', from[0] + (to[0] - from[0]) * i / 6, from[1] + (to[1] - from[1]) * i / 6, { buttons: 1, modifiers: 8 })
      await page.mouse('mouseReleased', ...to, { clickCount: 1, modifiers: 8 })
      assert.equal(await run(`const s = document.__prototypeComments.sketch.get().sel; return s && 'els' in s ? s.els.map(e => e.tag).sort().join() : JSON.stringify(s)`), 'circle,g,rect', 'the box picked the dot, the flag and the tab under it (not the unseen hit area), in place of the window selected before')
      const fl2 = await boxOf('.scope .flag')
      await page.drag(mid(fl2), [mid(fl2)[0], mid(fl2)[1] + 120])
      assert.equal(await run(`return document.__prototypeComments.sketch.get().h.now.items.map(i => i.el.tag + ':' + (i.to.y - i.el.rect.y > 50)).sort().join()`), 'circle:true,g:true,rect:true', 'they moved together')
      await run(`document.__prototypeComments.sketch.cancel()`)
    }

    // A picture's empty space does not hide the one under it: the click goes to what is drawn there.
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    const ms = await boxOf('.meter')
    await page.drag([ms.x + ms.w / 2, ms.y + 10], [ms.x + ms.w / 2 + 500, ms.y + 210])
    const under = await run(`const r = document.__prototypeComments.mount().querySelector('[data-sketch-item="s1"]').getBoundingClientRect(), f = document.querySelector('[data-view] iframe'), o = f.getBoundingClientRect(), k = o.width / f.offsetWidth; return { x: o.left + r.left * k, y: o.top + r.top * k, w: r.width * k, h: r.height * k }`)
    const kn = await boxOf('.knob:nth-child(2)'), label = await boxOf('.knob:nth-child(2) span')
    // The knob's box is wider than its label: left of the label, under the dial, it draws nothing.
    const blank = { x: kn.x + 2, y: label.y - 2 }
    await page.drag([kn.x + kn.w / 2, kn.y + 10], [under.x + under.w / 2 - (blank.x - kn.x) + (kn.w / 2), under.y + under.h / 2 - (blank.y - kn.y) + 10])
    items = await sketch()
    assert.equal(items.length, 2)
    const kp = await run(`const r = document.__prototypeComments.mount().querySelector('[data-sketch-item="s2"]').getBoundingClientRect(), f = document.querySelector('[data-view] iframe'), o = f.getBoundingClientRect(), k = o.width / f.offsetWidth; return { x: o.left + r.left * k, y: o.top + r.top * k }`)
    const at = { x: kp.x + 2, y: kp.y + (blank.y - kn.y) }
    assert.ok(at.x > under.x && at.x < under.x + under.w && at.y > under.y && at.y < under.y + under.h, "the knob's empty corner is over the meter")
    // Nothing selected, so no handles are in the way.
    await run(`document.__prototypeComments.sketch.select(null)`)
    await page.press(at.x, at.y)
    assert.deepEqual(await run(`return document.__prototypeComments.sketch.get().sel`), { item: 's1' }, 'the meter under the empty corner is selected')
    await page.press(kp.x + kn.w / 2, kp.y + 10)
    assert.deepEqual(await run(`return document.__prototypeComments.sketch.get().sel`), { item: 's2' }, 'the dial itself is the knob')
    await run(`document.__prototypeComments.sketch.cancel()`)

    // Every color an element shows can change: gradient stops, a slider's own color, a canvas's pixels.
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    const swatches = () => run(`
      const trigger = await wait(() => document.querySelector('[data-sketch-color-trigger]:not([disabled])'))
      if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click()
      const palette = await wait(() => document.querySelector('[data-sketch-colors]'))
      return [...palette.querySelectorAll('[data-sketch-color]')].map(b => b.dataset.sketchColor)`)
    const recolor = (from, to) => run(`const k = document.__prototypeComments.sketch; k.recolorLive(${JSON.stringify(from)}, ${JSON.stringify(to)}); k.recolorEnd()`)
    const gr = await boxOf('.grad')
    await page.press(gr.x + gr.w / 2, gr.y + gr.h / 2)
    assert.ok((await swatches()).includes('#3fbf7f') && (await swatches()).includes('#e05a4a'), 'both gradient stops: ' + await swatches())
    await recolor('#3fbf7f', '#4060ff')
    assert.match(await run(`return document.__prototypeComments.mount().querySelector('[data-sketch-item] .grad')?.style.backgroundImage ?? ''`), /64, 96, 255/)
    // A second color is painted on the picture kept unpainted: the first change stays.
    await recolor('#e05a4a', '#000000')
    assert.match(await run(`return document.__prototypeComments.mount().querySelector('[data-sketch-item] .grad')?.style.backgroundImage ?? ''`), /64, 96, 255.*0, 0, 0|0, 0, 0.*64, 96, 255/)
    // Many picker inputs in one frame are drawn once, with the last color.
    await run(`const k = document.__prototypeComments.sketch; for (const c of ['#111111', '#222222', '#333333']) k.recolorLive('#3fbf7f', c); k.recolorEnd()`)
    assert.match(await run(`return document.__prototypeComments.mount().querySelector('[data-sketch-item] .grad')?.style.backgroundImage ?? ''`), /51, 51, 51/)
    assert.equal(await run(`const s = document.querySelector('[data-sketch-colors]'); return s.scrollWidth <= s.clientWidth + 1`), true, 'the palette has no horizontal scroll')
    // Elements with many colors expose every swatch in the palette.
    await run(`const k = document.__prototypeComments.sketch, m = document.__prototypeComments.mount(), r = m.firstElementChild.getBoundingClientRect(); k.select({ el: { selector: ':scope > div:nth-child(1)', tag: 'div', text: '', rect: { x: 0, y: 0, w: Math.round(r.width), h: Math.round(r.height) } } }); await new Promise(requestAnimationFrame)`)
    assert.ok((await swatches()).length > 6, 'the palette shows colors beyond the first six')
    await shot('19-more-colors')
    await run(`document.__prototypeComments.sketch.select(null)`)
    const fd = await boxOf('.fad')
    await page.press(fd.x + 4, fd.y + fd.h / 2)
    assert.ok((await swatches()).includes('#e8b04a'), "the slider's own color: " + await swatches())
    await recolor('#e8b04a', '#ff00aa')
    assert.equal(await run(`return [...document.__prototypeComments.mount().querySelectorAll('[data-sketch-item] input[type=range]')].map(e => e.style.accentColor).join()`), 'rgb(255, 0, 170)')
    const mt = await boxOf('.meter')
    await page.press(mt.x + mt.w / 2, mt.y + mt.h - 10)
    assert.ok((await swatches()).includes('#3fbf7f'), "what the canvas draws: " + await swatches())
    await recolor('#3fbf7f', '#4060ff')
    assert.equal(await run(`const c = [...document.__prototypeComments.mount().querySelectorAll('[data-sketch-item] canvas')].at(-1); return [...c.getContext('2d').getImageData(9, 100, 1, 1).data].slice(0, 3).join()`), '64,96,255')
    // A slider in the browser's own color, a slider whose thumb a stylesheet draws, a ::before, a
    // Tailwind-style oklch color, and a canvas gradient.
    const pickAt = async sel => { const b = await boxOf(sel); await page.press(b.x + b.w / 2, b.y + b.h / 2); return swatches() }
    const auto = await pickAt('.auto')
    assert.equal(auto.length, 1, "the browser's own slider color: " + auto)
    await recolor(auto[0], '#ff00aa')
    assert.equal(await run(`return [...document.__prototypeComments.mount().querySelectorAll('[data-sketch-item] input.auto')].map(e => e.style.accentColor).join()`), 'rgb(255, 0, 170)')
    assert.ok((await pickAt('.thumb')).includes('#e05a4a'), 'the thumb a stylesheet draws: ' + await swatches())
    assert.equal(await run(`const api = document.__prototypeComments.sketch
      const original = api.mount().querySelector('.thumb')
      const clone = original.cloneNode
      let calls = 0
      original.cloneNode = function (...args) { calls++; return clone.apply(this, args) }
      try {
        api.recolorLive('#e05a4a', '#ffcc00')
        api.recolorLive('#e05a4a', '#00ff00')
        api.recolorEnd()
        return calls
      } finally { original.cloneNode = clone }`), 1, 'color input reuses the computed-style picture')
    assert.match(await run(`return [...document.__prototypeComments.mount().querySelectorAll('[data-sketch-item] style')].map(s => s.textContent).join()`), /-webkit-slider-thumb{background-color:#00ff00/, 'the thumb is redrawn by a rule scoped to the picture')
    const tag = await pickAt('.tag')
    assert.ok(tag.includes('#7c5cff') && tag.length === 2, '::before and the oklch text: ' + tag)
    const green = tag.find(c => c !== '#7c5cff')
    await recolor('#7c5cff', '#ffcc00')
    await recolor(green, '#ff0000')
    assert.deepEqual(await run(`const e = document.__prototypeComments.mount().querySelector('[data-sketch-item] .tag'), w = e.ownerDocument.defaultView; return [w.getComputedStyle(e, '::before').backgroundColor, w.getComputedStyle(e).color]`), ['rgb(255, 204, 0)', 'rgb(255, 0, 0)'])
    const lv = await pickAt('.level')
    assert.ok(lv.length >= 2, 'a gradient on a canvas has more than one color: ' + lv)
    const px = () => run(`const c = document.__prototypeComments.mount().querySelector('[data-sketch-item] canvas.level') ?? document.__prototypeComments.mount().querySelector('canvas.level'); const d = c.getContext('2d').getImageData(9, 0, 1, 60).data; return [[...d.slice(0, 3)], [...d.slice(59 * 4, 59 * 4 + 3)]]`)
    const [top0, bottom0] = await px()
    await recolor(lv[0], '#4060ff')
    const [top1, bottom1] = await px()
    assert.ok(JSON.stringify(bottom1) !== JSON.stringify(bottom0) || JSON.stringify(top1) !== JSON.stringify(top0), 'the canvas is tinted')
    assert.notDeepEqual(top1, bottom1, 'still a gradient, not one flat color')
    await shot('13-colors')
    await run(`document.__prototypeComments.sketch.cancel()`)

    // Several sketches of one variant, to compare: + makes a copy of the one on screen or a blank
    // one; the numbers flip between them, while editing and once done.
    {
      await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
      const kb = await boxOf('.knob svg')
      await page.drag([kb.x + kb.w / 2, kb.y + kb.h / 2], [kb.x + kb.w / 2 + 120, kb.y + kb.h / 2])
      const slots = () => run(`const s = document.__prototypeComments.sketch.get(); return [s.slot, s.slots.join(), s.h.now.items.length, s.on, s.kept, document.querySelectorAll('[data-sketch-slot]').length]`)
      assert.deepEqual(await slots(), [1, '1', 1, true, false, 0], 'one sketch: no numbers yet')
      await run(`document.querySelector('[data-sketch-add]').click(); (await wait(() => document.querySelector('[data-sketch-add-copy]'))).click()`)
      assert.deepEqual(await slots(), [2, '1,2', 1, true, false, 2], 'a copy of sketch 1 is sketch 2')
      const k2b = await boxOf('[data-sketch-item="s1"]')
      await page.drag([k2b.x + k2b.w / 2, k2b.y + k2b.h / 2], [k2b.x + k2b.w / 2, k2b.y + k2b.h / 2 + 100])
      const yOf = () => run(`const it = document.__prototypeComments.sketch.get().h.now.items[0]; return it ? Math.round(it.to.y - it.el.rect.y) : null`)
      assert.ok(await yOf() > 50, 'sketch 2 moved on its own')
      await run(`document.querySelector('[data-sketch-add]').click(); (await wait(() => document.querySelector('[data-sketch-add-blank]'))).click()`)
      assert.deepEqual(await slots(), [3, '1,2,3', 0, true, false, 3], 'a blank sketch 3')
      await run(`document.querySelector('[data-sketch-slot="1"]').click(); await wait(() => document.__prototypeComments.sketch.get().h.now.items.length === 1)`)
      assert.equal(await yOf(), 0, 'sketch 1 is as it was')
      await run(`[...document.querySelectorAll('[data-sketch-bar] button')].find(b => b.textContent === 'Done').click(); await wait(() => document.querySelector('[data-sketch-kept] [data-sketch-slot="2"]'))`)
      // Sketch 3 was left empty: it is not kept.
      assert.deepEqual(await slots(), [1, '1,2', 1, false, true, 2], 'done: the kept sketches can be flipped')
      await run(`document.querySelector('[data-sketch-kept] [data-sketch-slot="2"]').click(); await wait(() => document.__prototypeComments.sketch.get().slot === 2 && document.__prototypeComments.sketch.get().h.now.items.length === 1)`)
      assert.deepEqual(await slots(), [2, '1,2', 1, false, true, 2], 'sketch 2 shown as done')
      assert.ok(await yOf() > 50, 'with its own layout')
      await shot('5b-two-sketches')
      // Each is cancelled on its own: sketch 1 is left.
      await run(`document.querySelector('[data-sketch-edit]').click(); await wait(() => document.querySelector('[data-sketch-bar]'))`)
      assert.deepEqual((await slots()).slice(0, 4), [2, '1,2', 1, true], 'Edit opens the sketch on screen')
      await run(`document.__prototypeComments.sketch.cancel()`)
      assert.equal(await run(`return document.__prototypeComments.sketch.hasDraft('sketchy', 'A')`), true, 'sketch 1 is still kept')
      await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.__prototypeComments.sketch.get().h.now.items.length === 1)`)
      assert.deepEqual((await slots()).slice(0, 3), [1, '1', 1], 'only sketch 1 is left')
      await run(`document.__prototypeComments.sketch.cancel()`)
    }

    // Again, and send: one request with the sketch and both pictures.
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A')`)
    const k2 = await boxOf('.knob svg')
    await page.drag([k2.x + k2.w / 2, k2.y + k2.h / 2], [k2.x + k2.w / 2 + 300, k2.y + k2.h / 2 + 200])
    // A recolored slider thumb, to check after.png shows what the user saw.
    await pickAt('.thumb')
    await recolor('#e05a4a', '#00ff00')
    await run(`(await wait(() => document.querySelector('[data-sketch-build]:not([disabled])'))).click()
      await wait(() => document.querySelector('[data-sketch-send]'))`)
    await shot('6-note')
    const frozen = await run(`const api = document.__prototypeComments.sketch
      const before = api.get().h.now
      document.querySelector('[data-sketch-send]').click()
      const sending = api.get().sending
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }))
      document.querySelector('[data-sketch-act=duplicate]').click()
      api.reset()
      const frozen = api.get().h.now === before
      await wait(() => document.querySelector('[data-sketch] [role=status]'))
      return [sending && frozen, before.items[0].to, document.querySelector('[data-sketch] [role=status]').textContent]`)
    assert.equal(frozen[0], true, 'keyboard, toolbar and direct edits are frozen during capture')
    assert.match(frozen[2], /It waits until .+ listens, on its next turn\./)
    await shot('7-sent')
    const inbox = proto(['inbox'])
    assert.match(inbox, /action: sketch/)
    assert.match(inbox, /\(before\.png\)[\s\S]*\(after\.png\)/)
    // The source still shows Requested after the inbox takes the request. Check it before the CLI
    // makes a new variant, which the page can automatically follow.
    await run(`const comments = document.__prototypeComments
      await wait(() => !comments.sketch.get().on && comments.sketch.pending())
      if (comments.store.get().place?.variant !== 'A') throw new Error('Expected the source variant')
      ;(await wait(() => document.querySelector('[data-bar] [data-decide-btn]'))).click()
      ;(await wait(() => document.querySelector('[data-group=ask]'))).click()
      // It shows Requested, and still opens Sketch: another sketch of the variant can be sent.
      await wait(() => document.querySelector('[data-request-extra="sketch"]:not([disabled])')?.textContent.includes('Requested'))`)
    await shot('8-requested')
    await page.key('Escape')
    await page.key('Escape')
    await run(`document.__prototypeComments.sketch.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
    assert.equal(await run(`return document.__prototypeComments.sketch.get().slot`), 2, 'sketch 1 waits: a new one is sketch 2')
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
    // Sketch 2 is sent too, as its own request, while sketch 1 waits.
    let sketch2 = ''
    {
      // (Zoomed in above, the top of the design is under the bar: the meter is moved by its foot.)
      const mb = await boxOf('.meter'), foot = [mb.x + mb.w / 2, mb.y + mb.h - 8]
      await page.drag(foot, [foot[0] - 150, foot[1] + 60])
      await run(`(await wait(() => document.querySelector('[data-sketch-build]:not([disabled])'))).click()
        ;(await wait(() => document.querySelector('[data-sketch-send]'))).click()
        await wait(() => document.querySelector('[data-sketch] [role=status]'))`)
      // (The inbox lists what it has not shown yet: sketch 1 was read above.)
      const second = proto(['inbox'])
      assert.match(second, /action: sketch/)
      assert.match(second, /Build a new variant from my sketch 2 of/)
      assert.match(second, /\(before\.png\)[\s\S]*\(after\.png\)/)
      // The page knows which sketches wait: opened again, Sketch starts sketch 3, and + skips past
      // a waiting one.
      await run(`const k = document.__prototypeComments.sketch
        await wait(() => !k.get().on)
        await wait(() => document.__prototypeComments.store.get().inbox?.batches.some(b => b.comments.some(c => c.slot === 2)))
        k.start('sketchy', 'A'); await wait(() => document.querySelector('[data-sketch-bar]'))`)
      assert.equal(await run(`return document.__prototypeComments.sketch.get().slot`), 3, 'sketches 1 and 2 wait: a new one is sketch 3')
      await run(`const k = document.__prototypeComments.sketch; k.cancel(); k.start('sketchy', 'A', { slot: 1 }); await wait(() => document.querySelector('[data-sketch-add]'))
        document.querySelector('[data-sketch-add]').click(); (await wait(() => document.querySelector('[data-sketch-add-blank]'))).click()`)
      assert.deepEqual(await run(`const s = document.__prototypeComments.sketch.get(); return [s.slot, s.slots.join()]`), [3, '1,3'], '+ skips sketch 2, which waits')
      await run(`document.__prototypeComments.sketch.cancel()`)
      sketch2 = second.match(/^batch (\S+)/m)[1]
    }
    const made1 = proto(['sketch', 'sketchy/A', '--request', inbox.match(/^batch (\S+)/m)[1] + '/1'])
    assert.match(made1, /s1 <(?:Knob|svg)>/)
    // Sketch 2 is handed over on its own: another copy, with its own sketch (the meter moved).
    const made2 = proto(['sketch', 'sketchy/A', '--request', sketch2 + '/1'])
    const copyOf = out => out.match(/^copy (\S+):/m)?.[1]
    assert.ok(copyOf(made1) && copyOf(made2) && copyOf(made1) !== copyOf(made2), `each sketch gets its own copy: ${copyOf(made1)}, ${copyOf(made2)}`)
    const sketch2Json = JSON.parse(readFileSync(join(made2.match(/^sketch (.+)$/m)[1].trim(), 'sketch.json'), 'utf8'))
    assert.deepEqual(sketch2Json.items.map(i => i.el.tag), ['canvas'], 'sketch 2 carries its own items')
    assert.match(sketch2Json.note, /my sketch 2 of/)
    // Sketch 1's pictures, where proto sketch wrote them.
    const shots = [join(made1.match(/^sketch (.+)$/m)[1].trim(), 'after.png')].filter(existsSync)
    assert.ok(shots.length, 'after.png is written')
    const greens = await run(`const img = new Image(); img.src = 'data:image/png;base64,${readFileSync(shots.at(-1)).toString('base64')}'; await img.decode()
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0)
      const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 200 && d[i] < 60 && d[i + 2] < 60) n++; return n`)
    const sentSketch = JSON.parse(readFileSync(join(shots.at(-1), '..', 'sketch.json'), 'utf8'))
    assert.deepEqual(sentSketch.items[0].to, frozen[1], 'the request uses the box from the start of capture')
    copyFileSync(shots.at(-1), join(evidence, 'sketch-after.png'))
    assert.ok(greens > 40, `after.png shows the recolored thumb: ${greens} green pixels`)
    console.log('OK: sketch mode')
  } finally { page.close() }
}
