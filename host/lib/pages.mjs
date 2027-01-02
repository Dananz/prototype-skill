// The few HTML pages the host writes itself. One small template, English and Hebrew, dark by the
// viewer's colour scheme, and never indexed.
const COPY = {
  isolation: { status: 409, en: ['This host cannot open the share', 'Ask the owner for a link from a host that gives each share its own address.'], he: ['המארח הזה לא יכול לפתוח את השיתוף', 'כדאי לבקש קישור ממארח שמקצה כתובת נפרדת לכל שיתוף.'] },
  removed: { status: 410, en: ['This link was removed', 'The person who shared it took it down.'], he: ['הקישור הוסר', 'מי ששיתף אותו הסיר אותו.'] },
  disabled: { status: 403, en: ['This link is turned off', 'The person who shared it turned it off for now.'], he: ['הקישור כבוי', 'מי ששיתף אותו כיבה אותו בינתיים.'] },
  notfound: { status: 404, en: ['Link not found', 'Check the address, or ask for a new link.'], he: ['הקישור לא נמצא', 'כדאי לבדוק את הכתובת או לבקש קישור חדש.'] },
  expired: { status: 410, en: ['This link has expired', 'Ask the person who shared it for a new one.'], he: ['תוקף הקישור פג', 'אפשר לבקש ממי ששיתף קישור חדש.'] },
  signin: { status: 400, en: ['Sign-in didn\'t finish', 'Go back to the link and try again.'], he: ['ההתחברות לא הושלמה', 'אפשר לחזור לקישור ולנסות שוב.'] },
  // The owner's sign-in (proto share signin, the Share popover): {login} is filled in, escaped.
  claimed: { status: 200, en: ['Signed in as {login}', 'You can close this tab.'], he: ['התחברת בתור {login}', 'אפשר לסגור את הלשונית.'] },
  // Sign-in from a Mac without a token (proto share signin, the Share popover): the client polls and
  // takes its token on its own, so the tab has nothing left to do.
  signedin: { status: 200, en: ['Signed in as @{login}', 'You can close this tab.'], he: ['התחברת בתור @{login}', 'אפשר לסגור את הלשונית.'] },
  waiting: { status: 200, en: ['Thanks, @{login}', 'Sharing opens once the maintainer approves you. You can close this tab.'], he: ['תודה, @{login}', 'השיתוף ייפתח אחרי שהמתחזק יאשר את החשבון. אפשר לסגור את הלשונית.'] },
  blocked: { status: 403, en: ['@{login} can\'t share here', 'This account was blocked on this host.'], he: ['@{login} לא יכול לשתף כאן', 'החשבון הזה נחסם במארח הזה.'] },
  cancelled: { status: 200, en: ['Sign-in cancelled', 'Nothing was signed in. You can close this tab.'], he: ['ההתחברות בוטלה', 'שום דבר לא חובר. אפשר לסגור את הלשונית.'] },
  claimfail: { status: 400, en: ['Sign-in didn\'t finish', 'The sign-in link works once, for 10 minutes. Ask for a new one and try again.'], he: ['ההתחברות לא הושלמה', 'קישור ההתחברות עובד פעם אחת, למשך 10 דקות. אפשר לבקש קישור חדש ולנסות שוב.'] },
  error: { status: 500, en: ['Something went wrong', 'Try again in a moment.'], he: ['משהו השתבש', 'כדאי לנסות שוב בעוד רגע.'] },
}

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const HEAD = {
  'content-type': 'text/html; charset=utf-8',
  'x-robots-tag': 'noindex',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "frame-ancestors 'self'",
  'x-frame-options': 'SAMEORIGIN',
  'cache-control': 'no-store',
}

