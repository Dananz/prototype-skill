import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function rulesChecks({ proto, app, local, openPage, keepShots, before = false }) {
  proto(['add', 'rule-orders', '--title', 'Orders', '--variants', 'A:Compact,B:Detailed'])
  for (const id of ['A', 'B']) writeFileSync(join(app, 'src/protos/rule-orders', id + '.tsx'), `export default function Orders() {
    return <main className="min-h-full bg-slate-50 px-6 py-10 text-slate-900">
      <h1 className="mb-6 text-2xl font-semibold">Orders</h1>
      {['Hudson Studio', 'Atlas Coffee', 'West End Press'].map(name => <p key={name} className="max-w-xl border-t border-slate-200 py-4">{name}</p>)}
    </main>
  }`)
  proto(['done', 'rule-orders'])
  for (const [device, width, height, lang] of [['desktop', 1280, 800, 'en'], ['phone', 390, 844, 'en'], ['narrow', 320, 568, 'he']]) {
    const phone = device !== 'desktop'
    const page = await openPage(local + 'rule-orders/B?tree=1&theme=' + (lang === 'he' ? 'dark' : 'light') + '&lang=' + lang, { width, height, phone, errors: true })
    const run = async code => {
      const value = await page.run(`(async () => {
        const find = s => [...document.querySelectorAll(s)].find(el => el.getClientRects().length)
        const until = async f => { for (let i = 0; i < 125; i++) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 50)) } throw Error('timed out ' + f + ' ' + document.body.innerText.slice(0, 500)) }
        const click = async s => (await until(() => find(s))).click()
        try { ${code}; return 'ok' } catch (e) { return e.message }
      })()`)
      assert.equal(value, 'ok', device + ': ' + value)
    }
    const shot = async what => {
      await new Promise(r => setTimeout(r, 400))
      await page.screenshot(join(keepShots, 'rules-' + device + '-' + what + '.png'))
    }
    try {
      await run(`await click('${phone ? '[data-shoot=bar-decide]' : '[data-decide-btn]'}'); await until(() => find('[data-brief-open]'))`)
      await shot(before ? 'before' : 'after')
      if (before) continue
      await run("await click('[data-rules-open]'); await until(() => find('[data-rules] textarea'))")
      await shot('editor')
      const motion = lang === 'he' ? 'הוסף אנימציה לכל כניסה ויציאה.' : 'Animate every element as it enters and leaves.'
      const native = lang === 'he' ? 'ב־iOS השתמש ברכיבי המערכת.' : 'On iOS, use native controls for the filters.'
      const fill = text => run(`
        const el = await until(() => find('[data-rule-text]'))
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, ${JSON.stringify(text)})
        el.dispatchEvent(new Event('input', { bubbles: true }))
        await until(() => !find('[data-rule-save]')?.disabled)
      `)
      const save = scope => run(`
        await click('[data-rule-save]')
        await until(() => !find('[data-rule-text]') && find('[data-rule-edit="${scope}"]'))
      `)
      await fill(motion)
      await save('rule-orders')
      await run("await click('[data-rule-new=build]'); await click('[data-rule-scope=\"rule-orders/B\"]')")
      await fill(native)
      await save('rule-orders/B')
      await shot('saved')
      await run(`
        const el = find('[data-rules]')
        if (el.scrollWidth > el.clientWidth || el.getBoundingClientRect().right > innerWidth) throw Error('rules overflow')
        if (find('[data-rule-group=build] [data-rule-edit]').dataset.ruleEdit !== 'rule-orders/B') throw Error('wrong scope')
        await click('[data-rules-back]'); await click('[data-rules-open]')
        await until(() => find('[data-rule-edit=rule-orders]'))
      `)
      const later = proto(['work', 'rule-orders/2'], { session: 'fresh' })
      assert.ok(later.includes(motion) && !later.includes(native))
      assert.ok(proto(['handoff', 'rule-orders/2']).includes(native))
      assert.ok(!proto(['handoff', 'rule-orders/1']).includes(native))
      if (!phone) {
        const invalid = await fetch(local + '__proto/rules', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ route: 'rule-orders/B', change: { after: { scope: 'rule-orders/A', when: 'always', text: 'Wrong variant.' } } }),
        })
        assert.equal(invalid.status, 400)
        assert.ok(!proto(['rules', 'rule-orders/1']).includes('Wrong variant.'))
        const file = join(app, '.proto', 'rules-share.html')
        proto(['share', 'file', 'rule-orders/2', '--out', file])
        const html = readFileSync(file, 'utf8')
        assert.ok(!html.includes(native) && !html.includes(motion), 'the standalone export contains private rule text')
        const direct = await fetch(local + '.proto/rules/rule-orders/B.md')
        assert.ok(!(await direct.text()).includes(native), 'the development server serves raw rule files')
      }
      await run("await click('[data-rule-edit=rule-orders]'); await click('[data-rule-scope=_project]')")
      await save('_project')
      assert.ok(proto(['rules', '--project-default']).includes(motion))
      await run("await click('[data-rule-edit=_project]')")
      await run("await click('[data-rule-when=build]')")
      await save('_project')
      assert.ok(!proto(['work', 'rule-orders/2']).includes(motion))
      assert.ok(proto(['handoff', 'rule-orders/1']).includes(motion))
      await run("await click('[data-rule-edit=_project]')")
      if (!phone) {
        proto(['rules', '--project-default', '--build', 'Use short fades.', '--replace', motion])
        await fill('Stale edit.')
        await run(`
          await click('[data-rule-save]')
          await until(() => find('[data-rules] [role=alert] button'))
          if (find('[data-rule-text]').value !== 'Stale edit.') throw Error('lost the unsaved edit')
          await click('[data-rules] [role=alert] button')
          await until(() => find('[data-rule-edit=_project]')?.textContent.includes('Use short fades.'))
          await click('[data-rule-edit=_project]')
        `)
      }
      await run(`
        await click('[data-rule-delete]'); await click('[data-rule-confirm]')
        await until(() => !find('[data-rule-text]') && !find('[data-rule-edit=_project]'))
        await click('[data-rule-edit="rule-orders/B"]')
        await click('[data-rule-delete]'); await click('[data-rule-confirm]')
        await until(() => find('[data-rule-new=build]'))
      `)
      assert.match(proto(['rules', 'rule-orders/2']), /No rules/)
      if (!phone) {
        await page.key('Escape')
        await run("await until(() => document.activeElement?.hasAttribute('data-rules-open'))")
      }
      const errors = page.errors().filter(e => !/favicon|ERR_ABORTED|WebSocket/.test(e))
      if (!phone) assert.equal(errors.filter(e => /409 .*__proto\/rules$/.test(e)).length, 1)
      assert.deepEqual(errors.filter(e => !/409 .*__proto\/rules$/.test(e)), [])
    } finally { page.close() }
  }
  proto(['archive', 'rule-orders'])
}
