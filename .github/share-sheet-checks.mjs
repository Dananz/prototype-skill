// Share links in the owner's page (phase 1, Task 5): the Share sheet and the "From links" tray, driven
// in a real Chrome against a real local host under wrangler dev with a fake GitHub. The sheet first
// says there is no host; once one is set up it makes a link for two variants, finds it again for the
// variant in view, says it fell behind, updates it and deletes it. A viewer's comment reaches the tray within
// a poll; Reply shows on the viewer's side; Send to Claude, and Send n for several picked together,
// make inbox batches. It leaves screenshots of both, wide and on a phone, light and dark, in English
// and Hebrew, in PROTO_SHARE_SHEET_SHOTS (else <shots>/share-sheet).
//
// As in share-tray-checks, everything runs under a temporary HOME, and the session's server is
// restarted under it and restarted as before afterwards: nothing reads the real ~/.config/prototype
// or Keychain, nor reaches the owner's own host.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { signOwnerIn, startFakeGitHub } from './fake-github.mjs'

const skill = dirname(dirname(fileURLToPath(import.meta.url)))
const tools = process.env.PROTO_SHARE_TOOLS || join(homedir(), '.prototypes', 'share-tools')
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function until(get, ms = 15_000) {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    const v = await get()
    if (v || Date.now() > end) return v
  }
}

