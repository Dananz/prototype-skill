#!/usr/bin/env node
// What the comment overlay costs the page's main thread: at rest with pins on the design, at rest
// while picking, and while the pointer sweeps the design in comment mode (over plain parts, and over
// parts drawn with pointer-events: none, which the overlay has to see through to).
// Usage: node bench/comment-overlay.mjs [--runs 3] [--json <file>]
// PROTO_BENCH_SKILL_ROOT=<checkout> measures another checkout, for a before and after.
//
// Chrome's own counters (Performance.getMetrics), which cover the artboard's same-origin frame too.
// Every run makes the same number of moves; the figures are the median of the runs, per second.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { connectChrome, classicShell, waitReady } from '../scripts/chrome.mjs'
import { createBlankProject, runProto, SKILL } from './fixtures.mjs'

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback }
const RUNS = Number(arg('--runs', 3)), SECS = 4, MOVES = 300
const sleep = ms => new Promise(r => setTimeout(r, ms))
const median = xs => [...xs].sort((a, b) => a - b)[xs.length >> 1]

// About 1,000 elements: cards with a pass-through badge each, buttons whose icons the pointer passes
// through, a chart under a full-size pass-through SVG with marks and labels, and a spinner that never ends.
const DESIGN = `import { useState } from 'react'
const rows = Array.from({ length: 48 }, (_, i) => i), marks = Array.from({ length: 120 }, (_, i) => i)
export default function Page() {
  const [on, setOn] = useState(-1)
  return <main style={{ padding: 24, background: '#fff', color: '#18181b' }}>
    <style>{'@keyframes bench-spin { to { transform: rotate(360deg) } } :where(.bench-off) { pointer-events: none !important }'}</style>
    <header style={{ display: 'flex', gap: 12, alignItems: 'center', height: 40 }}><h1 data-shoot="title">Overlay bench</h1>
      <i style={{ width: 16, height: 16, borderRadius: 8, border: '2px solid #999', borderTopColor: 'transparent', animation: 'bench-spin 1s linear infinite' }} /></header>
    <section data-shoot="chart" style={{ position: 'relative', height: 260, margin: '12px 0', background: '#f4f4f5' }}>
      {marks.map(i => <div key={i} data-dot={i} onPointerEnter={() => setOn(i)} onPointerLeave={() => setOn(-1)} style={{ position: 'absolute', left: (i * 8 + 10) / 10 + '%', top: 60 + 50 * Math.sin(i / 6), width: 8, height: 8, borderRadius: 4, background: '#6366f1' }} />)}
      <svg width="100%" height="100%" viewBox="0 0 1000 260" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        {marks.map(i => <circle key={i} cx={i * 8 + 14} cy={170 + 40 * Math.cos(i / 5)} r="3" fill="#22c55e" />)}</svg>
      {rows.slice(0, 12).map(i => <span key={i} data-label={i} style={{ position: 'absolute', left: 2 + i * 8 + '%', bottom: 6, pointerEvents: 'none', fontSize: 11 }}>week {i}</span>)}
      {on >= 0 && <div data-readout style={{ position: 'absolute', left: 20, top: 8, padding: 6, background: '#18181b', color: '#fff', pointerEvents: 'none' }}>mark {on}</div>}
    </section>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 12 }}>{rows.map(i =>
      <article key={i} data-shoot={'card-' + i} style={{ position: 'relative', padding: 12, height: 150, border: '1px solid #e4e4e7', borderRadius: 10 }}>
        <span data-badge={i} className={i % 6 === 5 ? 'bench-off' : ''} style={{ position: 'absolute', right: 8, top: 8, padding: '2px 8px', borderRadius: 9, background: '#fde68a', fontSize: 11, pointerEvents: 'none' }}>new {i}</span>
        <h3>Card {i}</h3><p>Some words about this card, <b>bold</b> and <i>not</i>.</p>
        <ul>{[0, 1, 2].map(k => <li key={k}><span>line {k}</span></li>)}</ul>
        <button type="button"><svg width="12" height="12" style={{ pointerEvents: 'none' }}><path d="M0 0h12v12z" /></svg> Open</button>
      </article>)}</div>
  </main>
}
`

