import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function skillPolishSmoke({ proto, app, local, openPage, evidence, postJson }) {
  mkdirSync(evidence, { recursive: true })
  const put = (path, body) => writeFileSync(join(app, 'src/protos/polish', path), body)
  const read = path => readFileSync(join(app, 'src/protos/polish', path), 'utf8')
  const status = async () => (await (await fetch(local + '__proto/status')).json()).inbox
  const target = '[data-request-extra="unslop"]'
  const wait = `const wait = async f => {
    for (let i = 0; i < 140; i++) { const result = f(); if (result) return result; await new Promise(r => setTimeout(r, 60)) }
    throw new Error('Polish UI condition timed out: ' + location.href + ' ' + document.body.innerText.slice(0, 360))
  }`
  async function run(page, code) {
    const result = await page.run(`(async () => { ${wait}; try { return { value: await (async () => { ${code} })() } } catch (error) { return { error: error.message } } })()`)
    assert(result && !result.error, result?.error || page.errors().join('\n'))
    return result.value
  }
  async function openAction(page, phone, copy) {
    const trigger = phone ? '[data-act=phone-decide]' : '[data-bar] [data-decide-btn]'
    assert.equal(await run(page, `
      const trigger = await wait(() => document.querySelector(${JSON.stringify(trigger)}));
      trigger.click();
      (await wait(() => document.querySelector('[data-group=ask]'))).click();
      return (await wait(() => document.querySelector(${JSON.stringify(target)}))).textContent.trim().slice(0, ${copy.length})
    `), copy)
  }
  proto(['add', 'polish', '--title', 'Fieldnotes', '--variants', 'A:Original'])
  const source = 'import "./shared.css"\nexport default function A() { return <main className="min-h-full bg-stone-50 p-12 text-stone-900"><h1 className="text-4xl font-semibold polish-test-title">Fieldnotes</h1><p className="mt-4">Keep project decisions together.</p></main> }\n'
  const shared = '.polish-test-title { color: rgb(28, 25, 23) }\n'
  put('A.tsx', source)
  put('shared.css', shared)
  proto(['done', 'polish/A'])
  const labels = { default: 'Unslop into a new variant', alternate: 'Polish with refine into a new variant' }
  const prefs = join(app, '..', 'skills.json'), installed = join(app, '..', '..', '.agents', 'skills', 'refine')
  mkdirSync(installed, { recursive: true })
  writeFileSync(join(installed, 'SKILL.md'), '# Refine\n\nAudit headings and preserve project identity.\n')
  let ref
  for (const mode of ['default', 'alternate']) {
    if (mode === 'alternate') {
      const livePage = await openPage(local + 'polish/A')
      try {
        await openAction(livePage, false, labels.default)
        writeFileSync(prefs, '{"polishSkill":"host:refine"}')
        assert.equal(await run(livePage, `return !!(await wait(() => document.querySelector(${JSON.stringify(target)})?.textContent.includes('refine')))`), true)
      } finally { livePage.close() }
    }
    for (const phone of [true, false]) {
      const page = await openPage(local + 'polish/A', phone ? { width: 390, height: 844, phone, classic: false, errors: true } : { errors: true })
      const name = phone ? 'phone' : 'desktop'
      try {
        await openAction(page, phone, labels[mode])
        assert.equal(await page.run(`!!document.querySelector('${target} svg[viewBox="0 0 256 256"]')`), true, 'Phosphor eraser')
        await new Promise(resolve => setTimeout(resolve, 350))
        await page.screenshot(join(evidence, `${name}-${mode}-after.png`))
        const note = mode === 'default' ? 'Note for Unslop #1' : 'Note for Polish #1 with refine'
        assert.equal(await run(page, `
          document.querySelector(${JSON.stringify(target)}).click()
          return (await wait(() => document.querySelector('[contenteditable][aria-label=' + JSON.stringify(${JSON.stringify(note)}) + ']'))).getAttribute('aria-label')
        `), note)
        await new Promise(resolve => setTimeout(resolve, 350))
        await page.screenshot(join(evidence, `${name}-${mode}-note-after.png`))
        if (phone) continue
        assert.equal(await run(page, `
          const send = await wait(() => [...document.querySelectorAll('[data-decide] button')].find(b => b.textContent === 'Send'));
          send.click(); send.click(); return !!(await wait(() => document.querySelector('[data-decide] [role=status]')))
        `), true)
        const inbox = await status()
        const batch = inbox.batches.filter(b => b.comments.some(c => c.route === 'polish/A' && c.action === 'unslop' && !c.done))
        assert.equal(batch.length, 1)
        ref = `${batch[0].id}/1`
        const body = { route: 'polish/A', text: 'Retry', action: 'unslop' }
        const results = await Promise.all([0, 1].map(() => postJson('comments', { comments: [body] }).then(r => r.json())))
        assert(results.every(result => result.sent === batch[0].id))
        assert.equal((await postJson('comments', { comments: [{ ...body, target: { selector: '.polish-test-title' } }] })).status, 400)
      } finally { page.close() }
    }
    const id = mode === 'default' ? 'B' : 'C'
    const picked = mode === 'default' ? 'prototype:unslop' : 'host:refine'
    assert(proto(['inbox', '--ask'], { session: 'reviewer' }).includes(`selected: ${picked}`))
    assert(proto(['polish', 'polish/A', '--request', ref], { session: 'reviewer' }).includes(`copy polish/${id}`))
    proto(['reply', ref, 'Audit ready to review', '--until', `polish/${id}`], { session: 'reviewer' })
    assert.equal((await status()).batches.flatMap(b => b.comments).filter(c => c.route === 'polish/A' && c.action === 'unslop' && !c.done).length, 1)
    // Simulate the confirmed author's isolated CSS edit. A class with the same name is mounted
    // twice, so this catches the regression where a renamed CSS file still affected both variants.
    put(`${id}.tsx`, source.replace('shared.css', `${id.toLowerCase()}-polish.css`))
    put(`${id.toLowerCase()}-polish.css`, `:where([data-mount][data-route="polish/${id}"]) .polish-test-title { color: rgb(20, 94, 126) }\n`)
    proto(['done', `polish/${id}`], { session: 'reviewer' })
    assert.equal((await status()).batches.flatMap(b => b.comments).filter(c => c.route === 'polish/A' && c.action === 'unslop' && !c.done).length, 0)
  }

  const page = await openPage(local + 'polish/A?tree=1')
  try {
    const compare = `async letter => {
      const row = await wait(() => document.querySelector('[data-mv="polish:' + letter + '"] > button:not([aria-expanded]):not([data-act])'));
      row.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true, ctrlKey: true }));
    }`
    for (const letter of ['B', 'C']) {
      const colors = await run(page, `
        const compare = ${compare};
        await compare(${JSON.stringify(letter)});
        const titles = await wait(() => {
          const selectors = ['A', ${JSON.stringify(letter)}].map(v => '[data-comment-compare] [data-route="polish/' + v + '"] .polish-test-title');
          const all = selectors.map(selector => document.querySelector(selector));
          return all.every(Boolean) && all;
        });
        return titles.map(title => getComputedStyle(title).color);
      `)
      assert.deepEqual(colors, ['rgb(28, 25, 23)', 'rgb(20, 94, 126)'])
      await page.screenshot(join(evidence, `variants-A-${letter}-after.png`))
      await run(page, `const compare = ${compare}; await compare(${JSON.stringify(letter)}); return true`)
    }
  } finally { page.close() }
  assert.equal(read('A.tsx'), source)
  assert.equal(read('shared.css'), shared)
  proto(['shoot', 'polish', '--sheet', '--out', evidence], { session: 'reviewer' })
  console.log('OK: skill selection, Phosphor, desktop and phone, queued copy, stable source and CSS isolation')
}