// What a shared page may do (decision: the lock). Everything it loads or sends stays on its own
// origin, so a page can't post what a visitor types anywhere else; Google Fonts are the one outside
// source a prototype may use (app/share/review.mjs says so before publishing), and GitHub and Google pictures
// are the viewers' own faces. Scripts stay inline and may eval: a share is one inline module, and prototypes
// are code. Its iframes are the page itself (the full view, the device frames).
export const SHARE_CSP = [
  "default-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "img-src 'self' data: blob: https://avatars.githubusercontent.com https://lh3.googleusercontent.com",
  "media-src 'self' data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'self'",
].join('; ')

/** Prototype's font on the host's own pages, from Google Fonts as a shared page may load it. */
export const FONT = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans:wght@400..700&amp;display=swap">'

// The viewer's look (app/shell/viewer/ui.tsx): its dotted desk, and a card as its sign-in drawer.
const STYLE = `:root{color-scheme:light dark;--bg:#f4f4f5;--dot:rgb(0 0 0/.08);--fg:#18181b;--dim:#71717a;--panel:#fff;--line:#e4e4e7;--fill:rgb(24 24 27/.05);--press:rgb(24 24 27/.09)}
@media (prefers-color-scheme:dark){:root{--bg:#000;--dot:rgb(255 255 255/.06);--fg:#f4f4f5;--dim:#a1a1aa;--panel:#18181b;--line:rgb(255 255 255/.1);--fill:rgb(255 255 255/.07);--press:rgb(255 255 255/.12)}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:16px;color:var(--fg);background:var(--bg) radial-gradient(circle,var(--dot) 1px,transparent 1.2px) 0 0/16px 16px;font:450 14px/1.45 'Google Sans',ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:380px;padding:20px;border:1px solid var(--line);border-radius:24px;background:var(--panel);box-shadow:0 25px 50px -12px rgb(0 0 0/.15)}
h1{font-size:17px;font-weight:600;line-height:1.4;margin:0 0 4px;text-wrap:balance;overflow-wrap:anywhere}p{margin:0;color:var(--dim)}`

// Which page a response is, for siteRedirect: kept beside the response, never sent.
const DRAWN = new WeakMap()

