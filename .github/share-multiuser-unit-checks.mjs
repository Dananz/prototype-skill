// Unit checks for one share host with many users (spec 2026-10-28-shared-host-design): users who
// each publish and touch only their own links, sign-in from a Mac without a token, admission
// (invite, allowlists, open), quotas, the admin's calls, reports, the purge of long-expired pages,
// and one origin per share. The Worker runs in memory (share-memory-env.mjs); GitHub is the fake on
// 127.0.0.1. Nothing here reaches a network, the Keychain or ~/.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync, gzipSync } from 'node:zlib'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getToken, signIn as signIn2 } from '../app/share/owner.mjs'
import worker from '../host/worker.mjs'
import { cron, purge } from '../host/lib/cron.mjs'
import { upgrade } from '../host/lib/upgrade.mjs'
import { sign } from '../host/lib/cookies.mjs'
import { withSignIn } from '../host/lib/signin-sheet.mjs'
import { today } from '../host/lib/budget.mjs'
import { assertFreeConfig, onlineConfig } from '../scripts/share-online.mjs'
import { TOKEN, hex, memoryEnv } from './share-memory-env.mjs'
import { startFakeGitHub } from './fake-github.mjs'

const KEY = 'viewer-key-for-multiuser-tests'
const DAY_MS = 86_400_000
let gh
before(async () => { gh = await startFakeGitHub() })
after(async () => { await gh.close() })
const DANA = { id: 4242, login: 'dana-test', name: 'Dana', avatar_url: 'https://avatars.githubusercontent.com/u/4242', created_at: '2015-01-01T00:00:00Z' }

// prtype.dev as it runs for everyone: one origin per share (path mode off), sign-in on.
const hostEnv = (extra = {}) => memoryEnv({
  PATH_MODE: '0', SIGNIN: '1', VIEWER_KEY: KEY,
  GITHUB_CLIENT_ID: gh.clientId, GITHUB_CLIENT_SECRET: gh.clientSecret, GITHUB_OAUTH: gh.url, GITHUB_API: gh.url,
  ...extra,
})
const call = (env, url, init) => worker.fetch(new Request(url.startsWith('http') ? url : `https://prtype.dev${url}`, init), env)
const bearer = token => ({ authorization: `Bearer ${token}` })
const JSONH = { 'content-type': 'application/json' }
const XP = { 'x-proto': '1' }
const meta = (o = {}) => Buffer.from(JSON.stringify({ title: 'Pricing', session: 's1', projectLabel: 'shop', scope: { protos: [{ id: 'pricing', variants: ['A'] }], start: 'pricing/A' }, lang: 'en', ...o })).toString('base64url')
const JPEG = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const codeOf = async res => (await res.clone().json()).code

// A user as a sign-in would leave one: a GitHub identity, a status, a token.
async function addUser(env, id, login, { status = 'active', role = 'user', gh_id = Math.floor(Math.random() * 1e6) + 10_000, expires } = {}) {
  env.DB.sql.prepare('INSERT INTO owners (id, name, created_at, gh_id, gh_login, gh_name, role, status) VALUES (?, ?, 1, ?, ?, ?, ?, ?)').run(id, login, gh_id, login, login, role, status)
  const token = `token-of-${id}`
  env.DB.sql.prepare('INSERT INTO owner_tokens (sha256, owner_id, device, created_at, expires_at) VALUES (?, ?, ?, 1, ?)').run(await hex(token), id, 'Mac', expires ?? null)
  return token
}
const put = (env, token, id, html = '<!doctype html><p>hi', m = meta()) => call(env, `/api/shares/${id}`, { method: 'PUT', headers: { ...bearer(token), 'x-share-meta': m }, body: gzipSync(html) })
async function publish(env, token, html) {
  const created = await call(env, '/api/shares', { method: 'POST', headers: bearer(token) })
  assert.equal(created.status, 200, await created.clone().text())
  const { id } = await created.json()
  const res = await put(env, token, id, html)
  assert.equal(res.status, 200, await res.clone().text())
  return id
}
const comment = (env, shareId, body) => {
  const cid = crypto.randomUUID()
  env.DB.sql.prepare("INSERT OR IGNORE INTO viewers (gh_id, login, name, avatar, seen_at) VALUES (7, 'viewer', 'V', NULL, 1)").run()
  env.DB.sql.prepare("INSERT INTO comments (id, share_id, link_id, viewer, verified, version, route, body, gh_id, variant, created_at, updated_at) VALUES (?, ?, '', 'gh:7', 1, 1, 'pricing/A', ?, 7, 'pricing/A', 1, 1)").run(cid, shareId, body)
  return cid
}

// The sign-in from a Mac without a token: start, the browser's walk through GitHub, the client's poll.
const start = (env, body = { device: 'Test Mac' }, ip = '203.0.113.9') => call(env, '/api/signin/start', { method: 'POST', headers: { ...JSONH, 'cf-connecting-ip': ip }, body: JSON.stringify(body) })
const poll = (env, code, secret) => call(env, '/api/signin/poll', { method: 'POST', headers: JSONH, body: JSON.stringify({ code, poll: secret }) })
// The browser's walk: the sign-in link, GitHub (the fake), the callback, which ends on the confirm page
// with its form token and cookie. { status, text, state, form, cookie }.
async function walk(env, url) {
  let r = await call(env, url, { redirect: 'manual' })
  if (r.status !== 302) return { status: r.status, text: await r.text() }
  const state = r.headers.getSetCookie()[0].split(';')[0]
  r = await fetch(r.headers.get('location'), { redirect: 'manual' })
  r = await call(env, r.headers.get('location'), { redirect: 'manual', headers: { cookie: state } })
  const text = await r.text()
  const set = r.headers.getSetCookie().find(c => /^(__Host-)?gha=/.test(c))
  return { status: r.status, text, state, set, form: /name="t" value="([^"]+)"/.exec(text)?.[1], cookie: set?.split(';')[0] }
}
// The confirm page's buttons: a form post to the apex, from the apex, with the page's cookie.
const decide = (env, w, what = 'approve', { form = w.form, cookie = w.cookie, origin = 'https://prtype.dev' } = {}) => call(env, '/auth/github/approve', {
  method: 'POST', body: new URLSearchParams({ t: form ?? '', do: what }).toString(),
  headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
})
// Walked and approved: the last page, as the person sees it.
async function finish(env, url) {
  const w = await walk(env, url)
  if (!w.form) return w
  const r = await decide(env, w)
  return { ...w, status: r.status, text: await r.text() }
}
async function signIn(env, user = DANA) {
  gh.setUser(user)
  const s = await (await start(env)).json()
  const walked = await finish(env, s.url)
  const res = await poll(env, s.code, s.poll)
  return { ...s, walked, res, body: await res.clone().json() }
}

test('two users each publish; neither can update, remove, card, or read the comments of the other\'s', async () => {
  const env = await hostEnv()
  const ann = await addUser(env, 'u1', 'ann'), bob = await addUser(env, 'u2', 'bob')
  const a = await publish(env, ann), b = await publish(env, bob)
  const ca = comment(env, a, 'for ann'), cb = comment(env, b, 'for bob')
  // Each list and each comment feed is the user's own.
  assert.deepEqual((await (await call(env, '/api/shares', { headers: bearer(ann) })).json()).map(s => s.id), [a])
  assert.deepEqual((await (await call(env, '/api/shares', { headers: bearer(bob) })).json()).map(s => s.id), [b])
  assert.deepEqual((await (await call(env, '/api/owner/comments', { headers: bearer(bob) })).json()).comments.map(c => c.id), [cb])
  // The other's share is a 404, as if there were none.
  assert.equal((await put(env, bob, a, 'mine now')).status, 404)
  assert.equal((await call(env, `/api/shares/${a}`, { method: 'DELETE', headers: bearer(bob) })).status, 404)
  assert.equal((await call(env, `/api/shares/${a}/card`, { method: 'PUT', headers: bearer(bob), body: JPEG() })).status, 404)
  assert.equal((await call(env, `/api/owner/comments/${ca}`, { method: 'PATCH', headers: { ...bearer(bob), ...JSONH }, body: JSON.stringify({ status: 'sent' }) })).status, 404)
  assert.equal(env.DB.sql.prepare('SELECT status FROM comments WHERE id = ?').get(ca).status, 'new')
  assert.equal(env.DB.sql.prepare('SELECT deleted_at FROM shares WHERE id = ?').get(a).deleted_at, null)
  // Each page lives on its own origin.
  assert.equal((await call(env, `https://${a}.prtype.dev/`)).status, 200)
  assert.equal((await call(env, `https://${b}.prtype.dev/`)).status, 200)
})

test('an unused ID belongs to its issuing owner until the reservation expires', async () => {
  const env = await hostEnv()
  const ann = await addUser(env, 'u1', 'ann')
  const bob = await addUser(env, 'u2', 'bob')
  const reserve = async () => (await (await call(env, '/api/shares', { method: 'POST', headers: bearer(ann) })).json()).id
  const id = await reserve()
  assert.equal((await put(env, bob, id)).status, 404)
  assert.equal(env.KV.store.size, 0)
  assert.equal((await put(env, ann, id)).status, 200)
  env.DB.sql.prepare('UPDATE ids SET reserved_until = 0 WHERE id = ?').run(id)
  assert.equal((await put(env, ann, id, 'update')).status, 200)
  const expiring = await reserve()
  const write = env.KV.put.bind(env.KV)
  env.KV.put = async (key, bytes) => {
    await write(key, bytes)
    env.DB.sql.prepare('UPDATE ids SET reserved_until = 0 WHERE id = ?').run(expiring)
  }
  assert.equal((await put(env, ann, expiring)).status, 404)
  assert.equal(env.DB.sql.prepare('SELECT id FROM shares WHERE id = ?').get(expiring), undefined)
  assert.equal([...env.KV.store.keys()].some(key => key.startsWith(`html:${expiring}:`)), false)
  const old = 'legacy0001'
  env.DB.sql.prepare("INSERT INTO ids (id, kind) VALUES (?, 'share')").run(old)
  assert.equal((await put(env, ann, old)).status, 404)
})

