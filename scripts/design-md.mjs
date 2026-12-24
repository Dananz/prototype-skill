// DESIGN.md (github.com/google-labs-code/design.md, docs/spec.md, version alpha), read and written
// here with no dependency on its package: the tokens in its YAML, and a catalog of the product's
// components kept as entries of its Components section. A product can have several documents that are
// read as one (the repository's, then the local one in .prototypes/), so everything works on text and
// a list of documents. Nothing here throws on what a real file holds (`clamp()`, `0`, `50%`, a section
// of its own): what isn't understood is left as it is.
import { isAbsolute, join, relative, sep } from 'node:path'

const slash = p => p.split(sep).join('/')
export const STATUSES = ['existing', 'planned']

// ---------- tokens ----------

const unquote = v => {
  const q = v.match(/^(["'])((?:\\.|(?!\1).)*)\1(?:\s+#.*)?$/)
  if (q) return q[2]
  // An unquoted `#1a1c1e` is a comment to YAML and a color to whoever wrote it.
  return v.startsWith('#') ? v.split(/\s/)[0] : v.replace(/\s+#.*$/, '').trim()
}

/** The maps and plain values of a YAML block, nested by indentation: all the format's tokens use. */
export function yamlMap(text) {
  const root = Object.create(null), stack = [{ indent: -1, map: root }]
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*(?:#|- |-$)/.test(line)) continue
    const m = line.match(/^(\s*)(?:"([^"]+)"|'([^']+)'|([^\s:#][^:]*?))\s*:(?:\s+(.*))?$/)
    if (!m) continue
    const indent = m[1].replace(/\t/g, '  ').length, key = m[2] ?? m[3] ?? m[4], value = (m[5] ?? '').trim()
    while (stack.at(-1).indent >= indent) stack.pop()
    const map = stack.at(-1).map
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    if (value && !/^#(?:\s|$)/.test(value)) map[key] = unquote(value)
    else stack.push({ indent, map: map[key] = Object.create(null) })
  }
  return root
}

const GROUPS = ['colors', 'typography', 'rounded', 'spacing', 'motion', 'components']
const mergeObj = (dst, src) => {
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && dst[k] && typeof dst[k] === 'object') mergeObj(dst[k], v)
    else if (dst[k] === undefined) dst[k] = v
  }
}
/** Every token of a document as { path: value }, dotted as the format's references name them. */
export function docTokens(text) {
  const tree = Object.create(null)
  const take = map => {
    for (const g of GROUPS) if (map[g] && typeof map[g] === 'object') {
      if (!tree[g]) tree[g] = Object.create(null)
      mergeObj(tree[g], map[g])
    }
  }
  const front = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (front) take(yamlMap(front[1]))
  for (const [, body] of text.matchAll(/^```ya?ml[^\n]*\n([\s\S]*?)^```/gm)) take(yamlMap(body.replace(/^---\s*$/gm, '')))
  const flat = {}
  const walk = (map, path) => { for (const [k, v] of Object.entries(map)) typeof v === 'object' ? walk(v, [...path, k]) : flat[[...path, k].join('.')] = v }
  walk(tree, [])
  // {colors.primary} is that token's value; a loop, or a name nobody has, stays as written.
  const resolve = (v, depth = 0) => { const ref = v.match(/^\{([\w.-]+)\}$/); return ref && depth < 8 && typeof flat[ref[1]] === 'string' ? resolve(flat[ref[1]], depth + 1) : v }
  return Object.fromEntries(Object.entries(flat).map(([k, v]) => [k, resolve(v)]))
}

// ---------- the catalog ----------

// Lines of the document's `## Components`, as [first, after the last]; null when it has none. A
// heading inside a fenced block is text.
function componentsAt(lines) {
  let fence = false, from = -1
  for (const [i, line] of lines.entries()) {
    if (/^\s*(?:```|~~~)/.test(line)) fence = !fence
    if (fence || !/^##\s/.test(line)) continue
    if (from >= 0) return [from, i]
    if (/^##\s+Components\s*$/i.test(line)) from = i + 1
  }
  return from < 0 ? null : [from, lines.length]
}

const FIELDS = { export: 'export', use: 'use', props: 'props', prototypes: 'how', copy: 'copy', status: 'status', from: 'from' }
const code = v => v.replace(/^`([^`]*)`$/, '$1')

/**
 * The components a document lists. An entry is `- **Name**: \`@src/ui/Name.tsx\`` with its facts as
 * nested bullets; the format's own example (a name, a file, then prose) reads as one too.
 * base: the folder `@` paths are from (the app's), project: the one plain paths are from.
 */
export function docComponents(text, { base, project }) {
  const lines = text.split(/\r?\n/), at = componentsAt(lines), out = []
  if (!at) return out
  let entry = null
  for (let i = at[0]; i < at[1]; i++) {
    const head = lines[i].match(/^[-*]\s+\*\*([^*]+?):?\*\*:?\s*(.*)$/)
    if (head) {
      const ref = [...head[2].matchAll(/`([^`]+)`/g)].map(m => m[1]).find(s => /^(?:@[^\s]+\.\w+|[^\s@]+\.\w+|[^\s@]*\/[^\s]+\.\w+)(?:#\S+)?$/.test(s))
      entry = { name: head[1].trim() }
      if (ref) {
        const path = ref.replace(/^@/, '').replace(/#\S+$/, '')
        const file = slash(relative(project, join(ref.startsWith('@') ? base : project, path)))
        // One that leads out of the project is nobody's component to read.
        if (!isAbsolute(path) && !file.startsWith('..')) entry.file = file
      }
      const said = head[2].replace(/`[^`]+`/, '').replace(/^[\s\u2192\u2013\u2014:>-]+/, '').trim()
      if (said) entry.use = said
      out.push(entry)
    } else if (entry) {
      const field = lines[i].match(/^\s+[-*]\s+(\w+):\s*(.+)$/), key = field && FIELDS[field[1].toLowerCase()]
      if (key === 'how') { const [how, ...why] = field[2].split(/:\s*/); entry.how = how.trim() === 'copied' ? 'copied' : 'imported'; if (why.length) entry.why = why.join(': ').trim() }
      else if (key === 'status') { const s = field[2].trim().toLowerCase(); if (STATUSES.includes(s)) entry.status = s }
      else if (key) entry[key] = ['export', 'copy', 'from'].includes(key) ? code(field[2].trim()) : field[2].trim()
      else if (/^\S/.test(lines[i])) entry = null
    }
  }
  return out
}

export const keyOf = name => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** One entry as the Components section holds it. shared: without what only this machine has. */
export function entryText(e, { base, project, shared = false }) {
  const inApp = slash(relative(base, join(project, e.file ?? '')))
  const one = v => String(v).replace(/\s+/g, ' ').trim()
  return [
    `- **${one(e.name)}**${e.file ? `: \`${inApp.startsWith('..') ? e.file : `@${inApp}`}\`` : ''}`,
    e.export && `  - Export: \`${one(e.export)}\``,
    e.use && `  - Use: ${one(e.use)}`,
    e.props && `  - Props: ${one(e.props)}`,
    e.how && `  - Prototypes: ${e.how === 'copied' ? `copied${e.why ? `: ${one(e.why)}` : ''}` : 'imported'}`,
    e.copy && !shared && `  - Copy: \`${one(e.copy)}\``,
    e.status && `  - Status: ${e.status}`,
    e.from && !shared && `  - From: \`${one(e.from)}\``,
  ].filter(Boolean).join('\n')
}

/**
 * Several documents' components as one list, later documents over earlier ones, fact by fact: a
 * local entry can add its copy or correct a path without repeating the rest. A planned component
 * (a prototype's own, not built yet) never hides one that exists.
 * docs: [{ where, components }], the repository's first.
 */
export function mergeCatalog(docs) {
  const all = new Map()
  for (const { where, components } of docs) for (const e of components) {
    const key = keyOf(e.name), was = all.get(key)
    if (was && was.status !== 'planned' && e.status === 'planned') continue
    const base = was && (was.status !== 'planned' || e.status === 'planned') ? was : {}
    all.set(key, { ...base, ...e, in: [...(base.in ?? []), where] })
  }
  return [...all.values()].map(e => ({ ...e, status: e.status ?? 'existing', how: e.how ?? 'imported' }))
}

/** The document with these entries in its Components section: ones it has are replaced in place, the
 *  rest go at the section's end, and every other line stays exactly as it was. */
export function withEntries(text, entries, opts) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  for (const e of entries) {
    const lines = text.split(eol), block = entryText(e, opts).split('\n'), at = componentsAt(lines)
    if (!at) { text = `${text.replace(/\s+$/, '')}${eol}${eol}## Components${eol}${eol}${block.join(eol)}${eol}`; continue }
    const span = entrySpan(lines, at, e.name)
    if (span) lines.splice(span[0], span[1] - span[0], ...block)
    else {
      let end = at[1]
      while (end > at[0] && !lines[end - 1].trim()) end--
      const list = end > at[0] && /^(?:[-*]|\s)/.test(lines[end - 1])
      lines.splice(end, 0, ...(list ? [] : ['']), ...block, ...(end === lines.length ? [''] : []))
    }
    text = lines.join(eol)
  }
  return text
}

function entrySpan(lines, [from, to], name) {
  for (let i = from; i < to; i++) {
    const head = lines[i].match(/^[-*]\s+\*\*([^*]+?):?\*\*/)
    if (!head || keyOf(head[1]) !== keyOf(name)) continue
    let end = i + 1
    while (end < to && /^\s+\S/.test(lines[end])) end++
    return [i, end]
  }
  return null
}

/** The document without that component; null when it isn't there. */
export function withoutEntry(text, name) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n', lines = text.split(eol), at = componentsAt(lines), span = at && entrySpan(lines, at, name)
  if (!span) return null
  lines.splice(span[0], span[1] - span[0])
  return lines.join(eol)
}

// ---------- against the code ----------

const NAMED = { white: [255, 255, 255], black: [0, 0, 0], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255] }
const num = (s, whole = 1) => s === 'none' ? 0 : s.endsWith('%') ? parseFloat(s) / 100 * whole : parseFloat(s)
/** A CSS color as [r, g, b, a]; null for what this can't work out (color-mix, a var() of its own). */
export function rgba(value) {
  const v = String(value).trim().toLowerCase()
  if (v === 'transparent') return [0, 0, 0, 0]
  if (Object.hasOwn(NAMED, v)) return [...NAMED[v], 1]
  const hex = v.match(/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/)?.[1]
  if (hex) { const h = hex.length < 5 ? [...hex].map(c => c + c).join('') : hex; return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1) }
  const fn = v.match(/^(rgba?|hsla?|oklch|oklab)\(([^()]+)\)$/)
  if (!fn) return null
  const p = fn[2].split(/[\s,/]+/).filter(Boolean)
  if (p.length < 3 || p.some(x => x !== 'none' && !/^[+-]?[\d.]+(?:e[+-]?\d+)?(?:%|deg)?$/.test(x))) return null
  const a = p[3] === undefined ? 1 : num(p[3])
  if (fn[1].startsWith('rgb')) return [...p.slice(0, 3).map(x => num(x, 255)), a]
  if (fn[1].startsWith('hsl')) {
    const [h, s, l] = [num(p[0]), num(p[1].endsWith('%') ? p[1] : `${p[1]}%`), num(p[2].endsWith('%') ? p[2] : `${p[2]}%`)]
    const f = n => { const k = ((n + h / 30) % 12 + 12) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) }
    return [f(0), f(8), f(4), a]
  }
  const L = num(p[0]), [A, B] = fn[1] === 'oklab' ? [num(p[1], 0.4), num(p[2], 0.4)] : [num(p[1], 0.4) * Math.cos(num(p[2]) * Math.PI / 180), num(p[1], 0.4) * Math.sin(num(p[2]) * Math.PI / 180)]
  const [l, m, s] = [L + 0.3963377774 * A + 0.2158037573 * B, L - 0.1055613458 * A - 0.0638541728 * B, L - 0.0894841775 * A - 1.291485548 * B].map(x => x ** 3)
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .map(c => 255 * Math.max(0, Math.min(1, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))).concat(a)
}

const px = v => { const m = String(v).trim().match(/^([+-]?[\d.]+)(px|rem|em)?$/); return !m || (!m[2] && +m[1] !== 0) ? null : +m[1] * (m[2] === 'px' || !m[2] ? 1 : 16) }
const family = v => String(v).split(',')[0].replace(/["']/g, '').trim().toLowerCase()

/** Whether two values of a token are the same thing written differently (#fff and white, 1rem and 16px). */
export function sameValue(kind, a, b) {
  if (kind === 'color') { const [x, y] = [rgba(a), rgba(b)]; if (x && y) return x.every((c, i) => Math.abs(c - y[i]) <= (i === 3 ? 0.01 : 1.5)) }
  if (kind === 'font') return family(a) === family(b)
  const [x, y] = [px(a), px(b)]
  if (x !== null && y !== null) return Math.abs(x - y) < 0.01
  const flat = v => String(v).toLowerCase().replace(/\s+/g, '')
  return flat(a) === flat(b)
}

const kebab = s => s.replace(/([a-z\d])([A-Z])/g, '$1-$2').replace(/[._\s/]+/g, '-').toLowerCase()
/** What a DESIGN.md token is called in code: { kind, name, dark }; null for one with no counterpart. */
export function docToken(path) {
  const parts = path.split('.'), group = parts.shift()
  if (group === 'typography') {
    const kind = { fontFamily: 'font', fontSize: 'text' }[parts.pop()]
    return kind && parts.length ? { kind, name: kebab(parts.join('-')), dark: false } : null
  }
  const kind = { colors: 'color', rounded: 'radius', spacing: 'spacing' }[group]
  if (!kind || !parts.length) return null
  const mode = parts.length > 1 && /^(?:light|dark)$/.test(parts[0]) ? parts.shift() : 'light'
  return { kind, name: kebab(parts.join('-')), dark: mode === 'dark' }
}

/**
 * Where a document says something else than the code, one line each. The code wins; the document is
 * never edited for it. tokens: codeTokens()' list; exists: whether a project file is there.
 */
export function conflicts({ text, label, tokens, components, exists }) {
  const out = []
  for (const [path, value] of Object.entries(docTokens(text))) {
    const t = docToken(path), hit = t && tokens.find(c => c.kind === t.kind && c.name === t.name && !!c.dark === t.dark)
    if (hit && !sameValue(t.kind, value, hit.value)) out.push(`${path} is ${value} in ${label} and ${hit.value} in the code (${hit.as}, ${hit.file}): use the code's`)
  }
  for (const e of components) if (e.file && e.status !== 'planned' && !exists(e.file)) out.push(`${e.name} is ${e.file} in ${label}, and that file is gone: look for it again (proto system find ${e.name})`)
  return out
}

// ---------- writing a new one ----------

const VALID = { color: v => !!rgba(v), radius: v => /^[\d.]+(?:px|em|rem)$/.test(v), spacing: v => /^[\d.]+(?:px|em|rem)$/.test(v), text: v => /^[\d.]+(?:px|em|rem)$/.test(v), font: v => !!v && !/var\(/.test(v) }
const q = v => JSON.stringify(String(v))

/** Front matter for a new document, its tokens read off the code. A value the format can't hold
 *  (clamp(), 50%) is left out: the code still has it. */
export function frontMatter(name, tokens = []) {
  const ok = tokens.filter(t => VALID[t.kind]?.(t.value)), of = kind => ok.filter(t => t.kind === kind)
  const lines = ['---', 'version: alpha', `name: ${q(name)}`]
  const colors = of('color'), dark = colors.filter(t => t.dark)
  const light = colors.filter(t => !t.dark && !(dark.length && t.name === 'dark'))
  if (light.length || dark.length) lines.push('colors:', ...light.map(t => `  ${t.name}: ${q(t.value)}`), ...(dark.length ? ['  dark:', ...dark.map(t => `    ${t.name}: ${q(t.value)}`)] : []))
  const type = new Map()
  for (const t of [...of('font'), ...of('text')]) if (!t.dark) type.set(t.name, { ...type.get(t.name), [t.kind === 'font' ? 'fontFamily' : 'fontSize']: t.value })
  if (type.size) lines.push('typography:', ...[...type].flatMap(([n, v]) => [`  ${n}:`, ...Object.entries(v).map(([k, x]) => `    ${k}: ${q(x)}`)]))
  for (const [kind, group] of [['radius', 'rounded'], ['spacing', 'spacing']]) { const list = of(kind).filter(t => !t.dark); if (list.length) lines.push(`${group}:`, ...list.map(t => `  ${t.name}: ${q(t.value)}`)) }
  return [...lines, '---', ''].join('\n')
}

export const KIT_NOTES = 'From the design kit'
/** An old kit's design-system.md as a section of a document: its headings one level down, without the
 *  prompts nobody filled in. */
export function kitSection(name, text, prompts = []) {
  const blank = new Set(prompts), lines = text.replace(/\r\n/g, '\n').split('\n').filter(l => !blank.has(l.trim()))
  if (/^#\s/.test(lines[0])) lines.shift()
  let fence = false
  const down = lines.map(l => { if (/^\s*(?:```|~~~)/.test(l)) fence = !fence; return !fence && /^#{1,5}\s/.test(l) ? `${l.startsWith('# ') ? '##' : '#'}${l}` : l })
  // A heading with nothing under it was only the template's.
  const kept = down.filter((l, i) => { if (!/^###\s/.test(l)) return true; const next = down.slice(i + 1).find(x => x.trim()); return !!next && !/^###\s/.test(next) })
  return `## ${KIT_NOTES} "${name}"\n\n${kept.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}

/** A document split for sharing: what the repository gets, and what stays on this machine (the notes
 *  of a design kit, planned components, and where a copy is). */
export function splitForShare(text, components, opts) {
  const lines = text.replace(/\r\n/g, '\n').split('\n'), local = [], repo = []
  let mine = false, fence = false
  for (const l of lines) {
    if (/^\s*(?:```|~~~)/.test(l)) fence = !fence
    if (!fence && /^##\s/.test(l)) mine = l.startsWith(`## ${KIT_NOTES}`)
    ;(mine ? local : repo).push(l)
  }
  let out = repo.join('\n').replace(/<!-- local[\s\S]*?-->\n*/, '')
  for (const e of components) if (e.status === 'planned') out = withoutEntry(out, e.name) ?? out
  return { repo: withEntries(out, components.filter(e => e.status !== 'planned'), { ...opts, shared: true }), notes: local.join('\n').trim() }
}
