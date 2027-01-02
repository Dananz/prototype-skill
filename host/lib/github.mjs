// Signing in with GitHub (spec: Access and identity › Signing in with GitHub). The apex runs the
// OAuth web flow; the share origin turns a 60 s ticket into its own viewer cookie. The access token
// is used for one /user read and dropped: only the id, login, name and avatar are kept.
import { sha256hex } from './auth.mjs'
import { isId } from './ids.mjs'
import { namesOf } from './routes.mjs'
import { googleAuthorize, googleViewer } from './google.mjs'
import { confirmPage, page } from './pages.mjs'
import { redirect } from './http.mjs'
import { ME_DAYS, b64url, cookie, meCookie, nonceCookie, readCookies, sign, stateCookie, verify, viewerCookie } from './cookies.mjs'

const UA = 'proto-share'
const STATE_MS = 10 * 60_000
const TICKET_MS = 60_000
const COOKIE_S = 30 * 24 * 3600

const oauthBase = env => (env.GITHUB_OAUTH || 'https://github.com').replace(/\/+$/, '')
const apiBase = env => (env.GITHUB_API || 'https://api.github.com').replace(/\/+$/, '')

/**
 * Commenting needs all three secrets; without them the viewer only reads. Off this Mac it also needs
 * SIGNIN=1, which setup sets only on the OAuth App's own host (prtype.dev): GitHub refuses a
 * redirect_uri on any other name, so workers.dev reads comments and shows sign-in as not set up.
 */
export const signinReady = env => !!(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.VIEWER_KEY) && (env.SIGNIN === '1' || namesOf(env.BASE).local)

// Google is an optional second choice on a host already set up for GitHub.
export const googleReady = env => !!(signinReady(env) && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)

const NONCE = /^[\w-]{22}$/
const random = n => b64url(crypto.getRandomValues(new Uint8Array(n)))
const sha256 = async s => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))

/**
 * Where the viewer goes back to: `back` is a path on the share's own origin, never a whole URL, so
 * the flow can't be turned into an open redirect. Anything else falls back to the share's start.
 */
export function safeBack(origin, root, back) {
  if (typeof back !== 'string' || back.length > 2000 || !back.startsWith(root) || back.startsWith('//') || /[\\\u0000-\u001f]/.test(back)) return root
  try { return new URL(back, origin).origin === origin ? back : root } catch { return root }
}

// Viewer sign-in can return only to an isolated share origin. The local IP alias has no
// subdomains, so localhost is canonical for share origins even when OAuth runs on that alias.
function shareReturnOrigin(env, protocol, id) {
  if (env.PATH_MODE === '1' || !isId(id)) return null
  const { local, names } = namesOf(env.BASE)
  return `${protocol}//${id}.${local ? names[0] : env.BASE}`
}

// A page's address with its sign-in drawer open (signin-sheet.mjs). why: '1', or 'failed' to say so.
function askAgain(origin, back, why) {
  const to = new URL(back, origin)
  to.searchParams.set('signin', why)
  return to.href
}

/**
 * GET <share origin>/_in/start?back=<path>: where old and new viewers start sign-in. It sets a nonce cookie
 * on the share's origin and sends the browser to the apex with the nonce, which rides in the signed
 * state and the ticket. /_in/auth then takes the ticket only with that cookie, so a ticket replayed
 * in another browser, or pushed into a victim's (login CSRF), is refused.
 */
export function startIn(env, url, share) {
  if (url.origin !== shareReturnOrigin(env, url.protocol, share.id) || !signinReady(env)) return page('signin', { lang: share.lang })
  const provider = url.searchParams.get('provider')
  const back = safeBack(url.origin, '/', url.searchParams.get('back'))
  if (!provider && googleReady(env)) {
    // No provider chosen: back to the page, whose own drawer asks.
    return redirect(askAgain(url.origin, back, '1'))
  }
  if (provider && provider !== 'github' && !(provider === 'google' && googleReady(env))) return page('signin', { lang: share.lang })
  const nonce = random(16)
  const nc = nonceCookie(url, share.id, false)
  const to = new URL(`${url.protocol}//${env.BASE}/auth/${provider || 'github'}`)
  to.searchParams.set('share', share.id)
  to.searchParams.set('back', back)
  to.searchParams.set('nonce', nonce)
  return redirect(to.href, [cookie(nc.name, nonce, { path: nc.path, maxAge: STATE_MS / 1000, secure: nc.secure })])
}

