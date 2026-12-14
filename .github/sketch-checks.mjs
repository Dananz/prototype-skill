// Sketch mode (app/shell/sketch/): its edit model, the server's check of a sketch request, and
// `proto sketch` taking it, which shares its copy with `proto polish`.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { Worker } from 'node:worker_threads'
import { receive, sketchOf } from '../app/server.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const code = stripTypeScriptTypes(readFileSync(join(repo, 'app/shell/sketch/model.ts'), 'utf8'))
const M = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
const G = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(readFileSync(join(repo, 'app/shell/sketch/guides.ts'), 'utf8').replace(/^import type .*$/m, ''))).toString('base64')}`)

const knob = { selector: ':scope > div:nth-child(1) > section:nth-child(2) > div:nth-child(2) > div:nth-child(1)', src: 'synth/A.tsx:7', component: 'Knob', tag: 'div', text: 'PITCH', rect: { x: 52, y: 143, w: 56, h: 76 } }
const meter = { selector: ':scope > div:nth-child(1) > canvas:nth-child(3)', tag: 'canvas', text: '', rect: { x: 300, y: 150, w: 18, h: 120 } }

test('lifting, moving, copying, hiding and recoloring are steps that undo and redo', () => {
  let h = M.history()
  const [lifted, id] = M.lift(h.now, knob)
  assert.equal(M.changed(lifted), false, 'a lifted element that has not moved changes nothing')
  assert.equal(M.lift(lifted, knob)[1], id, 'an element is lifted once')
  h = M.commit(h, M.place(lifted, id, { x: 120.4, y: 180.6, w: 84, h: 114 }))
  assert.deepEqual(h.now.items[0].to, { x: 120, y: 181, w: 84, h: 114 })
  const [copied, cid] = M.duplicate(h.now, id)
  h = M.commit(h, copied)
  assert.deepEqual(h.now.items.find(i => i.id === cid), { id: cid, kind: 'copy', el: knob, to: { x: 136, y: 197, w: 84, h: 114 }, of: id, z: 2 })
  // A copy of a copy names the item the first copy was made from.
  assert.equal(M.duplicate(h.now, cid)[0].items.at(-1).of, id)
  h = M.commit(h, M.hide(h.now, meter)[0])
  h = M.commit(h, M.recolor(h.now, id, '#e8b04a', '#4ac1e8'))
  assert.deepEqual(h.now.items[0].colors, [{ from: '#e8b04a', to: '#4ac1e8' }])
  assert.equal(M.recolor(h.now, id, '#e8b04a', '#e8b04a').items[0].colors, undefined, 'a color set back drops the change')
  assert.equal(h.past.length, 4)
  const back = M.undo(M.undo(h))
  assert.equal(back.now.items.length, 2)
  assert.deepEqual(M.redo(M.redo(back)).now, h.now)
  // Delete: a copy goes, a lifted element is hidden where it was, and comes back where it was.
  const removed = M.remove(M.remove(h.now, cid), id)
  assert.deepEqual(removed.items.map(i => [i.id, i.kind]), [[id, 'hide'], ['s3', 'hide']])
  assert.deepEqual(M.unhide(removed, id).items.map(i => i.id), ['s3'])
  // Order moves one step among the pictures only.
  const ordered = M.order(h.now, id, 1)
  assert.ok(ordered.items.find(i => i.id === id).z > ordered.items.find(i => i.id === cid).z)
  assert.equal(M.order(ordered, id, 1), ordered, 'already on top')
})

test('the payload carries what changed, and what a copy needs; drafts restore only matching elements', () => {
  let s = M.empty()
  ;[s] = M.lift(s, knob)
  ;[s] = M.lift(s, meter)
  const [withCopy] = M.duplicate(s, 's1')
  const p = M.payload(withCopy, { w: 1024.4, h: 758 })
  assert.deepEqual(p.stage, { w: 1024, h: 758 })
  assert.deepEqual(p.items.map(i => i.id), ['s1', 's3'], 'the unmoved meter is left out; the unmoved knob stays for its copy')
  assert.deepEqual(sketchOf(p).items.map(i => i.kind), ['move', 'copy'])
  const draft = M.readDraft(JSON.stringify({ ...withCopy, stage: p.stage }))
  assert.deepEqual(draft, { ...withCopy, stage: p.stage })
  assert.equal(M.readDraft('{"items":[{"id":"x"}],"next":2}'), null)
  assert.equal(M.readDraft('not json'), null)
  // The variant changed: the knob's selector now finds the SHAPE knob. It and its copy are dropped.
  const { sketch, lost } = M.restore(draft, p.stage, el => el.tag === 'canvas' ? { ...el, rect: { ...el.rect, x: 200 } } : { ...el, text: 'SHAPE' })
  assert.equal(lost, 2)
  assert.deepEqual(sketch.items.map(i => i.id), ['s2'])
  assert.equal(sketch.items[0].el.rect.x, 200, 'the source box is read from the live element')
  assert.equal(M.restore(draft, { w: 640, h: 758 }, el => el).lost, 3, 'a different stage invalidates the layout')
  assert.equal(M.restore(M.readDraft(JSON.stringify(withCopy)), p.stage, el => el).lost, 3, 'older drafts have no stage to verify')
})

test('the server keeps a valid sketch whole and refuses anything else', () => {
  const move = { id: 's1', kind: 'move', el: knob, to: { x: 120, y: 180, w: 84, h: 114 }, z: 1, colors: [{ from: '#e8b04a', to: '#4ac1e8' }] }
  const ok = { stage: { w: 1024, h: 758 }, items: [move, { id: 's2', kind: 'copy', of: 's1', el: knob, to: { x: 220, y: 180, w: 84, h: 114 }, z: 2 }, { id: 's3', kind: 'hide', el: meter, z: 0 }] }
  const kept = sketchOf(ok)
  assert.deepEqual(kept.items.map(i => [i.id, i.kind, i.to?.w, i.of, i.colors?.[0]?.to]), [['s1', 'move', 84, undefined, '#4ac1e8'], ['s2', 'copy', 84, 's1', undefined], ['s3', 'hide', undefined, undefined, undefined]])
  assert.equal(kept.items[0].el.component, 'Knob')
  const bad = [
    null, { stage: { w: 0, h: 10 }, items: [move] }, { stage: ok.stage, items: [] },
    { stage: ok.stage, items: [{ ...move, id: 'x1' }] }, { stage: ok.stage, items: [move, move] },
    { stage: ok.stage, items: [{ ...move, kind: 'rotate' }] }, { stage: ok.stage, items: [{ ...move, to: undefined }] },
    { stage: ok.stage, items: [{ ...move, to: { x: 0, y: 0, w: 0, h: 5 } }] }, { stage: ok.stage, items: [{ ...move, el: { tag: 'div' } }] },
    { stage: ok.stage, items: [{ ...move, colors: [{ from: 'red', to: '#ffffff' }] }] },
    { stage: ok.stage, items: [{ id: 's2', kind: 'copy', of: 's9', el: knob, to: move.to }] },
    { stage: ok.stage, items: Array.from({ length: 201 }, (_, n) => ({ ...move, id: `s${n + 1}` })) },
  ]
  for (const b of bad) assert.throws(() => sketchOf(b), /sketch/i, JSON.stringify(b)?.slice(0, 120))
})

const cli = (project, session, ...args) => spawnSync(process.execPath, [
  join(repo, 'scripts/proto.mjs'), ...args, '--project', project, '--session', session,
], { encoding: 'utf8', env: { ...process.env, PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1' } })
const okRun = r => { assert.equal(r.status, 0, r.stderr || r.stdout); return r.stdout }
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

test('a sketch request is one per variant, and proto sketch copies, lists, hands over and discards', t => {
  const root = mkdtempSync(join(tmpdir(), 'proto-sketch-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const put = (path, data) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), typeof data === 'string' ? data : JSON.stringify(data)) }
  const read = path => readFileSync(join(root, path), 'utf8')
  const app = '.prototypes/_project', folder = `${app}/src/protos/synth`
  put(`${app}/session.json`, { id: 'owner', stack: 'react', url: 'http://localhost:5000/' })
  put(`${folder}/meta.ts`, 'export default ' + JSON.stringify({ title: 'Synth', session: 'owner', owner: 'owner', picked: 'A', variants: { A: 'Panel' } }))
  const source = 'export default function A() { return <main>Synth</main> }\n'
  put(`${folder}/A.tsx`, source)
  const dial = { selector: `${knob.selector} > svg:nth-child(1)`, tag: 'svg', text: '', rect: { x: 52, y: 143, w: 56, h: 56 } }
  const sketch = { stage: { w: 1024, h: 758 }, items: [{ id: 's1', kind: 'move', el: knob, to: { x: 120, y: 180, w: 84, h: 114 }, z: 1 }, { id: 's2', kind: 'hide', el: meter, z: 0 }, { id: 's3', kind: 'copy', el: knob, to: { x: 300, y: 180, w: 84, h: 114 }, of: 's1', z: 2, holes: [dial] }] }
  const ask = { route: 'synth/A', text: 'Build a new variant from my sketch of #1', action: 'sketch', sketch, images: [{ dataUrl: PNG, name: 'before.png' }, { dataUrl: PNG, name: 'after.png' }] }
  const send = (c = ask) => receive({ comments: [c] }, join(root, app)).batch
  assert.throws(() => send({ ...ask, sketch: { ...sketch, items: [] } }), /sketch.*items/)
  assert.throws(() => send({ ...ask, sketch: { ...sketch, items: [{ ...sketch.items[0], z: -1 }] } }), e => e.status === 400 && /s1.*z/.test(e.message))
  assert.throws(() => send({ ...ask, target: { selector: 'main' } }), /whole variant/)
  assert.throws(() => send({ ...ask, action: 'build' }), /only a sketch action carries a sketch/)
  const sent = send()
  assert.deepEqual(sent.comments[0].sketch.items.map(i => i.id), ['s1', 's2', 's3'], 'the sketch is kept in the batch')
  assert.equal(sent.comments[0].sketch.items[2].holes[0].selector, dial.selector, "a copy's holes are kept")
  assert.throws(() => send(), e => e.status === 409, 'a second sketch of the same variant is refused while the first waits')
  const ref = `${sent.id}/1`
  assert.match(okRun(cli(root, 'first', 'inbox', '--ask')), /action: sketch \(build a new variant from the layout the user sketched: read references\/sketch\.md/)
  assert.match(cli(root, 'first', 'sketch', 'synth/A').stderr, /--request <batch>\/<n>/)
  assert.match(cli(root, 'first', 'sketch', 'synth/A', '--request', ref, '--use', 'prototype:unslop').stderr, /--use is for proto polish/)
  assert.match(cli(root, 'first', 'polish', 'synth/A', '--request', ref).stderr, /not an open polish request/)
  const out = okRun(cli(root, 'first', 'sketch', 'synth/1', '--request', ref))
  assert.match(out, /copy synth\/B.*\nworkflow prototype:sketch: .*references[\\/]sketch\.md/)
  assert.match(out, /s1 <Knob> "PITCH" at synth\/A\.tsx:7 moved \+68,\+37, resized 56x76 -> 84x114 \(150%\)/)
  assert.match(out, /s2 hide <canvas> \(was at 300,150 18x120\)/)
  assert.match(out, /s3 another <Knob> "PITCH" at synth\/A\.tsx:7, copied from s1, at 300,180 84x114, without <svg> \(taken out of it\)/)
  const dir = join(root, app, '.proto/sketches', `${sent.id}-1`)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'sketch.json'), 'utf8')).items.length, 3)
  assert.ok(existsSync(join(dir, 'before.png')) && existsSync(join(dir, 'after.png')))
  const originals = join(root, app, '.proto/inbox/taken', sent.id)
  assert.equal(statSync(join(dir, 'before.png')).ino, statSync(join(originals, '1.png')).ino, 'the handoff shares inbox image storage')
  assert.equal(statSync(join(dir, 'after.png')).ino, statSync(join(originals, '2.png')).ino)
  const meta = () => JSON.parse(read(`${folder}/meta.ts`).split('export default ')[1])
  assert.equal(meta().variants.B, 'Panel · Sketch')
  assert.equal(read(`${folder}/B.tsx`), source)
  // A retry from another conversation takes the same copy over.
  assert.match(okRun(cli(root, 'second', 'sketch', 'synth/A', '--request', ref)), /copy synth\/B/)
  assert.equal(meta().owner, 'second')
  assert.deepEqual(Object.keys(meta().variants), ['A', 'B'])
  // Cancelled: the untouched copy goes; an edited one stays.
  assert.match(okRun(cli(root, 'second', 'sketch', 'synth/B', '--discard')), new RegExp(`discarded synth/B\\. Close the request: proto reply ${ref}`))
  assert.equal(existsSync(join(root, folder, 'B.tsx')), false)
  assert.equal(existsSync(dir), false, 'discard removes the handoff directory')
  assert.ok(existsSync(join(originals, '1.png')), 'discard preserves the inbox attachment')
  rmSync(join(originals, '1.png'))
  rmSync(join(originals, '2.png'))
  const noImages = cli(root, 'second', 'sketch', 'synth/A', '--request', ref)
  okRun(noImages)
  assert.match(noImages.stderr, /missing before\.png[\s\S]*missing after\.png/i)
  assert.match(okRun(cli(root, 'second', 'sketch', 'synth/A', '--request', ref)), /copy synth\/B/)
  put(`${folder}/B.tsx`, source.replace('Synth', 'Sketched'))
  assert.match(cli(root, 'second', 'sketch', 'synth/B', '--discard').stderr, /has been edited/)
  assert.ok(existsSync(dir), 'refusing discard preserves the handoff')
  assert.match(cli(root, 'second', 'sketch', 'synth/A', '--discard').stderr, /not a polish copy \(proto polish\) or sketch copy/)
  okRun(cli(root, 'second', 'reply', ref, 'Built from your sketch', '--until', 'synth/B'))
  okRun(cli(root, 'second', 'done', 'synth/B'))
  assert.equal(JSON.parse(read(`${app}/.proto/inbox/taken/${sent.id}/batch.json`)).comments[0].done, true)
  assert.notEqual(send().id, sent.id, 'once built, the variant can be sketched again')
  assert.equal(read(`${folder}/A.tsx`), source)
})

test('showing a copied element again keeps it for its copies; a second sketch is refused, not dropped, but another sketch is its own request', t => {
  let s = M.empty(), id, cid
  ;[s, id] = M.lift(s, knob)
  ;[s, cid] = M.duplicate(s, id)
  s = M.remove(s, id)
  const back = M.unhide(s, id)
  assert.deepEqual(back.items.find(i => i.id === id).to, knob.rect, 'back where it was, lifted')
  const sent = M.payload(back, { w: 800, h: 600 })
  assert.ok(sketchOf(sent), 'the copy still has its original')
  assert.deepEqual(sent.items.map(i => i.id), [id, cid])
  const root = mkdtempSync(join(tmpdir(), 'proto-sketch-twice-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const app = join(root, '.prototypes/_project')
  mkdirSync(join(app, 'src/protos/synth'), { recursive: true })
  writeFileSync(join(app, 'session.json'), JSON.stringify({ id: 'owner', stack: 'react', url: 'http://localhost:5000/' }))
  writeFileSync(join(app, 'src/protos/synth/meta.ts'), 'export default ' + JSON.stringify({ title: 'Synth', session: 'owner', variants: { A: 'Panel' } }))
  writeFileSync(join(app, 'src/protos/synth/A.tsx'), 'export default function A() { return <main /> }\n')
  const ask = { route: 'synth/A', text: 'Sketch', action: 'sketch', sketch: sent }
  receive({ comments: [ask] }, app)
  assert.throws(() => receive({ comments: [ask] }, app), e => e.status === 409 && /already waiting/.test(e.message))
  // Another sketch of the same variant is its own request; it too waits one at a time.
  const second = receive({ comments: [{ ...ask, slot: 2 }] }, app)
  assert.equal(second.batch.comments[0].slot, 2)
  assert.throws(() => receive({ comments: [{ ...ask, slot: 2 }] }, app), e => e.status === 409 && /already waiting/.test(e.message))
  assert.throws(() => receive({ comments: [{ ...ask, slot: 0 }] }, app), /slot/)
  assert.throws(() => receive({ comments: [{ route: 'synth/A', text: 'x', action: 'more', slot: 2 }] }, app), /only a sketch/)
  assert.throws(() => sketchOf({ ...sent, items: [{ ...sent.items[0], el: { ...knob, rect: { x: 0, y: 0, w: 0, h: 10 } } }] }), /s1.*el\.rect/)
})

test('a part taken out of a moved group starts where the group shows it', () => {
  const panel = { selector: ':scope > div > section:nth-child(3)', tag: 'section', text: 'A D S R', rect: { x: 200, y: 100, w: 200, h: 100 } }
  const fader = { selector: ':scope > div > section:nth-child(3) > input:nth-child(4)', tag: 'input', text: '', rect: { x: 350, y: 120, w: 20, h: 60 } }
  let s = M.empty(), g, p
  ;[s, g] = M.lift(s, panel)
  s = M.place(s, g, { x: 500, y: 400, w: 400, h: 200 })
  const group = s.items.find(i => i.id === g)
  assert.deepEqual(M.inside(group, fader.rect), { x: 800, y: 440, w: 40, h: 120 }, 'moved and scaled with the group')
  ;[s, p] = M.lift(s, fader, group)
  assert.deepEqual(s.items.find(i => i.id === p).to, { x: 800, y: 440, w: 40, h: 120 })
  assert.deepEqual(s.items.find(i => i.id === p).el.rect, fader.rect, 'its element still says where it is in the design')
  // Not in a group, a part starts where it is.
  assert.deepEqual(M.lift(M.empty(), fader)[0].items[0].to, fader.rect)
  assert.deepEqual(M.payload(s, { w: 1000, h: 800 }).items.map(i => i.id), [g, p])
})

test('a part dropped back on its group moves and scales with it, and the request says so', () => {
  const panel = { selector: ':scope > div > section:nth-child(3)', tag: 'section', text: 'A D S R', rect: { x: 200, y: 100, w: 200, h: 100 } }
  const fader = { selector: ':scope > div > section:nth-child(3) > input:nth-child(4)', tag: 'input', text: '', rect: { x: 350, y: 120, w: 20, h: 60 } }
  let s = M.empty(), g, p
  ;[s, g] = M.lift(s, panel)
  ;[s, p] = M.lift(s, fader, s.items[0])
  s = M.place(s, p, { x: 250, y: 130, w: 20, h: 60 })
  s = M.attach(s, p, g)
  assert.equal(s.items.find(i => i.id === p).in, g)
  assert.ok(s.items.find(i => i.id === p).z > s.items.find(i => i.id === g).z, 'drawn over its group')
  // The group moves by 100,50 and doubles: the part keeps its place in it.
  s = M.place(s, g, { x: 300, y: 150, w: 400, h: 200 })
  assert.deepEqual(s.items.find(i => i.id === p).to, { x: 400, y: 210, w: 40, h: 120 })
  const sent = M.payload(s, { w: 1000, h: 800 })
  assert.equal(sent.items.find(i => i.id === p).in, g)
  const kept = sketchOf({ stage: { w: 1000, h: 800 }, items: sent.items })
  assert.equal(kept.items.find(i => i.id === p).in, g)
  // Dropped elsewhere, it is on its own again; hiding the group hides it too.
  assert.equal(M.attach(s, p).items.find(i => i.id === p).in, undefined)
  assert.deepEqual(M.remove(s, g).items.find(i => i.id === p), { id: p, kind: 'hide', el: s.items.find(i => i.id === p).el, z: s.items.find(i => i.id === p).z, in: g })
  // The server refuses a part of a group that is not a moved item of the same sketch.
  const one = sent.items.find(i => i.id === p)
  assert.throws(() => sketchOf({ stage: { w: 1000, h: 800 }, items: [one] }), /s2.*group/)
  assert.throws(() => sketchOf({ stage: { w: 1000, h: 800 }, items: [{ ...one, in: one.id }] }), /s2.*cycle/)
})

test('hiding or copying a group takes the parts put back in it along', () => {
  const panel = { selector: ':scope > div > section:nth-child(3)', tag: 'section', text: 'A D S R', rect: { x: 200, y: 100, w: 200, h: 100 } }
  const fader = { selector: ':scope > div > section:nth-child(3) > input:nth-child(4)', tag: 'input', text: '', rect: { x: 350, y: 120, w: 20, h: 60 } }
  let s = M.empty(), g, p
  ;[s, g] = M.lift(s, panel)
  ;[s, p] = M.lift(s, fader, s.items[0])
  s = M.attach(M.place(s, p, { x: 250, y: 130, w: 20, h: 60 }), p, g)
  // A copy of the group comes with a copy of its part, in the same place on it, and carries it.
  const [copied, c] = M.duplicate(s, g)
  const cp = copied.items.find(i => i.in === c)
  assert.deepEqual([cp.kind, cp.of, cp.to], ['copy', p, { x: 266, y: 146, w: 20, h: 60 }])
  assert.ok(cp.z > copied.items.find(i => i.id === c).z)
  const moved = M.place(copied, c, { x: 416, y: 216, w: 200, h: 100 })
  assert.deepEqual(moved.items.find(i => i.id === cp.id).to, { x: 466, y: 246, w: 20, h: 60 })
  const kept = sketchOf(M.payload(moved, { w: 1000, h: 800 }))
  assert.equal(kept.items.find(i => i.id === cp.id).in, c, 'the server keeps a copy in a copied group')
  // Deleting the copy deletes its part.
  assert.deepEqual(M.remove(moved, c).items.map(i => i.id), [g, p])
  // Hiding the group hides its part; showing the group shows the part again.
  const hid = M.remove(s, g)
  assert.deepEqual(hid.items.map(i => [i.id, i.kind, i.in]), [[g, 'hide', undefined], [p, 'hide', g]])
  assert.equal(M.payload(hid, { w: 1000, h: 800 }).items.some(i => i.in), false)
  assert.ok(sketchOf(M.payload(hid, { w: 1000, h: 800 })), 'a hidden group and part is a valid sketch')
  assert.deepEqual(M.unhide(hid, g).items, [])
})

test('several items picked together move, copy and hide as one edit, a group with its parts once', () => {
  const panel = { selector: ':scope > div > section:nth-child(3)', tag: 'section', text: 'A D S R', rect: { x: 200, y: 100, w: 200, h: 100 } }
  const fader = { selector: ':scope > div > section:nth-child(3) > input:nth-child(4)', tag: 'input', text: '', rect: { x: 350, y: 120, w: 20, h: 60 } }
  let s = M.empty(), g, p, k
  ;[s, g] = M.lift(s, panel)
  ;[s, p] = M.lift(s, fader, s.items[0])
  s = M.attach(s, p, g)
  ;[s, k] = M.lift(s, knob)
  // The part is in the group: picked with it, it moves once, with the group.
  assert.deepEqual(M.roots(s, [g, p, k, 'nope']), [g, k])
  const moved = M.shift(s, [p, g, k], 10, -5)
  assert.deepEqual(moved.items.map(i => i.to), [{ x: 210, y: 95, w: 200, h: 100 }, { x: 360, y: 115, w: 20, h: 60 }, { x: 62, y: 138, w: 56, h: 76 }])
  let h = M.commit(M.history(s), moved)
  assert.deepEqual(M.undo(h).now, s, 'one undo puts every one back')
  // Copying both: the group's copy brings its part's copy; the part is not copied twice.
  const [copied, made] = M.duplicateAll(s, [g, p, k])
  assert.equal(made.length, 2)
  assert.equal(copied.items.length, s.items.length + 3)
  assert.ok(copied.items.some(i => i.kind === 'copy' && i.of === p && i.in === made[0]))
  // Hiding both: the group's part hides with it.
  const hid = M.removeAll(s, [k, g, p])
  assert.deepEqual(hid.items.map(i => [i.id, i.kind, i.in]), [[g, 'hide', undefined], [p, 'hide', g], [k, 'hide', undefined]])
})

test('several items saved as a group (Ctrl+G) stay together, copy as a new group and are sent with their set', () => {
  const panel = { selector: ':scope > div > section:nth-child(3)', tag: 'section', text: 'A D S R', rect: { x: 200, y: 100, w: 200, h: 100 } }
  let s = M.empty(), a, b
  ;[s, a] = M.lift(s, panel)
  ;[s, b] = M.lift(s, knob)
  assert.equal(M.group(s, [a]), s, 'one item is no group')
  const g = M.group(s, [a, b])
  const set = g.items[0].set
  assert.match(set, /^g\d+$/)
  assert.deepEqual(g.items.map(i => i.set), [set, set])
  assert.deepEqual(M.setOf(g, b), [b, a])
  assert.ok(M.changed(g), 'a group saved without moving still asks for something')
  // Sent with its set; the server keeps a good set and drops a bad one.
  const sent = M.payload(g, { w: 1000, h: 800 })
  assert.deepEqual(sent.items.map(i => i.set), [set, set])
  assert.deepEqual(sketchOf(sent).items.map(i => i.set), [set, set])
  assert.equal(sketchOf({ ...sent, items: sent.items.map(i => ({ ...i, set: 'x; drop' })) }).items[0].set, undefined)
  // Copies of the group are a group of their own.
  const [copied, made] = M.duplicateAll(g, [a, b])
  const sets = made.map(id => copied.items.find(i => i.id === id).set)
  assert.ok(sets[0] && sets[0] === sets[1] && sets[0] !== set)
  // Hiding one leaves a group of one, which is no group; grouping again moves items to the new set.
  assert.deepEqual(M.tidy(M.remove(g, a)).items.map(i => i.set), [undefined, undefined])
  assert.equal(M.removeAll(g, [a]).items.find(i => i.id === b).set, undefined)
  // Ungrouping one ungroups all of it; the draft keeps the set.
  assert.deepEqual(M.ungroup(g, [b]).items.map(i => i.set), [undefined, undefined])
  assert.deepEqual(M.readDraft(JSON.stringify(g)).items.map(i => i.set), [set, set])
})

test('lifting an element after parts of it keeps them drawn over it, and the ones still on it move with it', () => {
  const panel = { selector: ':scope > div > section:nth-child(1)', tag: 'section', text: 'OSC', rect: { x: 0, y: 0, w: 300, h: 200 } }
  const k1 = { ...knob, selector: ':scope > div > section:nth-child(1) > div:nth-child(1)', rect: { x: 20, y: 20, w: 50, h: 50 } }
  const k2 = { ...knob, selector: ':scope > div > section:nth-child(1) > div:nth-child(2)', rect: { x: 100, y: 20, w: 50, h: 50 } }
  let s = M.empty(), a, b, p
  ;[s, a] = M.lift(s, k1)
  ;[s, b] = M.lift(s, k2)
  s = M.place(s, b, { x: 600, y: 20, w: 50, h: 50 }) // dragged off the panel
  s = M.group(s, [a, b])
  ;[s, p] = M.lift(s, panel)
  const inPanel = o => o.el.selector.startsWith(panel.selector + ' >')
  const adopted = M.adopt(s, p, inPanel)
  const z = id => adopted.items.find(i => i.id === id).z
  assert.ok(z(p) < z(a) && z(p) < z(b), 'the panel goes under the parts lifted from it: ' + JSON.stringify(adopted.items.map(i => [i.id, i.z])))
  assert.equal(adopted.items.find(i => i.id === a).in, p, 'the knob still on it is its part')
  assert.equal(adopted.items.find(i => i.id === b).in, undefined, 'the knob dragged off it stays apart')
  assert.deepEqual(adopted.items.map(i => i.set), s.items.map(i => i.set), 'the saved group is kept')
  // Moving the panel moves the knob on it.
  const moved = M.place(adopted, p, { x: 0, y: 40, w: 300, h: 200 })
  assert.equal(moved.items.find(i => i.id === a).to.y, 60)
  assert.equal(M.adopt(s, p, () => false), s, 'nothing inside it: nothing changes')
})

const stage = { w: 800, h: 600 }
const nested = () => {
  let s = M.empty()
  for (const [n, x] of [10, 20, 30].entries()) {
    ;[s] = M.lift(s, { ...knob, selector: `#nested-${n}`, rect: { x, y: x, w: 100 - n * 20, h: 100 - n * 20 } })
  }
  return M.attach(M.attach(s, 's3', 's2'), 's2', 's1')
}

