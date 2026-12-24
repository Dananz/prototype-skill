import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { readSource } from '../app/share/source.mjs'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function creativityChecks({ proto, app, project, local, openPage, fail, keepShots, before }) {
  const read = file => readFileSync(join(app, 'src/protos/kestrel', file), 'utf8')
  const meta = () => JSON.parse(read('meta.ts').split('export default ')[1])
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (page, expr) => {
    for (const end = Date.now() + 8000; Date.now() < end; await wait(50)) if (await page.run(`!!(${expr})`)) return
    fail(`creativity: ${expr}: ${await page.run('document.body.innerText.slice(0,500)')}`)
  }
  mkdirSync(keepShots, { recursive: true })
  writeFileSync(join(project, 'DESIGN.md'), '---\ncolors:\n  brand: "#176659"\n---\n# Kestrel\n')
  proto(['add', 'kestrel', '--title', 'Kestrel', '--ask', 'Explore layouts for the project list', '--variants', 'A:Overview,B:By team,C:Timeline'])
  for (const id of 'ABC') writeFileSync(join(app, 'src/protos/kestrel', id + '.tsx'), `export default function Projects() {
    return <main dir="ltr" className="min-h-full bg-stone-50 p-6 text-stone-900 dark:bg-zinc-900 dark:text-white sm:p-14">
      <div className="mx-auto max-w-3xl"><p className="text-sm font-semibold">Kestrel</p>
      <h1 className="mt-12 text-3xl font-semibold tracking-tight">Projects</h1>
      <p className="mt-2 text-sm opacity-70">This week across your teams</p>
      {['Product', 'Operations'].map((team, i) => <section key={team} className="mt-10">
        <h2 className="mb-3 text-sm font-semibold">{team}</h2>
        <div className="divide-y divide-stone-200 rounded-xl bg-white shadow-sm dark:divide-zinc-700 dark:bg-zinc-800">
        {['Spring launch', 'Customer interviews', 'New member guide', 'Office move'].slice(i*2, i*2+2).map((name, j) =>
          <div key={name} className="flex items-center justify-between gap-2 p-5 text-sm"><span>{name}</span>
          <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs text-emerald-800 dark:text-emerald-300">{j ? 'In review' : 'On track'}</span></div>)}</div>
      </section>)}</div>
    </main>
  }`)
  proto(['done', 'kestrel'])
  const openRequests = async page => {
    await until(page, `document.querySelector('[data-group=ask]')`)
    await page.run(`document.querySelector('[data-group=ask]').click()`)
  }
  if (!before) assert(JSON.stringify(meta().levels) === '{"A":1,"B":2,"C":3}', 'layout spread')
  for (const [name, phone, theme, lang] of [['desktop', false, 'light', 'en'], ['phone', true, 'light', 'en'], ['dark', false, 'dark', 'en'], ['hebrew', true, 'dark', 'he']]) {
    const page = await openPage(`${local}kestrel/B?theme=${theme}&lang=${lang}&tree=1`, { classic: false, ...(phone ? { width: 390, height: 844, phone } : {}) })
    try {
      const button = phone ? '[data-act=phone-decide]' : '[data-act="vm:kestrel:B"]'
      await until(page, `document.querySelector('${button}')`)
      await page.run(`document.querySelector('${button}').click()`)
      if (!before) await openRequests(page)
      await until(page, 'document.querySelector(\'[data-request-extra="unslop"]\')')
      await wait(650)
      await page.screenshot(join(keepShots, `${name}-${before ? 'before' : 'after'}.png`))
      if (before) continue
      const menu = phone ? '[data-decide-tiles]' : '[data-vmenu]'
      const texts = await page.run(`[...document.querySelectorAll('${menu} [data-level], ${menu} [data-step]')].map(e => e.textContent)`)
      const expected = lang === 'he' ? ['2 · סידור חדש', 'קרוב יותר למקור', 'נועז יותר'] : ['2 · Rearranged', 'Closer to existing', 'Bolder']
      assert(expected.every((t, i) => texts[i]?.includes(t)), `${name}: ${texts}`)
      assert(await page.run(`document.querySelectorAll('[data-step] svg[viewBox="0 0 256 256"]').length === 2`), 'two Phosphor icons')
      if (phone) assert(await page.run(`document.querySelectorAll('[data-pill-bar] button').length <= 4`), 'phone pill grew')
      else assert(await page.run(`document.querySelectorAll('[data-tree-row] [data-level]').length >= 3`), 'levels missing in tree')
    } finally { page.close() }
  }
  if (before) return
  const source = read('B.tsx')
  proto(['level', 'kestrel', '5'])
  for (const [action, target, letter] of [['bolder', 3, 'D'], ['closer', 1, 'E']]) {
    const phone = action === 'closer'
    const page = await openPage(local + 'kestrel/B?tree=1&theme=light', { classic: false, phone, width: phone ? 390 : 1440, height: phone ? 844 : 900 })
    try {
      const button = phone ? '[data-act=phone-decide]' : '[data-act="vm:kestrel:B"]'
      for (const selector of [button, '[data-group=ask]', `[data-step=${action}]`]) {
        await until(page, `document.querySelector('${selector}')`)
        await page.run(`document.querySelector('${selector}').click()`)
      }
      await until(page, 'document.body.innerText.includes("Requested a new version")')
      await until(page, '!document.body.innerText.includes("Requested a new version")')
      await wait(350)
      await page.run(`document.querySelector('${button}').click()`)
      await openRequests(page)
      await until(page, `document.querySelector('[data-step=${action}]:disabled')?.textContent.includes('Requested')`)
      await wait(500)
      await page.screenshot(join(keepShots, 'pending-' + action + '.png'))
      assert(await page.run(`document.body.innerText.includes('Delete one there to cancel it.')`), 'missing cancellation hint')
    } finally { page.close() }
    const inbox = proto(['inbox', '--ask'])
    const batch = (await (await fetch(local + '__proto/status')).json()).inbox.batches.find(b => b.comments.some(c => c.action === action))
    assert(batch && inbox.includes(`action: ${action}`) && inbox.includes('level ' + target), 'wrong inbox request')
    const ref = batch.id + '/1'
    for (let i = 0; i < 2; i++) assert(proto(['level', 'kestrel/2', '--request', ref]).includes('copy kestrel/' + letter), 'retry should reuse copy')
    assert(meta().levels[letter] === target && meta().levels.B === 2 && read(letter + '.tsx') === source, 'copy or target changed')
    writeFileSync(join(app, 'src/protos/kestrel', letter + '.tsx'), source.replace('Projects', phone ? 'Your projects' : 'Projects by team'))
    proto(['reply', ref, 'Added a version', '--until', 'kestrel/' + letter])
    proto(['done', 'kestrel/' + letter])
    assert(read('B.tsx') === source, 'original changed')
  }
  proto(['level', 'kestrel/3', '5'])
  for (const [id, action] of [['A', 'closer'], ['C', 'bolder']]) {
    const page = await openPage(local + 'kestrel/' + id)
    try {
      await until(page, `document.querySelector('[data-side] [data-act="vm:kestrel:${id}"]')`)
      await page.run(`document.querySelector('[data-side] [data-act="vm:kestrel:${id}"]').click()`)
      await openRequests(page)
      await until(page, `document.querySelector('[data-step=${action}]:disabled')`)
    } finally { page.close() }
  }
  const longName = 'By team with upcoming milestones, project leads and owners'
  writeFileSync(join(app, 'src/protos/kestrel/meta.ts'), read('meta.ts').replace('By team', longName))
  await roundTrip({ project, app, openPage, until, keepShots })
  console.log('creativity: desktop, phone, dark, Hebrew, both requests, retry, defaults and bounds passed')
}

