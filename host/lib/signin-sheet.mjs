// Sign in, on the shared page itself: a drawer on a phone, a card by the button on a wide screen,
// with Google and GitHub. The host puts it on every share it serves (withSignIn), because a
// published page is a frozen copy: its own button may only know GitHub, and would leave the page.
// It draws in a shadow root with its own styles, so neither the prototype's CSS nor the viewer's age
// matters; the materials are the viewer's (app/shell/viewer/ui.tsx) and the phone drawer's (app/shell/sheet.ts).

// Google's mark is from @iconify-json/logos (CC0); the rest are Phosphor's own files.
const ICONS = {
  google: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 256 262"><path fill="#4285f4" d="M255.878 133.451c0-10.734-.871-18.567-2.756-26.69H130.55v48.448h71.947c-1.45 12.04-9.283 30.172-26.69 42.356l-.244 1.622l38.755 30.023l2.685.268c24.659-22.774 38.875-56.282 38.875-96.027"/><path fill="#34a853" d="M130.55 261.1c35.248 0 64.839-11.605 86.453-31.622l-41.196-31.913c-11.024 7.688-25.82 13.055-45.257 13.055c-34.523 0-63.824-22.773-74.269-54.25l-1.531.13l-40.298 31.187l-.527 1.465C35.393 231.798 79.49 261.1 130.55 261.1"/><path fill="#fbbc05" d="M56.281 156.37c-2.756-8.123-4.351-16.827-4.351-25.82c0-8.994 1.595-17.697 4.206-25.82l-.073-1.73L15.26 71.312l-1.335.635C5.077 89.644 0 109.517 0 130.55s5.077 40.905 13.925 58.602z"/><path fill="#eb4335" d="M130.55 50.479c24.514 0 41.05 10.589 50.479 19.438l36.844-35.974C195.245 12.91 165.798 0 130.55 0C79.49 0 35.393 29.301 13.925 71.947l42.211 32.783c10.59-31.477 39.891-54.251 74.414-54.251"/></svg>',
  github: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><path d="M216,104v8a56.06,56.06,0,0,1-48.44,55.47A39.8,39.8,0,0,1,176,192v40a8,8,0,0,1-8,8H104a8,8,0,0,1-8-8V216H72a40,40,0,0,1-40-40A24,24,0,0,0,8,152a8,8,0,0,1,0-16,40,40,0,0,1,40,40,24,24,0,0,0,24,24H96v-8a39.8,39.8,0,0,1,8.44-24.53A56.06,56.06,0,0,1,56,112v-8a58.14,58.14,0,0,1,7.69-28.32A59.78,59.78,0,0,1,69.07,28,8,8,0,0,1,76,24a59.75,59.75,0,0,1,48,24h24a59.75,59.75,0,0,1,48-24,8,8,0,0,1,6.93,4,59.74,59.74,0,0,1,5.37,47.68A58,58,0,0,1,216,104Z"/></svg>',
  warn: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm-8,56a8,8,0,0,1,16,0v56a8,8,0,0,1-16,0Zm8,104a12,12,0,1,1,12-12A12,12,0,0,1,128,184Z"/></svg>',
  user: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24ZM74.08,197.5a64,64,0,0,1,107.84,0,87.83,87.83,0,0,1-107.84,0ZM96,120a32,32,0,1,1,32,32A32,32,0,0,1,96,120Zm97.76,66.41a79.66,79.66,0,0,0-36.06-28.75,48,48,0,1,0-59.4,0,79.66,79.66,0,0,0-36.06,28.75,88,88,0,1,1,131.52,0Z"/></svg>',
  close: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><path d="M205.66,194.34a8,8,0,0,1-11.32,11.32L128,139.31,61.66,205.66a8,8,0,0,1-11.32-11.32L116.69,128,50.34,61.66A8,8,0,0,1,61.66,50.34L128,116.69l66.34-66.35a8,8,0,0,1,11.32,11.32L139.31,128Z"/></svg>',
  wait: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><path d="M236,128a108,108,0,0,1-216,0c0-42.52,24.73-81.34,63-98.9A12,12,0,1,1,93,50.91C63.24,64.57,44,94.83,44,128a84,84,0,0,0,168,0c0-33.17-19.24-63.43-49-77.09A12,12,0,1,1,173,29.1C211.27,46.66,236,85.48,236,128Z"/></svg>',
}