test('moving and resizing a nested group transforms its grandchild exactly once', () => {
  const moved = M.place(nested(), 's1', { x: 50, y: 60, w: 200, h: 150 })
  assert.deepEqual(moved.items[2].to, { x: 90, y: 90, w: 120, h: 90 })
})

test('duplicating a nested group remaps both levels of containment', () => {
  const [copied] = M.duplicate(nested(), 's1')
  assert.deepEqual(copied.items.slice(3).map(i => [i.id, i.in, i.of, i.to.x]), [
    ['s4', undefined, 's1', 26], ['s5', 's4', 's2', 36], ['s6', 's5', 's3', 46],
  ])
})

test('lifting a hidden descendant detaches it from the hidden group', () => {
  const [s] = M.lift(M.remove(nested(), 's1'), nested().items[1].el)
  assert.equal(s.items[1].in, undefined)
  assert.ok(sketchOf(M.payload(s, stage)))
})

test('the validator identifies invalid source geometry, order, copy and group references', () => {
  const items = nested().items
  for (const [patch, message] of [
    [{ el: { ...items[0].el, rect: { x: 20001, y: 0, w: 12, h: 12 } } }, /s1.*el\.rect/],
    [{ z: 1.5 }, /s1.*z/],
    [{ z: 1001 }, /s1.*z/],
    [{ z: undefined }, /s1.*z/],
    [{ kind: 'copy', of: 's1' }, /s1.*copy itself/],
    [{ in: 's3' }, /s1.*cycle/],
  ]) assert.throws(() => sketchOf({ stage, items: [{ ...items[0], ...patch }, ...items.slice(1)] }), message)
})