const project = createBlankProject('proto-bench-overlay-')
const app = join(project, '.prototypes', '_project')
const proto = (...args) => {
  const r = runProto([...args, '--project', project, '--session', 'overlay'], { timeout: 600_000 })
  if (r.status) throw new Error(`proto ${args[0]}: ${r.stdout}${r.stderr}`)
  return r.stdout
}
let chrome
try {
  const local = proto('up', '--name', 'Overlay').match(/^(?:local|url) (\S+)/m)[1]
  proto('add', 'bench', '--title', 'Bench', '--variants', 'A:Page')
  writeFileSync(join(app, 'src/protos/bench/A.tsx'), DESIGN)

  chrome = await connectChrome(null, { prefix: 'proto-bench-' })
  const { send } = chrome
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true })
  const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true })
  await classicShell(send, s)
  // Told it has the focus: headless Chrome holds back the frames of a page that is not in front.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }, s)
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, s)
  const ev = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s)
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  await send('Page.navigate', { url: `${local}bench/A?theme=light` }, s)
  await waitReady(ev)
  await ev(`(async () => {
    const until = async f => { for (const end = Date.now() + 15000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (f()) return; throw new Error('not ready: ' + f) }
    const D = () => document.querySelector('[data-view] iframe')?.contentDocument
    await until(() => D()?.querySelectorAll('[data-mount] article').length === 48 && document.querySelector('[data-view]').style.visibility === '')
    window.__bench = {
      at(sel, n = 0) { const f = document.querySelector('[data-view] iframe'), r = D().querySelectorAll('[data-mount] ' + sel)[n].getBoundingClientRect(), o = f.getBoundingClientRect(), k = o.width / f.offsetWidth; return [o.left + (r.left + r.width / 2) * k, o.top + (r.top + r.height / 2) * k] },
      pins() {
        const api = document.__prototypeComments, items = []
        for (const n of [1, 3, 6, 8, 10]) {
          api.commentOn(D().querySelector('[data-shoot=card-' + n + ']'))
          const { mode } = api.store.get()
          items.push({ id: 'bench-' + n, proto: 'bench', variant: 'A', n: items.length + 1, target: mode.target, body: ['words'], tags: [], at: Date.now() })
          api.act.close()
        }
        api.store.set({ items, held: null })
      },
      pick(on) { const api = document.__prototypeComments; if ((api.store.get().mode.kind === 'pick') !== on) document.querySelector('[data-act="comment:toggle"]').click() },
      state: () => ({ elements: D().querySelectorAll('[data-mount] *').length, pins: document.querySelectorAll('[data-comments] [data-comment]').length, mode: document.__prototypeComments.store.get().mode.kind, outline: document.querySelector('[data-comments] > .border-2')?.style.opacity ?? null }),
    }
  })()`)
  await send('Performance.enable', {}, s)
  const metrics = async () => Object.fromEntries((await send('Performance.getMetrics', {}, s)).metrics.map(m => [m.name, m.value]))
  const move = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' }, s)
  const at = (sel, n) => ev(`window.__bench.at(${JSON.stringify(sel)}, ${n ?? 0})`)
  // A path through these points, the same number of moves however many there are.
  const sweep = async points => {
    for (let i = 0; i < MOVES; i++) {
      const p = i / MOVES * (points.length - 1), k = Math.floor(p), t = p - k, [a, b] = [points[k], points[k + 1]]
      await move(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
      await sleep(8)
    }
  }
  const measure = async work => {
    await sleep(900)
    const a = await metrics()
    await work()
    const b = await metrics(), secs = b.Timestamp - a.Timestamp
    const ms = k => (b[k] - a[k]) * 1000 / secs, n = k => (b[k] - a[k]) / secs
    return { task: ms('TaskDuration'), script: ms('ScriptDuration'), style: ms('RecalcStyleDuration'), layout: ms('LayoutDuration'), styles: n('RecalcStyleCount'), layouts: n('LayoutCount') }
  }
  const cards = [0, 1, 2, 3, 4, 5, 11, 10, 9, 8, 7, 6]
  const scenes = {
    'at rest, no comments': async () => { await ev('__bench.pick(false)'); await move(5, 5); return measure(() => sleep(SECS * 1000)) },
    'at rest, 5 pins': async () => { await ev('__bench.pins()'); return measure(() => sleep(SECS * 1000)) },
    'picking, pointer still': async () => { await ev('__bench.pick(true)'); await move(...await at('[data-shoot=card-2] p')); await sleep(300); return measure(() => sleep(SECS * 1000)) },
    'picking, sweep over plain parts': async () => { const p = []; for (const n of cards) p.push(await at(`[data-shoot=card-${n}] p`)); return measure(() => sweep(p)) },
    'picking, sweep over pass-through parts': async () => { const p = []; for (const n of cards) p.push(await at('[data-badge]', n)); for (let i = 0; i < 12; i++) p.push(await at('[data-label]', i), await at('[data-dot]', i * 10)); return measure(() => sweep(p)) },
  }
  const got = {}
  for (let r = 0; r < RUNS; r++) {
    await ev('__bench.pick(false); document.__prototypeComments.store.set({ items: [] })')
    for (const [name, run] of Object.entries(scenes)) {
      ;(got[name] ??= []).push(await run())
      if (!r) console.error(name, JSON.stringify(await ev('__bench.state()')))
    }
  }
  const keys = ['task', 'script', 'style', 'layout', 'styles', 'layouts']
  const out = Object.fromEntries(Object.entries(got).map(([name, rs]) => [name, Object.fromEntries(keys.map(k => [k, +median(rs.map(x => x[k])).toFixed(1)]))]))
  console.log(`${SKILL}\nmedian of ${RUNS} runs, per second: main-thread ms (all, script, style recalc, layout) and counts\n`)
  console.log(''.padEnd(40) + ['all ms', 'script ms', 'style ms', 'layout ms', 'recalcs', 'layouts'].map(h => h.padStart(11)).join(''))
  for (const [name, v] of Object.entries(out)) console.log(name.padEnd(40) + keys.map(k => String(v[k]).padStart(11)).join(''))
  const file = arg('--json')
  if (file) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(out, null, 2)) }
} finally {
  chrome?.close()
  try { proto('rm', '--all') } catch { /* never came up */ }
  rmSync(project, { recursive: true, force: true })
}
process.exit(0)