const STYLE = `
:host{all:initial}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
dialog{--ink:#18181b;--dim:#71717a;--panel:#fff;--line:#e4e4e7;--fill:rgb(24 24 27/.05);--press:rgb(24 24 27/.09);--grip:#d4d4d8;--shade:.3;
position:fixed;margin:0;border:0;padding:0;max-width:none;max-height:none;color:var(--ink);background:var(--panel);outline:none;overflow:visible;
font:450 13px/1.4 'Google Sans','Google Sans Variable',ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
dialog.dark{--ink:#f4f4f5;--dim:#a1a1aa;--panel:#18181b;--line:rgb(255 255 255/.1);--fill:rgb(255 255 255/.07);--press:rgb(255 255 255/.12);--grip:#3f3f46;--shade:.6}
button,a{font:inherit;color:inherit;text-decoration:none}
svg{display:block;width:100%;height:100%}
.head{display:flex;align-items:center;justify-content:space-between;gap:8px}
h2{margin:0;font-size:15px;font-weight:600;line-height:1.4}
p{margin:0;color:var(--dim);line-height:1.45}
.bad{display:flex;align-items:center;gap:6px;color:#e11d48;margin-top:10px}.dark .bad{color:#fda4af}
.bad i{width:16px;height:16px;flex:none}
.x{display:grid;place-items:center;flex:none;border:0;background:none;color:var(--dim);cursor:pointer;padding:0}
.x svg{width:16px;height:16px}
.go{display:flex;align-items:center;justify-content:center;gap:10px;background:var(--fill);font-weight:500;transition:background-color .15s}
.go i{width:18px;height:18px;flex:none}
.go:active{background:var(--press)}
.go[aria-busy=true] i{animation:turn .8s linear infinite}
.busy .go{pointer-events:none}.busy .go:not([aria-busy=true]){opacity:.5}
@keyframes turn{to{rotate:360deg}}
.law{display:flex;justify-content:center;gap:16px;font-size:12px;color:var(--dim)}
.law a{padding:6px 2px}
@media(hover:hover){.go:hover{background:var(--press)}.x:hover{background:var(--fill);color:var(--ink)}.law a:hover{color:var(--ink)}}
:focus-visible{outline:1.5px solid #0ea5e9;outline-offset:-1.5px}
dialog:focus-visible{outline:none}
@media(max-width:639.98px){
dialog{inset:auto 0 -48px;width:100%;border-radius:24px 24px 0 0;padding:8px 16px calc(12px + env(safe-area-inset-bottom,0px) + 48px);box-shadow:0 25px 50px -12px rgb(0 0 0/.3);
translate:0 var(--y,0);transition:translate .45s cubic-bezier(.32,.72,0,1);touch-action:none;user-select:none;-webkit-user-select:none}
dialog::backdrop{background:#000;opacity:var(--shade);transition:opacity .45s cubic-bezier(.32,.72,0,1)}
dialog.out{translate:0 calc(100% - 46px)}dialog.out::backdrop{opacity:0}
dialog.drag{transition:none}
.grip{width:40px;height:4px;margin:0 auto 4px;border-radius:9px;background:var(--grip)}
.head{padding-inline-start:4px}h2{font-size:17px}
p{padding-inline:4px;font-size:14px}
.x{width:36px;height:36px;border-radius:50%;margin-inline-end:-6px}
.go{height:48px;border-radius:18px;font-size:15px;margin-top:8px}p+.go{margin-top:16px}
.law{margin-top:10px}
}
@media(min-width:640px){
dialog{width:320px;border:1px solid var(--line);border-radius:16px;padding:16px;box-shadow:0 25px 50px -12px rgb(0 0 0/.25);transition:opacity .15s,scale .15s}
dialog::backdrop{background:transparent}
dialog.out{opacity:0;scale:.95}
.grip{display:none}
.head{margin-top:-6px}h2{font-size:14px}
.x{width:32px;height:32px;border-radius:8px;margin-inline-end:-8px}
.go{height:40px;border-radius:12px;margin-top:8px}p+.go{margin-top:14px}
.law{margin-top:8px;margin-bottom:-6px}
}
@media(prefers-reduced-motion:reduce){dialog,dialog::backdrop{transition:none}.go[aria-busy=true] i{animation-duration:2s}}
`