test('pending waits for a new share but updates and removes its own; banned only reads itself and signs out; admin calls need the role', async () => {
  const env = await hostEnv()
  const pat = await addUser(env, 'u1', 'pat')
  const id = await publish(env, pat)
  env.DB.sql.prepare("UPDATE owners SET status = 'pending' WHERE id = 'u1'").run()
  const created = await call(env, '/api/shares', { method: 'POST', headers: bearer(pat) })
  assert.equal(created.status, 403)
  assert.equal(await codeOf(created), 'pending')
  assert.match((await created.json()).error, /approval/)
  env.DB.sql.prepare("INSERT INTO ids (id, kind, reserved_by, reserved_until) VALUES ('k3x9p2abcd', 'share', 'u1', ?)").run(Date.now() + 60_000)
  assert.equal(await codeOf(await put(env, pat, 'k3x9p2abcd')), 'pending', 'a reserved id does not skip the wait')
  assert.equal((await put(env, pat, id, 'v2')).status, 200)
  assert.equal((await call(env, `/api/shares/${id}/card`, { method: 'PUT', headers: bearer(pat), body: JPEG() })).status, 200)
  const me = await (await call(env, '/api/owner', { headers: bearer(pat) })).json()
  assert.equal(me.status, 'pending')
  assert.equal(me.role, 'user')
  assert.equal((await call(env, `/api/shares/${id}`, { method: 'DELETE', headers: bearer(pat) })).status, 200)

  env.DB.sql.prepare("UPDATE owners SET status = 'banned' WHERE id = 'u1'").run()
  for (const [path, init] of [['/api/shares', {}], ['/api/shares', { method: 'POST' }], ['/api/owner/comments', {}], ['/api/owner/usage', {}], ['/api/admin/users', {}]]) {
    const r = await call(env, path, { ...init, headers: bearer(pat) })
    assert.equal(r.status, 403, path)
    assert.equal(await codeOf(r), 'banned', path)
  }
  assert.equal((await (await call(env, '/api/owner', { headers: bearer(pat) })).json()).status, 'banned')

  const user = await addUser(env, 'u2', 'una')
  for (const [path, method] of [['/api/admin/users', 'GET'], ['/api/admin/users/pat/approve', 'POST'], ['/api/admin/users/pat/ban', 'POST'], [`/api/admin/shares/${id}`, 'DELETE'], ['/api/admin/reports', 'GET']]) {
    const r = await call(env, path, { method, headers: bearer(user) })
    assert.equal(r.status, 403, path)
    assert.equal(await codeOf(r), 'admin', path)
  }
  // The admin: the list by status, then an approval lets a pending user share.
  env.DB.sql.prepare("UPDATE owners SET status = 'pending' WHERE id = 'u2'").run()
  const pendingList = await (await call(env, '/api/admin/users?status=pending', { headers: bearer(TOKEN) })).json()
  assert.deepEqual(pendingList.map(u => [u.login, u.status, u.role]), [['una', 'pending', 'user']])
  assert.equal((await call(env, '/api/admin/users?status=nope', { headers: bearer(TOKEN) })).status, 400)
  assert.equal((await call(env, '/api/admin/users/UNA/approve', { method: 'POST', headers: bearer(TOKEN) })).status, 200, 'logins match in any case')
  await publish(env, user)
  assert.equal((await call(env, '/api/admin/users/nobody/approve', { method: 'POST', headers: bearer(TOKEN) })).status, 404)
})

test('sign-in without a token: waiting, a token once, a wrong secret and an unknown code alike, expiry, and no token at rest', async () => {
  const env = await hostEnv({ ALLOW_LOGINS: 'dana-test' })
  gh.setUser(DANA)
  const s = await (await start(env)).json()
  assert.match(s.code, /^[0-9a-z]{10}$/)
  assert.equal(s.url, `https://prtype.dev/auth/github?signin=${s.code}`)
  assert.ok(s.exp > Date.now() && s.exp <= Date.now() + 10 * 60_000)
  // Only the poll secret's hash rests here.
  const row = env.DB.sql.prepare('SELECT * FROM signins WHERE code = ?').get(s.code)
  assert.equal(row.poll, await hex(s.poll))
  assert.equal(row.device, 'Test Mac')
  const waiting = await poll(env, s.code, s.poll)
  assert.equal(waiting.status, 202)
  assert.deepEqual(await waiting.json(), { state: 'waiting' })
  const walked = await finish(env, s.url)
  assert.equal(walked.status, 200, walked.text)
  assert.match(walked.text, /Signed in as @dana-test/)
  assert.match(walked.text, /You can close this tab/)
  assert.match(walked.state, /^__Host-gh=/, 'the apex state cookie is __Host- over https')
  // The public profile only.
  assert.equal(gh.calls.filter(c => c.path === '/login/oauth/authorize').at(-1).query.scope, '')
  // A wrong secret is an unknown code; the right one gets the token, once.
  assert.equal((await poll(env, s.code, s.poll + 'x')).status, 404)
  assert.equal((await poll(env, 'zzzzzzzzzz', s.poll)).status, 404)
  const done = await poll(env, s.code, s.poll)
  assert.equal(done.status, 200)
  const got = await done.json()
  assert.deepEqual({ ...got, token: typeof got.token }, { token: 'string', login: 'dana-test', name: 'Dana', avatar: DANA.avatar_url, status: 'active' })
  assert.equal((await poll(env, s.code, s.poll)).status, 404, 'a token is answered once')
  // The link works once too.
  assert.equal((await finish(env, s.url)).status, 400)
  // The token is the user's, and expires in a year; no table holds it in plain text.
  const me = await (await call(env, '/api/owner', { headers: bearer(got.token) })).json()
  assert.equal(me.login, 'dana-test')
  assert.equal(me.status, 'active')
  const t = env.DB.sql.prepare('SELECT * FROM owner_tokens WHERE sha256 = ?').get(await hex(got.token))
  assert.equal(t.device, 'Test Mac')
  assert.ok(t.expires_at > Date.now() + 364 * DAY_MS)
  for (const { name } of env.DB.sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
    assert.ok(!JSON.stringify(env.DB.sql.prepare(`SELECT * FROM ${name}`).all()).includes(got.token), `${name} holds the token`)
  }
  await publish(env, got.token)
  // A second sign-in of the same account finds the same user.
  const again = await signIn(env)
  assert.equal(again.res.status, 200)
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM owners WHERE gh_id = 4242').get().n, 1)

  // Expired before the person came back: the link and the poll both say so.
  const late = await (await start(env)).json()
  env.DB.sql.prepare('UPDATE signins SET exp = ? WHERE code = ?').run(Date.now() - 2 * 60_000, late.code)
  assert.equal((await poll(env, late.code, late.poll)).status, 410)
  assert.equal((await finish(env, late.url)).status, 400)
  // Finished in time, polled a moment past the 10 minutes: still taken; long past: expired.
  const slow = await (await start(env)).json()
  await finish(env, slow.url)
  env.DB.sql.prepare('UPDATE signins SET exp = ? WHERE code = ?').run(Date.now() - 1_000, slow.code)
  assert.equal((await poll(env, slow.code, slow.poll)).status, 200)
  const gone = await (await start(env)).json()
  await finish(env, gone.url)
  env.DB.sql.prepare('UPDATE signins SET exp = ? WHERE code = ?').run(Date.now() - 5 * 60_000, gone.code)
  assert.equal((await poll(env, gone.code, gone.poll)).status, 410)
  // The cron forgets old rows.
  await cron(env, Date.now())
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM signins WHERE code IN (?, ?)').get(late.code, gone.code).n, 0)
  // Bad bodies.
  assert.equal((await call(env, '/api/signin/poll', { method: 'POST', headers: JSONH, body: '{}' })).status, 404)
  assert.equal((await call(env, '/api/signin/start', { method: 'GET' })).status, 405)
  assert.equal((await start(env, { device: 'x'.repeat(81) })).status, 400)
})

test('sign-in asks before it signs in: the device and the Mac\'s code shown, Approve only from that browser, once; Cancel ends it', async () => {
  const env = await hostEnv({ ALLOW_LOGINS: 'dana-test' })
  gh.setUser(DANA)
  const s = await (await start(env, { device: 'Studio <b>' })).json()
  assert.match(s.words, /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/)
  const w = await walk(env, s.url)
  assert.equal(w.status, 200)
  assert.match(w.text, /Sign in on another device as @dana-test\?/)
  assert.match(w.text, /the device named "Studio &lt;b&gt;"/)
  assert.match(w.text, /If someone sent you this link, cancel/)
  assert.ok(w.text.includes(`<code data-words>${s.words}</code>`), 'the code the Mac shows')
  assert.match(w.set, /^__Host-gha=[\w-]+; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/)
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM owners WHERE gh_id = 4242").get().n, 0, 'nobody made before Approve')
  // Back from GitHub is not signed in: the poll still waits.
  assert.equal((await poll(env, s.code, s.poll)).status, 202)
  // Refused: no cookie, another browser's cookie, another site's form, a forged or re-purposed token, a GET.
  const refused = async (r, why) => { assert.equal(r.status, 400, why); assert.match(await r.text(), /Sign-in didn/, why) }
  await refused(await decide(env, w, 'approve', { cookie: null }), 'no cookie')
  await refused(await decide(env, w, 'approve', { cookie: '__Host-gha=AAAAAAAAAAAAAAAAAAAAAA' }), 'another cookie')
  await refused(await decide(env, w, 'approve', { origin: 'https://k3x9p2m4q7.prtype.dev' }), 'a share posting it')
  const mid = Math.floor(w.form.length * 0.75)
  await refused(await decide(env, w, 'approve', { form: w.form.slice(0, mid) + (w.form[mid] === 'A' ? 'B' : 'A') + w.form.slice(mid + 1) }), 'a tampered token')
  const nonce = w.cookie.split('=')[1]
  const user = { gh_id: 4242, login: 'dana-test', name: 'Dana', avatar: DANA.avatar_url }
  await refused(await decide(env, w, 'approve', { form: await sign(KEY, 'state', { c: s.code, u: user, a: true, n: nonce, exp: Date.now() + 60_000 }) }), 'another purpose')
  await refused(await decide(env, w, 'approve', { form: await sign(KEY, 'approve', { c: s.code, u: user, a: true, n: nonce, exp: Date.now() - 1 }) }), 'expired')
  await refused(await decide(env, w, 'maybe'), 'neither button')
  assert.equal((await call(env, '/auth/github/approve')).status, 405)
  assert.equal((await poll(env, s.code, s.poll)).status, 202)
  // Approved: signed in, and the poll has its token. The same form again does nothing more.
  const ok = await decide(env, w)
  assert.equal(ok.status, 200)
  assert.match(await ok.text(), /Signed in as @dana-test/)
  assert.ok(ok.headers.getSetCookie().some(c => /^__Host-gha=;.*Max-Age=0/.test(c)), 'the cookie is cleared')
  await refused(await decide(env, w), 'replayed')
  assert.equal((await poll(env, s.code, s.poll)).status, 200)
  // A form token is bound to its own sign-in: one from this walk can't finish another.
  const other = await (await start(env)).json()
  await refused(await decide(env, w, 'approve', { form: await sign(KEY, 'approve', { c: other.code, u: { ...user, gh_id: 9 }, a: true, n: 'x', exp: Date.now() + 60_000 }) }), 'a forged token for another sign-in')
  assert.equal((await poll(env, other.code, other.poll)).status, 202)
  // Cancel: nothing signed in, and the poll says the sign-in is over.
  const c = await walk(env, other.url)
  const no = await decide(env, c, 'cancel')
  assert.equal(no.status, 200)
  assert.match(await no.text(), /Sign-in cancelled/)
  assert.equal((await poll(env, other.code, other.poll)).status, 410)
  await refused(await decide(env, c), 'approve after cancel')
})

test('sign-in starts: 20 an hour per IP, and a 503 where sign-in is not set up', async () => {
  const env = await hostEnv()
  for (let i = 0; i < 20; i++) assert.equal((await start(env)).status, 200, `start ${i + 1}`)
  const capped = await start(env)
  assert.equal(capped.status, 429)
  assert.equal(await codeOf(capped), 'rate')
  assert.equal((await start(env, {}, '198.51.100.1')).status, 200, 'another IP has its own count')
  const off = await hostEnv({ SIGNIN: '0' })
  const r = await start(off)
  assert.equal(r.status, 503)
  assert.equal(await codeOf(r), 'signin_off')
})

