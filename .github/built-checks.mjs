// A real page pick, an import in a different prototype, and the same lookup after shipping.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

export async function builtChecks({ proto, app, project, local, openPage, postJson }) {
  const before = !!process.env.PROTO_BUILT_BEFORE, shots = process.env.PROTO_BUILT_SHOTS
  const folder = join(app, 'src/protos/orders')
  proto(['add', 'orders', '--title', 'Orders', '--variants', 'A:Summary,B:By status,C:Timeline', '--spread', '1,2,3'])
  writeFileSync(join(folder, 'parts.tsx'), `export function OrderStatus() { return <span data-order="planned" className="rounded-full bg-teal-100 px-3 py-1 text-xs font-medium text-teal-900">Ready</span> }`)
  for (const v of ['A', 'B', 'C']) writeFileSync(join(folder, v + '.tsx'), `import { OrderStatus } from './parts'
export default function Orders() {
  return <main className="min-h-full bg-zinc-50 p-5 text-zinc-900 sm:p-14 dark:bg-zinc-950 dark:text-white">
    <div className="mx-auto max-w-3xl">
      <p className="mb-12 font-semibold tracking-tight">Kestrel</p>
      <h1 className="text-3xl font-semibold tracking-tight">Orders</h1>
      <p className="mb-6 mt-2 text-sm text-zinc-500 dark:text-zinc-400">Ready for pickup today</p>
      <div className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white dark:divide-zinc-700 dark:border-zinc-700 dark:bg-zinc-900">
        {['Stationery set', 'Desk organizer', 'Linen notebook', 'Pen case'].map((name, i) =>
          <div key={name} className="flex items-center justify-between gap-3 p-5">
            <div><p className="font-medium">{name}</p><p className="text-sm text-zinc-500 dark:text-zinc-400">Order #{1042 + i}</p></div>
            <OrderStatus />
          </div>)}
      </div>
    </div>
  </main>
}`)
  proto(['done', 'orders'])
  const send = async (action, route = 'orders/B') => assert.equal((await postJson('comments', { comments: [{ action, route, text: action }] })).status, 200)
  if (!before) proto(['component', 'orders/B', 'OrderStatus', '--file', 'parts.tsx'])
  await send('build')
  if (!before) {
    assert.match(proto(['inbox']), /proto handoff orders\/B.*proto built orders\/B.*OrderStatus/)
    assert.match(proto(['system', 'find', 'OrderStatus']), /planned.*[\s\S]*orders\/parts/)
  }
  const until = async (page, expr) => {
    for (let i = 0; i < 120; i++) { if (await page.run(expr)) return; await wait(80) }
    assert.fail(expr + ' in ' + await page.run('document.body.innerText.slice(0, 300)'))
  }
  for (const [name, phone, theme, lang, width = 390] of [['desktop', false, 'light', 'en'], ['phone', true, 'light', 'en'], ['dark', false, 'dark', 'en'], ['hebrew', true, 'dark', 'he'], ['narrow', true, 'light', 'en', 320]]) {
    const page = await openPage(`${local}orders/B?lang=${lang}&theme=${theme}`, { classic: false, ...(phone ? { width, height: 844, phone } : {}) })
    try {
      await until(page, `!!document.querySelector('[data-order]')`)
      if (!before && name === 'desktop') {
        assert.equal(await page.run("!!document.querySelector('[data-built]')"), false)
        mkdirSync(join(project, 'src'), { recursive: true })
        writeFileSync(join(project, 'src/OrderStatus.tsx'), 'export function OrderStatus() { return <span data-order="real">Ready</span> }')
        proto(['built', 'orders/B', 'OrderStatus=src/OrderStatus.tsx'])
      }
      if (!before) {
        await until(page, `[...document.querySelectorAll('[data-built]')].some(e => e.offsetWidth && e.textContent.trim() === '${lang === 'he' ? 'נבנה' : 'Built'}' && e.querySelector('svg'))`)
        const label = lang === 'he' ? '2 · סידור חדש' : '2 · Rearranged'
        const pairFits = (view, selector) => until(view, `(() => {
          const built = [...document.querySelectorAll('${selector} [data-built]')].find(e => e.offsetWidth)
          const level = built?.previousElementSibling
          if (level?.textContent !== '${label}' || level.dataset.level !== '2') return false
          const [a, b] = [built, level].map(e => e.getBoundingClientRect()).sort((a, b) => a.left - b.left)
          const bar = built.closest('[data-phone-bar]')
          return a.left >= 0 && a.right < b.left && b.right <= innerWidth && Math.abs(a.top - b.top) < 2
            && (!bar || bar.scrollWidth <= bar.clientWidth && [...bar.querySelectorAll('[data-shoot=bar-title], [data-shoot=bar-state] span')].every(e => e.scrollWidth <= e.clientWidth))
        })()`)
        await pairFits(page, 'body')
        if (name === 'desktop') {
          const overview = await openPage(local + 'orders?theme=light')
          try {
            await until(overview, `!!document.querySelector('[data-act="stack:0"]')`)
            await until(overview, `document.querySelector('[data-side] [data-mv="orders:B"] [dir=auto]')?.clientWidth > 40`)
            for (const [mode, selector] of [['grid', '[data-layers] [data-act="pv:orders:B"]'], ['stack', '[data-stack-item]']]) {
              await overview.run(`document.querySelector('[data-act="stack:${mode === 'grid' ? 0 : 1}"]').click()`)
              await pairFits(overview, selector)
              if (shots) { await wait(700); await overview.screenshot(join(shots, mode + '-after.png')) }
            }
          } finally { overview.close() }
        }
      }
      if (shots) {
        await wait(700)
        await page.screenshot(join(shots, name + (before ? '-before.png' : '-after.png')))
      }
    } finally { page.close() }
  }

  if (before) return
  // Use exactly what the next conversation gets, including the @project alias.
  const render = async (slug, name, source) => {
    const found = proto(['system', 'find', name], { session: 'next' })
    const line = found.match(/import .+ from '@project\/.+'/)?.[0]
    assert.ok(line, found)
    proto(['add', slug, '--variants', 'A:Overview'], { session: 'next' })
    writeFileSync(join(app, 'src/protos', slug, 'A.tsx'), `${line}\nexport default function Overview() { return <${name} /> }`)
    proto(['done', slug], { session: 'next' })
    const page = await openPage(`${local}${slug}/A`)
    try {
      await until(page, `!!document.querySelector('[data-order="${source}"]')`)
      assert.equal(await page.run("!!document.querySelector('[data-built]')"), false)
    } finally { page.close() }
  }
  await send('unpick')
  await render('shipped', 'OrderStatus', 'real')
  writeFileSync(join(folder, 'price.tsx'), 'export function OrderPrice() { return <span data-order="planned">Total</span> }')
  proto(['component', 'orders/A', 'OrderPrice', '--file', 'price.tsx'])
  await send('pick', 'orders/A')
  await render('preview', 'OrderPrice', 'planned')
  await send('pick', 'orders/C')
  assert.doesNotMatch(proto(['system', 'find', 'OrderPrice']), /in the catalog, use it/)
  await send('pick', 'orders/A')
  await send('unpick', 'orders/A')
  assert.doesNotMatch(proto(['system', 'find', 'OrderPrice']), /in the catalog, use it/)
  await send('pick', 'orders/A')
  writeFileSync(join(project, 'src/OrderPrice.tsx'), 'export default function OrderPrice() { return <span data-order="real">Total</span> }')
  proto(['built', 'orders/A', 'OrderPrice=src/OrderPrice.tsx'])
  await render('invoice', 'OrderPrice', 'real')
  console.log('OK: page picks, Build inbox, live badge, cross-prototype imports and unpick')
}
