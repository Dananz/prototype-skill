import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync, writeFileSync } from 'node:fs'
import { textFit } from './text-fit.mjs'

// Small PCM test fixtures of different lengths. No samples or product files in the repo.
export function fixture(seconds) {
  const frames = 8000 * seconds, b = Buffer.alloc(44 + 2 * frames)
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(frames * 2, 40)
  for (let i = 0; i < frames; i++) b.writeInt16LE(Math.round(1000 * Math.sin(i / 5) * (1 - i / frames)), 44 + i * 2)
  return b
}

export async function audioChecks({ proto, app, local, openPage, keepShots, fail }) {
  const files = ['one.wav', '2-drop.wav', 'new sound.wav'].map((name, i) => {
    const file = join(app, name)
    writeFileSync(file, fixture(i + 1))
    return file
  })
  const names = ['הצליל הנוכחי', 'Drop', 'longname'.repeat(9)]
  proto(['audio', 'sounds', ...files.slice(0, 2), '--title', 'Audio', '--names', JSON.stringify(names.slice(0, 2))])
  proto(['audio', 'sounds', files[2], '--names', JSON.stringify(names.slice(2))])
  const html = join(app, '..', 'inline-check.html')
  proto(['audio', 'sounds', ...files, '--names', JSON.stringify(names), '--inline', html, '--lang', 'he'])
  const wait = ms => new Promise(r => setTimeout(r, ms))
  async function check(width, lang, inline = false, classic = false) {
    const phone = width < 640
    const url = inline ? pathToFileURL(html).href : local + 'sounds?theme=dark&lang=' + lang
    const page = await openPage(url, { width, height: 870, phone, classic, errors: true,
      init: inline ? "addEventListener('load',()=>document.documentElement.dataset.ready='1')" : undefined })
    try {
      async function until(expr) {
        for (let n = 0; n < 100; n++) {
          if (await page.run("!!(" + expr + ")")) return
          await wait(65)
        }
        if (keepShots) await page.screenshot(join(keepShots, 'audio-failed-' + width + '.png'))
        fail('audio ' + width + ' ' + lang + ' ' + expr + ': ' + await page.run('location.pathname+" "+document.body.innerText.slice(0,450)') + page.errors().slice(0, 2))
      }
      async function press(sel) {
        const point = await page.run(`(() => {
          const el = document.querySelector('${sel}')
          if (!el) return
          el.scrollIntoView({block:'nearest'})
          const r = el.getBoundingClientRect()
          return [r.x + r.width / 2, r.y + r.height / 2]
        })()`)
        if (!point) fail('Missing sound control ' + sel)
        if (phone) { await page.touch('touchStart', [point]); await page.touch('touchEnd', []) }
        else await page.press(...point)
      }
      if (inline) {
        await until("document.querySelectorAll('.wave:enabled').length === 3")
        await press('article .play')
        await until('player.get().time > .05')
        await press('article:nth-child(2) .wave')
        await until('player.get().src === "1" && player.get().time > 1.05')
        await press('#loop')
        await press('article:nth-child(2) .pick')
        await until('selected === 1 && player.get().loop')
        await press('#reset')
        await until('selected < 0 && !player.get().playing && !player.get().loop')
        return
      }
      await until("document.querySelectorAll('[data-sound-card] path[d^=M]').length >= 3 && document.querySelector('[data-sound-card=\"sounds/C\"]').innerText.includes('0:03')")
      await wait(400)
      const bad = await page.run(textFit('[data-sound-card], [data-gallery-card="sounds"], [data-gallery-options="sounds"]'))
      if (bad.length) fail('audio text ' + width + ' ' + lang + ' ' + bad.join(' '))
      if (lang === 'en' && width === 1440) {
        await press('[data-sound-card="sounds/B"] [aria-pressed]')
        await until(`location.pathname === '/sounds' && document.querySelector('[data-sound-card="sounds/B"] [aria-pressed=true]')`)
        return
      }
      if (lang !== 'he' || ![390, 1440].includes(width)) return
      const card = id => '[data-sound-card="sounds/' + id + '"] '
      await press(card('B') + '[data-audio-play]')
      await until("location.pathname === '/sounds' && +document.querySelector('[data-audio-player=\"2-drop.wav\"]').dataset.time > .05")
      await press(card('C') + '[data-audio-play]')
      await until("document.querySelectorAll('[data-audio-player][data-playing=true]').length === 1 && +document.querySelector('[data-audio-player=\"new sound.wav\"]').dataset.time > .1")
      if (keepShots) {
        mkdirSync(keepShots, { recursive: true })
        await page.screenshot(join(keepShots, 'audio-' + width + '.png'))
      }
      await press(card('C') + '[data-audio-play]')
      await until("!document.querySelector('[data-audio-player][data-playing=true]')")
      if (!phone && !classic) {
        await press('[data-tree-root] [data-audio-play="one.wav"]')
        await until("location.pathname === '/sounds' && +document.querySelector('[data-audio-player=\"one.wav\"]').dataset.time > .05")
      }
      // Opening another file silences a loop. Opening the same one keeps its state.
      if (!phone && !classic) await press(card('C') + '[data-audio-play]')
      await press('[data-gallery-options] [data-audio-repeat]')
      await press(card('C') + '[data-gallery-option]')
      await until("location.pathname === '/sounds/C' && document.querySelector('[data-mount] [download=\"new sound.wav\"]')")
      await until(`(() => {
        const el = document.querySelector('[data-mount] [data-audio-play]'), r = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      })()`)
      await wait(350)
      await until("document.querySelector('[data-mount] [data-audio-repeat][aria-pressed=true]')")
      if (phone || classic) await press('[data-mount] [data-audio-play]')
      await until("+document.querySelector('[data-mount] [data-audio-player]').dataset.time > .05")
      if (!phone && !classic) {
        await press('[data-tree-row="opt:sounds/B"] [data-row-label]')
        await until(`location.pathname === '/sounds/B' && document.querySelector('[data-mount] [data-audio-repeat][aria-pressed=false]') && !document.querySelector('[data-playing=true]')`)
      }
    } finally { page.close() }
  }
  await check(1440, 'he')
  await Promise.all([check(390, 'he'), check(728, 'he', true), check(390, 'he', true)])
  await Promise.all([check(320, 'en'), check(320, 'he'), check(700, 'en')])
  await Promise.all([check(700, 'he'), check(1440, 'he', false, true)])
  await check(1440, 'en')
  proto(['archive', 'sounds'])
  console.log('audio: card, tree, detail and inline playback passed')
}
