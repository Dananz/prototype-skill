// The slop check `proto done` runs on a variant's files: the tells of a generated screen that can be
// read from code alone (references/unslop.md), each with its fix. A line that keeps one on purpose
// says why in a comment on it or on the line above: `// slop-ok: live status dot pulses`.
//
// Adapted from unslop by Damir Sokolovsky (https://github.com/heydamir/unslop, CC BY 4.0):
// the signs in skills/unslop/references/signs.md that a pattern can find without false alarms.

// A line without its comments. A `//` starts one only at the line's start or after a space, so a
// URL stays; `{/* … */}` goes with its braces. Returns the code and whether a block is still open.
function stripComments(line, open) {
  let out = '', i = 0, quote = ''
  while (i < line.length) {
    if (open) {
      const end = line.indexOf('*/', i)
      if (end < 0) return { code: out, open: true }
      i = end + 2
      if (line[i] === '}' && /\{\s*$/.test(out)) { out = out.replace(/\{\s*$/, ''); i++ }
      open = false
      continue
    }
    const c = line[i]
    if (quote) {
      if (c === '\\') { out += line.slice(i, i + 2); i += 2; continue }
      if (c === quote) quote = ''
      out += c; i++
      continue
    }
    if (c === '`' || ((c === '"' || c === '\'') && !/[\p{L}\p{N}]/u.test(line[i - 1] || ''))) quote = c
    else if (line.startsWith('/*', i)) { open = true; i += 2; continue }
    else if (line.startsWith('<!--', i)) { const end = line.indexOf('-->', i); if (end < 0) return { code: out, open: false }; i = end + 3; continue }
    else if (line.startsWith('//', i) && (i === 0 || /\s/.test(line[i - 1]))) break
    out += c; i++
  }
  return { code: out, open }
}

const HUES = 'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'
const COOL_GLOW = 'indigo|violet|purple|fuchsia|pink'
// An rgb(a)/hex color with a hue of its own (not a grey): channels more than 24 apart.
// A glow: no offset and a blur of 12px or more (`0 0 20px`), in a color with a hue. A 4-8px halo on
// a small light (an LED, a focus dot) is a highlight, not a glow.
const glow = s => { const m = s.match(/(?:^|[,\s_(])0(?:px)?[\s_]+0(?:px)?[\s_]+(\d+)px/); return !!m && Number(m[1]) >= 12 && colored(s) }
const colored = s => {
  const rgb = s.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/)
  const hex = s.match(/#([0-9a-f]{6})\b/i)
  const ch = rgb ? rgb.slice(1, 4).map(Number) : hex ? [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16)) : null
  return !!ch && Math.max(...ch) - Math.min(...ch) > 24
}
const SPACING = /(?<![\w-])(?:[a-z]+:)*-?(?:m[trblxyse]?|p[trblxyse]?|gap(?:-[xy])?|space-[xy])-\[(\d+(?:\.\d+)?)px\]/g
// Emoji shown as emoji: © ↔ ◀ and other text symbols are not.
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}️/u
// Words that sell instead of say (signs.md, Copy). "Unlock" and "magic" are left out: a lock app
// unlocks and a magic shop sells magic.
const HYPE = /\b(?:supercharg\w*|seamless(?:ly)?|revolutioni[sz]\w*|game[- ]chang\w*|next[- ]level|AI[- ]powered|unleash\w*)\b/i
const FAKE = /\b(?:lorem ipsum|123,456|\$?1,234,567)\b|\[X\]/i

// Shown words on a line: JSX/HTML text between tags, and quoted strings that read as prose (a
// space and a letter in them, no class-like dashes or colons on every word).
function shownText(code) {
  const out = []
  for (const m of code.matchAll(/>([^<>{}]*[\p{L}\p{N}][^<>{}]*)</gu)) out.push(m[1])
  for (const m of code.matchAll(/(["'`])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
    const s = m[2]
    if (!/\p{L}/u.test(s)) continue
    const parts = s.trim().split(/\s+/)
    if (parts.every(w => /[-:/[\]]/.test(w) || /^(?:flex|grid|block|hidden|relative|absolute|fixed|sticky|truncate|uppercase|italic|group|peer)$/.test(w))) continue
    if (parts.length < 2 && !/[!]$|\p{Extended_Pictographic}/u.test(s)) continue
    out.push(s)
  }
  // Text alone on its line, between tags on other lines.
  if (!out.length && /^\s*[^\s<>{}=;()[\]`'"][^<>{}=;()`]*\p{L}[^<>{}=;()`]*$/u.test(code) && !/=>|&&|\|\||\s[?:]\s|^\s*[\w$-]+\??:|,\s*$|!!/.test(code) && !/^\s*(?:import|export|const|let|var|return|type|interface|function|case|default|async|await)\b/.test(code)) out.push(code.trim())
  return out
}

// The signs a file shows, as { n, sign, fix, found }. `text` is the whole file; `name` its name
// (a .css file is all styles; a .ts/.js helper's strings are its shown data).
export function slopIn(name, text) {
  const hits = []
  const raw = text.split(/\r?\n/)
  const css = /\.css$/.test(name)
  let open = false
  raw.forEach((line, i) => {
    const r = stripComments(line, open)
    open = r.open
    const code = r.code
    if (!code.trim()) return
    // A sign kept on purpose: `slop-ok: <why>` on this line or the one above.
    if ([raw[i - 1] || '', line].some(l => /slop-ok:[ \t]*[^\s*/}][^*}]{2,}/.test(l))) return
    const add = (sign, fix, found) => hits.push({ n: i + 1, sign, fix, found: String(found).trim().slice(0, 60) })
    const each = (re, f) => { for (const m of code.matchAll(re)) f(m) }

    // Motion
    each(/(?<![\w-])(?:[a-z-]+:)*transition-all\b|transition(?:-property)?\s*:\s*['"]?all\b/g, m => add('transition-all', 'name the properties: transition-colors, transition-[transform,opacity]', m[0]))
    each(/(?<![\w-])(?:[a-z-]+:)*animate-(?:pulse|ping|bounce)\b/g, m => add('looping motion', 'remove, or `slop-ok:` if the thing is live', m[0]))
    each(/(?<![\w-])(?:group-)?hover:-?scale-(?:\d+|\[[^\]]+\])/g, m => add('hover scale', 'a quick color or surface change; press may scale to 0.97-0.98', m[0]))
    each(/(?<![\w-])transition-\[(?:[^\]]*[,_])?(?:width|height|top|left|right|bottom|margin[\w-]*|padding[\w-]*)(?![\w-])[^\]]*\]|transition(?:-property)?\s*:\s*['"]?(?:[^;'"]*[\s,])?(?:width|height|top|left|right|bottom|margin|padding)(?![\w-])/g, m => add('animated layout property', 'animate transform and opacity only', m[0]))

    // Surfaces and color
    if (/(?<![\w-])bg-clip-text\b|background-clip\s*:\s*['"]?text|backgroundClip\s*:\s*['"]text|WebkitBackgroundClip\s*:\s*['"]text/.test(code)) add('gradient text', 'solid text color', 'bg-clip-text')
    each(new RegExp(`(?<![\\w-])(?:[a-z-]+:)*(?:shadow|drop-shadow)-(?:${HUES})-\\d{2,3}(?:\\/\\d+)?\\b`, 'g'), m => add('colored glow', 'depth from surface steps and hairlines; neutral soft shadow on light', m[0]))
    each(/(?<![\w-])(?:[a-z-]+:)*(?:shadow|drop-shadow)-\[([^\]]+)\]/g, m => { if (glow(m[1])) add('colored glow', 'depth from surface steps and hairlines; neutral soft shadow on light', m[0]) })
    each(/(?:box-shadow|boxShadow|filter)\s*:\s*['"]?([^;'"]*)/g, m => { if (glow(m[1])) add('colored glow', 'depth from surface steps and hairlines; neutral soft shadow on light', m[0]) })
    {
      const from = code.match(new RegExp(`(?<![\\w-])from-(${COOL_GLOW})-\\d{2,3}`))
      const to = code.match(new RegExp(`(?<![\\w-])(?:via|to)-(${HUES})-\\d{2,3}`, 'g'))
      if (from && to?.some(t => !t.includes(from[1]))) add('hue gradient', 'one surface; a tone shift within one color at most', `${from[0]} … ${to[to.length - 1]}`)
    }

    // Type
    {
      const tracked = /(?<![\w-])uppercase\b/.test(code) && code.match(/(?<![\w-])tracking-(?:wider|widest|\[0?\.[1-9]\d*em\])/)
      if (tracked) add('tracked uppercase label', 'sentence case at normal tracking', tracked[0])
    }
    if (/text-transform\s*:\s*uppercase|textTransform\s*:\s*['"]uppercase/.test(code) && /letter-?spacing\s*:\s*['"]?0?\.(?:[1-9])\d*em/i.test(code)) add('tracked uppercase label', 'sentence case at normal tracking', 'uppercase + letter-spacing')

    // Spacing: off the 4px scale (2px nudges stay)
    if (!css) each(SPACING, m => { const v = Number(m[1]); if (v > 2 && v % 4 !== 0 && v % 2 !== 0) add('off-scale spacing', 'a step on the 4px scale', m[0]) })

    // Copy
    for (const t of shownText(code)) {
      if (/[\p{L}\p{N})]!+(?:\s|$|["'”)])/u.test(t)) add('exclamation mark', 'a plain statement', t)
      if (EMOJI.test(t)) add('emoji in the interface', 'a Phosphor icon, or nothing', t)
      if (HYPE.test(t)) add('hype word', 'say what it does', t.match(HYPE)[0])
      if (/^\s*welcome back\b/i.test(t)) add('greeting headline', 'the page or period as the title', t)
      if (FAKE.test(t)) add('fake-looking data', 'plausible figures from data.ts', t.match(FAKE)[0])
    }
  })
  return hits
}

// The report for `proto done`: one line per sign, at most `max`, or '' when clean.
export function slopReport(byFile, max = 20) {
  const lines = []
  for (const [file, hits] of byFile) for (const h of hits) lines.push(`  ${file}:${h.n}  ${h.sign}: ${h.found}  → ${h.fix}`)
  if (!lines.length) return ''
  return `${lines.slice(0, max).join('\n')}${lines.length > max ? `\n  … ${lines.length - max} more` : ''}`
}