export async function shareSheetChecks({ proto, app, openPage, fail, shots }) {
  const project = dirname(dirname(app))
  const home = mkdtempSync(join(tmpdir(), 'proto-share-sheet-home-'))
  const env = { ...process.env, HOME: home, PROTO_SHARE_TOKEN_STORE: 'file', PROTO_SHARE_TOOLS: tools }
  delete env.PROTO_SHARE_NO_START
  const port = JSON.parse(readFileSync(join(app, 'session.json'), 'utf8')).port
  const local = `http://127.0.0.1:${port}/`
  const sharesFile = join(app, '.proto', 'shares.json')
  const sharesBefore = existsSync(sharesFile) ? readFileSync(sharesFile, 'utf8') : null
  const inboxDir = join(app, '.proto', 'inbox')
  const batchesBefore = new Set(['new', 'taken'].flatMap(sub => existsSync(join(inboxDir, sub)) ? readdirSync(join(inboxDir, sub)) : []))
  const realHosts = join(homedir(), '.config', 'prototype', 'hosts.json')
  const keychain = () => process.platform === 'darwin' && spawnSync('security', ['find-generic-password', '-s', 'prototype-share-local'], { stdio: 'ignore' }).status === 0
  const before = { keychain: keychain(), hosts: existsSync(realHosts) ? readFileSync(realHosts, 'utf8') : null }
  shots ||= process.env.PROTO_SHARE_SHEET_SHOTS || join(tmpdir(), 'proto-shots', 'share-sheet')
  mkdirSync(shots, { recursive: true })

  const share = args => {
    console.log(`\n$ proto share ${args.join(' ')}`)
    const r = spawnSync(process.execPath, [join(skill, 'scripts', 'proto.mjs'), 'share', ...args, '--project', project, '--session', 'smoke'], { env, encoding: 'utf8', timeout: 600_000 })
    process.stdout.write(r.stdout || '')
    process.stderr.write(r.stderr || '')
    return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
  }

  let gh = null, vite = null
  const pages = []
  const cleanup = () => {
    for (const p of pages.splice(0)) { try { p.close() } catch { /* gone */ } }
    if (vite && vite.exitCode === null) { try { process.kill(vite.pid, 'SIGTERM') } catch { /* gone */ } }
    spawnSync(process.execPath, [join(skill, 'scripts', 'proto.mjs'), 'share', 'stop', '--project', project, '--session', 'smoke'], { env, stdio: 'ignore', timeout: 60_000 })
    gh?.close()
    rmSync(home, { recursive: true, force: true })
  }
  process.once('exit', cleanup)
  const assert = (ok, why) => { if (!ok) { cleanup(); fail(`share sheet: ${why}`) } }

  // GitHub sign-in on, as in the tray checks; the host itself is set up only after the first look.
  gh = await startFakeGitHub()
  mkdirSync(join(home, '.prototypes', 'host'), { recursive: true })
  writeFileSync(join(home, '.prototypes', 'host', '.dev.vars'), `GITHUB_CLIENT_ID=${gh.clientId}\nGITHUB_CLIENT_SECRET=${gh.clientSecret}\nVIEWER_KEY=k-${randomUUID()}\nGITHUB_OAUTH=${gh.url}\nGITHUB_API=${gh.url}\n`)

  // The session's server under this HOME, polling every second.
  proto(['stop'])
  vite = spawn(process.execPath, [join(app, 'node_modules', 'vite', 'bin', 'vite.js')], { cwd: app, env: { ...env, PROTO_SHARE_POLL_MS: '1000' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let viteLog = ''
  vite.stdout.on('data', d => { viteLog += d }); vite.stderr.on('data', d => { viteLog += d })
  const up = await until(async () => { try { return (await fetch(`${local}__proto/status`, { signal: AbortSignal.timeout(1000) })).ok } catch { return false } }, 30_000)
  assert(up, `the session server did not start under the temporary HOME:\n${viteLog.slice(-2000)}`)

  const open = async (path, o = {}) => { const p = await openPage(`${local}${path}`, { errors: true, ...o }); pages.push(p); return p }
  const waitFor = async (page, expression, why, ms = 20_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await page.run(expression)) return
    assert(false, why)
  }
  const click = (page, s) => page.run(`(()=>{const e=document.querySelector(${JSON.stringify(s)});if(!e)return false;e.click();return true})()`)
  const type = (page, s, text) => page.run(`(()=>{const e=document.querySelector(${JSON.stringify(s)});if(!e)return false;const proto=e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,${JSON.stringify(text)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
  const shot = async (page, name) => { await sleep(500); await page.screenshot(join(shots, `owner-${name}.png`)) }
  const sheetOpen = async page => {
    await click(page, '[data-shoot=more]')
    await waitFor(page, '!!document.querySelector("[data-act=share-link]")', 'the ⋯ menu has no Share link… row')
    await click(page, '[data-act=share-link]')
    await waitFor(page, '!!document.querySelector("[data-share-link]")', 'Share link… did not open the sheet')
    await waitFor(page, '!!document.querySelector("[data-pop-here], [data-link-create], [data-link-gate], [data-link-nohost], [data-link-error]")', 'the sheet did not finish looking for the host')
  }

  // All links, and one of them opened in its place.
  const openRow = async (p, id) => {
    await click(p, '[data-share-all]')
    await waitFor(p, `!!document.querySelector('[data-link-row="${id}"]')`, 'All links: the link is not listed')
    await click(p, `[data-link-row="${id}"] [data-link-row-open]`)
    await waitFor(p, `!!document.querySelector('[data-link-row="${id}"] [data-pop-more]')`, 'All links: the link does not open in its place')
  }
  const picked = '[...document.querySelectorAll("[data-link-variant][aria-checked=true]")].map(e=>e.dataset.linkVariant).join()'

  // 1. No hosts.json: the built-in online host, with no token, so the New link view is the GitHub
  // sign-in (nothing is asked of prtype.dev until it is pressed).
  // A design with colour, so the pictures have something to show (put back at the end), and a
  // font by absolute path, so the share has a review to ask Claude about.
  const fileA = join(app, 'src', 'protos', 'share-link', 'A.tsx'), designA = readFileSync(fileA, 'utf8')
  writeFileSync(fileA, `export default function A() { return <main style={{ minHeight: '100vh', background: '#2563eb', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 64 }}><style>{"@font-face{font-family:Smoke;src:url(/fonts/Smoke-Regular.woff2)}"}</style><h1>MARK-A</h1></main> }\n`)
  let page = await open('share-link/A?theme=light')
  await sheetOpen(page)
  await waitFor(page, '!!document.querySelector("[data-share-link] [data-link-gate] [data-link-signin]")', 'no hosts.json: the sheet does not ask to sign in with GitHub')
  assert(await page.run('!document.querySelector("[data-link-nohost]")'), 'no hosts.json: the sheet says there is no host')
  await shot(page, 'sheet-signin-desktop-light')
  // Waiting on GitHub: a browser on this machine has no code to compare (loopback); one on another
  // machine shows the code the sign-in page will repeat. The session server's answer is stood in for.
  const pressSignIn = async (p, body) => {
    await p.run(`(()=>{window.__signin=window.__signin||window.fetch;window.fetch=(u,o)=>String(u).includes('/share/signin')?Promise.resolve(new Response(${JSON.stringify(JSON.stringify(body))},{status:200,headers:{'content-type':'application/json'}})):window.__signin(u,o);window.open=()=>null})()`)
    await click(p, '[data-link-signin]')
    await waitFor(p, '!!document.querySelector("[data-link-signin-url]")', 'pressing Sign in with GitHub did not start waiting')
  }
  const cancelSignIn = async p => {
    await p.run('[...document.querySelectorAll("[data-link-gate] button")].find(b=>!b.hasAttribute("data-link-signin"))?.click()')
    await waitFor(p, '!document.querySelector("[data-link-signin-url]")', 'Cancel did not stop waiting')
  }
  for (const [form, p] of [['desktop', page], ['phone', await open('share-link/A?theme=light', { width: 390, height: 844, phone: true })]]) {
    if (form === 'phone') await sheetOpen(p)
    await waitFor(p, '!!document.querySelector("[data-link-signin]")', `${form}: no Sign in with GitHub`)
    await pressSignIn(p, { url: 'about:blank', words: 'BCDF-GHJK' })
    assert(await p.run('document.querySelector("[data-link-signin-words]")?.textContent.includes("BCDF-GHJK")'), `${form}: another machine's sign-in shows no code`)
    await shot(p, `sheet-signin-code-${form}-light`)
    await cancelSignIn(p)
    await pressSignIn(p, { url: 'about:blank' })
    assert(await p.run('!document.querySelector("[data-link-signin-words]")'), `${form}: this machine's sign-in asks to compare a code`)
    await shot(p, `sheet-signin-nocode-${form}-light`)
    await cancelSignIn(p)
    if (form === 'phone') { p.close(); pages.splice(pages.indexOf(p), 1) }
  }

  // 2. A host on this Mac: the page opened again finds it, and and with no link to this screen yet it starts at making one.
  assert(share(['setup', '--local', '--name', 'Smoke']).status === 0, 'setup --local failed')
  const host = JSON.parse(readFileSync(join(home, '.config', 'prototype', 'hosts.json'), 'utf8'))[0]
  const hostPort = Number(new URL(host.url).port)
  // A new link goes out under the owner's GitHub name: the fake GitHub signs the owner in.
  const ownerToken = readFileSync(join(home, '.config', 'prototype', 'token-local'), 'utf8').trim()
  const signed = await signOwnerIn(`http://127.0.0.1:${hostPort}`, ownerToken)
  assert(signed.status === 200 && signed.text.includes('Signed in as dana-test'), `owner sign-in: ${signed.status} ${signed.text.slice(0, 200)}`)
  page.close(); pages.splice(pages.indexOf(page), 1)
  page = await open('share-link/A?theme=light')
  await sheetOpen(page)
  await waitFor(page, '!!document.querySelector("[data-link-create]")', 'with a host: making a link does not show')
  assert(await page.run(picked) === 'share-link/A', 'a first link does not start from the variant on the page alone')
  assert(await page.run('document.querySelector("[data-link-variant]").dataset.linkVariant==="share-link/A"'), 'the variant on the page is not the first picture')
  // Its picture: drawn, and blue like the design.
  await waitFor(page, `(()=>{const c=document.querySelector('[data-link-variant="share-link/A"] [data-link-preview] canvas.opacity-100');if(!c||!c.width)return false;const d=c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height*0.8),1,1).data;return d[2]>180&&d[0]<120})()`, 'the picture is not drawn, or not the design', 40_000)
  await click(page, '[data-link-all]')
  assert(await page.run('[...document.querySelectorAll("[data-link-variant^=\'share-link/\']")].every(e=>e.getAttribute("aria-checked")==="true")'), 'Pick all does not pick every variant')
  await click(page, '[data-link-all]')
  assert(await page.run(picked) === 'share-link/A', 'Keep only does not go back to the variant on the page')
  await click(page, '[data-link-variant="share-link/C"]')
  assert(await page.run(picked) === 'share-link/A,share-link/C', 'picking a second variant did not add it')
  // Opens on: another of the picked variants; one taken out of the link is no longer where it opens.
  const opensOn = async key => {
    await click(page, '[data-link-start]')
    await waitFor(page, `!!document.querySelector('[data-link-make-start="${key}"]')`, 'Opens on: no choice of variant')
    await click(page, `[data-link-make-start="${key}"]`)
    await waitFor(page, '!document.querySelector("[data-link-make-start]")', 'Opens on: the menu stayed open')
  }
  const start = 'document.querySelector("[data-link-start]").textContent'
  await opensOn('share-link/C')
  assert((await page.run(start)).includes('#3'), 'Opens on: making C the start is not shown')
  await click(page, '[data-link-variant="share-link/C"]')
  await click(page, '[data-link-variant="share-link/C"]')
  await opensOn('share-link/A')
  assert((await page.run(start)).includes('#1'), 'Opens on: A is not the start again')
  await waitFor(page, '[...document.querySelectorAll("[data-link-variant] [data-link-preview] canvas")].filter(c=>c.classList.contains("opacity-100")&&c.width).length>=3', 'not every variant is pictured', 60_000)
  await shot(page, 'sheet-new-desktop-light')

  // 3. Create link: one press, then the link with Copy, Open and its QR, and what may go wrong for its viewers.
  await click(page, '[data-link-create]')
  await waitFor(page, '!!document.querySelector("[data-link-made]") || !!document.querySelector("[data-link-review]") || !!document.querySelector("[data-link-error]")', 'create: nothing came back', 300_000)
  assert(await page.run('document.querySelector("[data-link-trouble]")?.textContent.includes("/fonts/Smoke-Regular.woff2")'), 'create: the font that will not load is not said with the link')
  {
    // Ask Claude to fix this: the owner's words and the findings reach the inbox as a share-fix
    // request on the variant the link opens on; the box says it was sent and the link stays.
    const inNew = () => existsSync(join(inboxDir, 'new')) ? readdirSync(join(inboxDir, 'new')).filter(b => !batchesBefore.has(b) && !b.startsWith('.')) : []
    const had = new Set(inNew())
    await click(page, '[data-link-ask]')
    await waitFor(page, '!!document.querySelector("[data-link-ask-box] textarea")', 'ask: no box for the words')
    await type(page, '[data-link-ask-box] textarea', 'Use a hosted font, not uploaded files')
    await shot(page, 'sheet-made-ask-desktop-light')
    await click(page, '[data-link-ask-send]')
    await waitFor(page, '!!document.querySelector("[data-link-asked]")', `ask: not sent (${await page.run('document.querySelector("[data-link-ask-box] [role=alert]")?.textContent||""')})`)
    const fix = await until(() => inNew().find(b => !had.has(b)), 15_000)
    assert(fix, 'ask: no batch in the inbox')
    const c = JSON.parse(readFileSync(join(inboxDir, 'new', fix, 'batch.json'), 'utf8')).comments[0]
    assert(c.action === 'share-fix' && c.route === 'share-link/A' && c.text.includes('Use a hosted font') && c.text.includes('The share review found:\n- '), `ask: the batch is ${JSON.stringify(c).slice(0, 300)}`)
    rmSync(join(inboxDir, 'new', fix), { recursive: true, force: true })
    await shot(page, 'sheet-made-asked-desktop-light')
  }
  await waitFor(page, '!!document.querySelector("[data-link-made] [data-link-open]")', `create: no link (${await page.run('document.querySelector("[data-link-error]")?.textContent||""')})`, 300_000)
  const link = await page.run('document.querySelector("[data-link-made] [data-link-open]").href')
  assert(/^http:\/\/127\.0\.0\.1:\d+\/s\/\w+\/$|^http:\/\/\w+\.localhost:\d+\/$/.test(link), `create: the link is ${link}`)
  assert((await fetch(link)).status === 200, `create: ${link} does not answer`)
  assert(await page.run(`!!document.querySelector("[data-link-made] [data-link-main][data-link-copy]")`), 'create: no Copy')
  await click(page, '[data-link-made] [data-link-qr-open]')
  await waitFor(page, '!!document.querySelector("canvas[data-link-qr]")', 'the QR code does not open')
  const qr = await page.run(`(async()=>{const c=document.querySelector('canvas[data-link-qr]');if(!c)return 'none';if('BarcodeDetector' in window){try{const r=await new BarcodeDetector({formats:['qr_code']}).detect(c);if(r.length)return r[0].rawValue}catch{}}const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let dark=0;for(let i=0;i<d.length;i+=4)if(d[i]<80)dark++;return dark>50?'drawn':'blank'})()`)
  assert(qr === link || qr === 'drawn', `QR: ${qr}`)
  await shot(page, 'sheet-created-desktop-light')
  const shares = JSON.parse(readFileSync(sharesFile, 'utf8'))
  const entry = shares.find(s => link.includes(s.id))
  assert(entry && entry.scope.protos[0].variants.join() === 'A,C', `create: the share's scope is ${JSON.stringify(entry?.scope)}`)
  const id = entry.id

  // A viewer signs in with (the fake) GitHub and comments on v1, before the link is updated.
  const S = `http://${id}.localhost:${hostPort}`
  let r = await fetch(`${S}/_in/start?back=${encodeURIComponent('/')}`, { redirect: 'manual' })
  const nonce = (r.headers.getSetCookie().find(c => c.startsWith('vn=')) || '').split(';')[0]
  r = await fetch(r.headers.get('location'), { redirect: 'manual' })
  const state = (r.headers.getSetCookie()[0] || '').split(';')[0]
  r = await fetch(r.headers.get('location'), { redirect: 'manual' })
  r = await fetch(r.headers.get('location'), { redirect: 'manual', headers: { cookie: state } })
  r = await fetch(r.headers.get('location'), { redirect: 'manual', headers: { cookie: nonce } })
  const jar = (r.headers.getSetCookie().find(c => c.startsWith('v=')) || '').split(';')[0]
  assert(jar, `sign-in: no viewer cookie (${r.status} ${r.headers.get('location')})`)
  const XP = { 'x-proto': '1', cookie: jar }
  const viewerList = async () => (await (await fetch(`${S}/api/comments`, { headers: XP })).json()).comments
  const comment = async (body, variant = 'share-link/C', target = null) => {
    const cid = randomUUID()
    const res = await fetch(`${S}/api/comments`, { method: 'POST', headers: { ...XP, 'content-type': 'application/json' }, body: JSON.stringify({ id: cid, variant, body, target }) })
    assert(res.status === 201, `viewer comment: ${res.status} ${await res.text()}`)
    return cid
  }
  const first = await comment('The monthly toggle is easy to miss, I didn\'t see it at first.\n<b>not bold</b>', 'share-link/C', { src: 'share-link/C.tsx:1', component: 'C', path: 'main > h1', x: 10, y: 20, view: { size: 'desktop', w: 1280, h: 800 } })

  // 4. Opened again, the sheet has the link of this variant; after an edit it says so, and Update sends.
  const reopen = async () => {
    await page.key('Escape')
    await waitFor(page, '!document.querySelector("[data-share-link]")', 'Esc did not close the sheet')
    await sheetOpen(page)
    await waitFor(page, `!!document.querySelector('[data-pop-here="${id}"]')`, 'home: the link of this variant is not found')
  }
  await reopen()
  writeFileSync(join(app, 'src', 'protos', 'share-link', 'C.tsx'), readFileSync(join(app, 'src', 'protos', 'share-link', 'C.tsx'), 'utf8') + '\n// changed after sharing\n')
  await reopen()
  await waitFor(page, `!!document.querySelector('[data-pop-here="${id}"] [data-link-status=behind]')`, 'home: an edit after sharing does not show')
  await shot(page, 'sheet-home-desktop-light')
  await click(page, '[data-pop-here] [data-pop-update]')
  await waitFor(page, '!!document.querySelector("[data-pop-note]")', 'update: it does not ask what changed')
  await click(page, '[data-pop-here] [data-pop-update]')
  await waitFor(page, `document.querySelector('[data-pop-here="${id}"]')?.dataset.version==='2' && !!document.querySelector('[data-pop-here="${id}"] [data-link-status=current]')`, 'update: the link is not at v2', 300_000)
  assert(JSON.parse(readFileSync(sharesFile, 'utf8')).find(s => s.id === id)?.version === 2, 'update: shares.json is not at v2')

  // The same in dark, in a page of its own (the shell's theme is its own, chosen as the page loads).
  {
    const dark = await open('share-link/A?theme=dark')
    await sheetOpen(dark)
    await openRow(dark, id)
    await shot(dark, 'sheet-links-desktop-dark')
    dark.close(); pages.splice(pages.indexOf(dark), 1)
  }
  await page.key('Escape')
  await waitFor(page, '!document.querySelector("[data-share-link]")', 'Esc did not close the sheet')

  // 5. The tray has the viewer's comment within a poll, and the island's count says so.
  if (!await until(() => page.run(`!!document.querySelector('[data-link-badge]')`), 30_000)) {
    // Say what the server's tray and the page held, so a miss shows which side lost it.
    const tray = await (await fetch(`${local}__proto/share/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"refresh":false}' })).json().catch(e => String(e))
    const seen = await page.run(`JSON.stringify({ path: location.pathname, island: !!document.querySelector('[data-island]'), open: document.querySelector('[data-shoot=island-open]')?.textContent })`)
    assert(false, `the island's count has no badge for the new comment: server tray ${JSON.stringify(tray).slice(0, 400)}, page ${seen}`)
  }
  await click(page, '[data-shoot=island-open]')
  await waitFor(page, `!!document.querySelector('[data-link-card="${first}"]')`, 'tray: the viewer comment did not arrive within the poll', 20_000)
  const card = await page.run(`(()=>{const c=document.querySelector('[data-link-card="${first}"]');return {text:c.textContent,bold:!!c.querySelector('b'),avatar:!!c.querySelector('[data-link-avatar]')}})()`)
  assert(['dana-test', 'share-link/3', 'v1', '<b>not bold</b>'].every(w => card.text.includes(w)) && !card.bold && card.avatar, `tray: the card lacks its login, route, version or text, or rendered the body as HTML: ${JSON.stringify(card)}`)
  assert(await page.run(`!!document.querySelector('[data-link-card="${first}"] [data-link-changed]')`), 'tray: a comment on v1 of a v2 link does not say it has changed since')

  // Reply shows on the viewer's side.
  await click(page, `[data-link-card="${first}"] [data-link-reply]`)
  await waitFor(page, `!!document.querySelector('[data-link-editor="${first}"] [data-link-reply-box]')`, 'reply: no box')
  await type(page, `[data-link-editor="${first}"] [data-link-reply-box]`, 'OWNER-REPLY thanks, bigger now')
  await click(page, `[data-link-editor="${first}"] [data-link-reply-send]`)
  assert(await until(async () => (await viewerList()).find(c => c.id === first)?.owner_reply === 'OWNER-REPLY thanks, bigger now', 15_000), 'reply: the viewer does not see the owner\'s reply')
  await waitFor(page, `document.querySelector('[data-link-card="${first}"]').textContent.includes('OWNER-REPLY')`, 'reply: the card does not show the reply')

  // Hide takes it off the link for viewers and keeps it here; Unhide brings it back. (The card's
  // buttons stay disabled until the reply's request settles, after its text already shows.)
  await waitFor(page, `!document.querySelector('[data-link-card="${first}"] [data-link-hide]').disabled`, 'hide: the button stayed disabled after the reply')
  await click(page, `[data-link-card="${first}"] [data-link-hide]`)
  assert(await until(async () => !(await viewerList()).some(c => c.id === first), 15_000), 'hide: the viewer still sees the comment')
  await waitFor(page, `document.querySelector('[data-link-card="${first}"] [data-link-hide]')?.ariaLabel==='Show on the link again' && !document.querySelector('[data-link-card="${first}"] [data-link-hide]').disabled`, 'hide: the card does not offer Unhide')
  await click(page, `[data-link-card="${first}"] [data-link-hide]`)
  assert(await until(async () => (await viewerList()).some(c => c.id === first), 15_000), 'unhide: the viewer does not see the comment again')
  await waitFor(page, `document.querySelector('[data-link-card="${first}"] [data-link-hide]')?.ariaLabel==='Hide from the link' && !document.querySelector('[data-link-card="${first}"] [data-link-hide]').disabled`, 'unhide: the card does not offer Hide')
  // Dismiss takes it out of the tray; the ⋯ menu's Dismissed shows it again, with Undo.
  await click(page, `[data-link-card="${first}"] [data-link-dismiss]`)
  await waitFor(page, `!document.querySelector('[data-link-card="${first}"]')`, 'dismiss: the card is still in the tray')
  await click(page, '[data-link-tray-menu]')
  await waitFor(page, '!!document.querySelector("[data-link-show-dismissed]")', 'the tray\'s ⋯ menu did not open')
  await click(page, '[data-link-show-dismissed]')
  await waitFor(page, `document.querySelector('[data-link-card="${first}"] [data-link-dismiss]')?.ariaLabel==='Undo dismiss' && !document.querySelector('[data-link-card="${first}"] [data-link-dismiss]').disabled`, 'Dismissed: the dismissed card is not shown with Undo')
  await click(page, `[data-link-card="${first}"] [data-link-dismiss]`)
  await waitFor(page, `document.querySelector('[data-link-card="${first}"] [data-link-dismiss]')?.ariaLabel==='Dismiss' && !document.querySelector('[data-link-card="${first}"] [data-link-dismiss]').disabled`, 'undo dismiss: the card is still dismissed')

  // Two more, picked together: the tray in its full state for the screenshots first.
  const second = await comment('Could the price be bigger on the phone?', 'share-link/A')
  const third = await comment('I like the plain one.', 'share-link/A')
  await waitFor(page, `!!document.querySelector('[data-link-card="${second}"]') && !!document.querySelector('[data-link-card="${third}"]')`, 'tray: the later comments did not arrive', 20_000)
  await click(page, `[data-link-card="${second}"] [data-link-select]`)
  await click(page, `[data-link-card="${third}"] [data-link-select]`)
  await waitFor(page, `document.querySelector('[data-link-send-many]')?.textContent.includes('2')`, 'select several: no Send 2')
  await shot(page, 'tray-desktop-light')
  {
    const dark = await open('share-link/A?theme=dark')
    await click(dark, '[data-shoot=island-open]')
    await waitFor(dark, `!!document.querySelector('[data-link-card="${third}"]')`, 'dark: the tray is empty')
    await click(dark, `[data-link-card="${second}"] [data-link-select]`)
    await click(dark, `[data-link-card="${third}"] [data-link-select]`)
    await shot(dark, 'tray-desktop-dark')
    dark.close(); pages.splice(pages.indexOf(dark), 1)
  }

  // Send one, then the two picked: two batches, every comment carrying where it came from.
  const newBatches = () => existsSync(join(inboxDir, 'new')) ? readdirSync(join(inboxDir, 'new')).filter(b => !batchesBefore.has(b) && !b.startsWith('.')) : []
  await click(page, '[data-link-clear]')
  await click(page, `[data-link-card="${first}"] [data-link-send]`)
  assert(await until(() => newBatches().length === 1, 15_000), 'Send to Claude: no batch in the inbox')
  await click(page, `[data-link-card="${second}"] [data-link-select]`)
  await click(page, `[data-link-card="${third}"] [data-link-select]`)
  await click(page, '[data-link-send-many]')
  assert(await until(() => newBatches().length === 2, 15_000), 'Send 2 to Claude: no second batch')
  const sentFrom = newBatches().flatMap(b => JSON.parse(readFileSync(join(inboxDir, 'new', b, 'batch.json'), 'utf8')).comments.map(c => c.from?.comment)).sort()
  assert(sentFrom.join() === [first, second, third].sort().join(), `send: the batches carry ${sentFrom.join()}`)
  assert(await until(async () => (await viewerList()).filter(c => [first, second, third].includes(c.id)).every(c => c.status === 'sent'), 10_000), 'send: the host rows are not sent')
  await waitFor(page, `!document.querySelector('[data-link-card="${first}"] [data-link-send]')`, 'send: the card still offers Send')
  // The errors a page reports would show a broken sheet or tray even when the checks above pass.
  const reported = page.errors().filter(e => !/favicon|ERR_|WebSocket/.test(e))
  assert(!reported.length, `the page reported errors: ${reported.join(' | ').slice(0, 600)}`)
  page.close(); pages.splice(pages.indexOf(page), 1)

  // 6. The same in Hebrew, and on a phone: the sheet is a drawer from the pill's menu.
  page = await open('share-link/A?lang=he&theme=light')
  await sheetOpen(page)
  await waitFor(page, '!!document.querySelector("[data-pop-here]")', 'Hebrew: the link of this variant is not found')
  assert(await page.run('document.documentElement.dir==="rtl"'), 'Hebrew: the page is not right to left')
  await shot(page, 'sheet-home-desktop-light-he')
  await openRow(page, id)
  await shot(page, 'sheet-links-desktop-light-he')
  await page.key('Escape')
  await click(page, '[data-shoot=island-open]')
  await waitFor(page, `!!document.querySelector('[data-link-card="${first}"]')`, 'Hebrew: the tray is empty')
  // An English comment in the Hebrew page keeps its own side.
  assert(await page.run(`(()=>{const b=document.querySelector('[data-link-card="${first}"] [data-link-body]'),c=getComputedStyle(b),r=b.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(b);const t=range.getClientRects()[0];return c.direction==='ltr'&&t.left-r.left<4})()`), 'Hebrew: an English comment is not on its own (left) side')
  await shot(page, 'tray-desktop-light-he')
  page.close(); pages.splice(pages.indexOf(page), 1)

  for (const [theme, lang] of [['light', ''], ['dark', ''], ['light', 'he']]) {
    page = await open(`share-link/A?${lang ? `lang=${lang}&` : ''}theme=${theme}`, { width: 390, height: 844, phone: true })
    const name = `${theme}${lang ? `-${lang}` : ''}`
    await click(page, '[data-shoot=menu]')
    await waitFor(page, '!!document.querySelector("[data-menu-card] [data-act=share-link]")', 'phone: the pill\'s menu has no Share link row')
    await click(page, '[data-menu-card] [data-act=share-link]')
    await waitFor(page, '!!document.querySelector("[data-share-link][data-phone]")', 'phone: the sheet is not the drawer')
    await waitFor(page, '!!document.querySelector("[data-pop-here]")', 'phone: the link of this variant is not found')
    await shot(page, `sheet-home-phone-${name}`)
    await openRow(page, id)
    await shot(page, `sheet-links-phone-${name}`)
    await page.key('Escape')
    await waitFor(page, '!document.querySelector("[data-share-link]")', 'phone: the drawer did not close')
    await click(page, '[data-island] [data-shoot=island-open]')
    await waitFor(page, `!!document.querySelector('[data-link-card="${first}"]')`, 'phone: the tray is empty')
    await shot(page, `tray-phone-${name}`)
    page.close(); pages.splice(pages.indexOf(page), 1)
  }

  // 7. Remove, from the variant's own menu this time: it asks once, then the link is gone.
  page = await open('share-link/A?theme=light')
  await page.run(`document.querySelector('[data-act="vm:share-link:A"]')?.click()`)
  await waitFor(page, '!!document.querySelector("[data-group=share]")', 'the variant menu has no Share group')
  await click(page, '[data-group=share]')
  await waitFor(page, '!!document.querySelector("[data-shoot=ctx-share-link]")', 'the variant menu has no Share link… row')
  await click(page, '[data-shoot=ctx-share-link]')
  await waitFor(page, `!!document.querySelector('[data-pop-here="${id}"] [data-pop-more]')`, 'variant menu: Share link… does not open on that variant\'s link')
  await click(page, '[data-pop-here] [data-pop-more]')
  await waitFor(page, '!!document.querySelector("[data-pop-actions] [data-link-remove]")', 'delete: not in the link\'s menu')
  await click(page, '[data-pop-actions] [data-link-remove]')
  await waitFor(page, `/\\b3\\b/.test(document.querySelector('[data-link-confirm]')?.textContent||'')`, 'delete: it does not ask once, naming the comment count')
  await click(page, '[data-link-remove-yes]')
  await waitFor(page, '!document.querySelector("[data-pop-here]") && !!document.querySelector("[data-link-create]")', 'delete: the link is still there', 60_000)
  assert((await fetch(link)).status === 410, 'remove: the link still answers')
  page.close(); pages.splice(pages.indexOf(page), 1)

  // Back as it was.
  writeFileSync(fileA, designA)
  process.kill(vite.pid, 'SIGTERM')
  await until(() => vite.exitCode !== null, 10_000)
  process.removeListener('exit', cleanup)
  cleanup()
  if (sharesBefore === null) rmSync(sharesFile, { force: true })
  else writeFileSync(sharesFile, sharesBefore)
  for (const f of ['tray.json', 'outbox.jsonl']) rmSync(join(app, '.proto', 'shares', f), { force: true })
  for (const sub of ['new', 'taken']) for (const b of existsSync(join(inboxDir, sub)) ? readdirSync(join(inboxDir, sub)) : []) if (!batchesBefore.has(b)) rmSync(join(inboxDir, sub, b), { recursive: true, force: true })
  proto(['up', '--name', 'Smoke'])
  assert(keychain() === before.keychain, 'isolation: the login Keychain gained a prototype-share-local item')
  assert((existsSync(realHosts) ? readFileSync(realHosts, 'utf8') : null) === before.hosts, 'isolation: the real ~/.config/prototype/hosts.json changed')
  console.log(`share sheet: checks passed (screenshots in ${shots})`)
}