test('seeded edits produce payloads accepted by the server', () => {
  for (let seed = 1; seed <= 64; seed++) {
    let n = seed, s = nested()
    const pick = limit => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) % limit
    const els = s.items.map(i => i.el)
    for (let step = 0; step < 80; step++) {
      const it = s.items[pick(s.items.length)]
      const el = els[pick(els.length)]
      switch (pick(11)) {
        case 0: [s] = M.lift(s, el); break
        case 1: if (it?.to) s = M.place(s, it.id, { ...it.to, x: pick(500), y: pick(400) }); break
        case 2: if (it && s.items.length < 50) [s] = M.duplicate(s, it.id); break
        case 3: if (it) s = M.remove(s, it.id); break
        case 4: if (it) s = M.unhide(s, it.id); break
        case 5: if (it) s = M.recolor(s, it.id, '#e8b04a', '#4ac1e8'); break
        case 6: if (it) s = M.order(s, it.id, 1); break
        case 7: [s] = M.hide(s, el); break
        case 8: if (it) s = M.attach(s, it.id, s.items[pick(s.items.length)].id); break
        case 9: if (it) s = M.attach(s, it.id); break
        case 10: s = M.group(s, s.items.slice(-3).map(i => i.id)); break
      }
      const p = M.payload(s, stage)
      if (p.items.length) assert.doesNotThrow(() => sketchOf(p), `seed ${seed}, edit ${step}`)
    }
  }
})