/**
 * The owner's sign-in link (POST /api/owner/claim): the same OAuth App and callback as a viewer's, on
 * BASE (GitHub matches redirect_uri exactly). The claim names the owner and is signed with its own
 * purpose, so it is never a ticket or a cookie; it lasts 10 minutes and works once (its nonce is spent
 * in tickets by the callback). Only the owner token can ask for one.
 */
export async function claimUrl(env, url, ownerId) {
  const claim = await sign(env.VIEWER_KEY, 'claim', { owner: ownerId, cn: random(16), exp: Date.now() + STATE_MS })
  const to = new URL(`${url.protocol}//${env.BASE}/auth/github`)
  to.searchParams.set('claim', claim)
  return to.href
}

// GET <apex>/auth/github?claim=<signed>: the state carries the claim on to the callback.
async function claimStart(env, url, claim) {
  const c = await verify(env.VIEWER_KEY, 'claim', claim)
  if (!c || typeof c.owner !== 'string' || typeof c.cn !== 'string') return page('claimfail', {})
  if (!await env.DB.prepare("SELECT 1 AS ok FROM owners WHERE id = ? AND gh_id IS NULL AND status <> 'banned'").bind(c.owner).first()) return page('claimfail', {})
  return authorize(env, url, { claim: c.owner, cn: c.cn, cexp: c.exp })
}

// Off to the provider's authorize page, with the signed state in a 10-minute cookie for the callback.
async function authorize(env, url, carry) {
  const n = random(16), verifier = random(32)
  const sc = stateCookie(url)
  const google = url.pathname === '/auth/google'
  const state = await sign(env.VIEWER_KEY, google ? 'google-state' : 'state', { n, v: verifier, ...carry, exp: Date.now() + STATE_MS })
  const params = {
    redirect_uri: `${url.origin}${url.pathname}/callback`,
    state: n,
    code_challenge: await sha256(verifier),
    code_challenge_method: 'S256',
  }
  const go = google ? googleAuthorize(env, params) : new URL(`${oauthBase(env)}/login/oauth/authorize`)
  if (!google) go.search = new URLSearchParams({ ...params, client_id: env.GITHUB_CLIENT_ID, scope: '', allow_signup: 'true' })
  return redirect(go.href, [cookie(sc.name, state, { path: sc.path, maxAge: STATE_MS / 1000, secure: sc.secure })])
}

// GET <apex>/auth/github?signin=<code>: a sign-in POST /api/signin/start began, still open and not
// yet used. The state carries the code on to the callback.
async function signinStart(env, url, code) {
  const row = isId(code) ? await env.DB.prepare('SELECT exp, owner_id FROM signins WHERE code = ?').bind(code).first() : null
  if (!row || row.owner_id || row.exp <= Date.now()) return page('claimfail', {})
  return authorize(env, url, { signin: code })
}

