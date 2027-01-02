import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { letterOf } from '../app/numbers.mjs'
import { textFit } from './text-fit.mjs'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(page, expression) {
  for (let i = 0; i < 120; i++) {
    if (await page.run(expression)) return
    await wait(100)
  }
  throw new Error('Timed out waiting for ' + expression)
}

export async function workingChecks({ proto, app, local, openPage, postJson, shots, before }) {
  const slug = 'schedule'
  const ids = ['A', 'B', 'C', 'D', 'E', 'F']
  const names = ['Calendar', 'Agenda', 'Work week', 'Timeline', 'Team view', 'Today']
  proto(['add', slug, '--title', 'Kestrel Calendar', '--variants', ids.map((id, i) => id + ':' + names[i]).join(','), '--level', '2'])
  for (const [i, id] of ids.entries()) {
    const accent = ['#085e5c', '#4c45aa', '#994201', '#173b78', '#344933', '#5f3148'][i]
    writeFileSync(join(app, 'src/protos', slug, id + '.tsx'), `export default function Calendar() {
      return <main dir="ltr" className="min-h-full p-16 text-white" style={{background:'${accent}'}}>
        <div className="flex items-center justify-between text-3xl font-medium"><b>Kestrel</b>March 2027</div>
        <h1 className="my-10 text-7xl font-semibold">${names[i]}</h1>
        <div className="grid gap-4" style={{gridTemplateColumns:'repeat(${[3, 1, 5, 2, 4, 1][i]}, 1fr)'}}>
          {['Design review', 'Workshop', 'Team sync', 'Research', 'Planning', 'Office hours'].map((name, j)=><div key={name} className="min-h-40 rounded-3xl bg-white/15 p-6 text-2xl"><div className="mb-4 opacity-75">{9+j}:00</div>{name}</div>)}
        </div>
      </main>
    }`)
  }
  proto(['done', slug])
  proto(['recommend', slug, '2', '--why', 'See upcoming events in order, with the next meeting at the top.', '2', 'Easy to scan.', '4', 'See where meetings overlap.'])
  const open = (width, lang, theme) => openPage(local + slug + '?tree=1&conv=0&lang=' + lang + '&theme=' + theme, { classic: false, width, height: width < 600 ? 796 : 900, phone: width < 600 })
  const options = '[data-gallery-options="schedule"]'
  const order = `[...document.querySelectorAll('${options} [data-gallery-option]')].map(e => e.dataset.galleryOption.split('/')[1]).join('')`
  const recommend = `!!document.querySelector('${options} [data-rec-card] [data-gallery-option="schedule/B"]')`
  const resume = `document.querySelector('${options} [data-resume="schedule/D"]')`
  const shot = async (page, name) => {
    if (!shots) return
    await until(page, `[...document.querySelectorAll('${options} [data-gallery-still]')].filter(i => i.complete && i.naturalWidth).length >= 4`)
    await wait(900)
    await page.screenshot(join(shots, name + (before ? '-before' : '-after') + '.png'))
  }
  const send = async (...routes) => {
    const response = await postJson('comments', { comments: routes.map(route => ({ route: slug + '/' + route, text: 'Try a shorter heading' })) })
    assert.equal(response.status, 200)
  }
  const phone = await open(440, 'he', 'light')
  try {
    await until(phone, recommend)
    await shot(phone, 'suggestion')
    await send('D')
    if (!before) await until(phone, '!!' + resume)
    await shot(phone, 'phone')
    if (shots || !before) {
      await phone.run(before ? `document.querySelector('[data-gallery-option="schedule/B"]').scrollIntoView({block:'nearest', inline:'start'})` : `document.querySelector('${options} [data-rec-pill]').click()`)
      if (!before) await until(phone, `document.querySelector('${options} [data-rec-badge]').getBoundingClientRect().right > innerWidth / 2`)
      await shot(phone, 'recommended')
    }
    if (!before) {
      assert.equal(await phone.run(order), 'DABCEF')
      assert.ok(!await phone.run(recommend))
      assert.equal(await phone.run(`document.querySelectorAll('${options} [data-rec-pick]').length`), 0)
      assert.deepEqual(await phone.run(textFit(options + ' div:has(> [data-gallery-option])')), [])
      await phone.run(resume + '.click()')
      await until(phone, `location.pathname === '/schedule/D'`)
    }
  } finally { phone.close() }
  const desk = await open(1440, 'en', 'dark')
  try {
    await until(desk, before ? recommend : '!!' + resume)
    await shot(desk, 'desktop')
    if (!before) {
      assert.equal(await desk.run(order), 'DABCEF')
      await send('B', 'D')
      await until(desk, recommend)
      assert.equal(await desk.run(order), 'ABCDEF')
      const output = proto(['ask', '--to', 'schedule/2', 'Show the next meeting'])
      assert.match(output, /Link for your final answer: .*\/schedule\/B\?c=smoke/)
      await until(desk, `!!document.querySelector('${options} [data-working-card] [data-rec-badge]')`)
      assert.equal(await desk.run(order), 'BACDEF')
      assert.ok(!await desk.run(recommend))
    }
  } finally { desk.close() }

  if (before) return
  // A long rail must keep the original number and every other option in order.
  const letters = Array.from({ length: 80 }, (_, i) => letterOf(i + 1))
  proto(['add', 'long-list', '--variants', letters.map(id => id + ':MeetingScheduleForTheWholeTeam').join(',')])
  proto(['ask', '--to', 'long-list/80', 'Use a compact calendar'])
  const narrow = await openPage(local + 'long-list?tree=1&lang=he', { classic: false, width: 320, height: 740, phone: true })
  try {
    const rail = '[data-gallery-options="long-list"]'
    await until(narrow, `!!document.querySelector('${rail} [data-resume="long-list/CB"]')`)
    assert.equal(await narrow.run(order.replace(options, rail)), 'CB' + letters.slice(0, -1).join(''))
    assert.match(await narrow.run(`document.querySelector('${rail} [data-resume]').textContent`), /#80/)
    assert.deepEqual(await narrow.run(textFit(rail + ' [data-working-card]')), [])
  } finally { narrow.close() }
}
