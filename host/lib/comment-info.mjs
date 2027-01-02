// Public pages linked from Google Auth Platform and the sign-in screen. No
// viewer cookies, provider credentials, analytics, or share IDs on these pages.
import { FONT } from './pages.mjs'

const pages = {
  comments: {
    title: 'Comments on shared prototypes',
    sections: [
      ['Review a design', 'Open the link someone shared with you to explore a prototype in your browser. You can look around without signing in.'],
      ['Leave feedback', 'Choose Sign in to comment, then continue with Google or GitHub. Write a comment about the whole design or pin it to a specific spot. Your name appears with your comment.'],
      ['Follow the conversation', 'Return to the same link to see replies and status updates. Only the person who published the prototype can manage the link. Publishing requires GitHub.'],
    ],
  },
  privacy: {
    title: 'Privacy policy for comments',
    sections: [
      ['Signing in', 'Prototype uses your identity to show who left feedback and let you manage your own comments. Google provides a unique account identifier and basic profile information. We store a hash of the identifier, a generated handle, and your display name and the address of your profile photo when available. We discard the access token. We do not request your email, contacts or files. GitHub sign-in uses your public account ID, login, name and avatar.'],
      ['What others see', 'The publisher can see your profile, when you viewed the link, which design you viewed, your comments and any pin locations. Other visitors can see your name, photo and visible comments. Photos load from Google or GitHub. The publisher can copy feedback with your name into a local project or send it to an AI coding assistant. Avoid including private information.'],
      ['Storage and retention', 'Cloudflare hosts the service. A sign-in cookie lasts up to 30 days on each share. Recent viewing activity is normally cleared after 30 days. Account records and comments can remain after a link expires. We use service logs and activity counts to operate the service and limit abuse. We do not sell Google user data or use it for advertising.'],
      ['Your choices', 'Sign out from the account menu. You can delete a new comment or withdraw it after it has been sent. This cannot remove copies the publisher already saved. You can revoke access in your Google Account. To request access, correction or deletion of stored data, contact us below.'],
    ],
  },
  terms: {
    title: 'Terms of use for comments',
    sections: [
      ['Access', 'Use a shared link only with the publisher’s permission. Sign in with your own Google or GitHub account to comment. Access to a prototype does not transfer ownership of the design.'],
      ['Your feedback', 'Only post content you have the right to share. Keep feedback relevant and respectful. Do not post confidential information, spam, or harmful content. By posting, you allow Prototype to store and display your feedback and the publisher to use it to improve the design.'],
      ['Availability', 'The publisher can hide feedback, disable a link or remove it. Links can expire and the service limits activity to prevent abuse. Keep a separate copy of anything you need. Use Report this link in the viewer to flag abuse.'],
    ],
  },
}

export function commentInfo(path) {
  const key = path.split('/').pop()
  const { title, sections } = pages[key]
  const link = (k, label) => `<a ${k === key ? 'aria-current="page"' : ''} href="/auth/${k}">${label}</a>`
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Prototype</title>${FONT}
<style>
:root{color-scheme:light dark;--bg:#fafafa;--text:#18181b;--dim:#52525b;--line:#e4e4e7}
@media(prefers-color-scheme:dark){:root{--bg:#09090b;--text:#fafafa;--dim:#b4b4bc;--line:#303034}}
body{background:var(--bg);color:var(--text);font:450 16px/1.6 'Google Sans',ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased;margin:0 auto;max-width:640px;padding:clamp(24px,6vw,64px) 24px}
header,nav{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
header,footer{font-size:14px}header{border-bottom:1px solid var(--line);padding-bottom:18px}
a{color:inherit;text-underline-offset:3px}header a{text-decoration:none}a:hover{text-decoration:underline}
header>a{font-size:18px;font-weight:600}nav a,p{color:var(--dim)}
[aria-current]{color:var(--text);font-weight:600}
h1{font-size:clamp(28px,5vw,36px);font-weight:600;line-height:1.16;margin:36px 0 28px;text-wrap:balance}
h2{font-size:18px;font-weight:600;margin:24px 0 4px}p{margin:0}
footer{margin-top:32px;border-top:1px solid var(--line);padding-top:18px}
</style></head><body>
<header><a href="/">Prototype</a><nav>${link('comments', 'Comments')}${link('privacy', 'Privacy')}${link('terms', 'Terms')}</nav></header>
<main><h1>${title}</h1>${sections.map(([heading, text]) => `<h2>${heading}</h2><p>${text}</p>`).join('')}</main>
<footer>Contact <a href="mailto:support@dananz.com">support@dananz.com</a></footer>
</body></html>`, { headers: {
    'content-type': 'text/html; charset=utf-8', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  } })
}
