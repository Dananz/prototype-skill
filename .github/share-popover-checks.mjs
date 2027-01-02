// The bar's Share popover and the viewer's message, in a real Chrome with the session server's share
// routes (/__proto/share/*) and the share's host routes (api/*) answered by the check itself, so the
// page is driven through every view without a host, GitHub or a network: the button's amber dot and
// green count; signed out, Sign in with GitHub opening the claim page in a new tab and the popover
// turning to the links once `owner` says so; home with the link of the variant in view and Update;
// all the links, each opening in its place; a new link picked by picture, with a starter and a
// message; Esc and a press outside; a publish refused for sign-in; Hebrew once; the same panel in the
// wide page's dialog and the phone's drawer. Then a share built for real (the session's own share build) served
// here, its owner's message on the first visit, folded into the comments, "Shared by", and the
// presence ping.
//
// Standalone: node .github/share-popover-checks.mjs [--shots <dir>] [--keep]
// It makes a scratch project with a session of its own (proto up, proto add), and removes it after.
// Playwright: playwright-core from PLAYWRIGHT_CORE (a folder), else the npx cache; Chrome for Testing
// from PROTO_CHROME, else ~/Library/Caches/ms-playwright/chromium-*/.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const skill = dirname(dirname(fileURLToPath(import.meta.url)))
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const shots = arg('--shots') || process.env.PROTO_POPOVER_SHOTS || join(tmpdir(), 'proto-shots', 'share-popover')
const keep = process.argv.includes('--keep')
const sleep = ms => new Promise(r => setTimeout(r, ms))