const WORDS = {
  en: { dir: 'ltr', title: 'Sign in to comment', short: 'Sign in', about: 'Your name will appear beside your comments.', google: 'Sign in with Google', github: 'Sign in with GitHub', failed: 'Sign-in didn’t finish. Try again.', close: 'Close', privacy: 'Privacy', terms: 'Terms' },
  he: { dir: 'rtl', title: 'התחברות כדי להגיב', short: 'התחברות', about: 'השם שלך יופיע לצד התגובות שלך.', google: 'התחברות עם Google', github: 'התחברות עם GitHub', failed: 'ההתחברות לא הושלמה. אפשר לנסות שוב.', close: 'סגור', privacy: 'פרטיות', terms: 'תנאי שימוש' },
}

// The page's script, as text: the deploy's bundler rewrites functions, and its helpers aren't on the page.
const CODE = String.raw`
const LINK = 'a[href*="/_in/start?"]'
const W = () => WORDS[document.documentElement.lang] || WORDS.en
const make = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e }
let box = null, from = null

// An older page's buttons name GitHub alone: the same words and icon as today's.
function rename() {
  for (const a of document.querySelectorAll(LINK)) {
    const row = a.hasAttribute('data-comment-signin'), words = a.querySelector(':scope > span:last-child')?.firstChild
    const old = /GitHub/.test(a.getAttribute('aria-label') || '') || (words?.nodeType === 3 && /GitHub/.test(words.nodeValue))
    if (!old) continue
    if (a.hasAttribute('aria-label')) a.setAttribute('aria-label', W().short)
    if (words?.nodeType === 3 && words.nodeValue.trim()) words.nodeValue = row ? W().title : W().short
    const icon = a.querySelector(':scope > span[aria-hidden]')
    if (icon) icon.innerHTML = ICONS.user
  }
}
let due = 0
new MutationObserver(() => { due ||= requestAnimationFrame(() => { due = 0; rename() }) }).observe(document.documentElement, { childList: true, subtree: true })

function close() {
  const d = box
  if (!d || d.classList.contains('out')) return
  d.classList.remove('drag')
  d.style.removeProperty('--y')
  d.classList.add('out')
  setTimeout(() => {
    d.close()
    d.getRootNode().host.remove()
    if (box === d) box = null
    if (from?.isConnected) from.focus({ preventScroll: true })
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : innerWidth < 640 ? 400 : 150)
}

// On a wide screen the card opens by its button: under it, or over it near the foot of the window.
function place(d) {
  d.style.inset = ''
  if (innerWidth < 640) return
  const w = d.offsetWidth, h = d.offsetHeight
  if (!from?.isConnected) { d.style.inset = (innerHeight - h) / 2 + 'px auto auto ' + (innerWidth - w) / 2 + 'px'; return }
  const b = from.getBoundingClientRect(), up = b.bottom + 8 + h > innerHeight
  const x = b.width > w ? b.left + (b.width - w) / 2 : b.left < innerWidth / 2 ? b.left : b.right - w
  d.style.inset = Math.max(8, up ? b.top - 8 - h : b.bottom + 8) + 'px auto auto ' + Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'
  d.style.transformOrigin = up ? 'bottom' : 'top'
}

// The backdrop's events come to the dialog itself, past its edges.
function outside(d, e) {
  const r = d.getBoundingClientRect()
  return e.target === d && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)
}

// A phone's drawer follows the finger down and closes past a third of its height, or on a flick.
function drag(d) {
  let g = null, moved = false
  d.addEventListener('pointerdown', e => {
    moved = false
    if (innerWidth < 640 && e.isPrimary && e.button === 0 && !outside(d, e)) g = { y: e.clientY, at: e.clientY, t: e.timeStamp, v: 0 }
  })
  d.addEventListener('pointermove', e => {
    if (!g || !e.isPrimary) return
    const by = e.clientY - g.y
    if (!moved && Math.abs(by) < 6) return
    if (!moved) { moved = true; g.y = e.clientY; d.setPointerCapture(e.pointerId); d.classList.add('drag'); return }
    g.v = (e.clientY - g.at) / Math.max(1, e.timeStamp - g.t)
    g.at = e.clientY; g.t = e.timeStamp
    d.style.setProperty('--y', (by > 0 ? by : -Math.min(24, Math.sqrt(-by))) + 'px')
  })
  const end = e => {
    if (!g) return
    const by = e.clientY - g.y, v = e.timeStamp - g.t > 80 ? 0 : g.v
    g = null
    if (!moved) return
    d.classList.remove('drag')
    if (e.type === 'pointerup' && (by > d.offsetHeight / 3 || (by > 0 && v > .5))) close()
    else d.style.removeProperty('--y')
  }
  d.addEventListener('pointerup', end)
  d.addEventListener('pointercancel', end)
  // A drag that began on a button isn't a press of it.
  d.addEventListener('click', e => { if (moved) { moved = false; e.preventDefault(); e.stopImmediatePropagation() } }, true)
}

function open(a, failed) {
  if (box) return
  const w = W(), host = make('div'), root = host.attachShadow({ mode: 'open' }), d = make('dialog', 'out')
  from = a
  // The button's own address, when there is one: it names the screen in view.
  const back = (a && new URL(a.href).searchParams.get('back')) || location.pathname + location.search + location.hash
  host.dataset.signinSheet = ''
  d.dir = w.dir
  d.tabIndex = -1
  d.classList.toggle('dark', document.documentElement.classList.contains('dark'))
  d.setAttribute('aria-labelledby', 'title')
  const head = make('div', 'head'), h = make('h2'), x = make('button', 'x', ICONS.close), p = make('p'), law = make('div', 'law')
  h.id = 'title'
  h.textContent = w.title
  x.type = 'button'
  x.setAttribute('aria-label', w.close)
  x.onclick = close
  p.textContent = w.about
  head.append(h, x)
  const ways = ['google', 'github'].map(id => {
    const b = make('a', 'go', '<i aria-hidden="true">' + ICONS[id] + '</i>')
    b.dataset.provider = id
    b.href = '/_in/start?provider=' + id + '&back=' + encodeURIComponent(back)
    b.draggable = false
    b.append(w[id])
    b.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return
      d.classList.add('busy')
      b.setAttribute('aria-busy', 'true')
      b.firstChild.innerHTML = ICONS.wait
    })
    return b
  })
  for (const id of ['privacy', 'terms']) {
    const l = make('a')
    l.href = APEX + '/auth/' + id
    l.target = '_blank'
    l.rel = 'noopener noreferrer'
    l.draggable = false
    l.textContent = w[id]
    law.append(l)
  }
  const bad = failed ? [make('p', 'bad', '<i aria-hidden="true">' + ICONS.warn + '</i>')] : []
  bad[0]?.setAttribute('role', 'alert')
  bad[0]?.append(w.failed)
  d.append(make('div', 'grip'), head, p, ...bad, ...ways, law)
  root.append(make('style', '', STYLE), d)
  drag(d)
  d.addEventListener('cancel', e => { e.preventDefault(); close() })
  d.addEventListener('click', e => { if (outside(d, e)) close() })
  document.body.append(host)
  box = d
  d.showModal()
  d.focus({ preventScroll: true })
  place(d)
  d.getBoundingClientRect()
  d.classList.remove('out')
}

document.addEventListener('click', e => {
  const a = e.target.closest?.(LINK)
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return
  e.preventDefault()
  open(a)
})
// While it is open its keys are its own: Esc closes it and not the design behind it.
addEventListener('keydown', e => {
  if (!box) return
  e.stopImmediatePropagation()
  if (e.key === 'Escape') { e.preventDefault(); close() }
}, true)
addEventListener('resize', () => { if (box) place(box) })
// Back from the provider's page, the browser may show this one as it was left.
addEventListener('pageshow', e => { if (e.persisted && box) { box.getRootNode().host.remove(); box = null } })

// The host sends the viewer back to open it: for a button pressed before this script was here, or
// when a sign-in didn't finish.
const url = new URL(location.href)
if (url.searchParams.has('signin')) {
  const failed = url.searchParams.get('signin') === 'failed'
  url.searchParams.delete('signin')
  history.replaceState(history.state, '', url.pathname + url.search + url.hash)
  addEventListener('DOMContentLoaded', () => open(null, failed))
}
`