/** Share sign-in for either provider. Only GitHub supports claim, signin or me. */
export async function authStart(env, url) {
  if (!signinReady(env)) return page('signin', {})
  const q = url.searchParams
  const google = url.pathname === '/auth/google'
  if (google && !googleReady(env)) return page('signin', {})
  for (const kind of ['claim', 'signin', 'me']) {
    if (!q.has(kind)) continue
    if (google) return page('signin', {})
    // The claim and sign-in links are made on BASE; on the other loopback name they go there as they are.
    if (url.host.toLowerCase() !== env.BASE.toLowerCase()) return redirect(`${url.protocol}//${env.BASE}/auth/github?${kind}=${encodeURIComponent(q.get(kind))}`)
    // prtype.dev/me: any GitHub account may sign in; /me then shows the links of the owners it is.
    if (kind === 'me') return authorize(env, url, { me: 1 })
    return kind === 'claim' ? claimStart(env, url, q.get('claim')) : signinStart(env, url, q.get('signin'))
  }
  if (!NONCE.test(q.get('nonce') || '')) return page('signin', {})
  const id = q.get('share') || ''
  if (!isId(id)) return page('notfound', {})
  const origin = shareReturnOrigin(env, url.protocol, id)
  if (!origin) return page('signin', {})
  const row = await env.DB.prepare('SELECT lang, deleted_at, expires_at, disabled_at FROM shares WHERE id = ?').bind(id).first()
  if (!row || row.deleted_at || (row.expires_at && row.expires_at <= Date.now())) return page('notfound', { lang: row?.lang })
  if (row.disabled_at) return page('disabled', { lang: row.lang })
  // GitHub matches redirect_uri exactly, so the flow runs on the one name the OAuth App knows
  // (BASE). A visitor on the other loopback name is sent there.
  if (url.host.toLowerCase() !== env.BASE.toLowerCase()) {
    const to = new URL(`${url.protocol}//${env.BASE}${url.pathname}`)
    to.searchParams.set('share', id)
    if (q.has('back')) to.searchParams.set('back', q.get('back'))
    to.searchParams.set('nonce', q.get('nonce'))
    return redirect(to.href)
  }
  const back = safeBack(origin, '/', q.get('back'))
  return authorize(env, url, { nn: q.get('nonce'), share: id, origin, root: '/', back })
}