export function page(kind, { lang = 'en', title, login = '', card = '' } = {}) {
  const c = COPY[kind] || COPY.error
  const [head, body] = c[lang === 'he' ? 'he' : 'en'].map(s => s.replace('{login}', () => login))
  const dir = lang === 'he' ? 'rtl' : 'ltr'
  const html = `<!doctype html><html lang="${lang === 'he' ? 'he' : 'en'}" dir="${dir}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title || head)}</title>${kind === 'isolation' ? '' : FONT}<style>${STYLE}img{display:block;width:100%;height:auto;margin-block-start:1rem}</style></head>
<body><main><h1>${esc(head)}</h1><p>${esc(body)}</p>${card ? `<img src="${esc(card)}" alt="">` : ''}</main></body></html>`
  const headers = kind === 'isolation' ? { ...HEAD, 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'" } : HEAD
  const res = new Response(html, { status: c.status, headers })
  DRAWN.set(res, { kind: COPY[kind] ? kind : 'error', lang: lang === 'he' ? 'he' : 'en', login })
  return res
}

// The pages prtype.dev's Next.js app draws itself (web/app/done, web/lib/done.ts): how a sign-in
// ended, and a link that isn't there or a failure. A share's own state (removed, turned off, expired)
// stays the host's page, here: its origin, <id>.<base>, never runs the app (decision 23).
const ON_SITE = new Set(['signin', 'claimed', 'signedin', 'waiting', 'blocked', 'cancelled', 'claimfail', 'notfound', 'error'])

/**
 * A page this host drew on its own name (BASE, the apex), turned into a 303 to the site's page for
 * it, /done/<kind>, when the site draws them (SITE_PAGES=1: setup sets it once prtype.dev's router
 * and Next.js app are in front; a host on this Mac has neither). Only what the page shows goes in the
 * address: the GitHub login (already checked as one) and the language. The cookies the page set or
 * cleared go with the redirect. Anything else comes back as it was.
 */
export function siteRedirect(req, env, res) {
  const p = DRAWN.get(res)
  if (!p || env.SITE_PAGES !== '1' || !ON_SITE.has(p.kind)) return res
  const url = new URL(req.url)
  if (url.host.toLowerCase() !== String(env.BASE || '').toLowerCase()) return res
  const to = new URL(`/done/${p.kind}`, url.origin)
  if (p.login && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(p.login)) to.searchParams.set('login', p.login)
  if (p.lang === 'he') to.searchParams.set('lang', 'he')
  const headers = new Headers({ location: to.pathname + to.search, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
  for (const c of res.headers.getSetCookie()) headers.append('set-cookie', c)
  return new Response(null, { status: 303, headers })
}

// The sign-in's last step (github.mjs confirmSignin): which device asked, as whom, and the code that
// Mac shows, then Approve or Cancel. A plain form posted to the apex; the signed token rides in it.
export function confirmPage({ device, login, words, form, action }) {
  const html = `<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Sign in on another device?</title>${FONT}<style>${STYLE}
code{display:block;margin:16px 0;padding:12px;border-radius:18px;background:var(--fill);text-align:center;font:600 24px/1.2 'Google Sans',ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.12em;color:var(--fg)}
form{display:flex;gap:8px}button{flex:1;height:48px;border:0;border-radius:18px;background:var(--fill);color:var(--fg);font:inherit;font-size:15px;font-weight:500;cursor:pointer}
button:hover{background:var(--press)}button[value=approve]{background:var(--fg);color:var(--panel)}
:focus-visible{outline:1.5px solid #0ea5e9;outline-offset:2px}</style></head>
<body><main><h1>Sign in on another device as @${esc(login)}?</h1>
<p>Approve only if you started this yourself on the device named "${esc(device)}" and it shows this same code. If someone sent you this link, cancel: approving lets them share under your GitHub name.</p>
<code data-words>${esc(words)}</code>
<form method="post" action="${esc(action)}"><input type="hidden" name="t" value="${esc(form)}">
<button name="do" value="cancel">Cancel</button>
<button name="do" value="approve">Approve</button></form>
</main></body></html>`
  return new Response(html, { status: 200, headers: HEAD })
}

// Link unfurlers read these tags and stop; browsers follow the script (which keeps the #/route of a
// deep link) or, without script, the meta refresh to the start route. Never a bare 302.
// url: the short link itself. card: the preview image's absolute URL, or none (a host without the
// site in front of it has no image to point at). The description is the message for viewers, if any.
export function ogPage({ title, owner, target, url, card, message, lang = 'en' }) {
  const he = lang === 'he'
  const description = message || (he ? `אב טיפוס מאת ${owner}` : `A prototype shared by ${owner}`)
  const script = `location.replace(${JSON.stringify(target).replace(/</g, '\\u003c')} + location.hash)`
  const image = card
    ? `<meta property="og:image" content="${esc(card)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The Prototype logo"><meta name="twitter:card" content="summary_large_image">`
    : '<meta name="twitter:card" content="summary">'
  const html = `<!doctype html><html lang="${he ? 'he' : 'en'}" dir="${he ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Prototype"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">${url ? `<meta property="og:url" content="${esc(url)}">` : ''}
${image}
<meta http-equiv="refresh" content="0;url=${esc(target)}">
<style>${STYLE}</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(description)}</p></main>
<script>${script}</script></body></html>`
  return new Response(html, { status: 200, headers: HEAD })
}

// For crawlers, a host has nothing to index: every page is a private link. Link previewers may read
// the short links and shares to show a card in a chat; never the API or sign-in.
const PREVIEWERS = ['Twitterbot', 'facebookexternalhit', 'Facebot', 'LinkedInBot', 'Slackbot', 'Slackbot-LinkExpanding', 'Discordbot', 'TelegramBot', 'WhatsApp']
export const ROBOTS = `${PREVIEWERS.map(a => `User-agent: ${a}`).join('\n')}
Disallow: /api
Disallow: /auth/
Disallow: /me

User-agent: *
Disallow: /
`