/** The script at <share origin>/_in/signin.js. apex: where the privacy and terms pages are. */
export const signInScript = apex => `(() => {
const ICONS = ${JSON.stringify(ICONS)}, WORDS = ${JSON.stringify(WORDS)}, STYLE = ${JSON.stringify(STYLE)}, APEX = ${JSON.stringify(apex)}
${CODE}})()
`

// What goes before the page. Its own doctype after this one is ignored, and its <html> tag's
// attributes land on the one the script tag opened. Deferred: it runs before the page's module.
const TAG = new TextEncoder().encode('<!doctype html><script src="/_in/signin.js" defer></script>')

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n })
const crc32 = bytes => { let c = -1; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0 }

// The CRC of two runs of bytes from each one's own (zlib's crc32_combine): the first is carried over
// the second's length by squaring the matrix of one zero bit.
function crcJoin(a, b, length) {
  const times = (m, v) => { let s = 0; for (let i = 0; v; v >>>= 1, i++) if (v & 1) s ^= m[i]; return s }
  const square = m => m.map(v => times(m, v))
  let m = [0xedb88320, ...Array.from({ length: 31 }, (_, i) => 2 ** i)]
  m = square(square(square(m))) // one zero byte
  for (let n = length; n; n = Math.floor(n / 2), m = square(m)) if (n % 2) a = times(m, a)
  return (a ^ b) >>> 0
}

/**
 * The gzipped page with the drawer's script before it, without unpacking it (a Worker has 10 ms of
 * CPU on the free plan): the tag goes in as a stored block ahead of the page's own blocks, and the
 * trailer is worked out from the old one. A gzip whose header has extra fields is served as it is.
 */
export function withSignIn(gz) {
  const page = new Uint8Array(gz)
  if (page.length < 18 || page[2] !== 8 || page[3] !== 0) return gz
  const old = new DataView(page.buffer, page.byteOffset + page.length - 8, 8)
  const n = TAG.length, out = new Uint8Array(page.length + 5 + n), end = new DataView(out.buffer, out.length - 8)
  out.set(page.subarray(0, 10))
  out.set([0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255], 10)
  out.set(TAG, 15)
  out.set(page.subarray(10), 15 + n)
  const size = old.getUint32(4, true)
  end.setUint32(0, crcJoin(crc32(TAG), old.getUint32(0, true), size), true)
  end.setUint32(4, size + n, true)
  return out
}
