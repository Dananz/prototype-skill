// Google is a viewer identity only. The access token comes directly from the
// code exchange, is used once for UserInfo and never crosses the Worker boundary.
import { sha256hex } from './auth.mjs'

// Google's own picture host, the one a shared page's policy allows (pages.mjs SHARE_CSP).
const pictureOf = u => typeof u === 'string' && u.length <= 300 && /^https:\/\/lh3\.googleusercontent\.com\/[\w./=-]+$/.test(u) ? u : null

export function googleAuthorize(env, params) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    ...params, client_id: env.GOOGLE_CLIENT_ID, response_type: 'code', scope: 'openid profile',
  })
  return url
}

export async function googleViewer(env, code, verifier, redirectUri) {
  // Workers accepts manual and follow. Keep redirects manual on both requests:
  // a 3xx fails the ok check without forwarding credentials to its Location.
  const token = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'manual',
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri,
    }),
  })
  if (!token.ok) return null
  const { access_token: access } = await token.json()
  if (!access || typeof access !== 'string') return null
  const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { authorization: `Bearer ${access}` }, redirect: 'manual',
  })
  if (!info.ok) return null
  const { sub, name, picture } = await info.json()
  if (typeof sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(sub)) return null

  // The provider's subject is opaque. In particular, never round it through
  // Number, look up an owner by it, or link accounts by display name or email.
  const hash = await sha256hex('google:' + sub)
  await env.DB.prepare('INSERT INTO google_viewers (subject_hash) VALUES (?) ON CONFLICT(subject_hash) DO NOTHING').bind(hash).run()
  const row = await env.DB.prepare('SELECT id FROM google_viewers WHERE subject_hash = ?').bind(hash).first()
  if (!Number.isSafeInteger(row?.id) || row.id <= 0) return null
  // A stable handle that older inboxes accept, with a double hyphen that
  // GitHub usernames cannot contain. Keep the display name out of the handle.
  const display = typeof name === 'string' && !name.includes('@') ? name.trim().slice(0, 80) : ''
  return { gh_id: -row.id, login: `google--${row.id}`, name: display || null, avatar: pictureOf(picture) }
}
