// The words on a card stay on it: the gallery's cards, an open card's drawer and its options, and the
// classic overview's, in both languages, from a small phone to a wide desk, with every mark a card can
// have at once (a creativity level, the agent's pick, a take) and names that are short, long and unbroken.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { audioChecks } from './audio-checks.mjs'
import { textFit } from './text-fit.mjs'

export async function cardTextChecks({ proto, app, local, openPage, fail, keepShots = '', before = false }) {
  if (!before) await audioChecks({ proto, app, local, openPage, fail, keepShots })
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const until = async (page, expression) => {
    for (const end = Date.now() + 15_000; Date.now() < end; await wait(50)) if (await page.run(`!!(${expression})`)) return
    fail(`card text: timed out: ${expression}: ${await page.run(`location.href + ' ' + document.querySelectorAll('[data-rec-card]').length + ' rec, ' + document.querySelectorAll('[data-level]').length + ' levels: ' + document.body.innerText.slice(0, 600)`)}`)
  }
  const design = `export default function Variant() { return <main dir="rtl" className="min-h-full bg-zinc-950 p-5 pt-14 text-white"><h1 className="text-2xl font-semibold">רגע לפני שמתחילים</h1>{['אני מעל גיל 18', 'תזכורות ועדכונים', 'הפרטיות שלך'].map(x => <p key={x} className="mt-4 rounded-2xl bg-zinc-800 p-4 text-sm">{x}</p>)}</main> }`
  const set = (slug, title, names, rec) => {
    proto(['add', slug, '--title', title, '--kind', 'phone', '--variants', names.map((n, i) => `${'ABCD'[i]}:${n}`).join(',')])
    names.forEach((_, i) => writeFileSync(join(app, `src/protos/${slug}/${'ABCD'[i]}.tsx`), design))
    names.forEach((_, i) => proto(['level', `${slug}/${i + 1}`, String(i + 1)]))
    proto(['done', slug])
    proto(['recommend', slug, ...rec])
  }
  set('fitshort', 'הסכמות (היכרות)', ['Current', 'ברור יותר'], ['2', '--why', 'אותן עובדות, בפחות מילים.', '1', 'מה שיש היום', '2', 'ברור יותר'])
  set('fitlong', 'A long exploration title about onboarding agreements and reminders', ['Current', 'By team with upcoming milestones and project leads', 'onboarding/agreements/reminders/settings', 'רשימה לפי צוות עם אבני הדרך הקרובות'],
    ['2', '--why', `See onboarding/agreements/${'reminders'.repeat(8)}`, '2', `onboarding/agreements/${'x'.repeat(40)}`])

  const bad = [], runs = []
  for (const lang of ['en', 'he']) for (const [width, phone] of [[320, true], [390, true], [700, false], [1024, false], [1440, false]]) {
    const ends = phone || width === 1440
    for (const tree of ends ? [true, false] : [true]) runs.push({ lang, width, phone, slug: 'fitlong', tree })
    // The everyday card, which the screenshots show; the long one has its cases and harder ones.
    if (width === 390 || width === 1440) runs.push({ lang, width, phone, slug: 'fitshort', tree: true })
  }
  const look = async ({ lang, width, phone, slug, tree }) => {
    const page = await openPage(`${local}${slug}?theme=dark&lang=${lang}&tree=${tree ? 1 : 0}`, { classic: false, width, height: 850, phone })
    try {
      const options = tree ? `[data-gallery-options="${slug}"]` : '[data-layers]'
      await until(page, `document.querySelector('${options} [data-rec-card] [data-level]')`)
      // The options rise as the drawer opens; measured once they are in place.
      await wait(800)
      const cards = tree
        ? `[data-gallery-card^="fit"], ${options}, ${options} div:has(> [data-gallery-option])`
        : '[data-layers] [data-rec-card], [data-layers] div:has(> [data-act^="pv:"])'
      for (const what of await page.run(textFit(cards))) bad.push(`${tree ? 'gallery' : 'classic'} ${lang} ${width}px ${slug}: ${what}`)
      if (keepShots && tree && (width === 390 || width === 1440)) {
        await page.run(`document.querySelector('[data-rec-card]').scrollIntoView({ block: 'nearest', inline: 'center' })`)
        await wait(300)
        await page.screenshot(join(keepShots, `card-text-${slug}-${lang}-${width}-${before ? 'before' : 'after'}.png`))
      }
    } finally { page.close() }
  }
  // Each page is a Chrome of its own and only reads, so a few go at once, after one has warmed the dev server.
  await look(runs.shift())
  await Promise.all(Array.from({ length: 3 }, async () => { for (let run; (run = runs.shift());) await look(run) }))
  bad.sort()
  if (bad.length && before) console.log(`card text, before:\n  ${bad.join('\n  ')}`)
  else if (bad.length) fail(`card text: words outside their card:\n  ${bad.join('\n  ')}`)
  proto(['archive', 'fitshort'])
  proto(['archive', 'fitlong'])
  if (!bad.length) console.log('card text: every word stays on its card, both languages, phone to desk')
}
