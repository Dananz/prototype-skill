// Touch-selecting an element in pick mode turns the bottom bar's input into a direct trigger for
// commenting on that element, opening the exact same composer drawer as the outline's Comment tab.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export async function commentPickInputChecks({ proto, app, local, openPage, fail }) {
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const assert = (ok, why) => { if (!ok) fail(`comment pick input: ${why}`) }
  proto(['add', 'pickinputfx', '--title', 'Pick input', '--variants', 'A:Plain,B:Compact'])
  writeFileSync(
    join(app, 'src/protos/pickinputfx/A.tsx'),
    `export default function V() {
      return (
        <main style={{ padding: 24 }}>
          <section data-card style={{ padding: 16, borderRadius: 12, background: '#18181b', color: '#fafafa' }}>
            <h1 style={{ fontSize: 18, marginBottom: 12 }}>Daily workout</h1>
            <button type="button" data-cta style={{ padding: '10px 16px', borderRadius: 10, background: '#16a34a', color: '#fff' }}>
              Start 30m workout
            </button>
          </section>
        </main>
      )
    }\n`,
  )

  const cases = [
    { lang: 'he', idle: 'הקש על רכיב', selected: 'הגב על הרכיב שנבחר' },
    { lang: 'en', idle: 'Tap an element', selected: 'Comment on selected element' },
  ]

  for (const { lang, idle, selected } of cases) {
    const page = await openPage(`${local}pickinputfx/A?lang=${lang}&theme=light`, { width: 390, height: 844, phone: true })
    try {
      const until = async (expr, why) => {
        for (let i = 0; i < 100; i++) {
          if (await page.run(expr)) return
          await wait(50)
        }
        fail(`comment pick input (${lang}): ${why}`)
      }
      const rect = async selector => JSON.parse(await page.run(`JSON.stringify(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect() ?? null)`))
      const tap = async selector => {
        const r = await rect(selector)
        assert(r && r.width > 0 && r.height > 0, `missing ${selector} (${lang})`)
        const x = r.left + r.width / 2, y = r.top + r.height / 2
        await page.touch('touchStart', [[x, y]])
        await wait(30)
        await page.touch('touchEnd', [])
        await wait(120)
      }

      await until('!!document.querySelector("[data-shoot=whole-input]") && !!document.querySelector("[data-cta]")', 'bar and design did not mount')
      await tap('[data-shoot=comment]')
      await until(`document.querySelector("[data-island]")?.textContent?.includes(${JSON.stringify(idle)})`, `expected idle pick placeholder "${idle}"`)
      assert(await page.run('!document.querySelector("[data-shoot=pick-input]")'), `pick-input must not show before tapping an element (${lang})`)

      // First tap on an element highlights it and switches the bar's input into the selected-element trigger.
      await tap('[data-cta]')
      await until('!!document.querySelector("[data-shoot=pick-comment]") && !!document.querySelector("[data-shoot=pick-input]")', 'tapping an element did not show pick-input')
      const label = await page.run('document.querySelector("[data-shoot=pick-input]")?.textContent?.trim()')
      assert(label === selected, `expected pick-input text "${selected}", got "${label}" (${lang})`)
      await page.screenshot(join(tmpdir(), 'comment-pick-input', `${lang}-selected.png`))

      // Expanding to the parent keeps the trigger active and preserves the trail into the composer.
      await tap('[data-shoot=pick-parent]')
      await until('!!document.querySelector("[data-shoot=pick-down]")', 'Parent did not move up')
      assert(await page.run('!!document.querySelector("[data-shoot=pick-input]")'), `pick-input must stay active after Parent (${lang})`)

      // Tapping the bar's input opens the same composer sheet on the selected element, focused and without whole-variant outline.
      await tap('[data-shoot=pick-input]')
      await until('!!document.querySelector("[data-shoot=composer-sheet]")', 'tapping pick-input did not open composer sheet')
      await wait(150)
      assert(await page.run('!document.querySelector("[data-whole-outline]")'), `whole-variant outline must not appear (${lang})`)
      assert(await page.run('document.activeElement === document.querySelector("[data-composer] [contenteditable]")'), `composer editor must be focused (${lang})`)
      assert(await page.run('!!document.querySelector("[data-inspect-ui] button[aria-label]")'), `Parent trail should carry into the composer (${lang})`)
      await page.screenshot(join(tmpdir(), 'comment-pick-input', `${lang}-composer.png`))

      // Safari can pan as the keyboard opens. The @ menu gets the remaining space above
      // the drawer, even if there is less than a full row of previews to spare.
      const editor = '[data-composer] [contenteditable]'
      const keyboard = async height => {
        await page.run(`Object.defineProperties(visualViewport, {
          height: { configurable: true, value: ${height} },
          pageTop: { configurable: true, value: 80 }
        }); visualViewport.dispatchEvent(new Event('resize'))`)
        await wait(450)
      }
      await keyboard(448)
      await page.run("document.execCommand('insertText', false, 'שים לב ')")
      const before = await rect(editor)
      await page.key('@')
      await until('!!document.querySelector("[data-shelf-card]")', 'typing @ opened no variants')
      await wait(350)
      const menu = await rect('[data-tag-menu]')
      assert(menu.bottom <= (await rect('[data-shoot=composer-sheet]')).top && menu.height > 100, `mentions must open above the drawer (${lang})`)
      assert(Math.abs((await rect(editor)).top - before.top) < 1, `opening mentions moved the editor (${lang})`)
      await keyboard(320)
      const short = await rect('[data-tag-menu]')
      assert(short.top >= 80 && short.height > 80 && short.bottom <= (await rect('[data-shoot=composer-sheet]')).top, `mentions must fit above the drawer with a tall keyboard (${lang})`)
      const x = short.left + short.width / 2
      await page.touch('touchStart', [[x, short.bottom - 16]])
      for (let i = 1; i <= 6; i++) { await page.touch('touchMove', [[x, short.bottom - 16 - i * 12]]); await wait(20) }
      await page.touch('touchEnd', [])
      await until('document.querySelector("[data-tag-menu]")?.scrollTop > 0', 'a short menu must scroll to show the variant names')
      await wait(300)
      await tap('[data-shelf-card]')
      assert(await page.run(`document.activeElement === document.querySelector('${editor}') && document.activeElement.innerText.includes('שים לב @Compact')`), `a tap must insert the tag and keep focus (${lang})`)
      await page.key('Escape')
      await until('!document.querySelector("[data-tag-menu]")', 'Escape did not close mentions')
      await page.run("delete visualViewport.height; delete visualViewport.pageTop; visualViewport.dispatchEvent(new Event('resize'))")
      await wait(450)

      await tap('[data-cta]')
      assert(await page.run('!!document.querySelector("[data-shoot=composer-sheet]")'), `a tap on the preview should keep the composer open (${lang})`)

      // Close the composer, select again, then turn picking off: pick-input must clear cleanly.
      await page.key('Escape')
      await until('!document.querySelector("[data-shoot=composer-sheet]")', 'composer did not close on Escape')
      await tap('[data-shoot=comment]')
      await tap('[data-cta]')
      await until('!!document.querySelector("[data-shoot=pick-input]")', 'second selection did not show pick-input')
      await tap('[data-shoot=comment]')
      await until('!document.querySelector("[data-shoot=pick-input]")', 'turning off pick mode did not clear pick-input')

      const errs = page.errors()
      assert(!errs.length, `unexpected console/runtime errors (${lang}): ${errs.join('; ')}`)
    } finally {
      page.close()
    }
  }
}