// Avatars are shown as images on every viewer's page, so only GitHub's own image host is kept; a test
// GitHub (GITHUB_API overridden) may serve them from any https host.
function avatarOf(a, env) {
  if (typeof a !== 'string' || a.length > 500) return null
  return (env.GITHUB_API ? /^https:\/\/[^/]/ : /^https:\/\/avatars\.githubusercontent\.com\//).test(a) ? a : null
}

/** The few fields kept of GitHub's /user answer, or null when it isn't a user. */
export function viewerFrom(u, env) {
  if (!u || typeof u !== 'object' || !Number.isSafeInteger(u.id) || u.id <= 0) return null
  if (typeof u.login !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(u.login)) return null
  return {
    gh_id: u.id,
    login: u.login,
    name: typeof u.name === 'string' && u.name.trim() ? u.name.trim().slice(0, 80) : null,
    avatar: avatarOf(u.avatar_url, env),
  }
}

/** GET <apex>/auth/{github,google}/callback?code&state */
export async function authCallback(req, env, url) {
  const sc = stateCookie(url)
  const clear = cookie(sc.name, '', { path: sc.path, maxAge: 0, secure: sc.secure })
  const failed = kind => { const r = page(kind, {}); r.headers.append('set-cookie', clear); return r }
  let bad = () => failed('signin')
  const google = url.pathname === '/auth/google/callback'
  if (google ? !googleReady(env) : !signinReady(env)) return bad()
  let st = null
  for (const [name, value] of readCookies(req)) if (!st && name === sc.name) st = await verify(env.VIEWER_KEY, google ? 'google-state' : 'state', value)
  const q = url.searchParams
  if (!st || typeof st.n !== 'string' || q.get('state') !== st.n) return bad()
  const claim = typeof st.claim === 'string' ? st.claim : null
  const signin = typeof st.signin === 'string' ? st.signin : null
  const me = st.me === 1
  if (google && (claim || signin || me)) return bad()
  if (claim || signin) bad = () => failed('claimfail')
  if (!claim && !signin && !me) {
    const origin = shareReturnOrigin(env, url.protocol, st.share)
    if (!origin || st.origin !== origin || st.root !== '/' || safeBack(origin, '/', st.back) !== st.back) return bad()
    // From here a failure goes back to the page, whose drawer says so and asks again.
    if (googleReady(env)) bad = () => redirect(askAgain(origin, st.back, 'failed'), [clear])
  }
  // prtype.dev/me: declined or failed, back to its signed-out page, which offers the sign-in again.
  if (me) bad = () => redirect(`${url.origin}/me?failed=1`, [clear])
  if (me && (q.get('error') || !q.get('code'))) return redirect(`${url.origin}/me`, [clear])
  // Declined by the viewer: back to the link, still signed out (the owner's claim and sign-in have no
  // link: their page).
  if (q.get('error') || !q.get('code')) return claim || signin ? bad() : redirect(st.origin + st.back, [clear])
  if (google) {
    // End here, before any GitHub owner, device or /me logic.
    try {
      const viewer = await googleViewer(env, q.get('code'), st.v, url.origin + url.pathname)
      return viewer ? issueTicket(env, st, viewer, Date.now(), clear) : bad()
    } catch { return bad() }
  }
  let user = null, raw = null, access = null
  try {
    const t = await fetch(`${oauthBase(env)}/login/oauth/access_token`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA },
      body: new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code: q.get('code'), redirect_uri: `${url.protocol}//${url.host}/auth/github/callback`, code_verifier: st.v }).toString(),
    })
    // A refused exchange is a 200 with an error field, so the token's presence is the test.
    const tok = await t.json().catch(() => null)
    if (!t.ok || typeof tok?.access_token !== 'string') return bad()
    const u = await fetch(`${apiBase(env)}/user`, { headers: { authorization: `Bearer ${tok.access_token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': UA } })
    raw = u.ok ? await u.json().catch(() => null) : null
    user = viewerFrom(raw, env)
    access = tok.access_token
  } catch (e) {
    console.error(e)
    return bad()
  }
  if (!user) return bad()
  const now = Date.now()
  if (claim) return claimed(env, st, user, now, clear)
  if (me) {
    const mc = meCookie(url)
    const value = await sign(env.VIEWER_KEY, 'me', { gh: user.gh_id, l: user.login, exp: now + ME_DAYS * 86_400_000 })
    return redirect(`${url.origin}/me`, [clear, cookie(mc.name, value, { path: mc.path, maxAge: ME_DAYS * 86_400, secure: mc.secure })])
  }
  // The access token is used here for the org check at most, and dropped with this request.
  if (signin) return confirmSignin(env, url, signin, user, () => admits(env, raw, user, access), now, clear)
  return issueTicket(env, st, user, now, clear)
}

async function issueTicket(env, st, user, now, clear) {
  await env.DB.prepare(
    `INSERT INTO viewers (gh_id, login, name, avatar, seen_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(gh_id) DO UPDATE SET login = excluded.login, name = excluded.name, avatar = excluded.avatar, seen_at = excluded.seen_at`,
  ).bind(user.gh_id, user.login, user.name, user.avatar, now).run()
  const ticket = await sign(env.VIEWER_KEY, 'ticket', { gh: user.gh_id, share: st.share, to: st.back, nn: st.nn, exp: now + TICKET_MS })
  return redirect(`${st.origin}${st.root}_in/auth?t=${encodeURIComponent(ticket)}`, [clear])
}

// The owner's claim, back from GitHub: its nonce is spent first (a claim works once), then the owner
// row takes the GitHub fields. A claim older than 10 minutes never gets here: the state outlives it by
// at most the time GitHub took, and its own expiry rides in the state too.
async function claimed(env, st, user, now, clear) {
  const bad = () => { const r = page('claimfail', {}); r.headers.append('set-cookie', clear); return r }
  if (typeof st.cn !== 'string' || typeof st.cexp !== 'number' || st.cexp <= now) return bad()
  await env.DB.prepare('DELETE FROM tickets WHERE exp < ?').bind(now).run()
  const spent = await env.DB.prepare('INSERT INTO tickets (nonce, exp) VALUES (?, ?) ON CONFLICT(nonce) DO NOTHING').bind(`claim:${st.cn}`, st.cexp).run()
  if (!spent.meta?.changes) return bad()
  const done = await env.DB.prepare(
    `UPDATE owners SET gh_id = ?, gh_login = ?, gh_name = ?, gh_avatar = ?
     WHERE id = ? AND gh_id IS NULL AND status <> 'banned'
       AND NOT EXISTS (SELECT 1 FROM owners WHERE gh_id = ?)`,
  ).bind(user.gh_id, user.login, user.name, user.avatar, st.claim, user.gh_id).run()
  if (!done.meta?.changes) return bad()
  const r = page('claimed', { login: user.login })
  r.headers.append('set-cookie', clear)
  return r
}

const DAY_MS = 86_400_000
const AGE_DAYS = 30 // SIGNUP=open admits GitHub accounts at least this old
const MAX_ORGS = 10 // each is one subrequest of the callback's 50
const listOf = v => String(v || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)

/**
 * Whether a new user starts active (else pending, for an admin to approve): a login in ALLOW_LOGINS,
 * a public member of an org in ALLOW_ORGS (GET /orgs/<org>/members/<login> answers 204 to the user's
 * own token, with no scope beyond the public profile; GitHub sends a non-member asker on to the
 * public list), or, with SIGNUP=open, a GitHub account at least 30 days old. SIGNUP=invite (the
 * default) admits no one else.
 */
export async function admits(env, raw, user, access, now = Date.now()) {
  if (listOf(env.ALLOW_LOGINS).includes(user.login.toLowerCase())) return true
  for (const org of listOf(env.ALLOW_ORGS).slice(0, MAX_ORGS)) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,38})$/.test(org)) continue
    try {
      const r = await fetch(`${apiBase(env)}/orgs/${org}/members/${encodeURIComponent(user.login)}`, { headers: { authorization: `Bearer ${access}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': UA } })
      if (r.status === 204) return true
    } catch (e) { console.error(e) }
  }
  if (env.SIGNUP === 'open') {
    const born = Date.parse(raw?.created_at)
    return Number.isFinite(born) && born <= now - AGE_DAYS * DAY_MS
  }
  return false
}

// A sign-in from a Mac without a token, back from GitHub. A link someone else started (and sent here)
// must not hand them a token for this account. With a loopback address the browser goes on to the
// machine that asked, carrying the proof its poll needs: on anyone else's link nothing is listening
// there, so nothing reaches them. Without one, nothing is signed in yet: the page shows the code that
// machine printed, and only the person's Approve, from this browser, finishes it. Whether a new or
// pending user is let in is settled now, while GitHub's token is in hand.
async function confirmSignin(env, url, code, user, admit, now, clear) {
  const bad = () => { const r = page('claimfail', {}); r.headers.append('set-cookie', clear); return r }
  const row = await env.DB.prepare('SELECT exp, owner_id, device, words, loopback FROM signins WHERE code = ?').bind(code).first()
  if (!row || row.owner_id || row.exp <= now) return bad()
  const known = await env.DB.prepare('SELECT status FROM owners WHERE gh_id = ?').bind(user.gh_id).first()
  const admitted = !known || known.status === 'pending' ? await admit() : false
  if (row.loopback) return signedIn(env, code, user, admitted, now, clear)
  const nonce = random(16)
  const form = await sign(env.VIEWER_KEY, 'approve', { c: code, u: user, a: admitted, n: nonce, exp: now + STATE_MS })
  const ac = approveCookie(url)
  const r = confirmPage({ device: row.device, login: user.login, words: row.words || '', form, action: '/auth/github/approve' })
  r.headers.append('set-cookie', clear)
  r.headers.append('set-cookie', cookie(ac.name, nonce, { path: ac.path, maxAge: STATE_MS / 1000, secure: ac.secure }))
  return r
}

// The confirm page's cookie: the form token works only in the browser that saw the page. __Host- over
// https, so a share on <id>.<base> can neither set nor overwrite it.
function approveCookie(url) {
  const secure = url.protocol === 'https:'
  return { name: secure ? '__Host-gha' : 'gha', path: secure ? '/' : '/auth/github', secure }
}

/**
 * POST <apex>/auth/github/approve, the confirm page's form: t (the signed form token) and do
 * (approve or cancel). The token is bound to the sign-in's code, the GitHub account and this
 * browser's cookie, lasts 10 minutes, and works once (the row is marked done, or cancelled, once).
 * The cookie is SameSite=Lax, so a form posted from another site arrives without it.
 */
export async function approveSignin(req, env, url) {
  const ac = approveCookie(url)
  const clear = cookie(ac.name, '', { path: ac.path, maxAge: 0, secure: ac.secure })
  const bad = () => { const r = page('claimfail', {}); r.headers.append('set-cookie', clear); return r }
  if (!signinReady(env) || !/^application\/x-www-form-urlencoded\b/i.test(req.headers.get('content-type') || '')) return bad()
  const origin = req.headers.get('origin')
  if (origin && origin !== url.origin) return bad()
  let f
  try { f = new URLSearchParams((await req.text()).slice(0, 8192)) } catch { return bad() }
  const p = await verify(env.VIEWER_KEY, 'approve', f.get('t'))
  const u = p && viewerFrom({ id: p.u?.gh_id, login: p.u?.login, name: p.u?.name, avatar_url: p.u?.avatar }, env)
  if (!p || !isId(p.c) || !u || typeof p.n !== 'string') return bad()
  if (!readCookies(req).some(([name, value]) => name === ac.name && value === p.n)) return bad()
  const now = Date.now()
  if (f.get('do') === 'cancel') {
    // The poll answers 410 from now on; the Mac that asked says the sign-in ended.
    await env.DB.prepare('UPDATE signins SET exp = 0 WHERE code = ? AND owner_id IS NULL').bind(p.c).run()
    const r = page('cancelled', {})
    r.headers.append('set-cookie', clear)
    return r
  }
  if (f.get('do') !== 'approve') return bad()
  return signedIn(env, p.c, u, p.a === true, now, clear)
}

// Approved: the user is found by GitHub id or made (so every user has gh_* from birth), new users
// start active or pending as admits() said, and a pending one who is let in since (a login added to
// ALLOW_LOGINS) turns active. The signins row is then marked done, once; the token is minted when
// the client polls, never here.
async function signedIn(env, code, user, admitted, now, clear) {
  const bad = () => { const r = page('claimfail', {}); r.headers.append('set-cookie', clear); return r }
  const row = await env.DB.prepare('SELECT exp, owner_id, loopback FROM signins WHERE code = ?').bind(code).first()
  if (!row || row.owner_id || row.exp <= now) return bad()
  let owner = await env.DB.prepare('SELECT id, status FROM owners WHERE gh_id = ?').bind(user.gh_id).first()
  if (!owner) {
    const status = admitted ? 'active' : 'pending'
    const id = `o_${[...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('')}`
    // Two sign-ins of one account at once: one statement, so the second finds the first's row (and
    // owners_gh refuses a twin where it exists; a fresh local database gets it from upgrade()).
    await env.DB.prepare(
      `INSERT INTO owners (id, name, created_at, gh_id, gh_login, gh_name, gh_avatar, role, status) SELECT ?, ?, ?, ?, ?, ?, ?, 'user', ?
       WHERE NOT EXISTS (SELECT 1 FROM owners WHERE gh_id = ?)`,
    ).bind(id, user.name || user.login, now, user.gh_id, user.login, user.name, user.avatar, status, user.gh_id).run()
    owner = await env.DB.prepare('SELECT id, status FROM owners WHERE gh_id = ?').bind(user.gh_id).first()
  } else {
    const status = owner.status === 'pending' && admitted ? 'active' : owner.status
    await env.DB.prepare('UPDATE owners SET gh_login = ?, gh_name = ?, gh_avatar = ?, status = ? WHERE id = ?').bind(user.login, user.name, user.avatar, status, owner.id).run()
    owner = { ...owner, status }
  }
  if (!owner) return bad()
  const proof = row.loopback ? random(32) : null
  const done = await env.DB.prepare('UPDATE signins SET gh_id = ?, owner_id = ?, done_at = ?, proof = ? WHERE code = ? AND owner_id IS NULL AND exp > ?').bind(user.gh_id, owner.id, now, proof && await sha256hex(proof), code, now).run()
  if (!done.meta?.changes) return bad()
  if (proof) {
    const [port, key] = row.loopback.split('/')
    return redirect(`http://127.0.0.1:${port}/${key}?code=${encodeURIComponent(code)}&proof=${encodeURIComponent(proof)}`, [clear])
  }
  const r = page(owner.status === 'active' ? 'signedin' : owner.status === 'pending' ? 'waiting' : 'blocked', { login: user.login })
  r.headers.append('set-cookie', clear)
  return r
}

/**
 * GET <share origin>/_in/auth?t=<ticket>: the ticket becomes this origin's viewer cookie, only in the
 * browser holding the ticket's nonce cookie, and only once.
 */
export async function ticketIn(req, env, url, share) {
  if (url.origin !== shareReturnOrigin(env, url.protocol, share.id) || !env.VIEWER_KEY) return page('signin', { lang: share.lang })
  const bad = googleReady(env) ? redirect(askAgain(url.origin, '/', 'failed')) : page('signin', { lang: share.lang })
  const t = await verify(env.VIEWER_KEY, 'ticket', url.searchParams.get('t'))
  if (!t || t.share !== share.id || !Number.isSafeInteger(t.gh) || typeof t.nn !== 'string') return bad
  const nc = nonceCookie(url, share.id, false)
  if (!readCookies(req).some(([name, value]) => name === nc.name && value === t.nn)) return bad
  if (t.gh < 0 && !googleReady(env)) return bad
  if (!await env.DB.prepare('SELECT 1 AS ok FROM viewers WHERE gh_id = ?').bind(t.gh).first()) return bad
  // Used once: the nonce is the ticket's id. Spent ones are dropped once their ticket has expired.
  const now = Date.now()
  await env.DB.prepare('DELETE FROM tickets WHERE exp < ?').bind(now).run()
  const spent = await env.DB.prepare('INSERT INTO tickets (nonce, exp) VALUES (?, ?) ON CONFLICT(nonce) DO NOTHING').bind(t.nn, t.exp).run()
  if (!spent.meta?.changes) return bad
  const vc = viewerCookie(url, share.id, false)
  const value = await sign(env.VIEWER_KEY, 'v', { gh: t.gh, share: share.id, exp: now + COOKIE_S * 1000 })
  return redirect(url.origin + safeBack(url.origin, '/', t.to), [
    cookie(vc.name, value, { path: vc.path, maxAge: COOKIE_S, secure: vc.secure }),
    cookie(nc.name, '', { path: nc.path, maxAge: 0, secure: nc.secure }),
  ])
}

/**
 * The signed-in viewer of this share, { gh_id, login, name, avatar }, or null. `only`: the one cookie
 * name this origin sets (viewerCookie). On a share's own https origin that is __Host-v, which a
 * sibling share can't set; a plain `v` there could be tossed in from <other>.<base> with Domain=.
 */
export async function viewerOf(req, env, shareId, only) {
  if (!env.VIEWER_KEY) return null
  for (const [name, value] of readCookies(req)) {
    if (only ? name !== only : name !== 'v' && name !== '__Host-v') continue
    const p = await verify(env.VIEWER_KEY, 'v', value)
    if (!p || p.share !== shareId || !Number.isSafeInteger(p.gh)) continue
    if (p.gh < 0 && !googleReady(env)) continue
    const row = await env.DB.prepare('SELECT gh_id, login, name, avatar FROM viewers WHERE gh_id = ?').bind(p.gh).first()
    if (row) return row
  }
  return null
}

export function signOutCookie(url, shareId, pathForm) {
  const vc = viewerCookie(url, shareId, pathForm)
  return cookie(vc.name, '', { path: vc.path, maxAge: 0, secure: vc.secure })
}
