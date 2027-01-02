// Both thread and Build back arrows follow the current reading direction.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commentsKey } from './comments-key.mjs'

export async function commentRtlChevronChecks({ proto, app, openPage, fail }) {
  proto(['add', 'rtlchev', '--title', 'RTL chevron', '--variants', 'A:Plain'])
  writeFileSync(join(app, 'src', 'protos', 'rtlchev', 'A.tsx'), `export default function Page() {
    return <main style={{ padding: 24 }}><button data-shoot="only" style={{ width: 140, height: 48 }}>Variant A</button></main>
  }
`)
  const local = JSON.parse(readFileSync(join(app, 'session.json'), 'utf8')).localUrl
  const helpers = `
    const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) { const v = f(); if (v) return v } return null }
    const row = () => document.querySelector('[data-shoot=comment-row]')
  `
  const page = await openPage(`${local}rtlchev/A?theme=dark`, { init: "localStorage.setItem('proto-island', JSON.stringify({listW: 370}))" })
  try {
    const added = await page.run(`(async () => {
      ${helpers}
      if (!await until(() => { const f = document.querySelector('[data-view] iframe'); return (f ? f.contentDocument : document)?.querySelector('[data-mount] [data-shoot=only]') }, 25000)) return 'the variant never mounted'
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'C', shiftKey: true, bubbles: true }))
      const box = await until(() => document.querySelector('[data-shoot=whole-input]'))
      if (!box) return 'no whole-variant box'
      box.textContent = 'תוריד את הטקסט תשאיר רק אייקון'
      box.dispatchEvent(new Event('input', { bubbles: true }))
      ;(await until(() => document.querySelector('[data-shoot=whole-add]'))).click()
      ;(await until(() => document.querySelector('[data-shoot=send]'))).click()
      return 'ok'
    })()`)
    if (added !== 'ok') fail(`rtl chevron: ${added}`)
    let heard = ''
    for (let i = 0; i < 40 && !/proto reply (\S+)/.test(heard); i++) { heard += proto(['inbox'], { stdout: true }); await new Promise(r => setTimeout(r, 250)) }
    const batch = /proto reply (\S+)/.exec(heard)?.[1]
    if (!batch) fail(`rtl chevron: the comment never reached the inbox:\n${heard}`)
    proto(['reply', batch, 'השארתי רק את אייקון המטרה ליד מספר ההערה.', '--done', '--as', 'codex'])

    // The device label follows the comment even when the shell language differs.
    await page.run(`(() => {
      const key = '${commentsKey(app)}'
      const saved = JSON.parse(localStorage.getItem(key))
      const item = saved.items.find(i => i.proto === 'rtlchev')
      item.target.view = { size: 'desktop', w: 1440, h: 900 }
      localStorage.setItem(key, JSON.stringify(saved))
    })()`)
    for (const [lang, back] of [['en', 'left'], ['he', 'right']]) {
      await page.run(`location.href = '${local}rtlchev/A?theme=dark&lang=${lang}'`)
      await new Promise(r => setTimeout(r, 500))
      const seen = await page.run(`(async () => {
        ${helpers}
        document.querySelector('[data-shoot=island-open][aria-expanded=false]')?.click()
        const reply = await until(() => row()?.querySelector('[data-shoot=comment-answer]'))
        if (!reply) return 'no done row'
        const checkPair = root => {
          const mine = root.querySelector('.pt-mine'), agent = root.querySelector('.pt-agent')
          const chip = mine.querySelector('[data-view-chip]')
          if (!chip || Math.abs(chip.getBoundingClientRect().right - mine.querySelector('.pt-body').getBoundingClientRect().right) > 1) return 'device label should align with the Hebrew comment'
          if (getComputedStyle(agent, '::before').content !== 'none') return 'unexpected connector'
          for (const message of [mine, agent]) {
            const bubble = message.querySelector('.pt-bubble').getBoundingClientRect()
            const arrow = message.querySelector('[data-shoot=quote-message]')?.getBoundingClientRect()
            if (!arrow?.width) return 'missing reply button'
            // Long messages put actions on the top edge when the toolbar cannot fit beside them.
            const top = message.querySelector('.pt-toolbar:not([data-beside])')
            if (message === mine && (top ? arrow.bottom > bubble.top + 8 : arrow.right > bubble.left)) return 'reply button covers my message'
            if (message === agent && arrow.left < bubble.right) return 'expected the agent reply button on the right'
          }
        }
        const listError = checkPair(row())
        if (listError) return listError + ' in the list'
        reply.click()
        const button = await until(() => document.querySelector('[data-shoot=thread-back]'))
        if (!button) return 'no Back button'
        const threadError = checkPair(document.querySelector('[data-shoot=focus-thread]'))
        if (threadError) return threadError + ' in the thread'
        const thread = document.querySelector('[data-shoot=focus-thread]')
        thread.querySelector('.pt-agent [data-shoot=quote-message]').click()
        const quote = thread.querySelector('.pt-composer blockquote')
        const author = quote.querySelector('strong bdi').getBoundingClientRect()
        const remove = quote.querySelector('button').getBoundingClientRect()
        const text = quote.querySelector('.pt-quote-text').getBoundingClientRect()
        if (getComputedStyle(quote).direction !== 'rtl' || Math.abs(author.right - text.right) > 1 ||
            remove.right > author.left) return 'Hebrew quote and author should start at the right edge'
        if (Math.abs(remove.top + remove.height / 2 - author.top - author.height / 2) > 2) return 'remove button should align with the author'
        const direction = button.querySelector('path').getScreenCTM().a > 0 ? 'left' : 'right'
        button.click()
        if (!await until(() => !document.querySelector('[data-shoot=focus-thread]'))) return 'Back did not close the thread'
        return direction
      })()`)
      if (seen !== back) fail(`rtl chevron: in ${lang} it should point ${back}, saw ${seen}`)
    }
    // A stored island size from an older release must still start in chat.
    // Switching layouts keeps the quote and unsent text on the same comment.
    const switched = await page.run(`(async () => {
      ${helpers}
      const q = selector => document.querySelector(selector)
      const toggle = async () => {
        q('[data-bar] [data-act="open:more"]:not([aria-expanded=true])')?.click()
        ;(await until(() => q('[data-pop] [data-act=settings]')))?.click()
        ;(await until(() => q('[data-settings-category=feedback]')))?.click()
        ;(await until(() => q('[data-setting=classic-comments] input')))?.click()
        q('[data-settings-close]')?.click()
        await until(() => !q('[data-settings-dialog]'))
        q('[data-shoot=island-open][aria-expanded=false]')?.click()
      }
      const field = () => q('[data-shoot=comment-answer-box] [contenteditable=true]')
      const kept = () => field()?.textContent === 'Keep this draft' && q('[data-shoot=comment-answer-box] blockquote')?.textContent.includes('המטרה')
      row().querySelector('[data-shoot=comment-reply] [data-shoot=quote-message]').click()
      const box = await until(field)
      box.textContent = 'Keep this draft'
      box.dispatchEvent(new Event('input', { bubbles: true }))
      await toggle()
      const expand = await until(() => row()?.querySelector('button[aria-expanded=false]:not([data-shoot=comment-answer])'))
      if (!expand || q('[data-shoot=focus-thread]')) return 'missing collapsed classic row'
      expand.click()
      if (!await until(kept)) return 'classic reply lost the draft or quote'
      await toggle()
      const reply = await until(() => row()?.querySelector('[data-shoot=comment-answer]'))
      if (!reply) return 'chat row did not return'
      reply.click()
      return await until(kept) ? 'ok' : 'chat lost the inline draft or quote'
    })()`)
    if (switched !== 'ok') fail(`comment display preference: ${switched}`)
  } finally { page.close() }

  // The note a phone's Build opens: its Back chevron points the way back along the line, so right in Hebrew.
  for (const [lang, back] of [['en', 'left'], ['he', 'right']]) {
    const phone = await openPage(`${local}rtlchev/A?theme=dark&lang=${lang}`, { width: 390, height: 844, phone: true })
    try {
      const seen = await phone.run(`(async () => {
        ${helpers}
        ;(await until(() => document.querySelector('[data-pill-handle]'), 25000)).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        const he = '${lang}' === 'he'
        const build = await until(() => [...document.querySelectorAll('button')].find(b => b.textContent === (he ? 'בנה את זה' : 'Build it')))
        if (!build) return 'no Build button in the sheet'
        build.click()
        const svg = await until(() => document.querySelector('button[aria-label="' + (he ? 'חזור' : 'Back') + '"] svg'))
        if (!svg) return 'no Back chevron'
        return svg.querySelector('path').getScreenCTM().a > 0 ? 'left' : 'right'
      })()`)
      if (seen !== back) fail(`rtl chevron: the phone note's Back in ${lang} should point ${back}; it says ${seen}`)
    } finally { phone.close() }
  }
  proto(['archive', 'rtlchev'])
  console.log('\nOK: the Back arrows in a thread and a Build note follow the page direction')
}