test('two overlapping submissions for a variant publish only one sketch', async t => {
  const root = mkdtempSync(join(tmpdir(), 'proto-sketch-race-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const variants = join(root, 'src/protos/synth')
  mkdirSync(variants, { recursive: true })
  writeFileSync(join(variants, 'A.tsx'), 'export default () => null')
  const box = { x: 10, y: 20, w: 30, h: 40 }
  const sketch = { stage, items: [{ id: 's1', kind: 'move', el: knob, to: box, z: 1 }] }
  const comment = { route: 'synth/A', action: 'sketch', text: 'A layout', sketch }
  const barrier = new SharedArrayBuffer(4)
  const worker = new Worker(`
    const { parentPort, workerData: { barrier, comment, root, server } } = require('node:worker_threads')
    const control = new Int32Array(barrier)
    import(server).then(({ receive }) => {
      // Pause the first request while it constructs its batch, then submit from another worker.
      const data = { comments: [comment], get storage() {
        parentPort.postMessage('ready')
        if (Atomics.wait(control, 0, 0, 5000) === 'timed-out') throw new Error('second submission did not finish')
        return null
      } }
      try { receive(data, root); parentPort.postMessage(200) }
      catch (error) { parentPort.postMessage(error.status ?? error.message) }
    })
  `, { eval: true, workerData: { barrier, comment, root, server: new URL('../app/server.mjs', import.meta.url).href } })
  t.after(() => worker.terminate())
  const status = await new Promise((resolve, reject) => {
    worker.on('error', reject)
    worker.on('message', message => {
      if (message !== 'ready') { resolve(message); return }
      try { assert.ok(receive({ comments: [comment] }, root).batch) } catch (error) { reject(error) }
      finally {
        const control = new Int32Array(barrier)
        Atomics.store(control, 0, 1)
        Atomics.notify(control, 0)
      }
    })
  })
  assert.equal(status, 409)
})

test('sketch translations preserve the shared comment action and use singular labels', async () => {
  const { default: sketch } = await import('../app/shell/i18n/he/sketch.ts')
  const { default: comments } = await import('../app/shell/i18n/he/comments.ts')
  const { default: tree } = await import('../app/shell/i18n/he/tree.ts')
  assert.equal(({ ...comments, ...tree, ...sketch }).Edit, 'ערוך')
  assert.ok(!Object.hasOwn(sketch, '{n} selected'))
  assert.equal(sketch['Edit sketch'], 'ערוך את הסקיצה')
  assert.equal(sketch['1 hidden'], 'מוסתר אחד')
  assert.equal(sketch['Group of 1'], 'קבוצה של פריט אחד')
  assert.equal(sketch['Hide (Delete)'], `${tree.Hide} (Delete)`)
})

test('the Sketch design has one numbered entry per decision', () => {
  const spec = readFileSync(join(repo, 'docs/superpowers/specs/2026-12-10-sketch-mode-design.md'), 'utf8')
  const decisions = spec.split('## Decisions\n')[1].split('\n## ')[0]
  assert.deepEqual([...decisions.matchAll(/^(\d+)\. /gm)].map(m => Number(m[1])), [1, 2, 3, 4, 5, 6])
})

test('send backward or bring forward moves a group with its parts, and never puts a part under its group', () => {
  const panel = { selector: ':scope > div > section:nth-child(1)', tag: 'section', text: 'OSC', rect: { x: 0, y: 0, w: 300, h: 200 } }
  const other = { selector: ':scope > div > section:nth-child(2)', tag: 'section', text: 'ENV', rect: { x: 400, y: 0, w: 300, h: 200 } }
  let s = M.empty(), o, g, p
  ;[s, o] = M.lift(s, other)
  ;[s, g] = M.lift(s, panel)
  ;[s, p] = M.lift(s, knob)
  s = M.attach(s, p, g)
  const zs = t => Object.fromEntries(t.items.map(i => [i.id, i.z]))
  assert.equal(M.order(s, p, -1), s, 'a part does not go under its own group')
  const back = zs(M.order(s, g, -1))
  assert.ok(back[g] < back[p] && back[p] < back[o], 'the group goes back with its part: ' + JSON.stringify(back))
  const fwd = zs(M.order(M.order(s, g, -1), g, 1))
  assert.ok(fwd[o] < fwd[g] && fwd[g] < fwd[p], 'and forward again: ' + JSON.stringify(fwd))
})

test('a part taken out of a copy is another copy, and the copy keeps its spot empty', () => {
  const panel = { selector: ':scope > div > section:nth-child(3)', tag: 'section', text: 'A D S R', rect: { x: 200, y: 100, w: 200, h: 100 } }
  const fader = { selector: ':scope > div > section:nth-child(3) > input:nth-child(4)', tag: 'input', text: '', rect: { x: 350, y: 120, w: 20, h: 60 } }
  let s = M.empty(), g, c, p
  ;[s, g] = M.lift(s, panel)
  ;[s, c] = M.duplicate(s, g)
  s = M.place(s, c, { x: 500, y: 300, w: 400, h: 200 })
  ;[s, p] = M.cut(s, fader, s.items.find(i => i.id === c))
  const part = s.items.find(i => i.id === p)
  // Where the copy shows it (doubled), copied from the copy's source, in the copy, drawn over it.
  assert.deepEqual([part.kind, part.of, part.in, part.to], ['copy', g, c, { x: 800, y: 340, w: 40, h: 120 }])
  assert.ok(part.z > s.items.find(i => i.id === c).z)
  assert.deepEqual(s.items.find(i => i.id === c).holes, [fader])
  assert.equal(s.items.filter(i => i.kind !== 'copy').length, 1, 'the design element itself is not lifted')
  // Taking the same part out again does not add a second hole.
  assert.equal(M.cut(s, fader, s.items.find(i => i.id === c))[0].items.find(i => i.id === c).holes.length, 1)
  assert.equal(M.cut(s, fader, s.items.find(i => i.id === g)), null, 'only a copy is cut')
  // Dragged away or deleted, the part leaves its hole behind.
  assert.deepEqual(M.attach(s, p).items.find(i => i.id === c).holes, [fader])
  const gone = M.remove(s, p)
  assert.deepEqual([gone.items.some(i => i.id === p), gone.items.find(i => i.id === c).holes], [false, [fader]])
  // A copy of the copy has the same hole; the request and the server keep it; a draft reads it back.
  const [twice, c2] = M.duplicate(gone, c)
  assert.deepEqual(twice.items.find(i => i.id === c2).holes, [fader])
  const kept = sketchOf(M.payload(s, { w: 1000, h: 800 }))
  assert.deepEqual(kept.items.find(i => i.id === c).holes.map(h => h.selector), [fader.selector])
  assert.equal(kept.items.find(i => i.id === p).in, c)
  assert.throws(() => sketchOf({ stage: { w: 1000, h: 800 }, items: [{ id: 's1', kind: 'move', el: panel, to: panel.rect, z: 1, holes: [fader] }] }), /s1.*holes/)
  const draft = M.readDraft(JSON.stringify({ ...s, stage: { w: 1000, h: 800 } }))
  assert.deepEqual(draft.items.find(i => i.id === c).holes, [fader])
  // Restored on a design without that part, the hole is dropped and the copy draws all it has.
  const back = M.restore(draft, { w: 1000, h: 800 }, el => el.selector === fader.selector ? null : el)
  assert.equal(back.sketch.items.find(i => i.id === c).holes, undefined)
})

test('a part of a copy taken away leaves the design as it is, and a row taken out of a copy keeps what was taken out of it', () => {
  const panel = { selector: ':scope > div > section:nth-child(3)', tag: 'section', text: 'A D S R', rect: { x: 200, y: 100, w: 200, h: 100 } }
  const row = { selector: ':scope > div > section:nth-child(3) > div:nth-child(1)', tag: 'div', text: 'A D', rect: { x: 210, y: 110, w: 120, h: 60 } }
  const a = { selector: ':scope > div > section:nth-child(3) > div:nth-child(1) > i:nth-child(1)', tag: 'i', text: 'A', rect: { x: 220, y: 120, w: 40, h: 40 } }
  const d = { selector: ':scope > div > section:nth-child(3) > div:nth-child(1) > i:nth-child(2)', tag: 'i', text: 'D', rect: { x: 270, y: 120, w: 40, h: 40 } }
  const fader = { selector: ':scope > div > section:nth-child(3) > input:nth-child(4)', tag: 'input', text: '', rect: { x: 350, y: 120, w: 20, h: 60 } }
  let s = M.empty(), g, c, kept
  ;[s, g] = M.lift(s, panel)
  ;[s, c] = M.duplicate(s, g)
  const copy = () => s.items.find(i => i.id === c)
  // Deleting a part of the copy: a hole in the copy, nothing hidden in the design.
  s = M.cutAway(s, a, copy())
  assert.deepEqual(s.items.map(i => i.kind), ['move', 'copy'], 'the design keeps the part')
  assert.deepEqual(copy().holes, [a])
  assert.equal(M.cutAway(s, a, s.items.find(i => i.id === g)), null, 'only a copy is cut')
  // A part taken out and kept where it shows, then the row around it: the row is a copy with the
  // deleted part's hole, the kept part moves with the row, and the fader outside the row stays in the copy.
  ;[s] = M.cut(s, fader, copy())
  ;[s, kept] = M.cut(s, d, copy())
  const [next, r] = M.cut(s, row, copy())
  const rowItem = next.items.find(i => i.id === r), keptItem = next.items.find(i => i.id === kept)
  assert.deepEqual(rowItem.holes, [a, d], 'the row leaves the deleted and the kept part empty')
  assert.equal(keptItem.in, r, 'the kept part is in the row now')
  assert.ok(keptItem.z > rowItem.z, 'and drawn over it')
  assert.equal(next.items.find(i => i.kind === 'copy' && i.el === fader).in, c, 'a part outside the row stays in the copy')
  // The page can say what is inside: here, nothing is, by its word over the boxes.
  assert.equal(M.cut(s, row, copy(), () => false)[0].items.find(i => i.el === row).holes, undefined)
  // A request with the row sent through the server keeps its holes.
  assert.deepEqual(sketchOf(M.payload(next, { w: 1000, h: 800 })).items.find(i => i.id === r).holes.map(h => h.selector), [a.selector, d.selector])
})

test('a color set to what it already is gives back the same sketch, so no undo step', () => {
  let s = M.empty(), id
  ;[s, id] = M.lift(s, knob)
  assert.equal(M.recolor(s, id, '#e8b04a', '#e8b04a'), s)
  const red = M.recolor(s, id, '#e8b04a', '#e05a4a')
  assert.equal(M.recolor(red, id, '#e8b04a', '#e05a4a'), red)
  assert.equal(M.recolor(red, id, '#e8b04a', '#e8b04a').items[0].colors, undefined, 'set back, the change is dropped')
  const h = M.commit(M.history(s), M.recolor(s, id, '#e8b04a', '#e8b04a'))
  assert.equal(h.past.length, 0)
})

test('smart guides snap a dragged box to edges, centers and equal gaps, and say where', () => {
  const a = { x: 0, y: 0, w: 100, h: 50 }, b = { x: 200, y: 0, w: 100, h: 50 }
  // Near the top of the others: it snaps the last 3 px and one line runs across all three.
  let s = G.snapMove({ x: 400, y: 3, w: 100, h: 50 }, [a, b], 6)
  assert.deepEqual([s.dx, s.dy], [0, -3])
  assert.deepEqual(s.guides.filter(g => g.axis === 'y' && g.at === 0), [{ axis: 'y', at: 0, from: 0, to: 500 }])
  // Too far: no snap, no line.
  s = G.snapMove({ x: 400, y: 9, w: 100, h: 50 }, [a, b], 6)
  assert.deepEqual([s.dx, s.dy, s.guides.length], [0, 0, 0])
  // Centers: a narrow box under the first one lines its center up with it.
  s = G.snapMove({ x: 37, y: 100, w: 20, h: 20 }, [a], 6)
  assert.equal(s.dx, 3)
  assert.ok(s.guides.some(g => g.axis === 'x' && g.at === 50))
  // Between two in a row: equal gaps on both sides, shown as two gaps.
  s = G.snapMove({ x: 223, y: 10, w: 50, h: 30 }, [{ x: 100, y: 0, w: 100, h: 50 }, { x: 300, y: 0, w: 100, h: 50 }], 6)
  assert.equal(s.dx, 2, 'centered between its neighbors')
  assert.deepEqual(s.gaps.map(g => [g.axis, g.from, g.to]), [['x', 200, 225], ['x', 275, 300]])
  // Repeating the row's gap: two knobs 20 apart, a third dropped about 20 after the second.
  s = G.snapMove({ x: 246, y: 0, w: 100, h: 50 }, [{ x: 0, y: 0, w: 100, h: 50 }, { x: 120, y: 0, w: 100, h: 50 }], 6)
  assert.equal(s.dx, -6)
  assert.deepEqual(s.gaps.map(g => [g.from, g.to]), [[100, 120], [220, 240]])
  // Snapping on both axes: the gap between the two fixed boxes stays on them, the box's own gap moves with it.
  s = G.snapMove({ x: 246, y: 3, w: 100, h: 50 }, [{ x: 0, y: 0, w: 100, h: 50 }, { x: 120, y: 0, w: 100, h: 50 }], 6)
  assert.deepEqual([s.dx, s.dy], [-6, -3])
  assert.deepEqual(s.gaps.map(g => g.at), [25, 25])
  // Resizing moves only the dragged side, to another box's edge.
  const r = G.snapEdges({ x: 0, y: 100, w: 196, h: 40 }, { x: 'end' }, [b], 6)
  assert.deepEqual(r.box, { x: 0, y: 100, w: 200, h: 40 })
  assert.deepEqual(r.guides, [{ axis: 'x', at: 200, from: 0, to: 140 }])
  assert.deepEqual(G.snapEdges({ x: 205, y: 100, w: 50, h: 40 }, { x: 'start' }, [b], 6).box, { x: 200, y: 100, w: 55, h: 40 })
})

test('flex layout survives a viewport change, history, mixed edits and the build request', () => {
  const stage = { w: 390, h: 740 }
  const flex = [{ el: knob, order: 1, width: 120 }, { el: meter, order: 0 }]
  const now = { ...M.empty(), flex }
  const h = M.commit(M.history(), now)
  assert.ok(M.changed(now))
  assert.deepEqual(M.redo(M.undo(h)).now, now)
  const draft = M.readDraft(JSON.stringify({ ...now, stage }))
  const resumed = M.restore(draft, { w: 375, h: 620 }, el => el)
  assert.deepEqual(resumed, { sketch: now, lost: 0 })
  const [hidden] = M.hide(now, knob)
  assert.deepEqual(hidden.flex, flex)
  const request = M.payload(now, stage, el => ({ ...el.rect, x: 88 }))
  assert.deepEqual(sketchOf(request).items.map(i => i.flex), [{ order: 1, width: 120 }, { order: 0 }])
  assert.equal(request.items[0].to.x, 88)
  for (const bad of [{ order: -1 }, { width: '50px' }, { height: Infinity }, {}]) {
    assert.throws(() => sketchOf({ stage, items: [{ ...request.items[0], flex: bad }] }), /invalid flex/)
    assert.equal(M.readDraft(JSON.stringify({ ...now, flex: [{ el: knob, ...bad }] })), null)
  }
})