// A real link on this machine only, with its own owner, config and file token store.
async function roundTrip({ project, app, openPage, until, keepShots }) {
  const home = join(project, '.test-home')
  mkdirSync(home, { recursive: true })
  const env = { ...process.env, HOME: home, PROTO_SHARE_TOKEN_STORE: 'file', PROTO_SHARE_TOOLS: process.env.PROTO_SHARE_TOOLS || join(homedir(), '.prototypes/share-tools') }
  const cli = (...args) => {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/proto.mjs', import.meta.url)), ...args, '--project', project, '--session', 'smoke'], { encoding: 'utf8', env, timeout: 240_000 })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    return r.stdout
  }
  const stop = () => cli('share', 'stop')
  process.once('exit', stop)
  try {
    cli('share', 'setup', '--local', '--name', 'Kestrel')
    const url = cli('share', 'kestrel/2', 'kestrel/3', '--yes').match(/^link (\S+)/m)?.[1]
    const levels = html => readSource(html).protos[0].meta.levels
    const expected = { B: 2, C: 5 }
    assert.deepEqual(levels(await (await fetch(url)).text()), expected)
    const page = await openPage(url)
    try {
      await until(page, `document.querySelector('[data-viewer-bar] p [data-level="2"]')?.textContent.includes('Rearranged')`)
      await new Promise(resolve => setTimeout(resolve, 900))
      await page.screenshot(join(keepShots, 'viewer-long.png'))
      assert(await page.run(`(() => {
        const badge = document.querySelector('[data-viewer-bar] p [data-level="2"]')
        const name = badge.previousElementSibling
        return name.scrollWidth > name.clientWidth && badge.getBoundingClientRect().right <= badge.parentElement.getBoundingClientRect().right + 1
      })()`), 'long name should truncate before the level badge')
    }
    finally { page.close() }
    const file = join(home, 'kestrel.html')
    cli('share', 'file', 'kestrel/2', '--out', file)
    assert.deepEqual(levels(readFileSync(file, 'utf8')), { B: 2 })
    const id = JSON.parse(readFileSync(join(app, '.proto/shares.json'), 'utf8')).at(-1).id
    cli('level', 'kestrel/3', '4')
    cli('share', 'update', id, '--yes')
    assert.deepEqual(levels(await (await fetch(url)).text()), { B: 2, C: 4 })
    cli('fork', url, '--yes')
    const fork = JSON.parse(readFileSync(join(app, 'src/protos/kestrel-2/meta.ts'), 'utf8').split('export default ')[1])
    assert.deepEqual(fork.levels, { B: 2, C: 4 })
    assert.equal(fork.defaultLevel, undefined)
    console.log('creativity: local link, viewer, HTML file, updated link and fork passed')
  } finally { process.removeListener('exit', stop); stop() }
}
