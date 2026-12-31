// What a project's own code says about its design, read only when asked: which apps it has, the
// tokens in its stylesheets, a theme.css a prototype can use without restyling the page around it,
// and the components that could be one element ("dropdown"). DESIGN.md itself is design-md.mjs.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { entries, pieces } from '../app/theme-merge.mjs'
import { rgba } from './design-md.mjs'

const slash = p => p.split(sep).join('/')
const read = f => { try { return readFileSync(f, 'utf8') } catch { return '' } }
const json = f => { try { return JSON.parse(read(f)) } catch { return null } }
const isFile = f => { try { return statSync(f).isFile() } catch { return false } }
// Discovery also runs in the dev server. Check canonical containment before reading
// manifests, design documents and imported token sheets, including linked parents.
export function inProject(project, file) {
  try { return realpathSync(file).startsWith(realpathSync(project) + sep) } catch { return false }
}
const SKIP = /(?:^|\/)(?:node_modules|dist|build|out|coverage|vendor|Pods|\.[^/]+)\//

/** The project's files (git's, new ones included, ignored ones not), as paths from its root. */
export function filesOf(project, globs = []) {
  const git = spawnSync('git', ['-C', project, 'ls-files', '-co', '--exclude-standard', '-z', '--', ...globs], { windowsHide: true, encoding: 'utf8', maxBuffer: 64 * 2 ** 20 })
  if (git.status === 0) return [...new Set(git.stdout.split('\0').filter(f => f && !SKIP.test(f)))]
  const exts = new Set(globs.map(g => extname(g))), out = []
  const walk = d => { for (const e of readdirSync(join(project, d), { withFileTypes: true })) { const f = d ? `${d}/${e.name}` : e.name; if (SKIP.test(`${f}/`)) continue; if (e.isDirectory()) walk(f); else if (!globs.length || exts.has(extname(f)) || globs.includes(f)) out.push(f) } }
  try { walk('') } catch { /* unreadable folder */ }
  return out
}

// ---------- apps ----------

const UI = ['react', 'vue', 'next', 'nuxt', 'svelte', '@sveltejs/kit', 'solid-js', '@angular/core', 'react-native', 'expo', 'preact']
const depsOf = pkg => ({ ...pkg?.dependencies, ...pkg?.devDependencies, ...pkg?.peerDependencies })

