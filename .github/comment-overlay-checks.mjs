// The comment overlay without a frame loop. Pins and the hover outline stay on their elements however
// those move (a scroll, a style, a transition, a part growing beside them, an animation nothing
// announces, a device view), and the page is left alone at rest. What the pointer passes through is
// still picked, the same part a rule for the whole design would find, with no change to the design.
// PROTO_OVERLAY_BEFORE=1 skips what only holds without the loop, to run the rest on older code.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DESIGN = `import { useState } from 'react'
const box = (left, top, width, height, more = {}) => ({ position: 'absolute', left, top, width, height, ...more })
const off = { pointerEvents: 'none' }
export default function Page() {
  const [on, setOn] = useState(false)
  return <main style={{ position: 'relative', height: 1600, background: '#fff', color: '#111' }}>
    <style>{\`@keyframes ov-spin { to { transform: rotate(360deg) } } @keyframes ov-slide { to { transform: translateX(80px) } }
      :where(.ov-off) { pointer-events: none !important } .ov-tail::after { content: 'tail'; position: absolute; left: 100%; top: 0; width: 60px; height: 20px; background: #fcc }
      .ov-group:hover .ov-grow { height: 60px }\`}</style>
    <i style={box(700, 10, 20, 20, { border: '2px solid red', animation: 'ov-spin 1s linear infinite' })} />
    <div data-shoot="push" style={{ minHeight: 20 }} />
    <button data-shoot="pinned" style={{ display: 'block', marginLeft: 20, width: 160, height: 36 }}>Pinned</button>
    <div style={{ position: 'absolute', left: 0, top: 120, width: 700, height: 360 }} id="ov-stage">
      <section data-shoot="card" style={box(20, 0, 300, 160, { background: '#eef' })}>
        <span data-shoot="badge" style={box(200, 10, 80, 24, { ...off, background: '#fc0', borderRadius: 12 })}><b>New</b></span>
        <span data-shoot="firm" className="ov-off" style={box(200, 50, 80, 24, { background: '#fc0' })}>Firm</span>
        <span data-shoot="tail" className="ov-tail" style={box(20, 100, 60, 20, { ...off, background: '#cfc' })}>tip</span>
        <div style={box(100, 120, 60, 30, { overflow: 'hidden', background: '#ddd' })}><span data-shoot="clipped" style={box(30, 0, 90, 20, { ...off, background: '#f9c' })}>clipped</span></div>
        <span data-shoot="tilted" style={box(200, 100, 70, 20, { ...off, background: '#9cf', transform: 'rotate(30deg)' })}>tilt</span>
        <span inert style={box(120, 10, 40, 20, { ...off, background: '#ccc' })}>inert</span>
      </section>
      <section data-shoot="plot" style={box(350, 0, 320, 160, { background: '#f4f4f5' })}>
        <div data-shoot="dot" onPointerEnter={() => setOn(true)} onPointerLeave={() => setOn(false)} style={box(40, 60, 20, 20, { background: '#63f', borderRadius: 10 })} />
        <svg width="320" height="160" style={box(0, 0, 320, 160, off)}><circle cx="200" cy="80" r="20" fill="green" /><line x1="10" y1="140" x2="300" y2="140" stroke="red" strokeWidth="6" /></svg>
        <div style={box(0, 0, 320, 160, off)}><em data-shoot="label" style={box(150, 20, 60, 18, { background: '#fff' })}>label</em></div>
        {on && <div data-shoot="readout" style={box(70, 50, 90, 40, { ...off, background: '#111', color: '#fff' })}>readout</div>}
      </section>
    </div>
    <div style={box(20, 520, 300, 100)}><button data-shoot="low" style={{ width: 160, height: 36 }}>Low</button></div>
  </main>
}
`
const HELPERS = `
  const until = async (f, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 30))) if (f()) return true; return false }
  const wait = ms => new Promise(r => setTimeout(r, ms)), next = () => new Promise(r => requestAnimationFrame(r))
  const view = () => document.querySelector('[data-view] iframe')
  const D = () => view()?.contentDocument ?? document
  const q = n => D().querySelector('[data-mount] [data-shoot="' + n + '"]')
  const api = () => document.__prototypeComments
  const boxOf = el => { const r = el.getBoundingClientRect(), f = el.ownerDocument === document ? null : view(), o = f?.getBoundingClientRect() ?? { left: 0, top: 0, width: 1 }, k = f ? o.width / f.offsetWidth : 1; return { x: o.left + r.left * k, y: o.top + r.top * k, w: r.width * k, h: r.height * k } }
  const ring = () => { const e = document.querySelector('[data-comments] > .border-2'); return e && e.style.opacity === '1' ? e : null }
  const layer = () => document.querySelector('[data-comments]').getBoundingClientRect()
  // Where the outline is going (its own glide takes a moment), against its element; a clipped part's is cut with it.
  const ringOn = n => { const e = ring(), b = q(n) && boxOf(q(n)), L = layer(); return !!e && !!b && Math.abs(parseFloat(e.style.left) + 3 + L.left - b.x) < 1.5 && Math.abs(parseFloat(e.style.top) + 3 + L.top - b.y) < 1.5 && (n === 'clipped' || Math.abs(parseFloat(e.style.width) - 6 - b.w) < 1.5) }
  const outlined = () => [...D().querySelectorAll('[data-mount] [data-shoot]')].map(e => e.dataset.shoot).filter(n => ringOn(n)).join() || JSON.stringify([ring()?.getAttribute('style'), layer().x, layer().y])
  const pinOff = (n = 'pinned') => { const p = document.querySelector('[data-comments] [data-comment]'), b = boxOf(q(n)), L = layer(); return p ? Math.hypot(parseFloat(p.style.left) + 10 + L.left - b.x - b.w, parseFloat(p.style.top) + 10 + L.top - b.y) : 1e6 }
  const pinOn = n => pinOff(n) < 1.5
`

export async function commentOverlayChecks({ proto, app, openPage, fail }) {
  const before = !!process.env.PROTO_OVERLAY_BEFORE
  proto(['add', 'overlayfx', '--title', 'Overlay', '--variants', 'A:Page'])
  writeFileSync(join(app, 'src/protos/overlayfx/A.tsx'), DESIGN)
  const local = JSON.parse(readFileSync(join(app, 'session.json'), 'utf8')).localUrl
  const page = await openPage(`${local}overlayfx/A?theme=light`, { errors: true, init: `
    window.__frames = 0
    const raf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = f => raf(t => { window.__frames++; f(t) })` })
  const run = async (what, body) => {
    const r = await page.run(`(async () => { ${HELPERS}; ${body}; return 'ok' })().catch(e => String(e?.stack || e))`)
    if (r !== 'ok') fail(`comment overlay: ${what}: ${r}`)
  }
  const spot = (n, dx = .5, dy = .5) => page.run(`(() => { ${HELPERS}; const b = boxOf(q(${JSON.stringify(n)})); return [b.x + b.w * ${dx}, b.y + b.h * ${dy}] })()`)
  try {
    await run('the design mounts', `
      if (!await until(() => view() && q('pinned') && api()?.mount()?.contains(q('pinned')), 15000)) return 'never mounted in its artboard'
      api().commentOn(q('pinned'))
      const target = api().store.get().mode.target
      api().act.close()
      api().store.set({ held: null, items: [{ id: 'ov-1', proto: 'overlayfx', variant: 'A', n: 1, target, body: ['words'], tags: [], at: Date.now() }] })
      if (!await until(pinOn)) return 'its comment has no pin on it'`)

    // ---- at rest: an endless spinner beside it is no reason to look ----
    if (!before) await run('at rest', `
      await wait(2000)
      const n = window.__frames
      await wait(3000)
      const ran = window.__frames - n
      if (ran > 12) return ran + ' frame callbacks in 3 s with nothing moving'`)

    // ---- pins follow ----
    await run('pins follow', `
      const say = async (what, act, undo, ms = 400) => { const was = JSON.stringify(boxOf(q('pinned'))); await act(); if (!await until(() => JSON.stringify(boxOf(q('pinned'))) !== was, 1000)) return what + ' did not move what the pin is on'; if (!await until(pinOn, ms)) return what + ' left the pin ' + Math.round(pinOff()) + ' px behind'; await undo(); if (!await until(pinOn, ms)) return what + ', undone, left the pin behind' }
      const el = q('pinned'), push = q('push'), w = view().contentWindow
      const scroller = api().mount().parentElement
      const bad =
        await say('a scroll', () => { scroller.scrollTop = 30 }, () => { scroller.scrollTop = 0 })
        ?? await say('a part above growing', () => { push.style.height = '70px' }, () => { push.style.height = '' })
        ?? await say('a transform', () => { el.style.transform = 'translate(40px, 12px)' }, () => { el.style.transform = '' })
        ?? await say('an element put above it', () => { const d = document.createElement('p'); d.id = 'ov-p'; d.style.height = '44px'; push.append(d) }, () => D().getElementById('ov-p').remove())
        ?? await say('a stylesheet', () => { const s = D().createElement('style'); s.id = 'ov-s'; s.textContent = '[data-shoot=push] { margin-bottom: 33px }'; D().head.append(s) }, () => D().getElementById('ov-s').remove())
        ?? await say('a rule added by script', () => { const s = D().querySelector('style'); s.sheet.insertRule('[data-shoot=push] { margin-top: 21px }') }, () => D().querySelector('style').sheet.deleteRule(0), 1600)
        ?? await say('the stage getting narrower', () => { document.querySelector('[data-view]').style.width = '700px' }, () => { document.querySelector('[data-view]').style.width = '' })
      if (bad) return bad`)
    await run('pins keep up with motion', `
      const el = q('pinned'), worst = async ms => { let w = 0; for (const end = performance.now() + ms; performance.now() < end;) { await next(); w = Math.max(w, pinOff()) } return w }
      // The stage has just changed size: not while the view is still settling.
      await wait(1000)
      // 300 px in 600 ms is 8 px a frame at 60 Hz: more than a few frames behind is not following.
      el.style.transition = 'transform 600ms linear'; el.getBoundingClientRect(); el.style.transform = 'translateX(300px)'
      let off = await worst(700)
      if (off > 60) return 'a transition left the pin ' + Math.round(off) + ' px behind'
      if (!await until(pinOn, 300)) return 'the pin is not where the transition ended'
      el.style.transition = ''; el.style.transform = ''
      if (!await until(pinOn, 300)) return 'the pin did not come back'
      // Nothing changes on the page and nothing is dispatched: found by the slow look.
      const a = el.animate([{ transform: 'none' }, { transform: 'translateX(200px)' }], { duration: 2200, fill: 'forwards' })
      await wait(1300)
      off = await worst(700)
      if (off > 60) return 'element.animate() left the pin ' + Math.round(off) + ' px behind'
      await a.finished
      if (!await until(pinOn, 1300)) return 'the pin is not where element.animate() ended'
      a.cancel()
      if (!await until(pinOn, 1300)) return 'the pin did not come back from element.animate()'
      // An endless one that does move it is followed for as long as it runs.
      el.style.animation = 'ov-slide 1s linear infinite alternate'
      await wait(1500)
      off = await worst(800)
      if (off > 15) return 'an endless animation left the pin ' + Math.round(off) + ' px behind'
      el.style.animation = ''
      if (!await until(pinOn, 400)) return 'the pin stayed where the endless animation left it'`)
    await run('pins follow what is replaced and hidden', `
      const el = q('pinned'), again = el.cloneNode(true), pins = () => document.querySelectorAll('[data-comments] [data-comment]').length
      again.style.marginLeft = '90px'
      el.replaceWith(again)
      if (!await until(pinOn, 400)) return 'the pin did not move to the element that took its place'
      again.replaceWith(el)
      if (!await until(pinOn, 400)) return 'the pin did not move back'
      el.style.display = 'none'
      if (!await until(() => !pins(), 400)) return 'a hidden element kept its pin'
      el.style.display = 'block'
      if (!await until(pinOn, 400)) return 'the pin did not come back with its element'`)

    // ---- picking what the pointer passes through ----
    await run('picking starts', `document.querySelector('[data-act="comment:toggle"]').click(); if (!await until(() => api().store.get().mode.kind === 'pick')) return 'Comment did not start picking'`)
    await run('watches the design', `window.__changes = []; new MutationObserver(r => window.__changes.push(...r.map(x => x.type + ' ' + (x.attributeName ?? '') + ' ' + (x.target.dataset?.shoot ?? x.target.nodeName)))).observe(api().mount(), { subtree: true, childList: true, attributes: true, characterData: true })`)
    for (const [n, dx, dy] of [['card', .1, .5], ['badge', .8, .5], ['label'], ['tilted'], ['tail', .9, .5], ['clipped', .1, .5], ['low'], ['firm']]) {
      if (n === 'firm' && !before) await run('no rule for the whole design', `if (D().querySelector('[data-proto-see]')) return 'one was needed for parts that are not !important'`)
      await page.hover(...await spot(n, dx, dy))
      await run(`hovering ${n}`, `if (!await until(() => ringOn('${n}'), 1500)) return 'it is not what is outlined: that is ' + outlined()`)
    }
    if (!before) await run('picking leaves the design as it is', `if (window.__changes.length) return 'it changed the page: ' + [...new Set(window.__changes)].join(', ')`)
    // A readout a hover opened stays while the pointer goes onto it, and is picked.
    await page.hover(...await spot('dot'))
    await run('a hover opens its readout', `if (!await until(() => q('readout'), 1500)) return 'it did not open'`)
    for (const k of [.1, .3, .5, .7]) await page.hover(...await spot('readout', k))
    await run('the readout', `if (!await until(() => ringOn('readout'), 1500)) return 'it is not what is outlined: that is ' + outlined(); await wait(500); if (!q('readout')) return 'it closed under the pointer'`)
    // The outline follows too.
    await page.hover(...await spot('low'))
    await run('the outline follows', `
      if (!await until(() => ringOn('low'), 1500)) return 'no outline to follow'
      q('low').style.marginLeft = '50px'
      if (!await until(() => ringOn('low'), 400)) return 'a margin left it behind'
      api().mount().parentElement.scrollTop = 60
      if (!await until(() => ringOn('low'), 400)) return 'a scroll left it behind'
      q('low').style.marginLeft = ''; api().mount().parentElement.scrollTop = 0
      const low = q('low'), up = low.parentElement; low.remove()
      if (!await until(() => !ring(), 400)) return 'it stayed when its element went'
      up.append(low)`)

    // ---- the same part, at every point, as a rule that makes the whole design hit-testable ----
    // q: how the design is drawn, in the artboard's frame or right on the page.
    const SAME = `
      const url = performance.getEntriesByType('resource').map(e => e.name).find(u => /\\/shell\\/comments\\/dom\\.ts/.test(u)) ?? '/shell/comments/dom.ts'
      const { seeThrough } = await import(url)
      const d = D(), root = d.getElementById('ov-stage')
      const sheet = (() => { const s = document.implementation.createHTMLDocument('').createElement('style'), el = d.importNode(s); el.textContent = '[data-mount] * { pointer-events: auto !important; }'; d.head.append(el); el.sheet.disabled = true; return el.sheet })()
      const rule = (x, y, plain) => {
        if (!plain) return plain
        sheet.disabled = false
        let all
        try { all = d.elementsFromPoint(x, y) } finally { sheet.disabled = true }
        const p = plain.getBoundingClientRect()
        for (const el of all) {
          if (el === plain) return plain
          let h = el
          while (h && h.namespaceURI !== 'http://www.w3.org/1999/xhtml') h = h.parentElement
          if (!h || h.contains(plain) || !h.closest('[data-mount]')) continue
          const r = h.getBoundingClientRect()
          if (r.left <= p.left && r.top <= p.top && r.right >= p.right && r.bottom >= p.bottom) continue
          return h
        }
        return plain
      }
      const name = e => e && (e.dataset?.shoot ?? e.id ?? '') + '<' + e.localName + '>'
      const same = (what, step = 9) => {
        const b = root.getBoundingClientRect(), found = new Set()
        for (let y = b.top - 20; y < b.top + 200; y += step) for (let x = b.left; x < b.right; x += step) {
          const plain = d.elementFromPoint(x, y), a = seeThrough(d, x, y, plain), c = rule(x, y, plain)
          if (a !== c) throw new Error(what + ': at ' + Math.round(x - b.left) + ',' + Math.round(y - b.top) + ' over ' + name(plain) + ' it finds ' + name(a) + ', the rule ' + name(c))
          if (a !== plain) found.add(name(a))
        }
        return found
      }
      const found = same('as drawn', 4)
      for (const n of ['badge', 'firm', 'tail', 'clipped', 'tilted', 'label']) if (![...found].some(f => f.startsWith(n + '<'))) throw new Error(n + ' is nowhere to be found')
      // It keeps up with the design in the same breath as the change.
      const st = d.createElement('style')
      q('badge').style.pointerEvents = 'auto'; same('a part made hit-testable')
      q('badge').style.pointerEvents = 'none'; same('and passed through again')
      q('card').style.pointerEvents = 'none'; same('a whole card passed through'); q('card').style.pointerEvents = ''
      q('dot').className = 'ov-off'; const { x: dx, y: dy, width: dw } = q('dot').getBoundingClientRect(), over = d.elementFromPoint(dx + dw / 2, dy + dw / 2); if (over === q('dot') || seeThrough(d, dx + dw / 2, dy + dw / 2, over) !== q('dot')) throw new Error('a class that passes a part through went unseen'); same('a class'); q('dot').className = ''
      st.textContent = '[data-shoot=plot], [data-shoot=dot] { pointer-events: none }'; d.head.append(st); same('a stylesheet'); st.remove(); same('and it gone')
      const more = q('badge').cloneNode(true); more.style.left = '100px'; q('card').append(more); same('a part added'); more.remove(); same('and removed')
      d.body.style.pointerEvents = 'none'; same('the page off under a modal'); d.body.style.pointerEvents = ''
      q('firm').scrollIntoView(); same('scrolled')`
    await run('the same as the rule, in the artboard', SAME)
    const errors = page.errors().filter(e => !/favicon|404/.test(e))
    if (errors.length) fail(`comment overlay: the page reported ${errors.join('; ')}`)
    const bare = await openPage(`${local}overlayfx/A?theme=light&hints=0`)
    try {
      const r = await bare.run(`(async () => { ${HELPERS}; if (!await until(() => q('pinned'))) return 'never mounted'; ${SAME}; return 'ok' })().catch(e => String(e?.stack || e))`)
      if (r !== 'ok') fail(`comment overlay: the same as the rule, right on the page: ${r}`)
    } finally { bare.close() }

    // ---- the frame loads again under the outline: its element is in a page that is gone ----
    await page.hover(...await spot('low'))
    await run('the frame loading again', `
      if (!await until(() => ringOn('low'), 1500)) return 'no outline to begin with'
      const old = D()
      view().contentWindow.location.reload()
      if (!await until(() => D() !== old && api().mount()?.ownerDocument === D() && q('pinned'), 15000)) return 'it never came back'
      if (!await until(pinOn, 1500)) return 'the pin is not on its element'
      q('pinned').style.marginLeft = '77px'
      if (!await until(pinOn, 400)) return 'the pin no longer follows'
      q('pinned').style.marginLeft = '20px'
      if (ring() && !ringOn('low')) return 'the outline is still where the old page had it'`)

    // ---- zoomed: the design is drawn somewhere else, at another scale ----
    await run('picking stops', `document.querySelector('[data-act="comment:toggle"]').click(); if (!await until(() => api().store.get().mode.kind === 'idle')) return 'still picking'; api().mount().parentElement.scrollTop = 0; if (!await until(pinOn, 400)) return 'scrolled back, its pin is not on it'`)
    const zoomAt = await spot('pinned')
    const wide = await page.run(`(() => { ${HELPERS}; return boxOf(q('card')).w })()`)
    await page.mouse('mouseWheel', ...zoomAt, { button: 'none', deltaX: 0, deltaY: 60, modifiers: 2 })
    await run('a zoom', `
      if (!await until(() => Math.abs(boxOf(q('card')).w - ${wide}) > 10, 1500)) return 'ctrl and the wheel did not zoom the view'
      if (!await until(pinOn, 400)) return 'it left the pin ' + Math.round(pinOff()) + ' px behind'`)
  } finally { page.close() }
  proto(['archive', 'overlayfx'])
  console.log('\nOK: the comment overlay follows the design without a frame loop, and sees through to what the pointer passes')
}
