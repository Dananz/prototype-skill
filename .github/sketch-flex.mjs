import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function sketchFlex({ proto, app, local, openPage }) {
  proto(['add', 'flow', '--title', 'Flex', '--variants', 'A:Flow'])
  writeFileSync(join(app, 'src/protos/flow/A.tsx'), `export default function Flow() {
    return <main style={{padding:20}}><div className="row" style={{display:'flex', gap:12, position:'relative', alignItems:'center', width:320}}>
      {['One','Two','Three','Four'].map((name, i) => <div key={name} style={{background:'#356', color:'white', width:60, height:54, order:i===1?-1:0}}>{name}</div>)}
      <span style={{position:'absolute',right:0,top:0}}>!</span>
    </div></main>
  }`)
  proto(['done', 'flow/A'])
  const p = await openPage(local + 'flow/A', { width: 390, height: 844, phone: true, errors: true })
  try {
    const run = expr => p.run(`(async () => {
      const c = document.__prototypeComments, api = c.sketch, row = c.mount().querySelector('.row')
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
      ${expr}
    })()`)
    const boxes = () => run(`await frame(); return Array.from(row.children, e => {const b=e.getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]})`)
    for (const [direction, dir, flexWrap] of [
      ['row','ltr','nowrap'], ['row','rtl','nowrap'], ['row-reverse','ltr','nowrap'],
      ['column','ltr','nowrap'], ['column-reverse','rtl','nowrap'], ['row','ltr','wrap'],
      ['row','rtl','wrap-reverse'], ['column','ltr','wrap'],
    ]) {
      const mode = [direction, dir, flexWrap].join(' ')
      const wrap = flexWrap !== 'nowrap', col = direction.startsWith('column')
      assert.equal(await run(`api.cancel(); Object.assign(row.style, ${JSON.stringify({ flexDirection:direction, direction:dir, flexWrap, width:wrap&&!col?'150px':'320px', height:wrap&&col?'130px':'auto' })})
        api.start('flow','A'); await frame(); return !!document.querySelector('[data-sketch]')`), true, mode + p.errors())
      const before = await boxes()
      const [first, last] = [before[1], before[3]]
      await p.touch('touchStart', [first]); await p.touch('touchEnd', [])
      await run('await frame()')
      await p.touch('touchStart', [first]); await p.touch('touchMove', [last])
      const live = await boxes()
      assert.deepEqual(live[0], first, mode + ' pushes next sibling while finger is down')
      await p.touch('touchEnd', [])
      const after = await boxes()
      assert.deepEqual(after, [first, last, before[0], before[2], before[4]], mode)
      await run('api.undo()')
      assert.deepEqual(await boxes(), before, mode + ' undo')
      await run('api.redo()')
      assert.deepEqual(await boxes(), after, mode + ' redo')
      await run("api.stop(); api.start('flow','A')")
      assert.deepEqual(await boxes(), after, mode + ' resume')
      await run('api.cancel()')
      assert.deepEqual(await run('return Array.from(row.children, e => e.style.order)'), ['0','-1','0','0',''], mode + ' cancel')
      console.log('PASS', mode)
    }
    const drag = async (start, end) => {
      await p.touch('touchStart', [start]); await p.touch('touchEnd', [])
      await run('await frame()')
      await p.touch('touchStart', [start]); await p.touch('touchMove', [end]); await p.touch('touchEnd', [])
      await run('await frame()')
    }
    for (const display of ['flex', 'grid', 'block']) {
      await run(`Object.assign(row.style, {display:'${display}', gridTemplateColumns:'repeat(4,60px)', flexDirection:'row', flexWrap:'nowrap', direction:'ltr', height:'auto'})
        for (const el of row.children) el.style.order = ''
        api.start('flow','A'); await frame()`)
      const [first] = await boxes()
      await drag(first, [335, 610])
      const result = await run('return [api.get().h.now.items.length, getComputedStyle(row.firstElementChild).order]')
      assert.deepEqual(result, [0, '3'], display + ' stays in layout outside the parent')
      await run('api.cancel()')
      assert.equal(await run('return row.style.display'), display)
      console.log('PASS outside', display)
    }
    await run("row.style.display='flex'; api.start('flow','A'); await frame()")
    const [start] = await boxes()
    await p.mouse('mousePressed', ...start, { buttons: 1, modifiers: 1 })
    await p.mouse('mouseMoved', 330, 525, { buttons: 1, modifiers: 1 })
    await p.mouse('mouseReleased', 330, 525, { buttons: 0, modifiers: 1 })
    assert.deepEqual(await run('return [api.get().h.now.items.length, getComputedStyle(row.firstElementChild).order]'), [0,'3'])
    await run('api.undo(); await frame()')
    const mode = async name => {
      const pt = await run(`const b = document.querySelector('[data-sketch-phone] [data-sketch-mode=${name}]').getBoundingClientRect()
        return [b.left+b.width/2,b.top+b.height/2]`)
      await p.touch('touchStart', [pt]); await p.touch('touchEnd', [])
      assert.equal(await run(`await frame(); return document.querySelector('[data-sketch-modes] [aria-pressed=true]').dataset.sketchMode`), name)
    }
    await mode('absolute')
    await drag(start, [310, 510])
    assert.equal(await run('return api.get().h.now.items.length'), 1)
    const second = (await boxes())[1]
    await drag(second, [110, 400])
    assert.equal(await run('return api.get().h.now.items.length'), 2, 'Absolute applies to the next selection')
    await run('api.undo(); await frame()')
    assert.equal(await run('return api.get().absolute'), true)
    await mode('grid')
    assert.equal(await run('return api.get().h.now.items.length'), 1, 'switching does not move previous edits')
    await drag([310, 510], [262, start[1]])
    assert.deepEqual(await run('return [api.get().h.now.items.length, getComputedStyle(row.firstElementChild).order]'), [0,'3'])
    await run('api.undo()')
    assert.equal(await run('return api.get().h.now.items.length'), 1)
    console.log('PASS Alt, explicit absolute, rejoin and undo')
  } finally { p.close() }
}