test('invite (the default): a new user gets a token and waits; upload says pending; the admin approves', async () => {
  const env = await hostEnv()
  const s = await signIn(env)
  assert.match(s.walked.text, /Thanks, @dana-test/)
  assert.match(s.walked.text, /approves you/)
  assert.equal(s.res.status, 200)
  assert.equal(s.body.status, 'pending')
  const refused = await call(env, '/api/shares', { method: 'POST', headers: bearer(s.body.token) })
  assert.equal(refused.status, 403)
  assert.deepEqual({ ...await refused.json(), error: '' }, { error: '', code: 'pending', login: 'dana-test' }, 'the 403 names who waits')
  assert.equal(env.DB.sql.prepare("SELECT role, status FROM owners WHERE gh_login = 'dana-test'").get().role, 'user')
  assert.equal((await call(env, '/api/admin/users/dana-test/approve', { method: 'POST', headers: bearer(TOKEN) })).status, 200)
  await publish(env, s.body.token)
  // A banned account signs in to a page that says so, and its Mac gets no token: the poll says banned.
  env.DB.sql.prepare("UPDATE owners SET status = 'banned' WHERE gh_login = 'dana-test'").run()
  const tokens = env.DB.sql.prepare('SELECT COUNT(*) AS n FROM owner_tokens').get().n
  const b = await signIn(env)
  assert.equal(b.walked.status, 403)
  assert.match(b.walked.text, /can&#39;t share here/)
  assert.equal(b.res.status, 403)
  assert.deepEqual({ ...b.body, error: '' }, { error: '', code: 'banned' })
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM owner_tokens').get().n, tokens, 'no token minted')
  assert.equal((await poll(env, b.code, b.poll)).status, 404, 'and none later')
})

test('allowlists: a login, or a public member of an org (asked with the user\'s own token), starts active; a pending user let in later turns active', async () => {
  const byLogin = await hostEnv({ ALLOW_LOGINS: 'someone, Dana-Test' })
  assert.equal((await signIn(byLogin)).body.status, 'active')

  const byOrg = await hostEnv({ ALLOW_ORGS: 'acme' })
  gh.setOrgs({ acme: ['dana-test'] })
  try {
    const before = gh.calls.length
    const s = await signIn(byOrg)
    assert.equal(s.body.status, 'active')
    const asked = gh.calls.slice(before).find(c => c.path === '/orgs/acme/members/dana-test')
    assert.ok(asked, 'the org was asked')
    assert.match(asked.headers.authorization, /^Bearer gho_/)
    gh.setOrgs({ acme: ['someone-else'] })
    const other = await hostEnv({ ALLOW_ORGS: 'acme' })
    assert.equal((await signIn(other)).body.status, 'pending')
    // Let in since: the next sign-in finds the pending user and turns them active.
    other.ALLOW_LOGINS = 'dana-test'
    assert.equal((await signIn(other)).body.status, 'active')
  } finally { gh.setOrgs({}) }
})

test('open: GitHub accounts 30 days old start active, younger ones wait', async () => {
  const env = await hostEnv({ SIGNUP: 'open' })
  assert.equal((await signIn(env, { ...DANA, created_at: new Date(Date.now() - 31 * DAY_MS).toISOString() })).body.status, 'active')
  const young = await hostEnv({ SIGNUP: 'open' })
  assert.equal((await signIn(young, { ...DANA, created_at: new Date(Date.now() - 5 * DAY_MS).toISOString() })).body.status, 'pending')
  const unknown = await hostEnv({ SIGNUP: 'open' })
  assert.equal((await signIn(unknown, { ...DANA, created_at: undefined })).body.status, 'pending')
})

test('quotas: 30 uploads a day (cards count), 25 live links, 75 MB, each a 507 quota before the host\'s own budget; /api/owner shows them', async () => {
  const env = await hostEnv()
  const una = await addUser(env, 'u1', 'una')
  const id = await publish(env, una)
  assert.equal((await call(env, `/api/shares/${id}/card`, { method: 'PUT', headers: bearer(una), body: JPEG() })).status, 200)
  let me = await (await call(env, '/api/owner', { headers: bearer(una) })).json()
  assert.deepEqual(me.quota, { uploads: 2, uploadsCap: 30, shares: 1, sharesCap: 25, bytes: me.quota.bytes, bytesCap: 75_000_000 })
  assert.ok(me.quota.bytes > 0)
  const quota = async (res, words) => { assert.equal(res.status, 507); const b = await res.json(); assert.equal(b.code, 'quota'); assert.match(b.error, words) }

  // Uploads: the day's 30th was the last, for pages and cards; the host's own budget comes after.
  const slot = Math.floor(Date.now() / DAY_MS)
  env.DB.sql.prepare('UPDATE caps SET n = 30 WHERE what = ? AND slot = ?').run('up:u1', slot)
  env.DB.sql.prepare("INSERT INTO budget (day, what, n) VALUES (?, 'kv_write', 900) ON CONFLICT(day, what) DO UPDATE SET n = 900").run(today())
  await quota(await put(env, una, id, 'again'), /uploaded 30 times today.*resets at 00:00 UTC/)
  await quota(await call(env, `/api/shares/${id}/card`, { method: 'PUT', headers: bearer(una), body: JPEG() }), /uploaded 30 times today/)
  env.DB.sql.prepare('UPDATE caps SET n = 0 WHERE what = ? AND slot = ?').run('up:u1', slot)
  assert.equal(await codeOf(await put(env, una, id, 'again')), 'budget', 'within the quota, the host\'s budget still stops it')
  env.DB.sql.prepare('DELETE FROM budget').run()

  // Live links: 25, expired and removed ones not counted.
  const row = env.DB.sql.prepare("INSERT INTO shares (id, owner_id, session, project_label, title, scope, version, bytes, lang, created_at, updated_at, expires_at, deleted_at) VALUES (?, 'u1', 's', 'p', 't', '[]', 1, 10, 'en', 1, 1, ?, ?)")
  for (let i = 0; i < 24; i++) row.run(`live${String(i).padStart(6, '0')}`, Date.now() + DAY_MS, null)
  row.run('expired000', Date.now() - DAY_MS, null)
  row.run('removed000', Date.now() + DAY_MS, 1)
  await quota(await call(env, '/api/shares', { method: 'POST', headers: bearer(una) }), /25 live links/)
  assert.equal((await put(env, una, id, 'an update is not a new link')).status, 200)
  env.DB.sql.prepare("DELETE FROM shares WHERE id LIKE 'live%'").run()

  // Stored: 75 MB, expired pages counted until their purge.
  env.DB.sql.prepare("UPDATE shares SET bytes = 74999990 WHERE id = 'expired000'").run()
  await quota(await put(env, una, id, 'x'.repeat(5000)), /hold at most 75 MB/)
  env.DB.sql.prepare("UPDATE shares SET purged_at = 1 WHERE id = 'expired000'").run()
  assert.equal((await put(env, una, id, 'x'.repeat(5000))).status, 200)
  me = await (await call(env, '/api/owner', { headers: bearer(una) })).json()
  assert.equal(me.quota.shares, 1)

  // The admin (signed in with GitHub, as a new share needs) is held to none of them.
  env.DB.sql.prepare("UPDATE owners SET gh_id = 1001, gh_login = 'dananz' WHERE id = 'o1'").run()
  env.DB.sql.prepare("INSERT INTO caps (what, slot, n) VALUES ('up:o1', ?, 99)").run(slot)
  await publish(env, TOKEN)
  assert.deepEqual((await (await call(env, '/api/owner', { headers: bearer(TOKEN) })).json()).quota.uploadsCap, null)
})

test('signout revokes this token only; an expired token is refused; use slides the expiry at most daily', async () => {
  const env = await hostEnv()
  const una = await addUser(env, 'u1', 'una', { expires: Date.now() + 100 * DAY_MS })
  const other = 'token-of-u1-other-mac'
  env.DB.sql.prepare("INSERT INTO owner_tokens (sha256, owner_id, device, created_at) VALUES (?, 'u1', 'M4', 1)").run(await hex(other))
  assert.equal((await call(env, '/api/owner/signout', { method: 'GET', headers: bearer(una) })).status, 405)
  // Used: the expiry slides to a year from now, in the same write as last_used_at.
  const hash = await hex(una)
  const t = () => env.DB.sql.prepare('SELECT * FROM owner_tokens WHERE sha256 = ?').get(hash)
  assert.equal((await call(env, '/api/owner', { headers: bearer(una) })).status, 200)
  const slid = t().expires_at
  assert.ok(slid > Date.now() + 364 * DAY_MS)
  assert.equal(t().last_used_at > 0, true)
  // Not again the same day.
  env.DB.sql.prepare('UPDATE owner_tokens SET expires_at = ? WHERE sha256 = ?').run(slid - 1000, hash)
  await call(env, '/api/owner', { headers: bearer(una) })
  assert.equal(t().expires_at, slid - 1000)
  const out = await call(env, '/api/owner/signout', { method: 'POST', headers: bearer(una) })
  assert.deepEqual(await out.json(), { ok: true })
  assert.equal((await call(env, '/api/owner', { headers: bearer(una) })).status, 401)
  assert.equal((await call(env, '/api/owner', { headers: bearer(other) })).status, 200, 'the other Mac stays signed in')
  // Past its expiry, a token is no token; one without an expiry (from before) never expires.
  env.DB.sql.prepare('UPDATE owner_tokens SET expires_at = ? WHERE sha256 = ?').run(Date.now() - 1, await hex(other))
  const expired = await call(env, '/api/shares', { headers: bearer(other) })
  assert.equal(expired.status, 401)
  assert.equal(await codeOf(expired), 'token')
  assert.equal((await call(env, '/api/owner', { headers: bearer(TOKEN) })).status, 200)
  assert.equal(env.DB.sql.prepare('SELECT expires_at FROM owner_tokens WHERE sha256 = ?').get(await hex(TOKEN)).expires_at, null)
})

test('ban: tokens revoked, every share a tombstone in a few queries; takedown of one share; neither on oneself', async () => {
  const env = await hostEnv()
  const bob = await addUser(env, 'u2', 'bob')
  const ids = []
  for (let i = 0; i < 3; i++) ids.push(await publish(env, bob))
  assert.equal((await call(env, `/api/shares/${ids[0]}/card`, { method: 'PUT', headers: bearer(bob), body: JPEG() })).status, 200)
  // Many more shares than one Worker invocation could take down one at a time.
  const row = env.DB.sql.prepare("INSERT INTO shares (id, owner_id, session, project_label, title, scope, version, bytes, lang, created_at, updated_at) VALUES (?, 'u2', 's', 'p', 't', '[]', 1, 10, 'en', 1, 1)")
  for (let i = 0; i < 40; i++) row.run(`many${String(i).padStart(6, '0')}`)
  comment(env, ids[1], 'hello')
  const before = env.DB.ops.n
  const res = await call(env, '/api/admin/users/bob/ban', { method: 'POST', headers: bearer(TOKEN) })
  assert.equal(res.status, 200)
  assert.equal((await res.json()).status, 'banned')
  assert.ok(env.DB.ops.n - before <= 50, `${env.DB.ops.n - before} subrequests`)
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM shares WHERE owner_id = 'u2' AND deleted_at IS NULL").get().n, 0)
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM owner_tokens WHERE owner_id = 'u2' AND revoked_at IS NULL").get().n, 0)
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM comments WHERE share_id = ?').get(ids[1]).n, 0)
  assert.equal((await call(env, '/api/shares', { headers: bearer(bob) })).status, 401)
  const page = await call(env, `https://${ids[0]}.prtype.dev/`)
  assert.equal(page.status, 410)
  assert.match(await page.text(), /This link was removed/)
  // The keys wait in kv_trash; the cron deletes them.
  const queued = env.DB.sql.prepare('SELECT key FROM kv_trash').all().map(r => r.key)
  assert.ok(queued.some(k => k.startsWith(`card:${ids[0]}:`)) && ids.every(id => queued.some(k => k.startsWith(`html:${id}:`))), queued.join())
  // 30 a run: two runs drain the 44 keys.
  await cron(env, Date.now())
  await cron(env, Date.now())
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM kv_trash').get().n, 0)
  assert.ok(![...env.KV.store.keys()].some(k => ids.some(id => k.includes(id))))
  // Takedown: anyone's share.
  const ann = await addUser(env, 'u3', 'ann')
  const a = await publish(env, ann)
  assert.equal((await call(env, `/api/admin/shares/${a}`, { method: 'DELETE', headers: bearer(TOKEN) })).status, 200)
  assert.equal((await call(env, `https://${a}.prtype.dev/`)).status, 410)
  assert.equal((await call(env, '/api/admin/shares/zzzzzzzzzz', { method: 'DELETE', headers: bearer(TOKEN) })).status, 404)
  // The admin can't ban themselves, nor another admin.
  env.DB.sql.prepare("UPDATE owners SET gh_login = 'dananz' WHERE id = 'o1'").run()
  assert.equal((await call(env, '/api/admin/users/dananz/ban', { method: 'POST', headers: bearer(TOKEN) })).status, 409)
  await addUser(env, 'u4', 'boss', { role: 'admin' })
  assert.equal((await call(env, '/api/admin/users/boss/ban', { method: 'POST', headers: bearer(TOKEN) })).status, 409)
})

test('purge: 30 days after expiry the page and card go within the delete budget; comments and the row stay; an update brings it back', async () => {
  const env = await hostEnv()
  const una = await addUser(env, 'u1', 'una')
  const old = await publish(env, una), recent = await publish(env, una)
  await call(env, `/api/shares/${old}/card`, { method: 'PUT', headers: bearer(una), body: JPEG() })
  const cid = comment(env, old, 'still here')
  env.DB.sql.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').run(Date.now() - 31 * DAY_MS, old)
  env.DB.sql.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').run(Date.now() - 10 * DAY_MS, recent)
  const usedBefore = (await (await call(env, '/api/owner/usage', { headers: bearer(TOKEN) })).json()).kv_bytes
  const before = env.DB.ops.n
  await cron(env, Date.now())
  assert.ok(env.DB.ops.n - before <= 50, `${env.DB.ops.n - before} subrequests`)
  const row = env.DB.sql.prepare('SELECT * FROM shares WHERE id = ?').get(old)
  assert.ok(row.purged_at > 0)
  assert.equal(row.card_key, null)
  assert.equal(row.deleted_at, null)
  assert.ok(![...env.KV.store.keys()].some(k => k.includes(old)), 'the page and card are gone from KV')
  assert.ok([...env.KV.store.keys()].some(k => k.startsWith(`html:${recent}:`)), 'expired 10 days: kept')
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM comments WHERE id = ?').get(cid).n, 1)
  assert.equal((await call(env, `https://${old}.prtype.dev/`)).status, 410)
  assert.ok((await (await call(env, '/api/owner/usage', { headers: bearer(TOKEN) })).json()).kv_bytes < usedBefore, 'a purged page no longer counts as stored')
  // Run again: nothing more to do.
  await cron(env, Date.now())
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM kv_trash').get().n, 0)
  // The deletes wait for a day with budget, as every other delete does.
  const late = await publish(env, una)
  env.DB.sql.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').run(Date.now() - 40 * DAY_MS, late)
  env.DB.sql.prepare("INSERT INTO budget (day, what, n) VALUES (?, 'kv_delete', 800) ON CONFLICT(day, what) DO UPDATE SET n = 800").run(today())
  await cron(env, Date.now())
  assert.ok(env.DB.sql.prepare('SELECT purged_at FROM shares WHERE id = ?').get(late).purged_at > 0)
  assert.ok([...env.KV.store.keys()].some(k => k.startsWith(`html:${late}:`)), 'past the ceiling the key waits')
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM kv_trash').get().n, 1)
  // An update uploads the page again and renews the link.
  const again = await put(env, una, old, 'back')
  assert.equal(again.status, 200)
  assert.equal(env.DB.sql.prepare('SELECT purged_at FROM shares WHERE id = ?').get(old).purged_at, null)
  assert.equal((await call(env, `https://${old}.prtype.dev/`)).status, 200)
})

test('report: from the share\'s own origin, signed in or not, 5 an hour per IP; the admin lists them', async () => {
  const env = await hostEnv()
  const una = await addUser(env, 'u1', 'una')
  const id = await publish(env, una)
  const report = (body, more = {}) => call(env, `https://${id}.prtype.dev/api/report`, { method: 'POST', headers: { ...XP, ...JSONH, 'cf-connecting-ip': '203.0.113.5', ...more }, body: JSON.stringify(body) })
  assert.equal((await report({ reason: '' })).status, 400)
  assert.equal((await report({ reason: 'x'.repeat(501) })).status, 400)
  assert.equal((await report({ reason: 'phishing' }, { 'x-proto': '' })).status, 400, 'X-Proto, as every viewer call')
  // Signed in on the link: the report names who sent it.
  env.DB.sql.prepare("INSERT INTO viewers (gh_id, login, name, avatar, seen_at) VALUES (77, 'reporter', 'R', NULL, 1)").run()
  const cookie = `__Host-v=${await sign(KEY, 'v', { gh: 77, share: id, exp: Date.now() + 60_000 })}`
  const ok = await report({ reason: 'phishing' }, { cookie })
  assert.equal(ok.status, 200)
  assert.deepEqual(await ok.json(), { ok: true })
  for (let i = 0; i < 4; i++) assert.equal((await report({ reason: `spam ${i}` })).status, 200)
  const capped = await report({ reason: 'one more' })
  assert.equal(capped.status, 429)
  assert.equal(await codeOf(capped), 'rate')
  const list = await (await call(env, '/api/admin/reports', { headers: bearer(TOKEN) })).json()
  assert.equal(list.length, 5)
  const first = list.find(r => r.reason === 'phishing')
  assert.deepEqual(first.share, { id, title: 'Pricing', owner: 'una', removed: false })
  assert.equal(first.reporter, 'reporter')
  // A removed link takes no reports.
  await call(env, `/api/admin/shares/${id}`, { method: 'DELETE', headers: bearer(TOKEN) })
  assert.equal((await report({ reason: 'late' }, { 'cf-connecting-ip': '198.51.100.3' })).status, 410)
})

test('one origin per share: <id>.prtype.dev serves it, /s/<id>/<rest> moves there with its query, health speaks API 2', async () => {
  const env = await hostEnv()
  const id = await publish(env, await addUser(env, 'u1', 'una'))
  assert.equal((await call(env, `https://${id}.prtype.dev/`)).status, 200)
  for (const [path, to] of [[`/s/${id}/`, '/'], [`/s/${id}`, '/'], [`/s/${id}/card.jpg?v=abc`, '/card.jpg?v=abc'], [`/s/${id}/?v=2`, '/?v=2']]) {
    const r = await call(env, path, { redirect: 'manual' })
    assert.equal(r.status, 301, path)
    assert.equal(r.headers.get('location'), `https://${id}.prtype.dev${to}`, path)
    assert.equal(r.headers.get('x-robots-tag'), 'noindex')
  }
  // The short link goes to the share's own origin.
  assert.ok((await (await call(env, `/${id}`)).text()).includes(`location.replace("https://${id}.prtype.dev/" + location.hash)`))
  const health = await call(env, '/_health')
  assert.equal(health.headers.get('x-proto-api'), '2')
  assert.equal(health.headers.get('x-proto-api-min'), '2')
  // On its own https origin a share reads only __Host-v: a plain v could be set by a sibling share.
  env.DB.sql.prepare("INSERT INTO viewers (gh_id, login, name, avatar, seen_at) VALUES (77, 'viewer', 'V', NULL, 1)").run()
  const value = await sign(KEY, 'v', { gh: 77, share: id, exp: Date.now() + 60_000 })
  const me = async cookie => (await call(env, `https://${id}.prtype.dev/api/me`, { headers: { ...XP, cookie } })).json()
  assert.equal(await me(`v=${value}`), null)
  assert.equal((await me(`__Host-v=${value}`)).login, 'viewer')
  // A viewer's sign-in from the share sets __Host- cookies only.
  const begin = await call(env, `https://${id}.prtype.dev/_in/start?back=/`, { redirect: 'manual' })
  assert.ok(begin.headers.getSetCookie().every(c => c.startsWith('__Host-')), begin.headers.getSetCookie().join())
  const apex = await call(env, begin.headers.get('location'), { redirect: 'manual' })
  assert.ok(apex.headers.getSetCookie().every(c => c.startsWith('__Host-') && !/domain=/i.test(c)), apex.headers.getSetCookie().join())
  // Path mode, where set, still serves the path form.
  const paths = await hostEnv({ PATH_MODE: '1' })
  const p = await publish(paths, await addUser(paths, 'u1', 'una'))
  assert.equal((await call(paths, `/s/${p}/`)).status, 409)
})

test('public comment information stays on the apex and needs no session or database', async () => {
  const env = await hostEnv()
  for (const path of ['/auth/comments', '/auth/privacy', '/auth/terms']) {
    const res = await call(env, path)
    assert.equal(res.status, 200)
    assert.equal(res.headers.has('set-cookie'), false)
    const html = await res.text()
    assert.ok(html.includes('mailto:support@dananz.com'))
    assert.ok(html.includes('href="/auth/privacy"') && html.includes('href="/auth/terms"'))
    assert.equal((await call(env, path, { method: 'POST' })).status, 405)
  }
  assert.equal(env.DB.ops.n, 0)
})

test('Google is an optional viewer choice for existing links, never an owner sign-in', async () => {
  const env = await hostEnv({ GOOGLE_CLIENT_ID: 'client' })
  const id = await publish(env, await addUser(env, 'u1', 'una'))
  const base = `https://${id}.prtype.dev`
  const start = base + '/_in/start?back=//#'
  const config = async () => (await call(env, base + '/api/config', { headers: XP })).json()
  assert.equal((await config()).google, undefined)
  assert.equal(new URL((await call(env, start)).headers.get('location')).pathname, '/auth/github')
  assert.equal((await call(env, base + '/_in/start?provider=google')).status, 400)
  env.GOOGLE_CLIENT_SECRET = 'test-only'
  assert.equal((await config()).google, true)
  // No provider chosen: back to the page, whose own drawer asks. Never off the share's origin.
  const choice = await call(env, start)
  assert.equal(choice.status, 302)
  assert.equal(choice.headers.has('set-cookie'), false)
  assert.equal(choice.headers.get('location'), base + '/?signin=1')
  assert.equal((await call(env, base + '/_in/start?back=' + encodeURIComponent('/?lang=he#/pricing/A'))).headers.get('location'), base + '/?lang=he&signin=1#/pricing/A')
  assert.equal(new URL((await call(env, base + '/_in/start?provider=github')).headers.get('location')).pathname, '/auth/github')
  for (const kind of ['me', 'signin', 'claim']) {
    assert.equal((await call(env, `/auth/google?${kind}=1&share=${id}&nonce=${'x'.repeat(22)}`)).status, 400)
  }
  assert.equal((await call(env, '/auth/google/approve', { method: 'POST' })).status, 404)
})

test('a page already published gets the sign-in drawer without a new upload', async () => {
  const env = await hostEnv()
  const id = await publish(env, await addUser(env, 'u1', 'una'))
  const base = `https://${id}.prtype.dev`
  const bytes = async path => Buffer.from(await (await call(env, base + path)).arrayBuffer())
  const plain = await bytes('/')
  Object.assign(env, { GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'test-only' })
  // gunzip checks the trailer's checksum and length, which the host works out without unpacking.
  const page = gunzipSync(await bytes('/')).toString()
  assert.equal(page, '<!doctype html><script src="/_in/signin.js" defer></script>' + gunzipSync(plain))
  assert.deepEqual(await bytes('/?frame=pricing%2FA'), plain)
  for (const text of ['', 'x', 'אב טיפוס', 'abc'.repeat(700_001)]) assert.ok(gunzipSync(withSignIn(gzipSync(text))).toString().endsWith('</script>' + text))
  const js = await call(env, base + '/_in/signin.js')
  assert.match(js.headers.get('content-type'), /^text\/javascript/)
  const code = await js.text()
  assert.doesNotThrow(() => new Function(code))
  assert.ok(code.includes('APEX = "https://prtype.dev"'))
})

test('Google round trip binds provider, PKCE, browser, share and author. Only GitHub can be the owner', async t => {
  const env = await hostEnv({ GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret' })
  const token = await addUser(env, 'u1', 'una', { gh_id: 1 })
  const id = await publish(env, token), other = await publish(env, token)
  const base = `https://${id}.prtype.dev`
  const cookieOf = res => res.headers.getSetCookie()[0].split(';')[0]
  const get = (url, cookie) => call(env, url, { headers: { ...XP, cookie } })
  let sub = '1', challenge, exchanges = 0, down = false, picture = 'https://lh3.googleusercontent.com/a/ACg8-x_y=s96-c'
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (down) return new Response(null, { status: 503 })
    requests.push([url, opts])
    if (url === 'https://oauth2.googleapis.com/token') {
      exchanges++
      return Response.json({ access_token: 'private-test-access' })
    }
    return Response.json({ sub, name: 'Una', email: 'private@example.com', picture })
  })
  async function login() {
    const start = await call(env, base + '/_in/start?provider=google&back=%2F%23pricing%2FA')
    const nonce = cookieOf(start)
    const apex = await call(env, start.headers.get('location'))
    const state = cookieOf(apex)
    assert.match(state, /^__Host-google=/)
    const auth = new URL(apex.headers.get('location'))
    assert.equal(auth.origin + auth.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
    const q = auth.searchParams
    assert.equal(q.get('client_id'), 'test-client')
    assert.equal(q.get('redirect_uri'), 'https://prtype.dev/auth/google/callback')
    assert.equal(q.get('scope'), 'openid profile')
    assert.equal(q.get('code_challenge_method'), 'S256')
    challenge = q.get('code_challenge')
    const callback = q.get('redirect_uri') + '?code=test&state=' + q.get('state')
    const before = exchanges
    down = true
    const lost = await get(callback, state)
    down = false
    assert.equal(lost.headers.get('location'), base + '/?signin=failed#pricing/A')
    assert.ok(lost.headers.getSetCookie().every(c => /Max-Age=0/.test(c)))
    assert.equal((await get(callback + 'bad', state)).status, 400)
    assert.equal((await get(callback.replace('/google/', '/github/'), state.replace('__Host-google=', '__Host-gh='))).status, 400)
    assert.equal((await get(callback.replace('code=test', 'error=access_denied'), state)).headers.get('location'), base + '/#pricing/A')
    assert.equal(exchanges, before)
    const cb = await get(callback, state)
    assert.equal(cb.status, 302)
    const ticket = cb.headers.get('location')
    assert.ok(ticket.startsWith(base + '/_in/auth?t='))
    // A refused ticket signs nobody in: back to the page, whose drawer says so.
    const refused = (r, origin) => { assert.equal(r.headers.get('location'), origin + '/?signin=failed'); assert.equal(r.headers.has('set-cookie'), false) }
    refused(await get(ticket, ''), base)
    refused(await get(ticket.replace(id + '.', other + '.'), nonce), `https://${other}.prtype.dev`)
    const landed = await get(ticket, nonce)
    assert.equal(landed.headers.get('location'), base + '/#pricing/A')
    refused(await get(ticket, nonce), base)
    return cookieOf(landed)
  }
  const cookie = await login()
  const [[, exchange], [endpoint, info]] = requests
  assert.equal(exchange.redirect, 'manual')
  assert.equal(info.redirect, 'manual')
  assert.equal(exchange.body.get('client_secret'), 'test-secret')
  assert.equal(exchange.body.get('redirect_uri'), 'https://prtype.dev/auth/google/callback')
  assert.equal(Buffer.from(await hex(exchange.body.get('code_verifier')), 'hex').toString('base64url'), challenge)
  assert.equal(endpoint, 'https://openidconnect.googleapis.com/v1/userinfo')
  assert.equal(info.headers.authorization, 'Bearer private-test-access')
  const me = await (await get(base + '/api/me', cookie)).json()
  assert.deepEqual(me, { login: 'google--1', provider: 'google', name: 'Una', avatar: picture, mine: false })
  assert.equal(await (await get(`https://${other}.prtype.dev/api/me`, cookie)).json(), null)
  assert.equal((await get('/me/api/me', cookie.replace('__Host-v=', '__Host-o='))).status, 401)
  assert.equal((await call(env, '/api/shares', { method: 'POST', headers: { cookie } })).status, 401)
  const cid = crypto.randomUUID()
  const post = (path, body) => call(env, base + '/api/' + path, { method: 'POST', headers: { cookie, ...XP, ...JSONH }, body: JSON.stringify(body) })
  assert.equal((await post('here', { route: 'pricing/A' })).status, 204)
  assert.equal((await post('comments', { id: cid, variant: 'pricing/A', body: 'Test comment' })).status, 201)
  const author = (await (await call(env, '/api/owner/comments', { headers: bearer(token) })).json()).comments[0].author
  assert.deepEqual(author, { login: me.login, name: me.name, provider: 'google', avatar: picture, gh_id: null })
  const same = await login()
  const list = async c => (await (await get(base + '/api/comments', c)).json()).comments
  assert.equal((await list(same))[0].mine, true)
  const del = c => call(env, base + '/api/comments/' + cid, { method: 'DELETE', headers: { ...XP, cookie: c } })
  sub = '123456789012345678901'
  picture = 'https://example.com/image'
  const second = await login()
  assert.equal((await (await get(base + '/api/me', second)).json()).avatar, null, 'a picture from anywhere else is not kept')
  assert.equal((await list(second))[0].mine, false)
  assert.equal((await del(second)).status, 403)
  env.DB.sql.exec("INSERT INTO viewers (gh_id,login,seen_at) VALUES (1,'una',1)")
  const github = '__Host-v=' + await sign(KEY, 'v', { gh: 1, share: id, exp: Date.now() + 60000 })
  assert.equal((await (await get(base + '/api/me', github)).json()).mine, true)
  assert.equal((await del(github)).status, 403)
  assert.ok((await del(same)).ok)
  assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM google_viewers').get().n, 2)
  assert.doesNotMatch(JSON.stringify(env.DB.sql.prepare('SELECT * FROM viewers').all()), /private|example.com|123456789012345678901/)
  delete env.GOOGLE_CLIENT_ID
  assert.equal(await (await get(base + '/api/me', cookie)).json(), null)
})

test('the online config: on the domain, path mode off and exactly the wildcard route; anything else refused', () => {
  const opts = { accountId: 'a', kvId: 'k', dbId: 'd', hostVersion: 'v' }
  const domain = onlineConfig({ ...opts, base: 'prtype.dev', signin: true, card: true, subdomains: true })
  assert.equal(onlineConfig({ ...opts, base: 'prtype.dev', signin: true, card: true }).vars.PATH_MODE, '1', 'only when asked')
  assert.equal(domain.vars.PATH_MODE, '0')
  assert.deepEqual(domain.routes, [{ pattern: '*.prtype.dev/*', zone_name: 'prtype.dev' }])
  assert.doesNotThrow(() => assertFreeConfig(domain))
  const workers = onlineConfig({ ...opts, base: 'x.workers.dev' })
  assert.equal(workers.vars.PATH_MODE, '1')
  assert.equal(workers.routes, undefined)
  for (const routes of [[{ pattern: 'prtype.dev', custom_domain: true }], [{ pattern: '*.other.dev/*', zone_name: 'other.dev' }], [...domain.routes, { pattern: 'prtype.dev/*', zone_name: 'prtype.dev' }], [{ pattern: '*.prtype.dev/*', zone_name: 'prtype.dev', custom_domain: true }]]) {
    assert.throws(() => assertFreeConfig({ ...domain, routes }), /a free host doesn't use/, JSON.stringify(routes))
  }
  assert.throws(() => assertFreeConfig({ ...workers, routes: domain.routes }), /a free host doesn't use/, 'the route names BASE')
})

// ---------- the review's findings: counted before spent, at once ----------

const createId = async (env, token) => (await (await call(env, '/api/shares', { method: 'POST', headers: bearer(token) })).json()).id
// A page that gzip can't shrink, of about `n` bytes on the wire.
const noise = n => gzipSync(randomBytes(n))
const putRaw = (env, token, id, body) => call(env, `/api/shares/${id}`, { method: 'PUT', headers: { ...bearer(token), 'x-share-meta': meta() }, body })

test('new ids count: 60 a day per user, then 507 quota; sign-in starts stop with the host\'s D1 day', async () => {
  const env = await hostEnv()
  const una = await addUser(env, 'u1', 'una')
  for (let i = 0; i < 60; i++) assert.equal((await call(env, '/api/shares', { method: 'POST', headers: bearer(una) })).status, 200, `create ${i + 1}`)
  const capped = await call(env, '/api/shares', { method: 'POST', headers: bearer(una) })
  assert.equal(capped.status, 507)
  const b = await capped.json()
  assert.equal(b.code, 'quota')
  assert.match(b.error, /60 new links today/)
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM ids").get().n, 60, 'the refused create made no row')
  // Many addresses get past the per-IP count; the host's own day does not.
  env.DB.sql.prepare("INSERT INTO budget (day, what, n) VALUES (?, 'd1_write', 89995) ON CONFLICT(day, what) DO UPDATE SET n = 89995").run(today())
  const r = await start(env, {}, '2001:db8::1')
  assert.equal(r.status, 503)
  assert.equal(await codeOf(r), 'budget')
})

test('uploads at once: the day\'s 30, a user\'s 75 MB, the live-link cap and the host\'s stored bytes all hold', async () => {
  const env = await hostEnv()
  const una = await addUser(env, 'u1', 'una')
  const ids = []
  for (let i = 0; i < 10; i++) ids.push(await createId(env, una))
  // Bytes: ten 9 MB pages at once, 75 MB of room: eight land, and what lands fits.
  const body = noise(9_000_000)
  const many = await Promise.all(ids.map(id => putRaw(env, una, id, body)))
  assert.deepEqual(many.map(r => r.status).sort(), [200, 200, 200, 200, 200, 200, 200, 200, 507, 507])
  assert.ok(env.DB.sql.prepare("SELECT SUM(bytes) AS n FROM shares WHERE owner_id = 'u1'").get().n <= 75_000_000)
  assert.equal(env.DB.sql.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM caps WHERE what = 'held:u1'").get().n, 0, 'every hold let go')
  // A refused upload gave its count back: 8 uploads today.
  const slot = Math.floor(Date.now() / DAY_MS)
  assert.equal(env.DB.sql.prepare("SELECT n FROM caps WHERE what = 'up:u1' AND slot = ?").get(slot).n, 8)
  // Uploads: at 25 of 30, ten cards at once: five land.
  env.DB.sql.prepare("UPDATE caps SET n = 25 WHERE what = 'up:u1' AND slot = ?").run(slot)
  const cards = await Promise.all(Array.from({ length: 10 }, () => call(env, `/api/shares/${ids[0]}/card`, { method: 'PUT', headers: bearer(una), body: JPEG() })))
  assert.equal(cards.filter(r => r.status === 200 || r.status === 409).length, 5, cards.map(r => r.status).join())
  assert.equal(cards.filter(r => r.status === 507).length, 5)
  assert.ok(env.DB.sql.prepare("SELECT n FROM caps WHERE what = 'up:u1' AND slot = ?").get(slot).n <= 30)

  // Live links: at 23 of 25, five new shares at once: two land.
  const bob = await addUser(env, 'u2', 'bob')
  const row = env.DB.sql.prepare("INSERT INTO shares (id, owner_id, session, project_label, title, scope, version, bytes, lang, created_at, updated_at, expires_at) VALUES (?, 'u2', 's', 'p', 't', '[]', 1, 10, 'en', 1, 1, ?)")
  for (let i = 0; i < 23; i++) row.run(`bob${String(i).padStart(7, '0')}`, Date.now() + DAY_MS)
  const fresh = []
  for (let i = 0; i < 5; i++) { env.DB.sql.prepare("INSERT INTO ids (id, kind, reserved_by, reserved_until) VALUES (?, 'share', 'u2', ?)").run(`new${i}aaaaaa`, Date.now() + 60_000); fresh.push(`new${i}aaaaaa`) }
  const news = await Promise.all(fresh.map(id => put(env, bob, id)))
  assert.deepEqual(news.map(r => r.status).sort(), [200, 200, 507, 507, 507])
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM shares WHERE owner_id = 'u2'").get().n, 25)
  assert.ok(![...env.KV.store.keys()].some(k => fresh.some(id => k.startsWith(`html:${id}:`)) && !env.DB.sql.prepare('SELECT 1 FROM shares WHERE html_key = ?').get(k)), 'no page left behind by a refused insert')

  // The host's stored bytes (the admin, held to no quota of their own): 20 MB of room, five 9 MB at once.
  env.DB.sql.prepare("UPDATE owners SET gh_id = 1001, gh_login = 'dananz' WHERE id = 'o1'").run()
  env.DB.sql.prepare("INSERT INTO shares (id, owner_id, session, project_label, title, scope, version, bytes, lang, created_at, updated_at) VALUES ('bigbigbig0', 'o1', 's', 'p', 'Big', '[]', 1, ?, 'en', 1, 1)")
    .run(900_000_000 - 20_000_000 - Number(env.DB.sql.prepare('SELECT SUM(bytes) AS n FROM shares WHERE deleted_at IS NULL').get().n))
  const adminIds = []
  for (let i = 0; i < 5; i++) adminIds.push(await createId(env, TOKEN))
  const big = await Promise.all(adminIds.map(id => putRaw(env, TOKEN, id, body)))
  assert.deepEqual(big.map(r => r.status).sort(), [200, 200, 507, 507, 507])
  assert.ok(env.DB.sql.prepare('SELECT SUM(bytes) AS n FROM shares WHERE deleted_at IS NULL').get().n <= 900_000_000)
  assert.equal(env.DB.sql.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM caps WHERE what = 'held:all'").get().n, 0)
})

test('approve and ban by login refuse a login two users carry; gh:<id> names one', async () => {
  const env = await hostEnv()
  await addUser(env, 'u1', 'sam', { status: 'pending', gh_id: 501 })
  await addUser(env, 'u2', 'Sam', { status: 'pending', gh_id: 502 })
  const two = await call(env, '/api/admin/users/sam/approve', { method: 'POST', headers: bearer(TOKEN) })
  assert.equal(two.status, 409)
  const b = await two.json()
  assert.equal(b.code, 'ambiguous')
  assert.match(b.error, /gh:<id>/)
  assert.equal((await call(env, '/api/admin/users/sam/ban', { method: 'POST', headers: bearer(TOKEN) })).status, 409)
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM owners WHERE status = 'pending'").get().n, 2, 'nobody changed')
  const one = await call(env, '/api/admin/users/gh:502/approve', { method: 'POST', headers: bearer(TOKEN) })
  assert.equal(one.status, 200)
  assert.deepEqual([(await one.json()).ghId, env.DB.sql.prepare("SELECT status FROM owners WHERE id = 'u2'").get().status], [502, 'active'])
  assert.equal((await call(env, '/api/admin/users/gh:999/approve', { method: 'POST', headers: bearer(TOKEN) })).status, 404)
  assert.ok((await (await call(env, '/api/admin/users', { headers: bearer(TOKEN) })).json()).every(u => 'ghId' in u))
})

test('purge picks its batch once: a share renewed between the two writes keeps its page, and none is purged unqueued', async () => {
  const env = await hostEnv()
  await addUser(env, 'u1', 'una')
  const row = env.DB.sql.prepare("INSERT INTO shares (id, owner_id, session, project_label, title, scope, version, bytes, lang, created_at, updated_at, expires_at, html_key) VALUES (?, 'u1', 's', 'p', 't', '[]', 1, 10, 'en', 1, 1, ?, ?)")
  // 51 due: the batch is the 50 that expired first.
  for (let i = 0; i < 51; i++) row.run(`due${String(i).padStart(7, '0')}`, Date.now() - (40 + 51 - i) * DAY_MS, `html:due${i}:1:k`)
  const renewed = 'due0000003'
  // Between the pick and the writes, the owner updates one of the batch.
  const prepare = env.DB.prepare
  env.DB.prepare = q => {
    const st = prepare(q)
    if (!/^SELECT id FROM shares WHERE deleted_at IS NULL AND purged_at IS NULL/.test(q)) return st
    const wrap = s => ({ ...s, bind: (...a) => wrap(s.bind(...a)), all: async () => { const r = await s.all(); env.DB.sql.prepare("UPDATE shares SET expires_at = ?, html_key = 'html:renewed:2:k' WHERE id = ?").run(Date.now() + DAY_MS, renewed); return r } })
    return wrap(st)
  }
  await purge(env, Date.now())
  env.DB.prepare = prepare
  const purged = env.DB.sql.prepare('SELECT id, html_key FROM shares WHERE purged_at IS NOT NULL').all()
  const queued = new Set(env.DB.sql.prepare('SELECT key FROM kv_trash').all().map(r => r.key))
  assert.equal(purged.length, 49, 'the batch of 50, less the renewed one; the 51st waits for the next run')
  assert.ok(purged.every(p => queued.has(p.html_key)), 'every purged share had its key queued')
  assert.equal(env.DB.sql.prepare('SELECT purged_at FROM shares WHERE id = ?').get(renewed).purged_at, null)
  assert.ok(!queued.has('html:renewed:2:k'), 'the renewed page is not queued for deletion')
  assert.equal(env.DB.sql.prepare("SELECT purged_at FROM shares WHERE id = 'due0000050'").get().purged_at, null)
})

// ---------- the schema: 0006 on top of 0001-0005, schema.sql, and upgrade() agree ----------

const MIGRATIONS = new URL('../host/migrations/', import.meta.url)
const migrations = () => readdirSync(MIGRATIONS).filter(f => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort().map(f => [f, readFileSync(new URL(f, MIGRATIONS), 'utf8')])
const d1Of = sql => {
  const stmt = (query, args = []) => ({
    bind: (...a) => stmt(query, a),
    first: async () => sql.prepare(query).get(...args) ?? null,
    all: async () => ({ results: sql.prepare(query).all(...args) }),
    run: async () => { const r = sql.prepare(query).run(...args); return { success: true, meta: { changes: Number(r.changes) } } },
  })
  return { sql, prepare: q => stmt(q) }
}
// As share-unit-checks' shapeOf: columns by name, indexes with their columns, uniqueness and whether partial.
function shapeOf(sql) {
  const out = {}
  for (const { name } of sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'd1_migrations' ORDER BY name").all()) {
    const cols = sql.prepare(`PRAGMA table_info(${name})`).all().map(c => [c.name, c.type, c.notnull, c.dflt_value, c.pk].join(' ')).sort()
    const idx = sql.prepare(`PRAGMA index_list(${name})`).all().filter(i => i.origin === 'c').map(i => `${i.name} ${i.unique} ${i.partial} ${sql.prepare(`PRAGMA index_info(${i.name})`).all().map(c => c.name).join(',')}`).sort()
    out[name] = { cols, idx }
  }
  return out
}
// A local database: schema.sql, then the Worker's upgrade() (which adds the owners_gh index).
const SCHEMA = readFileSync(new URL('../host/schema.sql', import.meta.url), 'utf8')
const fromSchema = async () => { const sql = new DatabaseSync(':memory:'); sql.exec(SCHEMA); await upgrade(d1Of(sql)); return sql }
// A deployed database as it was before 0006: one owner named by setup, signed in, with a share.
function before0006() {
  const sql = new DatabaseSync(':memory:')
  for (const [f, text] of migrations()) if (f < '0006') sql.exec(text)
  sql.exec(`INSERT INTO owners (id, name, created_at, gh_id, gh_login) VALUES ('o_tomer', 'Tomer', 1, 1001, 'dananz'), ('o_other', 'Other', 2, NULL, NULL);
    INSERT INTO owner_tokens (sha256, owner_id, device, created_at) VALUES ('h1', 'o_tomer', 'Mac Studio', 1);
    INSERT INTO meta (k, v) VALUES ('owner_id', 'o_tomer');`)
  return sql
}

test('migration 0006 on top of 0001-0005: the schema.sql end state; the owner setup named becomes admin, everyone stays active', async () => {
  const list = migrations()
  assert.equal(list[5]?.[0], '0006_users.sql')
  const sql = before0006()
  sql.exec(list[5][1])
  // The migrations after it change none of what this one checks.
  for (const [, text] of list.slice(6)) sql.exec(text)
  assert.deepEqual(shapeOf(sql), shapeOf(await fromSchema()))
  assert.deepEqual(sql.prepare('SELECT id, role, status FROM owners ORDER BY id').all().map(r => ({ ...r })), [{ id: 'o_other', role: 'user', status: 'active' }, { id: 'o_tomer', role: 'admin', status: 'active' }])
  assert.equal(sql.prepare("SELECT expires_at FROM owner_tokens WHERE sha256 = 'h1'").get().expires_at, null, 'existing tokens never expire')
  // One user per GitHub account; many owners may still have none.
  assert.throws(() => sql.exec("INSERT INTO owners (id, name, created_at, gh_id) VALUES ('o_dup', 'Dup', 3, 1001)"), /UNIQUE/)
  sql.exec("INSERT INTO owners (id, name, created_at) VALUES ('o_none', 'None', 3)")
  // Run again: it fails on its first column, changing nothing.
  const shape = JSON.stringify(shapeOf(sql))
  assert.throws(() => sql.exec(list[5][1]), /duplicate column/i)
  assert.equal(JSON.stringify(shapeOf(sql)), shape)
})

test('a local database from before 0006 plus upgrade() makes what schema.sql makes, the setup owner admin', async () => {
  const sql = before0006()
  await upgrade(d1Of(sql))
  await upgrade(d1Of(sql))
  assert.deepEqual(shapeOf(sql), shapeOf(await fromSchema()))
  assert.equal(sql.prepare("SELECT role FROM owners WHERE id = 'o_tomer'").get().role, 'admin')
  assert.equal(sql.prepare("SELECT role FROM owners WHERE id = 'o_other'").get().role, 'user')
})

test('schema.sql runs on a local database from before 0004 (owners without gh_id); upgrade() then completes it', async () => {
  const sql = new DatabaseSync(':memory:')
  sql.exec(readFileSync(new URL('0001_initial.sql', MIGRATIONS), 'utf8'))
  sql.exec("INSERT INTO owners (id, name, created_at) VALUES ('o1', 'Dananz', 1)")
  assert.doesNotThrow(() => sql.exec(SCHEMA))
  await upgrade(d1Of(sql))
  assert.deepEqual(shapeOf(sql), shapeOf(await fromSchema()))
})

test('migration 0011 agrees with local upgrade and leaves legacy reservations unbound', async () => {
  const list = migrations()
  const migration = list.find(([f]) => f === '0011_share_reservations.sql')
  assert.ok(migration)
  const sql = new DatabaseSync(':memory:'), local = new DatabaseSync(':memory:')
  for (const [f, text] of list) if (f < '0011') { sql.exec(text); local.exec(text) }
  for (const db of [sql, local]) {
    db.exec("INSERT INTO ids (id, kind) VALUES ('legacy0001', 'share')")
  }
  sql.exec(migration[1])
  for (const [f, text] of list) if (f > migration[0]) sql.exec(text)
  await upgrade(d1Of(local))
  assert.deepEqual(shapeOf(sql), shapeOf(await fromSchema()))
  assert.deepEqual(shapeOf(local), shapeOf(sql))
  for (const db of [sql, local]) {
    const row = db.prepare("SELECT reserved_by, reserved_until FROM ids WHERE id = 'legacy0001'").get()
    assert.deepEqual({ ...row }, { reserved_by: null, reserved_until: null })
  }
})

test('migration 0010 on top of 0001-0009: signins gain loopback and proof, a sign-in under way keeps its code; schema.sql and upgrade() agree', async () => {
  const list = migrations()
  assert.equal(list[9]?.[0], '0010_signin_loopback.sql')
  const sql = new DatabaseSync(':memory:'), local = new DatabaseSync(':memory:')
  for (const [f, text] of list) if (f < '0010') { sql.exec(text); local.exec(text) }
  sql.exec("INSERT INTO signins (code, poll, device, words, exp) VALUES ('c', 'p', 'Mac', 'BCDF-GHJK', 1)")
  sql.exec(list[9][1])
  assert.deepEqual({ ...sql.prepare("SELECT words, loopback, proof FROM signins WHERE code = 'c'").get() }, { words: 'BCDF-GHJK', loopback: null, proof: null })
  sql.exec("DELETE FROM signins")
  for (const [, text] of list.slice(10)) sql.exec(text)
  assert.deepEqual(shapeOf(sql), shapeOf(await fromSchema()))
  assert.throws(() => sql.exec(list[9][1]), /duplicate column/i)
  await upgrade(d1Of(local))
  assert.deepEqual(shapeOf(local), shapeOf(await fromSchema()))
})

test('migration 0009 on top of 0001-0008: offers appear, and running it again is harmless; schema.sql and upgrade() agree', async () => {
  const list = migrations()
  assert.equal(list[8]?.[0], '0009_offers.sql')
  const sql = new DatabaseSync(':memory:'), local = new DatabaseSync(':memory:')
  for (const [f, text] of list) if (f < '0009') { sql.exec(text); local.exec(text) }
  sql.exec(list[8][1])
  sql.exec(list[8][1])
  // The migrations after it change none of what this one checks.
  for (const [, text] of list.slice(9)) sql.exec(text)
  assert.deepEqual(shapeOf(sql), shapeOf(await fromSchema()))
  await upgrade(d1Of(local))
  assert.deepEqual(shapeOf(local), shapeOf(await fromSchema()))
})

test('migration 0008 on top of 0001-0007: shares gain disabled_at, old links stay on; schema.sql and upgrade() agree', async () => {
  const list = migrations()
  assert.equal(list[7]?.[0], '0008_disabled.sql')
  const sql = new DatabaseSync(':memory:'), local = new DatabaseSync(':memory:')
  for (const [f, text] of list) if (f < '0008') { sql.exec(text); local.exec(text) }
  sql.exec(list[7][1])
  // The migrations after it change none of what this one checks.
  for (const [, text] of list.slice(8)) sql.exec(text)
  assert.deepEqual(shapeOf(sql), shapeOf(await fromSchema()))
  assert.throws(() => sql.exec(list[7][1]), /duplicate column/i)
  await upgrade(d1Of(local))
  assert.deepEqual(shapeOf(local), shapeOf(await fromSchema()))
})

test('migration 0007 on top of 0001-0006: reports gain source, old reports keep theirs as none; schema.sql and upgrade() agree', async () => {
  const list = migrations()
  assert.equal(list[6]?.[0], '0007_report_source.sql')
  const sql = new DatabaseSync(':memory:')
  for (const [f, text] of list) if (f < '0007') sql.exec(text)
  sql.exec("INSERT INTO reports (id, share_id, reason, gh_id, created_at) VALUES ('r1', 'abcdefghij', 'old', NULL, 1)")
  const local = new DatabaseSync(':memory:')
  for (const [f, text] of list) if (f < '0007') local.exec(text)
  sql.exec(list[6][1])
  for (const [f, text] of list) if (f >= '0008') sql.exec(text)
  assert.deepEqual(shapeOf(sql), shapeOf(await fromSchema()))
  assert.equal(sql.prepare("SELECT source FROM reports WHERE id = 'r1'").get().source, null)
  assert.throws(() => sql.exec(list[6][1]), /duplicate column/i)
  // A running local host from before 0007: upgrade() adds the column.
  await upgrade(d1Of(local))
  assert.deepEqual(shapeOf(local), shapeOf(await fromSchema()))
})

// ---------- the lock (a share page sends nothing elsewhere) and the alert (a page asking for credentials) ----------

const CSP_WANTED = {
  'default-src': ["'self'"], 'connect-src': ["'self'"], 'form-action': ["'self'"],
  'img-src': ["'self'", 'data:', 'blob:', 'https://avatars.githubusercontent.com', 'https://lh3.googleusercontent.com'], 'media-src': ["'self'", 'data:', 'blob:'],
  'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'], 'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  'script-src': ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'blob:'], 'worker-src': ["'self'", 'blob:'], 'frame-src': ["'self'"],
  'base-uri': ["'none'"], 'object-src': ["'none'"], 'frame-ancestors': ["'self'"],
}
const cspOf = res => Object.fromEntries((res.headers.get('content-security-policy') || '').split(';').map(d => d.trim().split(/\s+/)).filter(d => d[0]).map(([k, ...v]) => [k, v]))

test('a share page is locked to its own origin, for the public domain and localhost', async () => {
  const modes = [
    ['subdomain', await hostEnv(), 'https://prtype.dev', id => `https://${id}.prtype.dev/`],
    ['local', await memoryEnv({ BASE: 'localhost:8787', PATH_MODE: '0' }), 'http://localhost:8787', id => `http://${id}.localhost:8787/`],
  ]
  for (const [mode, env, api, at] of modes) {
    const token = await addUser(env, 'u1', 'ann')
    const { id } = await (await call(env, `${api}/api/shares`, { method: 'POST', headers: bearer(token) })).json()
    const up = await call(env, `${api}/api/shares/${id}`, { method: 'PUT', headers: { ...bearer(token), 'x-share-meta': meta() }, body: gzipSync('<!doctype html><p>hi') })
    assert.equal(up.status, 200, `${mode}: ${await up.clone().text()}`)
    const res = await call(env, at(id))
    assert.equal(res.status, 200, `${mode}: ${await res.clone().text()}`)
    assert.deepEqual(cspOf(res), CSP_WANTED, mode)
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer', mode)
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN', mode)
    // The viewer's own calls stay on the share's origin, which connect-src 'self' allows.
    assert.equal((await call(env, `${at(id)}api/state`, { headers: XP })).status, 200, `${mode}: the viewer API answers`)
  }
})

const reportsOf = env => env.DB.sql.prepare('SELECT id, share_id, reason, gh_id, source FROM reports ORDER BY created_at, id').all().map(r => ({ ...r }))
const LOGIN = '<!doctype html><script type="module">const f=()=>jsx("input",{type:"password",autoComplete:"current-password"})</script>'

test('an upload whose page asks for a password is flagged once per version, and still publishes', async () => {
  const env = await hostEnv()
  const ann = await addUser(env, 'u1', 'ann')
  const plain = await publish(env, ann, '<!doctype html><p>Pricing: a password manager for teams</p><input type="email">')
  assert.deepEqual(reportsOf(env), [], 'no credential field, no report')
  const id = await publish(env, ann, LOGIN)
  assert.deepEqual(reportsOf(env), [{ id: `auto:${id}:1`, share_id: id, reason: 'Version 1 has a password or card number field.', gh_id: null, source: 'auto' }])
  assert.equal((await call(env, `https://${id}.prtype.dev/`)).status, 200, 'the page is served all the same')
  // An update is a new version: one more; the same version is never flagged twice.
  assert.equal((await put(env, ann, id, LOGIN)).status, 200)
  const { flagged } = await import('../host/lib/scan.mjs')
  assert.equal(await flagged(env, id, 2, gzipSync(LOGIN)), true)
  assert.deepEqual(reportsOf(env).map(r => r.id), [`auto:${id}:1`, `auto:${id}:2`])
  // The raw HTML forms count too, in any case and quoting; so does a card number field.
  for (const html of ['<form><INPUT TYPE=Password name=p></form>', "<input type='password'>", '<input autocomplete="cc-number">', '<input name=x autocomplete = current-password>']) {
    const other = await publish(env, ann, html)
    assert.ok(reportsOf(env).some(r => r.share_id === other), html)
  }
  assert.ok(!reportsOf(env).some(r => r.share_id === plain))
  // The admin's list says which came from the scan.
  const listed = await (await call(env, '/api/admin/reports', { headers: bearer(TOKEN) })).json()
  assert.ok(listed.length >= 2 && listed.every(r => r.source === 'auto'))
})

test('the scan never fails an upload: a body that isn\'t really gzip, a database that throws, a day out of writes', async () => {
  const env = await hostEnv()
  const ann = await addUser(env, 'u1', 'ann')
  const created = await (await call(env, '/api/shares', { method: 'POST', headers: bearer(ann) })).json()
  // gzip's magic, then nothing a gzip reader takes: the scan throws inside, the upload lands.
  const broken = new Uint8Array([0x1f, 0x8b, 1, 2, 3, 4, 5, 6, 7, 8])
  const errors = console.error
  console.error = () => {}
  try {
    let res = await call(env, `/api/shares/${created.id}`, { method: 'PUT', headers: { ...bearer(ann), 'x-share-meta': meta() }, body: broken })
    assert.equal(res.status, 200, await res.clone().text())
    // The report's insert throws: the upload still answers 200.
    const prepare = env.DB.prepare
    env.DB.prepare = q => { if (/INSERT INTO reports/.test(q)) throw new Error('D1 is down'); return prepare(q) }
    res = await put(env, ann, created.id, LOGIN)
    env.DB.prepare = prepare
    assert.equal(res.status, 200, await res.clone().text())
    assert.deepEqual(reportsOf(env), [])
  } finally { console.error = errors }
  // Out of today's D1 writes: no report, the upload stands.
  env.DB.sql.prepare("INSERT INTO budget (day, what, n) VALUES (?, 'd1_write', 90000) ON CONFLICT(day, what) DO UPDATE SET n = 90000").run(today())
  const { flagged } = await import('../host/lib/scan.mjs')
  assert.equal(await flagged(env, created.id, 9, gzipSync(LOGIN)), false)
  assert.deepEqual(reportsOf(env), [])
})

test('the scan reads at most the first 2 MiB of the page, its D1 write is counted, and a context runs it after the answer', async () => {
  const { asksCredentials, SCAN_BYTES } = await import('../host/lib/scan.mjs')
  const pad = 'x'.repeat(SCAN_BYTES)
  assert.equal(await asksCredentials(gzipSync(`<input type="password">${pad}`)), true)
  assert.equal(await asksCredentials(gzipSync(`${pad}<input type="password">`)), false, 'past the first 2 MiB is not read')
  // A match split across two chunks of the stream still counts.
  assert.equal(await asksCredentials(gzipSync(`${'y'.repeat(65_530)}<input type="password">`)), true)

  const env = await hostEnv()
  const ann = await addUser(env, 'u1', 'ann')
  const created = await (await call(env, '/api/shares', { method: 'POST', headers: bearer(ann) })).json()
  const writes = () => env.DB.sql.prepare("SELECT n FROM budget WHERE day = ? AND what = 'd1_write'").get(today())?.n ?? 0
  const waited = []
  const ctx = { waitUntil: p => waited.push(p) }
  const res = await worker.fetch(new Request(`https://prtype.dev/api/shares/${created.id}`, { method: 'PUT', headers: { ...bearer(ann), 'x-share-meta': meta() }, body: gzipSync(LOGIN) }), env, ctx)
  assert.equal(res.status, 200)
  assert.equal(waited.length, 1, 'the scan is handed to waitUntil')
  const before = writes()
  await Promise.all(waited)
  assert.equal(reportsOf(env).length, 1)
  assert.equal(writes(), before + 1, 'the report row is counted in today\'s D1 writes')
})

// ---------- the browser comes back to the machine that asked ----------

// The browser's walk up to where the host sends it: the sign-in link, GitHub (the fake), the callback.
async function walkTo(env, url) {
  let r = await call(env, url, { redirect: 'manual' })
  const state = r.headers.getSetCookie()[0].split(';')[0]
  r = await fetch(r.headers.get('location'), { redirect: 'manual' })
  return call(env, r.headers.get('location'), { redirect: 'manual', headers: { cookie: state } })
}
const KEY_22 = 'k'.repeat(32)
const pollWith = (env, code, secret, proof) => call(env, '/api/signin/poll', { method: 'POST', headers: JSONH, body: JSON.stringify({ code, poll: secret, proof }) })
const here = (env, port = 45871, key = KEY_22) => start(env, { device: 'Test Mac', loopback: { port, key } })

test('sign-in that comes back to its machine: no code and no confirm page, the proof goes to that address, and the poll needs it', async () => {
  const env = await hostEnv({ ALLOW_LOGINS: 'dana-test' })
  gh.setUser(DANA)
  const s = await (await here(env)).json()
  assert.equal(s.loopback, true)
  assert.equal('words' in s, false, 'nothing to compare')
  assert.equal(env.DB.sql.prepare('SELECT words FROM signins WHERE code = ?').get(s.code).words, null)
  const r = await walkTo(env, s.url)
  assert.equal(r.status, 302, 'no confirm page')
  const to = new URL(r.headers.get('location'))
  assert.equal(`${to.protocol}//${to.host}${to.pathname}`, `http://127.0.0.1:45871/${KEY_22}`)
  assert.equal(to.searchParams.get('code'), s.code)
  const proof = to.searchParams.get('proof')
  assert.match(proof, /^[\w-]{43}$/)
  // Only its hash rests here.
  assert.equal(env.DB.sql.prepare('SELECT proof FROM signins WHERE code = ?').get(s.code).proof, await hex(proof))
  // Holding only the poll secret, as whoever started someone else's link does, is waiting forever.
  for (const without of [undefined, '', 'x'.repeat(43), 'y'.repeat(101), 7]) {
    const w = await pollWith(env, s.code, s.poll, without)
    assert.equal(w.status, 202, `proof ${without}`)
    assert.deepEqual(await w.json(), { state: 'waiting' })
  }
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM owner_tokens WHERE owner_id = (SELECT id FROM owners WHERE gh_id = 4242)').get().n, 0, 'no token minted yet')
  // The proof alone isn't enough either: it needs the secret only the asking machine holds.
  assert.equal((await pollWith(env, s.code, s.poll + 'x', proof)).status, 404)
  const done = await pollWith(env, s.code, s.poll, proof)
  assert.equal(done.status, 200)
  assert.equal((await done.json()).login, 'dana-test')
  assert.equal((await pollWith(env, s.code, s.poll, proof)).status, 404, 'once')
  // The link works once.
  assert.equal((await call(env, s.url, { redirect: 'manual' })).status, 400)
})

test('sign-in that comes back to its machine: a banned account gets no token, and a bad address is refused', async () => {
  const env = await hostEnv({ ALLOW_LOGINS: 'dana-test' })
  gh.setUser(DANA)
  await signIn(env)
  env.DB.sql.prepare("UPDATE owners SET status = 'banned' WHERE gh_id = 4242").run()
  const s = await (await here(env)).json()
  const proof = new URL((await walkTo(env, s.url)).headers.get('location')).searchParams.get('proof')
  assert.equal((await pollWith(env, s.code, s.poll, proof)).status, 403)
  for (const loopback of [{ port: 80, key: KEY_22 }, { port: 70000, key: KEY_22 }, { port: '45871', key: KEY_22 }, { port: 45871, key: 'short' }, { port: 45871, key: `${KEY_22}/../x` }, { port: 45871 }, 'http://evil.example/']) {
    assert.equal((await start(env, { device: 'Test Mac', loopback })).status, 400, JSON.stringify(loopback))
  }
})

test('the attack, end to end: a link someone else started reaches their machine with nothing, and the real one signs in', async t => {
  const env = await hostEnv({ ALLOW_LOGINS: 'dana-test' })
  gh.setUser(DANA)
  const home = mkdtempSync(join(tmpdir(), 'proto-loopback-'))
  const was = { home: process.env.HOME, store: process.env.PROTO_SHARE_TOKEN_STORE }
  process.env.HOME = home; process.env.PROTO_SHARE_TOKEN_STORE = 'file'
  t.after(() => {
    for (const [k, v] of [['HOME', was.home], ['PROTO_SHARE_TOKEN_STORE', was.store]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    rmSync(home, { recursive: true, force: true })
  })
  const host = { name: 'online', url: 'https://prtype.dev', stage: 'domain', base: 'prtype.dev', pathMode: false }
  const toHost = (url, init) => call(env, new URL(String(url)).pathname, init)

  // The attacker runs a sign-in, and their door is on their own machine. The victim opens the link:
  // the victim's browser is sent to 127.0.0.1 on the victim's machine, where nothing answers.
  const closed = createServer()
  await new Promise(ok => closed.listen(0, '127.0.0.1', ok))
  const nobody = closed.address().port
  await new Promise(ok => closed.close(ok))
  const attacker = await (await here(env, nobody)).json()
  const r = await walkTo(env, attacker.url)
  const sent = new URL(r.headers.get('location'))
  assert.equal(sent.hostname, '127.0.0.1')
  await assert.rejects(fetch(sent), 'nothing listens on the victim\'s machine')
  const w = await poll(env, attacker.code, attacker.poll)
  assert.equal(w.status, 202, 'the attacker is left waiting')
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) AS n FROM owner_tokens WHERE owner_id = (SELECT id FROM owners WHERE gh_id = 4242)').get().n, 0, 'no token for the attacker')

  // The person's own sign-in, through a real door on this machine, in the browser's place.
  let page
  const who = await signIn2(host, {
    listen: true, fetch: toHost, every: 5, wait: 5000, device: 'Test Mac',
    onUrl: url => { void walkTo(env, url).then(b => fetch(b.headers.get('location'))).then(async b => { page = { status: b.status, text: await b.text() } }) },
  })
  assert.equal(who.login, 'dana-test')
  assert.ok(getToken('online'), 'the token is stored')
  for (const end = Date.now() + 2000; !page && Date.now() < end;) await new Promise(ok => setTimeout(ok, 5))
  assert.equal(page.status, 200)
  assert.match(page.text, /Signed in as @dana-test/)
})

test('api/me says mine only to the link\'s owner, by GitHub account', async () => {
  const env = await hostEnv()
  const ann = await addUser(env, 'u1', 'ann', { gh_id: 900 })
  const id = await publish(env, ann)
  env.DB.sql.prepare("INSERT INTO viewers (gh_id, login, name, avatar, seen_at) VALUES (900, 'ann', 'Ann', NULL, 1), (77, 'viewer', 'V', NULL, 1)").run()
  const me = async gh => (await call(env, `https://${id}.prtype.dev/api/me`, { headers: { ...XP, cookie: `__Host-v=${await sign(KEY, 'v', { gh, share: id, exp: Date.now() + 60_000 })}` } })).json()
  assert.equal((await me(900)).mine, true)
  assert.equal((await me(77)).mine, false)
  // An owner from before sign-in has no GitHub account, so no viewer is ever theirs.
  env.DB.sql.prepare('UPDATE owners SET gh_id = NULL WHERE id = ?').run('u1')
  assert.equal((await me(900)).mine, false)
})
