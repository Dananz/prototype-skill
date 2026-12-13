// Touch-selecting an element in pick mode turns the bottom bar's input into a direct trigger for
// commenting on that element, opening the exact same composer drawer as the outline's Comment tab.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export async function commentPickInputChecks({ proto, app, local, openPage, fail }) {
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const assert = (ok, why) => { if (!ok) fail(`comment pick input: ${why}`) }
  proto(['add', 'pickinputfx', '--title', 'Pick input', '--variants', 'A:Plain'])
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