/** The packages of a monorepo, as folders from its root; empty for a project of one package. */
export function packagesOf(project) {
  const manifest = join(project, 'package.json'), workspace = join(project, 'pnpm-workspace.yaml')
  const pkg = inProject(project, manifest) && json(manifest), yaml = inProject(project, workspace) ? read(workspace) : ''
  const listed = Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages ?? []
  const block = yaml.match(/^packages:[^\n]*\n((?:[ \t]*(?:-[^\n]*|#[^\n]*)?\n?)*)/m)?.[1] ?? ''
  const globs = [...listed, ...[...block.matchAll(/^\s*-\s*["']?([^"'\n#]+?)["']?\s*(?:#.*)?$/gm)].map(m => m[1])].map(g => String(g).replace(/^\.\//, '').replace(/\/$/, ''))
  const out = new Set()
  const add = d => { if (!slash(d).split('/').includes('..') && inProject(project, join(project, d, 'package.json'))) out.add(d) }
  for (const g of globs.filter(g => !g.startsWith('!'))) {
    if (!g.includes('*')) { add(g); continue }
    const at = g.slice(0, g.indexOf('*')).replace(/\/$/, '')
    const walk = (d, deep) => { try { for (const e of readdirSync(join(project, d), { withFileTypes: true })) if (e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.')) { const sub = d ? `${d}/${e.name}` : e.name; add(sub); if (deep) walk(sub, deep) } } catch { /* no such folder */ } }
    if (!at || inProject(project, join(project, at))) walk(at, g.includes('**'))
  }
  return [...out].sort()
}

/**
 * The project's apps, each with a DESIGN.md of its own: '' (the root) for a project of one package.
 * In a monorepo, every package that draws UI and that no other package depends on; the ones others
 * depend on (packages/ui) are libraries, whose components belong to the apps that use them.
 */
export function appsOf(project) {
  const dirs = packagesOf(project)
  if (!dirs.length) return ['']
  const pkgs = dirs.map(d => ({ d, pkg: json(join(project, d, 'package.json')) }))
  const used = new Set(pkgs.flatMap(p => Object.keys(depsOf(p.pkg))))
  const apps = pkgs.filter(p => UI.some(u => u in depsOf(p.pkg)) && !used.has(p.pkg?.name)).map(p => p.d)
  return apps.length ? apps : ['']
}

/** The app a project file belongs to: the deepest one around it, null for a shared package's. */
export const appOfFile = (apps, file) => apps.filter(a => !a || file.startsWith(`${a}/`)).sort((a, b) => b.length - a.length)[0] ?? null

// ---------- tokens ----------

const JS_TOKENS = /(?:^|\/)(?:theme|tokens|design-tokens|colou?rs|palette|spacing|typography|radius|radii)\.(?:ts|js|mjs|json)$/i
const TW_CONFIG = /^tailwind\.config\.(?:ts|js|mjs|cjs)$/i
const IGNORE_STYLE = /(?:^|\/)(?:stories|storybook|__tests__|tests?|e2e|examples?|docs)\//i
const HAS_VARS = /(?:@theme\b|:root\b|\.dark\b)[^{]*\{[^}]*--[\w-]+\s*:/
const HAS_SCSS_VARS = /(?:^\s*\$[\w-]+\s*:|(?:@theme\b|:root\b|\.dark\b)[^{]*\{[^}]*--[\w-]+\s*:)/m

/** The files an app's tokens are in: its Tailwind entry (plus any CSS token files imported outside it
 *  and tailwind.config for Tailwind 3), SCSS token sheets, plain CSS with custom properties, or a
 *  theme written in JS/TS (React Native). */
export function tokenFiles(project, app) {
  const mine = f => !app || f.startsWith(`${app}/`), others = app ? [] : packagesOf(project)
  const depth = (a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)
  // Git walks only the app's own folder when every pattern starts with it.
  const within = globs => filesOf(project, globs.map(g => app ? `${app.replace(/[*?[\]\\]/g, '\\$&')}/${g}` : g))
  const keepStyle = (f, ext) => f.endsWith(`.${ext}`) && mine(f) && !others.some(o => f.startsWith(`${o}/`)) && !new RegExp(`\\.(?:module|min)\\.${ext}$`).test(f) && !IGNORE_STYLE.test(f) && inProject(project, join(project, f))
  const styles = within(['*.css', '*.scss'])
  const css = styles.filter(f => keepStyle(f, 'css')).sort(depth).slice(0, 200).map(f => [f, read(join(project, f))])
  const scss = styles.filter(f => keepStyle(f, 'scss')).sort(depth).slice(0, 100).map(f => [f, read(join(project, f))])
  const plainCss = css.filter(([, t]) => HAS_VARS.test(t)).map(([f]) => f)
  const plainScss = scss.filter(([, t]) => HAS_SCSS_VARS.test(t)).map(([f]) => f)
  const twConfig = ['ts', 'js', 'mjs', 'cjs'].flatMap(e => [...(app ? [`${app}/tailwind.config.${e}`] : []), `tailwind.config.${e}`]).find(f => inProject(project, join(project, f)) && isFile(join(project, f)))
  const entry = css.find(([, t]) => /@import\s+["']tailwindcss["'/]|@tailwind\s+base/.test(t))
  if (entry) {
    const root = realpathSync(project)
    const imported = new Set(sheets(project, [entry[0]]).list.map(s => slash(relative(root, s.file))))
    const extraCss = plainCss.filter(f => f !== entry[0] && !imported.has(f))
    const needsTw = twConfig && /@tailwind\b|@config\b/.test(entry[1])
    return [...extraCss, entry[0], ...plainScss, ...(needsTw ? [twConfig] : [])]
  }
  if (plainCss.length || plainScss.length || twConfig) return [...plainCss, ...plainScss, ...(twConfig ? [twConfig] : [])]
  return within(['*.ts', '*.js', '*.mjs', '*.json']).filter(f => mine(f) && JS_TOKENS.test(f) && inProject(project, join(project, f))).sort(depth).slice(0, 8)
}

// Where a stylesheet's @import leads: a file of the project (followed), a package's, or nothing.
function cssImport(project, from, spec) {
  if (/^(?:https?:)?\/\//.test(spec)) return { url: spec }
  if (spec.startsWith('/')) return { file: null }
  if (/^\.{1,2}\//.test(spec) || isFile(resolve(dirname(from), spec)) || isFile(`${resolve(dirname(from), spec)}.css`)) {
    const f = resolve(dirname(from), spec)
    return { file: isFile(f) ? f : isFile(`${f}.css`) ? `${f}.css` : null }
  }
  const name = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/'), sub = spec.slice(name.length)
  for (let d = dirname(from); ; d = dirname(d)) {
    const home = join(d, 'node_modules', name)
    if (existsSync(home)) {
      const pkg = json(join(home, 'package.json')) ?? {}, exp = pkg.exports?.[sub ? `.${sub}` : '.']
      const at = [typeof exp === 'string' ? exp : exp?.style ?? exp?.default ?? exp?.import, !sub && pkg.style, sub && `.${sub}`, sub && `.${sub}.css`, !sub && 'index.css'].find(p => typeof p === 'string' && p.endsWith('.css') && isFile(join(home, p)))
      return { file: at ? realpathSync(join(home, at)) : null }
    }
    if (d === dirname(d) || d === project) return { file: null }
  }
}

/** A stylesheet and what it imports from the project, as [{ file, pieces }], each once, imports first. */
function sheets(project, files) {
  const out = [], seen = new Set(), outside = [], notes = [], root = realpathSync(project)
  const visit = f => {
    if (seen.has(f) || !inProject(root, f)) return
    seen.add(f)
    const list = pieces(read(f))
    for (const p of list) {
      const spec = p.kind === 'stmt' && p.text.match(/^@import\s+(?:url\()?\s*["']?([^"')\s;]+)/)?.[1]
      if (!spec || /^tailwindcss(?:\/|$)/.test(spec)) continue
      const hit = cssImport(root, f, spec)
      if (hit.url) outside.push(hit.url)
      else if (!hit.file) notes.push(`@import "${spec}" was not found, so it is left out`)
      else if (!hit.file.includes(`${sep}node_modules${sep}`) && !relative(root, hit.file).startsWith('..')) visit(hit.file)
      else if (/reset|normalize|preflight/.test(hit.file)) notes.push(`@import "${spec}" restyles every element, so it is left out`)
      else outside.push(hit.file)
    }
    out.push({ file: f, pieces: list })
  }
  for (const f of files) visit(join(root, f))
  return { list: out, outside, notes, root }
}

const LIGHT = /^(?:(?:html\s+)?body|html|:root|:host|:root\s+body|(?::root|html)?(?:\.light|\[data-(?:theme|mode|color-scheme)=["']?light["']?\])(?:\s*>?\s*body)?)$/
const DARK = /^(?:(?::root|html|body)?(?:\.dark|\[data-(?:theme|mode|color-scheme)=["']?dark["']?\])(?:\s*>?\s*body)?)$/
const DARK_PREFIX = /^(?:(?::root|html|body)?(?:\.dark|\[data-(?:theme|mode|color-scheme)=["']?dark["']?\]))\s*(?:>\s*)?(.+)$/
const inside = p => p.text.slice(p.text.indexOf('{') + 1, p.text.lastIndexOf('}'))
const head = p => p.text.slice(0, p.text.indexOf('{')).trim()
const selectors = h => { const out = []; let depth = 0, at = ''; for (const c of h) { if (c === '(') depth++; if (c === ')') depth--; if (c === ',' && !depth) { out.push(at.trim()); at = '' } else at += c } return [...out, at.trim()].filter(Boolean) }
const prefersDark = h => /^@media[^{]*prefers-color-scheme:\s*dark/.test(h)

const kebab = s => s.replace(/([a-z\d])([A-Z])/g, '$1-$2').replace(/[._\s/]+/g, '-').toLowerCase()
// A custom property (or a path in a theme object) as the format's kinds name it.
function tokenOf(name, value) {
  const n = kebab(name.replace(/^--/, ''))
  const as = (kind, re) => { const m = n.match(re); return m ? { kind, name: m[1] || 'default' } : null }
  const color = rgba(value)
  if (color) return as('color', /^(?:colou?rs?|palette)-(.+)$/) ?? { kind: 'color', name: n }
  return as('radius', /^(?:border-)?(?:radius|radii|rounded)(?:-(.+))?$/) ?? as('spacing', /^(?:spacing|space)(?:-(.+))?$/)
    ?? as('font', /^(?:font-family|font-families|fonts?)-(?!weight|size)(.+)$/) ?? (/^[\d.]+(?:px|rem|em)$|\(/.test(value) ? as('text', /^(?:text|font-sizes?)-(?!.*--)(.+)$/) : null)
}

// Slice the balanced `theme: { ... }` block out of a tailwind.config.* so `content`, `plugins` etc. stay out.
function balancedBlock(src, start) {
  let depth = 0, quote = ''
  for (let i = start; i < src.length; i++) {
    const c = src[i]
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue }
    if (c === '{') depth++
    else if (c === '}' && --depth === 0) return src.slice(start, i + 1)
  }
  return src.slice(start)
}

const SKIP_OBJ_KEYS = /^(?:content|plugins|darkMode|safelist|prefix|important|corePlugins|presets|screens)$/i
function objectTokens(text, file) {
  let src = text.replace(/\/\*[\s\S]*?\*\/|(?<![:"'\w])\/\/.*$/gm, '')
  if (TW_CONFIG.test(basename(file))) {
    const m = src.match(/\btheme\s*:\s*\{/)
    if (!m) return []
    src = balancedBlock(src, m.index + m[0].length - 1)
  }
  const out = [], path = []
  const re = /(?:(?:const|let|var)\s+(\w+)[^=;{]*=\s*(?:[\w.]+\(\s*)?\{)|(?:["']?([\w$-]+)["']?\s*:\s*(?:(\{)|\[([^\]]*)\]|(["'`])((?:(?!\5).)*)\5|(-?[\d.]+)(?=\s*[,}\n])))|(\{)|(\})/g
  for (const m of src.matchAll(re)) {
    if (m[9]) { path.pop(); continue }
    if (m[1] || m[8] || m[3]) { path.push(m[1] ?? m[2] ?? ''); continue }
    const full = [...path, m[2]].filter(Boolean)
    if (full.some(p => SKIP_OBJ_KEYS.test(p))) continue
    const dark = full.some(p => /^dark/i.test(p))
    const parts = full.filter(p => !/^(?:light|dark)(?:colors?|theme|mode)?$|^(?:theme|extend|tokens|default)$/i.test(p))
    if (!parts.length) continue
    const group = parts.join('-')
    let value
    if (m[4] !== undefined) {
      const items = [...m[4].matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)].map(x => x[2])
      if (!items.length) continue
      value = /font/i.test(group) ? items.join(', ') : items[0]
    } else value = m[6] ?? (/spac|radi|round|size|text/i.test(group) ? `${m[7]}px` : m[7])
    const t = tokenOf(group, value)
    if (t) out.push({ ...t, dark, value, as: full.join('.'), file })
  }
  return out
}

function scssTokens(text, file) {
  const src = text.replace(/\/\*[\s\S]*?\*\/|(?<![:"'\w])\/\/.*$/gm, ''), vars = [], out = []
  for (const m of src.matchAll(/^\s*(\$[\w-]+)\s*:\s*([^;\n]+?)(?:\s*!(?:default|global))*\s*;/gm)) {
    vars.push({ name: m[1], value: m[2].trim() })
  }
  const resolveVar = (v, depth = 0) => v.replace(/\$[\w-]+/g, ref => {
    const hit = depth < 8 && vars.findLast(x => x.name === ref)
    return hit && hit.value !== v ? resolveVar(hit.value, depth + 1) : ref
  })
  for (const r of vars) {
    const v = resolveVar(r.value), rawName = r.name.slice(1)
    const dark = /(?:^|-)dark(?:$|-)/i.test(rawName)
    const cleanName = dark ? rawName.replace(/(?:^|-)dark(?=-|$)/ig, '').replace(/^-+|-+$/g, '') || rawName : rawName
    const t = tokenOf(cleanName, v)
    if (t) out.push({ ...t, dark, value: v, as: r.name, file })
  }
  return out
}

/** An app's tokens as its code has them: [{ kind, name, dark, value, as, file }], var()s followed. */
export function codeTokens(project, app, files = tokenFiles(project, app)) {
  const css = files.filter(f => /\.(?:css|scss)$/.test(f)), { list, root } = sheets(project, css), raw = []
  const take = (items, file, dark) => {
    for (const p of items) {
      if (p.kind === 'stmt') continue
      const h = p.kind === 'theme' ? '@theme' : head(p), body = p.kind === 'theme' ? p.body : inside(p)
      if (/^@(?:layer|media|supports)\b/.test(h)) { if (!/^@media/.test(h) || prefersDark(h)) take(pieces(body), file, dark || prefersDark(h)); continue }
      const sel = selectors(h), isDark = sel.length > 0 && sel.every(s => DARK.test(s))
      if (!/^@theme\b/.test(h) && !isDark && !sel.some(s => LIGHT.test(s))) continue
      for (const [name, value] of entries(body)) if (name.startsWith('--') && !name.includes('*')) raw.push({ name, value, dark: dark || isDark, file: slash(relative(root, file)) })
    }
  }
  for (const s of list) take(s.pieces, s.file, false)
  const value = (v, dark, depth = 0) => v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (all, n, fallback) => {
    const hit = depth < 8 && ((dark && raw.findLast(r => r.name === n && r.dark)) || raw.findLast(r => r.name === n && !r.dark))
    return hit && hit.value !== v ? value(hit.value, dark, depth + 1) : fallback?.trim() || all
  })
  const darkNames = new Set(raw.filter(r => r.dark).map(r => r.name))
  const refsDark = v => [...v.matchAll(/var\(\s*(--[\w-]+)/g)].some(m => darkNames.has(m[1]))
  const byKey = new Map()
  const add = t => byKey.set(`${t.kind}/${t.name}/${t.dark}`, t)
  for (const r of raw) {
    const v = value(r.value, r.dark), t = tokenOf(r.name, v)
    if (t) add({ ...t, dark: r.dark, value: v, as: r.name, file: r.file })
    // A light @theme/:root alias referencing a var() with a .dark override yields a dark token too.
    if (!r.dark && refsDark(r.value)) {
      const dv = value(r.value, true), dt = tokenOf(r.name, dv)
      if (dt && dv !== v) add({ ...dt, dark: true, value: dv, as: r.name, file: r.file })
    }
  }
  for (const f of files) {
    if (f.endsWith('.scss')) scssTokens(read(join(project, f)), f).forEach(add)
    else if (!f.endsWith('.css')) objectTokens(read(join(project, f)), f).forEach(add)
  }
  return [...byKey.values()]
}

// ---------- a theme for prototypes ----------

// Sizes and scrolling of the page itself: the prototype's stage has its own.
const PAGE = /^(?:(?:min-|max-)?(?:height|width)|overflow|position|margin|padding|scroll|overscroll|inset)/
// What reaches a popup too (it opens on <body>, outside the design): type and color, not a background.
const INHERITED = /^(?:--|font|color$|line-height|letter-spacing|word-spacing|text-|-webkit-font|-moz-osx|direction)/

/**
 * An app's stylesheets as a theme.css. Importing them as they are restyles the page around the
 * designs, whose buttons, body and Tailwind values they set too. So: new token names go in @theme and
 * :root; a value for a name Tailwind already has, and every rule on elements, goes on a class (`cls`)
 * that a design puts on its root, and on the popups that design opens on <body>.
 * dir: the folder the theme is written to. defaults: the names Tailwind's own theme sets.
 */
export function themeCss({ project, files, dir, cls, defaults }) {
  const cssFiles = files.filter(f => f.endsWith('.css'))
  const extraFiles = files.filter(f => f.endsWith('.scss') || TW_CONFIG.test(basename(f)))
  const hasTwConfig = extraFiles.some(f => TW_CONFIG.test(basename(f)))
  const { list, outside, notes, root } = sheets(project, cssFiles)
  dir = join(root, relative(project, dir)) // the sheets are named by their real path, so this is too
  const imports = outside.map(f => /^(?:https?:)?\/\//.test(f) ? `@import url(${JSON.stringify(f)});` : `@import ${JSON.stringify(slash(relative(dir, f)))};`)
  const theme = [], inline = [], keep = [], base = [], names = new Set()
  const design = `:where(.${cls})`, popups = `:where(.${cls}, body:has(.${cls}) > :not(#app, [data-proto-ui], script, style))`
  // Tailwind derives p-8, h-8, etc. from --spacing without listing --spacing-8 in its theme.
  // A numeric token would override that scale. Keep the product value on the design and its popups.
  const spacing = n => /^--spacing-(\d+(?:\.\d+)?)$/.exec(n.replace(/_|\\\./g, '.'))?.[1]
  const shell = n => defaults.has(n) || spacing(n) != null || /^--(?:proto|tw|desk|tree|pill|dock|stage|tip)(?:-|$)/.test(n)
  // A class keeps the layer it was in, so utilities still go over it; what goes in base is in that one.
  const unlayered = wrap => wrap.filter(w => !w.startsWith('@layer'))
  const wrapped = (text, wrap) => wrap.reduceRight((t, w) => `${w} {\n${t}\n}`, text)
  const urls = (text, file) => text.replace(/url\(\s*(["']?)(\.{1,2}\/[^"')]+)\1\s*\)/g, (_, quote, p) => `url("${slash(relative(dir, resolve(dirname(file), p)))}")`)
  const block = (sel, lines) => `${sel} { ${lines.join(' ')} }`
  // :root, html, body and their dark forms: names to the page, the rest to the design's class.
  const onRoot = (body, dark, wrap, file) => {
    const global = [], own = [], paint = []
    for (const p of pieces(body)) {
      if (p.kind !== 'stmt') { if (p.kind === 'rule') walk([p], file, wrap, dark); continue }
      const text = urls(p.text.replace(/;$/, ''), file), name = text.slice(0, text.indexOf(':')).trim()
      if (text.startsWith('@apply')) paint.push(`${text};`)
      else if (name.startsWith('--')) { names.add(name); (shell(name) ? own : global).push(`${text};`) }
      else if (!PAGE.test(name)) (INHERITED.test(name) ? own : paint).push(`${text};`)
    }
    const at = sel => dark ? `.dark ${sel}` : sel
    if (global.length) keep.push(wrapped(block(dark ? '.dark' : ':root', global), wrap))
    if (own.length) base.push(wrapped(block(at(popups), own), unlayered(wrap)))
    if (paint.length) base.push(wrapped(block(at(design), paint), unlayered(wrap)))
  }
  const walk = (items, file, wrap, dark = false) => {
    for (const p of items) {
      const isTheme = p.kind === 'theme' || (p.kind === 'rule' && /^@theme\b/.test(head(p)))
      if (isTheme) {
        const own = [], into = p.inline || /\binline\b/.test(p.kind === 'theme' ? '' : head(p)) ? inline : theme
        for (const [name, value] of entries(p.kind === 'theme' ? p.body : inside(p))) {
          if (!name.startsWith('--')) into.push(`  ${value}`)
          else if (name.includes('*')) notes.push(`${name}: ${value} would clear the page's own values, so it is left out`)
          else if (defaults.has(name) && name.startsWith('--breakpoint-')) notes.push(`${name} (${value}) is a breakpoint the page uses too: write min-[${value}]: instead`)
          else { names.add(name); if (shell(name)) own.push(`${name}: ${value};`); else into.push(`  ${name}: ${value};`) }
        }
        if (own.length) base.push(block(popups, own))
        continue
      }
      if (p.kind === 'stmt') {
        if (/^@(?:config|plugin)\b/.test(p.text)) { if (!hasTwConfig || !/^@config\b/.test(p.text)) notes.push(`${p.text.replace(/;$/, '')} is not read: add the names you need from it to @theme`) }
        else if (/^@tailwind\b/.test(p.text)) { if (/base/.test(p.text) && !hasTwConfig) notes.push('this is Tailwind 3, whose names are in tailwind.config: add the ones you need to @theme') }
        else if (/^@custom-variant\s+(?!dark\b)/.test(p.text)) keep.push(p.text)
        continue
      }
      const h = head(p)
      if (/^@plugin\b/.test(h)) { notes.push(`${h} is not read: add the names you need from it to @theme`); continue }
      if (/^@custom-variant\s+dark\b/.test(h)) continue
      if (prefersDark(h)) { walk(pieces(inside(p)), file, wrap, true); continue }
      if (/^@(?:layer|media|supports|container)\b/.test(h)) { walk(pieces(inside(p)), file, [...wrap, h], dark); continue }
      if (h.startsWith('@')) { keep.push(wrapped(urls(p.text, file), wrap)); continue }
      const all = selectors(h), light = all.filter(s => LIGHT.test(s)), night = all.filter(s => DARK.test(s)), rest = all.filter(s => !LIGHT.test(s) && !DARK.test(s))
      if (light.length) onRoot(inside(p), dark, wrap, file)
      else if (night.length) onRoot(inside(p), true, wrap, file)
      if (!rest.length) continue
      const body = urls(inside(p), file).trim(), named = [], tags = []
      for (const s of rest) {
        const dm = !dark && s.match(DARK_PREFIX)
        const isDarkSel = dark || !!dm
        const inner = (dm ? dm[1] : s).replace(/^(?:html|body|:root)\s*(?:>\s*)?/, '').trim()
        const pre = isDarkSel ? '.dark ' : ''
        if (/^[.#[]/.test(inner)) named.push(`${pre}${inner}`)
        else tags.push(`${pre}${popups} ${inner}`)
      }
      if (named.length) keep.push(wrapped(`${named.join(', ')} { ${body} }`, wrap))
      if (tags.length) base.push(wrapped(`${tags.join(', ')} { ${body} }`, unlayered(wrap)))
    }
  }
  for (const s of list) walk(s.pieces, s.file, [])
  if (extraFiles.length) {
    const extraTokens = codeTokens(project, '', extraFiles), ownLight = [], darkGlobal = [], darkOwn = []
    for (const t of extraTokens) {
      const prop = t.kind === 'radius' && t.name === 'default' ? '--radius' : `--${t.kind}-${t.name}`
      if (!t.dark && names.has(prop)) continue
      names.add(prop)
      const line = `${prop}: ${t.value};`
      if (t.dark) (shell(prop) ? darkOwn : darkGlobal).push(line)
      else if (shell(prop)) ownLight.push(line)
      else theme.push(`  ${line}`)
    }
    if (ownLight.length) base.push(block(popups, ownLight))
    if (darkGlobal.length) keep.push(block('.dark', darkGlobal))
    if (darkOwn.length) base.push(block(`.dark ${popups}`, darkOwn))
  }
  // Register a non-inline default so utilities read the scoped variable even for @theme inline.
  for (const name of names) {
    const step = spacing(name)
    if (step != null && !defaults.has(name)) theme.push(`  ${name}: calc(var(--spacing) * ${step});`)
  }
  const sources = [...list.map(s => slash(relative(root, s.file))), ...extraFiles]
  const css = [
    `/* Read from ${sources.join(', ')} (proto system theme: ${cls}). Written again by that command. */`,
    [...new Set(imports)].join('\n'),
    theme.length && `@theme {\n${theme.join('\n')}\n}`, inline.length && `@theme inline {\n${inline.join('\n')}\n}`,
    ...keep, base.length && `@layer base {\n${base.join('\n')}\n}`,
  ].filter(Boolean).join('\n\n') + '\n'
  return { css, notes: [...new Set(notes)], names: names.size, hasBase: base.length > 0 }
}

// ---------- components ----------

const COMPONENT = /\.(?:tsx|jsx|vue|svelte|swift|kt|dart)$/
const NOT_ONE = /(?:\.(?:test|spec|stories|story|d)\.|(?:^|\/)(?:__\w+__|tests?|stories|e2e)\/)/i
// The names one element goes by: any of them finds the others.
const ALSO = [
  ['dropdown', 'select', 'combobox', 'listbox', 'picker', 'autocomplete'],
  ['menu', 'dropdown-menu', 'context-menu', 'popover-menu', 'action-menu'],
  ['modal', 'dialog', 'alert-dialog', 'popup', 'lightbox'], ['drawer', 'sheet', 'bottom-sheet', 'side-panel'],
  ['tooltip', 'hint', 'popover'], ['toast', 'snackbar', 'notification', 'sonner', 'alert', 'banner'],
  ['input', 'text-field', 'textfield', 'textbox', 'text-input', 'field', 'textarea', 'search'], ['checkbox', 'check'], ['radio', 'radio-group', 'segmented', 'segmented-control'],
  ['switch', 'toggle'], ['tabs', 'tab-bar', 'tab'], ['button', 'btn', 'icon-button', 'cta'], ['card', 'tile', 'panel'], ['badge', 'tag', 'chip', 'pill', 'label'],
  ['table', 'data-table', 'data-grid', 'grid'], ['avatar', 'profile-picture'], ['spinner', 'loader', 'loading', 'progress', 'skeleton'],
  ['nav', 'navbar', 'navigation', 'header', 'top-bar', 'sidebar', 'side-nav'], ['date-picker', 'calendar', 'datepicker'], ['slider', 'range'], ['accordion', 'collapsible', 'disclosure'], ['empty-state', 'empty', 'placeholder'],
]
const flat = s => kebab(s).replace(/[^a-z\d]+/g, '')
/** What to look for when someone says `word`: it, its other names, singular too. */
export function namesFor(word) {
  const w = flat(word), one = w.replace(/(?<=\w{3})s$/, ''), row = ALSO.filter(r => r.some(x => [w, one].includes(flat(x))))
  return [...new Set([w, one, ...row.flat().map(flat)])]
}

const PROPS = /(?:interface\s+\w*Props\b[^{]*|type\s+\w*Props\b[^={]*=\s*(?:[^{;]*&\s*)?|defineProps\s*<\s*)\{([\s\S]*?)\n?\s*\}\s*(?:$|[;>)&\n])/m
/** What a component's file offers: its exported components (the default one marked) and its props. */
export function aboutComponent(file) {
  const text = read(file).replace(/\/\*[\s\S]*?\*\//g, ''), ext = extname(file), own = basename(file, ext) === 'index' ? basename(dirname(file)) : basename(file, ext)
  const props = (text.match(PROPS)?.[1] ?? '').split(/[;\n]|,(?![^<(]*[>)])/).map(l => l.match(/^\s*(?:readonly\s+)?["']?([\w-]+)["']?\??\s*:/)?.[1]).filter(Boolean)
  const pascal = kebab(own).split('-').map(w => w[0]?.toUpperCase() + w.slice(1)).join('')
  if (/\.(?:vue|svelte)$/.test(file)) return { exports: [{ name: pascal, default: true }], props }
  if (ext === '.swift') return { exports: [...text.matchAll(/\bstruct\s+(\w+)[^{]*:\s*[^{]*\bView\b/g)].map(m => ({ name: m[1] })), props: [...text.matchAll(/^\s+(?:let|var|@Binding\s+var)\s+(\w+)\s*:/gm)].map(m => m[1]).filter(p => p !== 'body').slice(0, 10) }
  if (ext === '.kt') return { exports: [...text.matchAll(/@Composable[\s\S]{0,200}?\bfun\s+(\w+)/g)].map(m => ({ name: m[1] })), props }
  if (ext === '.dart') return { exports: [...text.matchAll(/\bclass\s+(\w+)\s+extends\s+\w*Widget\b/g)].map(m => ({ name: m[1] })), props }
  const found = new Map()
  for (const m of text.matchAll(/export\s+(default\s+)?(?:async\s+)?(?:function|const|class)\s+([A-Z]\w*)/g)) found.set(m[2], { name: m[2], ...(m[1] ? { default: true } : {}) })
  for (const m of text.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(',')) { const [from, as = from] = part.replace(/\btype\s+\w+/, '').trim().split(/\s+as\s+/); if (as === 'default') found.set(from, { name: from, default: true }); else if (/^[A-Z]\w*$/.test(as)) found.set(as, { name: as }) }
  const def = text.match(/export\s+default\s+(?:(?:React\.)?(?:memo|forwardRef|observer)\s*\(\s*)?([A-Z]\w*)?/)
  if (def && ![...found.values()].some(e => e.default)) found.set(def[1] ?? pascal, { name: def[1] ?? pascal, default: true })
  return { exports: [...found.values()], props }
}

/**
 * The project's components that could be this element, best first: files named for it, then files
 * that export something named for it. Only this element is looked for, in the app's own files and the
 * shared packages', never another app's.
 */
export function findComponents(project, app, word, limit = 6) {
  const names = namesFor(word), apps = appsOf(project), exts = ['tsx', 'jsx', 'vue', 'svelte', 'swift', 'kt', 'dart'].map(e => `*.${e}`)
  const mine = f => COMPONENT.test(f) && !NOT_ONE.test(f) && [app, null].includes(appOfFile(apps, f))
  const nameOf = f => { const b = basename(f, extname(f)); return flat(b === 'index' ? basename(dirname(f)) : b) }
  const score = n => { const i = names.indexOf(n); return i >= 0 ? 100 - i : names.some(x => x.length > 3 && (n.startsWith(x) || n.endsWith(x))) ? 40 : 0 }
  const hits = new Map(filesOf(project, exts).filter(mine).map(f => [f, score(nameOf(f))]).filter(([, s]) => s))
  const words = names.filter(n => n.length > 3)
  if (words.length) {
    const grep = spawnSync('git', ['-C', project, 'grep', '-liE', '--untracked', `(function|const|class|struct|fun) +(\\w*(${words.join('|')}))\\b`, '--', ...exts], { windowsHide: true, encoding: 'utf8' })
    for (const f of (grep.stdout || '').split('\n').filter(f => f && !SKIP.test(f) && mine(f))) {
      if (hits.has(f)) continue
      const best = Math.max(0, ...aboutComponent(join(project, f)).exports.map(e => score(flat(e.name))))
      if (best) hits.set(f, best / 2)
    }
  }
  return [...hits].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).slice(0, limit).map(([file]) => {
    const about = aboutComponent(join(project, file)), main = [...about.exports].sort((a, b) => score(flat(b.name)) - score(flat(a.name)))[0]
    if (!main) return null
    const uses = spawnSync('git', ['-C', project, 'grep', '-lw', main.name, '--', ...exts], { windowsHide: true, encoding: 'utf8' }).stdout?.split('\n').filter(f => f && f !== file).length ?? 0
    return { file, name: main.name, default: !!main.default, exports: about.exports.map(e => e.name), props: about.props, uses }
  }).filter(Boolean)
}