function playwright() {
  const roots = [process.env.PLAYWRIGHT_CORE, ...(() => { try { return readdirSync(join(homedir(), '.npm', '_npx')).map(d => join(homedir(), '.npm', '_npx', d, 'node_modules', 'playwright-core')) } catch { return [] } })()].filter(Boolean)
  const found = roots.find(r => existsSync(join(r, 'package.json')))
  if (!found) { console.error('No playwright-core found: set PLAYWRIGHT_CORE to its folder (npx playwright-core --version installs one).'); process.exit(1) }
  return createRequire(join(found, 'package.json'))(found)
}
function chromePath() {
  if (process.env.PROTO_CHROME) return process.env.PROTO_CHROME
  const base = join(homedir(), 'Library', 'Caches', 'ms-playwright')
  const dirs = existsSync(base) ? readdirSync(base).filter(d => /^chromium-\d+$/.test(d)).sort().reverse() : []
  for (const d of dirs) {
    const exe = join(base, d, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing')
    if (existsSync(exe)) return exe
  }
  return undefined
}

// ---------- the session ----------
const scratch = mkdtempSync(join(tmpdir(), 'proto-popover-run-'))
const project = join(scratch, 'proto-popover')
const app = join(project, '.prototypes', '_project')
mkdirSync(project, { recursive: true })
writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'proto-popover', private: true, dependencies: { react: '^19.2.0' } }))
const env = { ...process.env, PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1', PROTO_SHARE_POLL_MS: '0' }
const proto = (args, ok = true) => {
  console.log(`$ proto ${args.join(' ')}`)
  const r = spawnSync(process.execPath, [join(skill, 'scripts', 'proto.mjs'), ...args, '--project', project, '--session', 'smoke'], { encoding: 'utf8', env, timeout: 600_000 })
  if (ok && r.status !== 0) { process.stdout.write(r.stdout || ''); process.stderr.write(r.stderr || ''); throw new Error(`proto ${args[0]} exited ${r.status}`) }
  return (r.stdout || '') + (r.stderr || '')
}
let browser = null, viewerServer = null
const cleanup = async () => {
  try { await browser?.close() } catch { /* gone */ }
  viewerServer?.close()
  if (!keep) {
    if (existsSync(join(app, 'session.json'))) spawnSync(process.execPath, [join(skill, 'scripts', 'proto.mjs'), 'rm', '--all', '--project', project, '--session', 'smoke'], { stdio: 'ignore', env, timeout: 60_000 })
    rmSync(scratch, { recursive: true, force: true })
  } else console.log(`kept: ${app}`)
}
let passed = 0
const ok = (cond, why) => { if (!cond) throw new Error(why); passed++; console.log(`  ok  ${why}`) }

// ---------- the answers the check gives ----------
const now = Date.now()
const iso = ago => new Date(now - ago).toISOString()
const face = (letter, hue) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="hsl(${hue} 55% 45%)"/><text x="32" y="42" font-family="sans-serif" font-size="28" font-weight="600" fill="#fff" text-anchor="middle">${letter}</text></svg>`)}`
const OWNER_IN = { host: 'Smoke', signedIn: true, login: 'Dananz', name: 'Tomer Danan', avatar: face('T', 265), signin: true }
const OWNER_OUT = { host: 'Smoke', signedIn: false, login: null, name: null, avatar: null, signin: true }
const shareRows = () => [
  { id: 'k3x9p2', title: 'Share link', scope: { protos: [{ id: 'share-link', variants: ['A', 'B', 'C'] }], start: 'share-link/A' }, version: stub.hereVersion, publishedAt: iso(3 * 3600e3), host: 'Smoke',
    link: 'https://prtype.dev/k3x9p2', changed: stub.hereVersion === 2, comments: { total: 3, new: 2 }, live: true, views: 14, message: 'Which one would you pick?',
    viewers: [{ login: 'dana', name: 'Dana', avatar: face('D', 160), route: 'share-link/B', at: now - 30e3, now: true }, { login: 'eli', name: 'Eli', avatar: face('E', 30), route: 'share-link/A', at: now - 86400e3, now: false }],
    changedVariants: stub.hereVersion === 2 ? [{ key: 'share-link/B', name: 'Two' }, { key: 'share-link/*', name: 'Shared parts' }] : [] },
  { id: 'r8m2kq', title: 'Answer types', scope: { protos: [{ id: 'answers', variants: ['A'] }], start: 'answers/A' }, version: 1, publishedAt: iso(26 * 3600e3), host: 'Smoke',
    link: 'https://prtype.dev/r8m2kq', changed: false, comments: { total: 5, new: 0 }, live: true, views: 6, viewers: [{ login: 'eli', name: 'Eli', avatar: null, route: 'answers/A', at: now - 20 * 3600e3, now: false }], changedVariants: [] },
  { id: 'p2v7wd', title: 'Portion drawer', scope: { protos: [{ id: 'portion', variants: ['A', 'B'] }], start: 'portion/A' }, version: 3, publishedAt: iso(50 * 3600e3), host: 'Smoke',
    link: 'https://prtype.dev/p2v7wd', changed: true, comments: { total: 0, new: 0 }, live: true, views: 2, viewers: [], changedVariants: [{ key: 'portion/B', name: 'Stacked' }] },
]
// The owner's links from other projects, as the host lists them: no source here, so no Update.
const elsewhereRows = () => [
  { id: 'w4n8tz', title: 'Onboarding flow', project: 'mobile-app', elsewhere: true, scope: { protos: [], start: '' }, version: 4, publishedAt: iso(4 * 86400e3), host: 'Smoke',
    link: 'https://prtype.dev/w4n8tz', changed: false, comments: { total: 7, new: 3 }, live: true, views: 41, viewers: [] },
  { id: 'h6c2mv', title: 'Pricing page', project: 'marketing-site', elsewhere: true, scope: { protos: [], start: '' }, version: 2, publishedAt: iso(9 * 86400e3), host: 'Smoke',
    link: 'https://prtype.dev/h6c2mv', changed: false, comments: { total: 0, new: 0 }, live: true, views: 3, viewers: [] },
]
const stub = { offers: {}, offerTakes: [], offerDismissed: [], disabled: {}, removed: [], owner: OWNER_OUT, hereVersion: 2, publish: [], update: [], signin: 0, publishRefuse: false, publishAnswer: null, publishDelay: 0 }
// What the session server's review notes about a publish that went out (app/share/publish.mjs reviewOf).
const FOUND = [
  { code: 'real-screens', message: 'The share includes real screens of your product (share-link/A). Anyone with the link will see them.' },
  { code: 'forkable', message: 'Its source goes with the page, so anyone with the link can fork it and read the code. --no-fork leaves the source out.' },
  { code: 'outside-url', message: "The share loads something from https://cdn.example.com, and the share link won't load it.", where: 'https://cdn.example.com' },
]
const REVIEW = { sizeMiB: 1.4, block: [], notes: FOUND.map(f => f.message), found: FOUND }
const answer = (name, body) => {
  if (name === 'owner') return [200, stub.owner]
  if (name === 'signin') { stub.signin++; return [200, { url: `${local}__claim-test?claim=abc` }] }
  if (name === 'offerTake') { stub.offerTakes.push(body); return [200, { slug: 'share-link-from-maya', slugs: ['share-link-from-maya'], home: true, missing: ['motion'] }] }
  if (name === 'offerDismiss') { stub.offerDismissed.push(body); stub.offers = {}; return [200, { ok: true }] }
  if (name === 'list') return [200, { host: { name: 'Smoke', stage: 'online', owner: stub.owner.login || '' }, hostError: null, shares: shareRows().filter(s => !stub.removed.includes(s.id)).map(s => ({ ...s, offers: stub.offers[s.id] ?? [], disabled: !!stub.disabled[s.id] })), elsewhere: elsewhereRows().filter(s => !stub.removed.includes(s.id)).map(s => ({ ...s, disabled: !!stub.disabled[s.id] })), setup: 'proto share setup', me: 'https://prtype.dev/me' }]
  if (name === 'publish') {
    stub.publish.push(body)
    if (stub.publishRefuse) return [409, { code: 'sign_in', error: 'Sign in with GitHub first.' }]
    if (stub.publishAnswer) return stub.publishAnswer
    if (!body.yes) return [200, { ok: false, needsYes: true, review: REVIEW }]
    return [200, { ok: true, link: 'https://prtype.dev/x7c4hq', share: { id: 'x7c4hq', title: 'Share link', version: 1 }, review: REVIEW }]
  }
  if (name === 'update') { stub.update.push(body); stub.hereVersion = 3; return [200, { ok: true, link: 'https://prtype.dev/k3x9p2', share: { id: body.id, version: 3 }, review: REVIEW }] }
  if (name === 'disable') { stub.disabledBody = body; stub.disabled[body.id] = body.disabled; return [200, { ok: true, id: body.id, disabled: body.disabled }] }
  if (name === 'remove') { stub.removedBody = body; stub.removed.push(body.id); return [200, { ok: true, id: body.id }] }
  if (name === 'comments') return [200, { comments: [], new: 0 }]
  return [404, { error: `no route ${name}` }]
}
let local = ''

async function main() {
  const out = proto(['up', '--name', 'Popover'])
  local = (out.match(/^local (\S+)/m) || out.match(/^url (\S+)/m) || [])[1]
  if (!local) throw new Error(`proto up gave no url:\n${out}`)
  proto(['add', 'share-link', '--title', 'Share link', '--variants', 'A:One,B:Two,C:Three'])
  const colors = { A: '#2563eb', B: '#16a34a', C: '#db2777' }
  for (const id of ['A', 'B', 'C']) writeFileSync(join(app, 'src/protos/share-link', `${id}.tsx`), `export default function ${id}() { return <main style={{ minHeight: '100vh', background: '${colors[id]}', color: '#fff', display: 'grid', placeItems: 'center', fontFamily: 'system-ui', fontSize: 56 }}><h1>Variant ${id}</h1></main> }\n`)
  proto(['done', 'share-link'])
  mkdirSync(shots, { recursive: true })

  const { chromium } = playwright()
  browser = await chromium.launch({ executablePath: chromePath(), headless: true })
  const errors = []
  const newPage = async (path, { width = 1440, height = 900, phone = false, dark = true } = {}) => {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone, colorScheme: dark ? 'dark' : 'light' })
    await context.route('**/__proto/share/**', async r => {
      const name = new URL(r.request().url()).pathname.split('/__proto/share/')[1]
      let body = {}
      try { body = r.request().postDataJSON() ?? {} } catch { /* none */ }
      const [status, json] = answer(name, body)
      if (name === 'publish' && stub.publishDelay) await sleep(stub.publishDelay)
      await r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) })
    })
    await context.route('**/__claim-test**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>Signed in as Dananz. You can close this tab.</p>' }))
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(`${path}: ${e.message}`))
    await page.goto(`${local}${path}`)
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60_000 })
    return { page, context }
  }
  const shot = async (page, name) => { await sleep(400); await page.screenshot({ path: join(shots, `${name}.png`) }); console.log(`  shot ${join(shots, `${name}.png`)}`) }
  const pop = page => page.locator('[data-share-pop]')
  const isOpen = async page => (await pop(page).getAttribute('data-share-pop')) === 'open'

  // 1. The bar's Share button: before ⋯, an amber dot (a link is behind), a green 1 (Dana is in a link now).
  let { page, context } = await newPage('share-link/A?theme=dark')
  const btn = page.locator('[data-share-btn]')
  await btn.waitFor({ state: 'visible' })
  await page.locator('[data-share-behind]').waitFor({ timeout: 10_000 })
  ok(await page.locator('[data-share-btn] [data-share-now]').innerText() === '1', 'the Share button counts 1 person in a link now')
  ok(await page.evaluate(() => { const b = document.querySelector('[data-share-btn]'), m = document.querySelector('[data-bar] [data-act="open:more"]'); return !!b && !!m && !!(b.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING) }), 'the Share button sits before ⋯')
  ok(!(await btn.getAttribute('class')).includes('bg-proto-primary'), 'the Share button is a bar button, not a filled pill')
  await shot(page, 'bar-share-button')

  // 2. Signed out: the sign-in step. Sign in opens the claim page in a new tab, and the popover turns to the links once the owner is signed in.
  await btn.click()
  await page.locator('[data-link-gate]').waitFor()
  ok(await isOpen(page), 'the popover opens under the button')
  const [b, p] = [await btn.boundingBox(), await pop(page).boundingBox()]
  ok(Math.abs((b.x + b.width) - (p.x + p.width)) < 2 && p.y > b.y + b.height, 'the popover is anchored under the button, at its end')
  await shot(page, 'popover-signed-out')
  const [tab] = await Promise.all([context.waitForEvent('page'), page.locator('[data-link-signin]').click()])
  await tab.waitForURL(/__claim-test\?claim=abc/, { timeout: 10_000 })
  ok(true, `Sign in with GitHub opened ${tab.url()}`)
  await page.getByText('Waiting for GitHub…').waitFor()
  ok(true, 'the popover says it is waiting for GitHub')
  stub.owner = OWNER_IN
  await page.locator('[data-pop-here]').waitFor({ timeout: 10_000 })
  ok(true, 'signed in: the popover turns to the links')
  await tab.close()

  // 3. Home: this variant's link behind its edits, who is looking and the new comments. Update asks
  // what changed only once pressed, and the second press sends.
  const panel = page.locator('[data-share-pop]')
  const settle = () => sleep(600)
  ok((await panel.locator('header').innerText()).includes('as Dananz'), 'home says as Dananz')
  ok((await panel.locator('[data-pop-looking]').innerText()).replace(/[\u2068\u2069]/g, '').includes('Dana is looking at #2 Two'), 'home says who is in the link now and where')
  ok((await panel.locator('[data-pop-here] [data-pop-new]').innerText()).includes('2 new'), 'home marks the new comments')
  ok(await panel.locator('[data-pop-here] [data-link-status=behind]').count() === 1, 'home says the link fell behind')
  ok(await panel.locator('[data-pop-note]').count() === 0, 'what changed is not asked before Update is pressed')
  ok(await panel.locator('[data-pop-here] [data-link-copy]').count() === 1, 'a link behind offers Copy once')
  await page.locator('[data-link-preview] canvas.opacity-100').waitFor({ timeout: 30_000 }).catch(() => {})
  await shot(page, 'popover-home-behind')
  await panel.locator('[data-pop-update]').click()
  await panel.locator('[data-pop-note]').fill('The tiles are bigger now')
  ok((await panel.locator('[data-pop-changed]').innerText()).replace(/[\u2068\u2069]/g, '').includes('#2 Two, Shared parts'), 'Update names the changed variants and shared parts')
  ok(stub.update.length === 0, 'the first press sends nothing')
  await shot(page, 'popover-update-note')
  await page.keyboard.press('Escape')
  ok(await isOpen(page) && await panel.locator('[data-pop-update][aria-expanded=false]').count() === 1, 'Esc puts the question away and keeps the popover')
  await panel.locator('[data-pop-update]').click()
  await panel.locator('[data-pop-update]').click()
  await panel.locator('[data-pop-here][data-version="3"]').waitFor()
  ok(stub.update.length === 1 && stub.update[0].id === 'k3x9p2' && stub.update[0].note === 'The tiles are bigger now', 'Update sends the link and the note, once')
  await panel.locator('[data-pop-here] [data-link-main][data-link-copy]').waitFor()
  ok(await panel.locator('[data-pop-here] [data-link-copy]').count() === 1, 'up to date, the big button is the one Copy')
  ok((await panel.locator('[data-link-trouble]').innerText()).includes('https://cdn.example.com'), 'updated: what will not load for viewers is said')
  ok(await page.locator('[data-share-behind]').count() === 1, 'the bar keeps its amber dot while another link is behind')
  await panel.locator('[data-pop-here] [data-link-qr-open]').click()
  await panel.locator('[data-link-qr-share]').waitFor()
  await settle()
  ok(await panel.locator('[data-share-scroll]').first().evaluate(el => { const b = el.querySelector('[data-link-qr-share]').getBoundingClientRect(), a = el.getBoundingClientRect(); return b.bottom <= a.bottom + 1 }), 'the QR code opens in sight, its Share button too')
  await shot(page, 'popover-qr')

  // 3b. All links: a dot for each one's state; a row opens in its place into the whole link, one at a
  // time. Disable it and back on; deleting asks once, naming the comments.
  await panel.locator('[data-share-all]').click()
  await settle()
  ok(await panel.locator('[data-link-row]').count() === 5, 'all links lists this session\'s and the other projects\'')
  await shot(page, 'popover-all')
  const row = panel.locator('[data-link-row="r8m2kq"]')
  await row.locator('[data-link-row-open]').click()
  await settle()
  const menuItem = async (of, name) => { await of.locator('[data-pop-more]').click(); await page.locator(`[data-pop-actions] [${name}]`).click() }
  await row.locator('[data-pop-more]').click()
  await page.locator('[data-pop-actions]').waitFor()
  await shot(page, 'popover-link-actions')
  await page.keyboard.press('Escape')
  await page.locator('[data-pop-actions]').waitFor({ state: 'detached' })
  ok(await isOpen(page), 'Esc closes the menu, not the popover')
  await menuItem(row, 'data-link-disable')
  await row.locator('[data-link-status=disabled]').waitFor()
  ok(stub.disabled.r8m2kq === true && await row.locator('[data-link-copy]').count() === 0, 'Disable turns the link off, and it is not copied while off')
  await shot(page, 'popover-link-disabled')
  await row.locator('[data-pop-enable]').click()
  await row.locator('[data-link-status=current]').waitFor()
  ok(stub.disabled.r8m2kq === false, 'the big button enables it again')
  await menuItem(row, 'data-link-remove')
  await settle()
  ok((await row.locator('[data-link-confirm]').innerText()).includes('5 comments') && stub.removed.length === 0, 'Delete asks once, naming the comments')
  await shot(page, 'popover-delete')
  await row.locator('[data-link-keep]').click()
  await settle()
  ok(stub.removed.length === 0 && await row.locator('[data-pop-more]').isVisible(), 'Cancel keeps the link')
  await menuItem(row, 'data-link-remove')
  await row.locator('[data-link-remove-yes]').click()
  await row.waitFor({ state: 'detached' })
  ok(stub.removed.join() === 'r8m2kq', 'the second press deletes the link')
  ok(await isOpen(page) && await page.evaluate(() => !!document.activeElement?.closest('[data-share-pop]')), 'after a delete the popover stays open, with the focus in it')

  // 3c. The owner's links from other projects: where each came from, no Update; Disable names it as elsewhere.
  const away = panel.locator('[data-pop-elsewhere="w4n8tz"]')
  ok(await panel.locator('[data-pop-elsewhere]').count() === 2 && (await away.innerText()).includes('in mobile-app'), 'the links from other projects say their project')
  ok(await panel.locator('[data-pop-me]').getAttribute('href') === 'https://prtype.dev/me', 'all links offers every link on prtype.dev/me')
  await away.locator('[data-link-row-open]').click()
  await settle()
  ok(await away.locator('[data-pop-update]').count() === 0, 'a link from elsewhere offers no Update')
  await shot(page, 'popover-elsewhere')
  await menuItem(away, 'data-link-disable')
  await away.locator('[data-link-status=disabled]').waitFor()
  ok(stub.disabledBody?.id === 'w4n8tz' && stub.disabledBody?.elsewhere === true, 'Disable on a link from elsewhere says so')
  await away.locator('[data-pop-enable]').click()
  await away.locator('[data-link-status=current]').waitFor()
  await panel.locator('[data-pop-back]').click()
  await settle()

  // 4. Another link: every variant picked, by picture, the one in view first; the same choice as a
  // link already out says so; a starter and the owner's own words; then the link.
  const openNew = async () => { await panel.locator('[data-pop-new-link]').click(); await settle(); if (await panel.locator('[data-link-message-open][aria-expanded=false]').count()) { await panel.locator('[data-link-message-open]').click(); await settle() } }
  const picked = () => panel.locator('[data-link-variant][aria-checked=true]').evaluateAll(all => all.map(e => e.dataset.linkVariant).join())
  await openNew()
  ok(await picked() === 'share-link/A,share-link/B,share-link/C', 'another link starts from every variant, the one in view first')
  ok(await panel.locator('[data-link-match]').isVisible(), 'a choice that already has a link says so')
  await panel.locator('[data-link-variant="share-link/C"]').click()
  await settle()
  ok(await panel.locator('[data-link-match]').isHidden() || await panel.locator('[data-fold=closed] [data-link-match]').count() === 1, 'another choice is a new link')
  await panel.locator('[data-link-start]').click()
  await page.locator('[data-link-make-start="share-link/B"]').click()
  ok((await panel.locator('[data-link-start]').innerText()).includes('#2 Two'), 'the link can open on another of its variants')
  const words = panel.locator('[data-link-message]')
  await panel.locator('[data-link-starter]').first().click()
  ok(await words.inputValue() === 'Which one would you pick?', 'a starter fills the message')
  // Typed for real: letters stay in the field (no shortcut fires), Esc from the field still closes.
  await words.fill('')
  await words.focus()
  await page.keyboard.type('fprx')
  ok(await words.inputValue() === 'fprx' && await isOpen(page) && await page.evaluate(() => location.pathname) === '/share-link/A', 'typing in the message stays in it: no shortcut fires')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelector('[data-share-pop]')?.getAttribute('data-share-pop') === 'closed')
  ok(true, 'Esc from the message closes the popover')
  await btn.click()
  ok(await panel.locator('[data-pop-here]').count() === 1, 'closed with nothing under way, it opens on home again')
  await openNew()
  ok(await words.inputValue() === 'fprx', 'the message written so far is kept')
  await words.fill('Which one would you pick? The tiles or the rows?')
  await panel.locator('[data-link-variant="share-link/C"]').click()
  await panel.locator('[data-link-start]').click()
  await page.locator('[data-link-make-start="share-link/B"]').click()
  await panel.locator('[data-share-scroll]').last().evaluate(el => { el.scrollTop = 0 })
  await shot(page, 'popover-new-link')
  // Closed while the link is being built: it goes on, and the popover opens on it.
  stub.publishDelay = 1500
  await panel.locator('[data-link-create]').click()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelector('[data-share-pop]')?.getAttribute('data-share-pop') === 'closed')
  await sleep(1800)
  stub.publishDelay = 0
  await btn.click()
  await panel.locator('[data-link-made]').waitFor()
  ok(true, 'a link made while the popover was closed is there when it opens')
  const sent = stub.publish.at(-1)
  ok(sent.message === 'Which one would you pick? The tiles or the rows?' && sent.yes === true && sent.scope.join() === 'share-link/B,share-link/A', `publish sends the scope, its start first, and the message (${JSON.stringify(sent)})`)
  ok(stub.publish.length === 1, 'one press makes the link: nothing asks for a second')
  const madeText = await panel.locator('[data-link-made]').innerText()
  ok(madeText.includes('They can also read its code.') && madeText.includes('This won’t load for viewers:') && madeText.includes('https://cdn.example.com') && !madeText.includes('real screens'), 'the link made says its code can be read and what won\'t load, not that it has real screens')
  ok(await panel.locator('[data-link-open]').first().getAttribute('href') === 'https://prtype.dev/x7c4hq', 'the link made opens the new link')
  await shot(page, 'popover-made')

  // 5. Esc closes it and gives the focus back to the button; a press outside closes it.
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelector('[data-share-pop]')?.getAttribute('data-share-pop') === 'closed')
  ok(await page.evaluate(() => document.activeElement?.hasAttribute('data-share-btn')), 'Esc closes the popover and the focus goes back to Share')
  await btn.click()
  await page.waitForFunction(() => document.querySelector('[data-share-pop]')?.getAttribute('data-share-pop') === 'open')
  await page.mouse.click(300, 700)
  await page.waitForFunction(() => document.querySelector('[data-share-pop]')?.getAttribute('data-share-pop') === 'closed')
  ok(true, 'a press outside closes the popover')

  // 6. A publish refused for sign-in shows the sign-in step; all the links stay within reach.
  stub.publishRefuse = true
  await btn.click()
  await openNew()
  await panel.locator('[data-link-create]').click()
  await panel.locator('[data-link-gate]').waitFor()
  ok(true, 'a publish refused for sign-in turns the popover to the sign-in step')
  stub.publishRefuse = false
  await page.keyboard.press('Escape')
  await context.close()

  // 6b. The sheet from the ⋯ menu is the same panel in a dialog: signed out, the sign-in step; signed in, home.
  stub.owner = OWNER_OUT
  ;({ page, context } = await newPage('share-link/A?theme=dark'))
  await page.locator('[data-shoot=more]').click()
  await page.locator('[data-act=share-link]').click()
  await page.locator('[data-share-link] [data-link-gate]').waitFor()
  ok(await page.locator('[data-share-link] [data-share-all]').count() === 1, 'the sheet, signed out: the sign-in step, and all the links')
  stub.owner = OWNER_IN
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('[data-share-link]'))
  await page.locator('[data-shoot=more]').click()
  await page.locator('[data-act=share-link]').click()
  await page.locator('[data-share-link] [data-pop-here]').waitFor()
  await shot(page, 'sheet-home')
  ok(true, 'the sheet, signed in: the link of the variant in view')
  await context.close()

  // 7. Hebrew: the popover opens from the button's start side, right to left.
  ;({ page, context } = await newPage('share-link/A?theme=dark&lang=he'))
  await page.locator('[data-share-btn]').click()
  await page.locator('[data-pop-here]').waitFor()
  const [hb, hp] = [await page.locator('[data-share-btn]').boundingBox(), await pop(page).boundingBox()]
  ok(await page.evaluate(() => document.documentElement.dir) === 'rtl' && Math.abs(hb.x - hp.x) < 2, 'Hebrew: the popover lines up with the button\'s start, right to left')
  ok((await page.locator('[data-share-pop] header').innerText()).includes('בתור Dananz'), 'Hebrew: the popover speaks Hebrew')
  await shot(page, 'popover-home-he')
  await page.locator('[data-share-all]').click()
  await sleep(600)
  const [hr, hq] = [await page.locator('[data-link-row]').first().boundingBox(), await pop(page).boundingBox()]
  ok(hr.x >= hq.x && hr.x + hr.width <= hq.x + hq.width, 'Hebrew: the page turned to slides into the popover, not out of it')
  await shot(page, 'popover-all-he')
  await context.close()

  // 7b. A disabled link at the top of home, in both directions: Enable in sight, no Update, no looking line.
  stub.disabled.k3x9p2 = true
  for (const [query, name] of [['', 'popover-here-disabled'], ['&lang=he', 'popover-here-disabled-he']]) {
    ;({ page, context } = await newPage(`share-link/A?theme=dark${query}`))
    await page.locator('[data-share-btn]').click()
    const here = page.locator('[data-pop-here]')
    await here.locator('[data-link-status=disabled]').waitFor()
    ok(await here.locator('[data-pop-enable]').count() === 1 && await here.locator('[data-pop-looking]').count() === 0 && await here.locator('[data-pop-update]').count() === 0, `disabled at the top of home${query}: Enable is the big button, no Update, nobody looking`)
    await page.locator('[data-link-preview] canvas.opacity-100').waitFor({ timeout: 30_000 }).catch(() => {})
    await shot(page, name)
    await context.close()
  }
  stub.disabled.k3x9p2 = false

  // 7c. A version offered back: the amber dot, who and what changed, its link, Bring in and Dismiss.
  const offerRow = { id: 'x7c4hq2m9p', title: 'Share link', version: 2, message: null, base: 2, changed: ['#2', '#4 (new)'], at: now - 3600e3, login: 'maya', name: 'Maya', avatar: null, link: 'https://x7c4hq2m9p.prtype.dev/' }
  stub.offers = { k3x9p2: [offerRow] }
  for (const [query, name, opts] of [['', 'popover-offer', {}], ['&lang=he', 'popover-offer-he', {}], ['', 'popover-offer-light', { dark: false }]]) {
    ;({ page, context } = await newPage(`share-link/A?theme=${opts.dark === false ? 'light' : 'dark'}${query}`, opts))
    await page.locator('[data-share-btn]').click()
    await page.locator(`[data-pop-offer="${offerRow.id}"]`).waitFor()
    await shot(page, name)
    if (!query && opts.dark !== false) {
      ok((await page.locator(`[data-pop-offer="${offerRow.id}"]`).innerText()).includes('Maya offered a version of'), 'an offer says who and of which link')
      ok((await page.locator(`[data-pop-offer="${offerRow.id}"]`).innerText()).includes('#4 (new)'), 'an offer says what changed')
      ok(await page.locator('[data-pop-offer-open]').getAttribute('href') === offerRow.link, 'an offer links to their page')
      await page.locator('[data-pop-offer-take]').click()
      await page.locator('[data-pop-offer-go]').waitFor()
      ok(stub.offerTakes[0]?.id === offerRow.id && stub.offerTakes[0]?.on === 'k3x9p2', `Bring in asks for that offer on that link (${JSON.stringify(stub.offerTakes[0])})`)
      ok((await page.locator(`[data-pop-offer="${offerRow.id}"]`).innerText()).includes('It needs motion'), 'a landed offer says which packages it still needs')
      await shot(page, 'popover-offer-landed')
    }
    await context.close()
  }
  ;({ page, context } = await newPage('share-link/A?theme=dark'))
  await page.locator('[data-share-btn]').click()
  await page.locator('[data-pop-offer-dismiss]').click()
  await page.locator('[data-pop-offers]').waitFor({ state: 'detached' })
  ok(stub.offerDismissed[0]?.id === offerRow.id, 'Dismiss waves the offer away')
  await context.close()

  // 8. A phone: no Share in the bar; the pill's menu opens the sheet's drawer.
  ;({ page, context } = await newPage('share-link/A?theme=dark', { width: 390, height: 844, phone: true }))
  ok(!(await page.locator('[data-share-btn]').isVisible()), 'phone: no Share button in the bar')
  await page.locator('[data-shoot=menu]').click()
  await page.locator('[data-menu-card] [data-act=share-link]').click()
  await page.locator('[data-share-link][data-phone]').waitFor()
  await page.locator('[data-share-link] [data-pop-here]').waitFor()
  await sleep(600)
  ok(await page.evaluate(() => { const b = document.querySelector('[data-share-link] [data-link-main]').getBoundingClientRect(); return b.height >= 44 && b.bottom < innerHeight }), 'phone: the drawer opens on the link, its one big button in reach')
  await shot(page, 'sheet-home-phone')
  await context.close()

  // 8b. A session with many prototypes: what Create link came back with is in sight at once, with its
  // buttons, wherever the list is scrolled. Under the list, the press looked like it did nothing.
  const fillers = Array.from({ length: 30 }, (_, i) => join(app, 'src/protos', `filler-${i + 1}`))
  for (const [i, dir] of fillers.entries()) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'A.tsx'), 'export default function A() { return <main>Filler</main> }\n')
    writeFileSync(join(dir, 'meta.ts'), `export default ${JSON.stringify({ title: `Prototype ${i + 1}`, variants: { A: 'One' } }, null, 2)}\n`)
  }
  // Listed before a page opens: the server reloads open pages for new prototypes, which would close the sheet.
  for (const end = Date.now() + 20_000; !(await (await fetch(`${local}src/registry.ts`)).text()).includes('filler-30/meta'); await sleep(200)) if (Date.now() > end) throw new Error('the new prototypes were not picked up')
  // In the window and on top: what a finger there would press.
  const inSight = selector => page.evaluate(s => {
    const e = document.querySelector(`[data-share-link] ${s}`)
    if (!e) return false
    const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return r.top >= 0 && r.bottom <= innerHeight && !!hit && (e === hit || e.contains(hit))
  }, selector)
  const secret = { message: 'The share contains what looks like a secret (key or token). Remove it from the prototype and share again.', where: 'const key = "sk-a…"' }
  const phoneSize = { width: 390, height: 844, phone: true }
  for (const [query, size, name] of [['theme=dark&lang=he', phoneSize, 'phone-he-dark'], ['theme=light', { ...phoneSize, dark: false }, 'phone-light'], ['theme=light', { dark: false }, 'desktop-light']]) {
    ;({ page, context } = await newPage(`share-link/A?${query}`, size))
    await page.locator(size.phone ? '[data-shoot=menu]' : '[data-shoot=more]').click()
    await page.locator(`${size.phone ? '[data-menu-card] ' : ''}[data-act=share-link]`).click()
    await page.locator('[data-share-link] [data-pop-new-link]').click()
    await page.locator('[data-share-link] [data-link-others]').click()
    await page.locator('[data-share-link] [data-link-proto=filler-30]').waitFor({ state: 'attached' })
    await sleep(600)
    ok(await page.evaluate(() => { const e = document.querySelector('[data-share-link] [data-link-variant]').closest('[data-share-scroll]'); return e.scrollHeight > e.clientHeight * 1.5 }), `${name}: the list is longer than the sheet`)
    ok(await page.evaluate(() => { const q = s => document.querySelector(`[data-share-link] ${s}`).getBoundingClientRect(); return document.querySelector('[data-share-link] [data-link-variant]').closest('[data-share-scroll]').getBoundingClientRect().bottom <= q('footer').top + 1 && q('footer').bottom <= innerHeight }), `${name}: a long list ends at Create link, not under it`)
    await shot(page, `sheet-new-${name}`)
    const create = async (answered, selector) => {
      stub.publishAnswer = answered
      await page.locator('[data-share-link] [data-link-create]').click()
      await page.locator(`[data-share-link] ${selector}`).first().waitFor({ state: 'attached' })
      await sleep(300)
    }
    const blocked = n => [422, { ok: false, blocked: true, review: { ...REVIEW, block: Array.from({ length: n }, () => secret) } }]
    await create(blocked(1), '[data-link-review]')
    await shot(page, `sheet-blocked-${name}`)
    ok(await inSight('[data-link-review]') && await inSight('[data-link-back]'), `${name}: a blocked share says why in sight`)
    ok(!(await page.locator('[data-share-link] [data-link-review]').innerText()).includes('real screens'), `${name}: a blocked share says only what stops it`)
    ok(await page.evaluate(() => document.activeElement?.contains(document.querySelector('[data-link-review]')) && document.activeElement !== document.body), `${name}: the focus goes to what stopped it`)
    // A change to the picks drops it: it was of the picks before.
    await page.locator('[data-share-link] [data-link-variant="share-link/B"]').click()
    ok(await page.locator('[data-share-link] [data-link-review]').count() === 0 && await inSight('[data-link-create]'), `${name}: another pick puts Create link back`)
    // Many findings scroll in their own list; the button stays.
    await create(blocked(12), '[data-link-review]')
    ok(await inSight('[data-link-back]'), `${name}: a long list of findings keeps Back in sight`)
    await shot(page, `sheet-blocked-long-${name}`)
    await page.locator('[data-share-link] [data-link-back]').click()
    await create([500, { error: 'The build failed: share-link/A.tsx has a syntax error.' }], '[data-link-error]')
    ok(await inSight('[data-link-error]') && await inSight('[data-link-create]'), `${name}: an error is in sight, with Create link to try again`)
    await shot(page, `sheet-error-${name}`)
    await create([503, { error: 'down', code: 'host_down' }], '[data-link-error]')
    ok(await inSight('[data-link-error]'), `${name}: a host that is away is said in sight`)
    // And through, in one press; the notes come with the link, and one can be handed to the agent.
    stub.publishAnswer = null
    const before = stub.publish.length
    await page.locator('[data-share-link] [data-link-create]').click()
    await page.locator('[data-share-link] [data-link-made]').waitFor()
    await sleep(600)
    ok(stub.publish.length === before + 1 && stub.publish.at(-1).yes === true, `${name}: one press makes the link`)
    ok(await page.locator('[data-share-link] [data-link-made-code]').count() === 1 && await inSight('[data-link-trouble]') && await page.locator('[data-share-link] [data-link-trouble] [data-link-ask]').count() === 1, `${name}: the notes are under the link made`)
    await shot(page, `sheet-made-${name}`)
    await context.close()
  }
  for (const dir of fillers) rmSync(dir, { recursive: true, force: true })

  // 9. The viewer: a share of the session built for real, served here, its host answered here.
  const { buildShare } = await import(pathToFileURL(join(app, 'share', 'build.mjs')).href)
  const built = await buildShare({ sessionDir: app, scope: { protos: [{ id: 'share-link', variants: ['A', 'B', 'C'] }], start: 'share-link/A' }, info: { title: 'Share link', owner: 'Dananz', version: 2 } })
  viewerServer = createServer((req, res) => {
    if (req.url.startsWith('/s/abc/') && !req.url.includes('/api/')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(built.html); return }
    res.writeHead(404); res.end()
  })
  await new Promise(r => viewerServer.listen(0, '127.0.0.1', r))
  const viewer = `http://127.0.0.1:${viewerServer.address().port}/s/abc/`
  const here = [], posted = []
  // One comment by this viewer that the owner answered: its card offers Reply.
  const first = { id: '11111111-1111-4111-8111-111111111111', variant: 'share-link/A', body: 'test', target: null, status: 'new', owner_reply: 'aaahh', owner_reply_at: now - 60e3, re: null, author: { login: 'dana', name: 'Dana', avatar: null }, mine: true, created_at: now - 120e3, updated_at: now - 60e3, version: 2, done_in: null }
  const vctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
  await vctx.route('**/s/abc/api/**', async r => {
    const path = new URL(r.request().url()).pathname.split('/s/abc/api/')[1]
    const json = path === 'config' ? { comments: true, owner: 'Dananz' }
      : path === 'me' ? { login: 'dana', name: 'Dana', avatar: face('D', 160) }
      : path === 'state' ? { version: 2, updatedAt: now - 3600e3, message: 'Which one would you pick? The tiles or the rows?', note: 'The tiles are bigger now', owner: { login: 'Dananz', name: 'Tomer Danan', avatar: face('T', 265) } }
      : path.startsWith('comments') ? { comments: [first, ...posted], removed: [], now: Date.now() }
      : null
    if (path === 'here') { here.push(r.request().postDataJSON()); return r.fulfill({ status: 204 }) }
    if (path === 'comments' && r.request().method() === 'POST') {
      const b = r.request().postDataJSON()
      const row = { ...first, id: b.id, body: b.body, re: b.re ?? null, owner_reply: null, owner_reply_at: null, created_at: Date.now(), updated_at: Date.now() }
      posted.push(row)
      return r.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(row) })
    }
    if (!json) return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json) })
  })
  const vpage = await vctx.newPage()
  vpage.on('pageerror', e => errors.push(`viewer: ${e.message}`))
  await vpage.goto(`${viewer}?theme=dark`)
  await vpage.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60_000 })
  await vpage.locator('[data-owner-message]').waitFor({ timeout: 10_000 })
  ok((await vpage.locator('[data-owner-message]').innerText()).includes('Dananz: Which one would you pick?'), 'viewer: the owner\'s message shows first')
  ok(await vpage.locator('[data-shared-by="Dananz"]').count() === 1 && (await vpage.locator('[data-shared-by]').innerText()).startsWith('Shared by Dananz'), 'viewer: the header says Shared by Dananz with the avatar')
  await vpage.waitForFunction(() => true)
  for (const end = Date.now() + 5000; !here.length && Date.now() < end;) await sleep(100)
  ok(here[0]?.route === 'share-link/A', `viewer: a signed-in viewer pings api/here with the route (${JSON.stringify(here[0])})`)
  await shot(vpage, 'viewer-message')
  // A page that carries its source offers Fork, with what to paste; one without doesn't.
  await vpage.locator('[data-fork]').click()
  await vpage.locator('[data-fork-command]').waitFor()
  ok((await vpage.locator('[data-fork-command]').innerText()) === `/prototype fork ${viewer}`, 'viewer: Fork shows the command for this link, with no query')
  await shot(vpage, 'viewer-fork')
  await vpage.keyboard.press('Escape')
  const phoneView = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'light' })
  const phonePage = await phoneView.newPage()
  await phonePage.goto(`${viewer}?theme=light`)
  await phonePage.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60_000 })
  await phonePage.locator('[data-fork]').click()
  await phonePage.locator('[data-fork-command]').waitFor()
  await shot(phonePage, 'viewer-fork-phone')
  await phoneView.close()

  // The same page, forked for real: it lands, and the forked prototype draws in the app.
  const saved = join(scratch, 'shared.html')
  writeFileSync(saved, built.html)
  ok(/Run again with --yes/.test(proto(['fork', saved], false)), 'proto fork stops at the first run')
  proto(['fork', saved, '--yes', '--as', 'forked-link'])
  const forked = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
  const forkedPage = await forked.newPage()
  forkedPage.on('pageerror', e => errors.push(`fork: ${e.message}`))
  await forkedPage.goto(`${local}forked-link/B?theme=dark`)
  await forkedPage.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60_000 })
  // The fork may open on the gallery. Select B in the tree before checking its mounted design.
  if (!await forkedPage.locator('[data-mount] main').count()) await forkedPage.locator('[data-mv="forked-link:B"] [data-row-label]').first().click()
  await forkedPage.locator('[data-mount] main').filter({ hasText: 'B' }).first().waitFor()
  ok((await forkedPage.locator('[data-tree], aside').first().innerText()).includes('(@Dananz)') || (await forkedPage.innerText('body')).includes('(@Dananz)'), 'beside one of the same name, the fork says whose it is')
  ok(await forkedPage.evaluate(() => getComputedStyle(document.querySelector('[data-mount] main') || document.body).backgroundColor) !== '', 'the forked prototype draws in the app')
  await shot(forkedPage, 'forked-in-app')
  await forked.close()
  await vpage.locator('[data-owner-message-fold]').click()
  await vpage.reload()
  await vpage.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60_000 })
  await sleep(800)
  ok(await vpage.locator('[data-owner-message]').count() === 0, 'viewer: once read, the message stays folded on the next visit')

  // A viewer answers the owner's reply: Reply under it, the field, Enter; the reply sits in the thread.
  await vpage.locator('[data-comments-toggle]').click()
  ok(await vpage.locator('[data-owner-message-folded]').count() === 1, 'viewer: folded, the message sits at the top of the comments')
  await vpage.locator(`[data-comment-card="${first.id}"] [data-reply]`).waitFor({ timeout: 10_000 })
  ok(true, 'viewer: a comment the owner answered offers Reply')
  await vpage.locator(`[data-comment-card="${first.id}"] [data-reply]`).click()
  await vpage.locator('[data-reply-box]').fill('thanks, looks better')
  await vpage.locator('[data-reply-box]').press('Enter')
  await vpage.locator(`[data-comment-card="${first.id}"] [data-thread-reply]`).waitFor({ timeout: 10_000 })
  ok(posted[0]?.re === first.id && posted[0]?.body === 'thanks, looks better', `viewer: the reply is posted with re (${JSON.stringify(posted[0])})`)
  ok((await vpage.locator(`[data-comment-card="${first.id}"] [data-thread-reply]`).innerText()).includes('thanks, looks better'), 'viewer: the reply shows inside the thread, not as a card of its own')
  ok(await vpage.locator('[data-comment-card]').count() === 1, 'viewer: replies get no card or pin of their own')
  await shot(vpage, 'viewer-reply')

  ok(!errors.length, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`)
}

try {
  await main()
  console.log(`\nOK: share popover checks (${passed} passed), shots in ${shots}`)
  await cleanup()
  process.exit(0)
} catch (e) {
  console.error(`\nFAILED: ${e?.stack || e}`)
  await cleanup()
  process.exit(1)
}
