// Levels describe the variants already made. Defaults only apply to the next directions.
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { isCurrent } from '../app/assignment.mjs'
import { VARIANT_EXTENSIONS } from '../app/numbers.mjs'
import { appOfFile, appsOf, codeTokens, filesOf, findComponents, namesFor } from './code-design.mjs'
import { docToken, docTokens, keyOf, rgba, sameValue } from './design-md.mjs'
import { designOf } from './system.mjs'

export const names = ['', 'Exact', 'Rearranged', 'Extended', 'Restyled', 'Free']
export const valid = n => Number.isInteger(n) && n >= 1 && n <= 5
export const projectFile = project => join(project, '.prototypes', 'creativity.json')
export function projectDefault(project) {
  try {
    const { level } = JSON.parse(readFileSync(projectFile(project), 'utf8'))
    if (valid(level)) return level
  } catch { /* no saved preference */ }
}

// The agent can choose a narrower or wider range with --spread. Never infer a user
// instruction from words like "bold" in sample content.
export function spread(count, ask = '') {
  const [low, high] = /\b(subtle|minor|small changes?|conservative)\b|עדין|שינוי קטן/i.test(ask) ? [1, 2]
    : /\b(bold|reinvent|radical|reimagine)\b|נועז|מהפכני/i.test(ask) ? [3, 5]
    : /\b(layouts?|flows?|rearrange)\b|פריסה|סידור/i.test(ask) ? [1, 3]
    : [1, 5]
  return Array.from({ length: count }, (_, i) => count === 1 ? Math.max(low, 2) : low + Math.round((high - low) * i / (count - 1)))
}

export function levelsFor(project, meta, added, flags, die) {
  const ids = Object.keys(added), choices = ids.filter(id => !isCurrent(added[id]))
  const requested = flags.level, plan = flags.spread === undefined ? null : String(flags.spread).split(',').map(Number)
  if (requested !== undefined && !/^[1-5]$/.test(requested)) die('--level takes one number from 1 to 5')
  if (plan && (plan.length !== choices.length || !plan.every(valid))) die('--spread takes one level (1 to 5) per alternative, in order, excluding Current')
  const explicit = requested !== undefined || plan !== null
  if (flags['new-product']) {
    if (explicit || flags.existing) die('--new-product cannot be combined with --level, --spread or --existing')
    return { newProduct: true }
  }
  if (!ids.length || (meta.newProduct && !flags.existing && !explicit)) return {}
  const apps = appsOf(project)
  const app = typeof flags.app === 'string' ? relative(project, resolve(project, flags.app)).split(sep).join('/') : meta.designApp ?? (apps.length === 1 ? apps[0] : null)
  if (app?.startsWith('..')) die('--app must be in the project')
  // A framework dependency alone says nothing about whether there is a design to follow.
  const known = explicit || flags.existing || flags.kit || flags.current || meta.levels || ids.length !== choices.length
  if (!known && (app === null || !hasDesign(project, app, apps))) return {}
  const fixed = requested !== undefined ? Number(requested) : valid(meta.defaultLevel) ? meta.defaultLevel : projectDefault(project)
  const range = plan ?? spread(choices.length, flags.ask ?? meta.ask)
  const levels = { ...meta.levels }
  for (const id of ids) {
    if (isCurrent(added[id])) levels[id] = 1
    else if (requested !== undefined || !valid(levels[id])) levels[id] = fixed ?? range[choices.indexOf(id)]
  }
  console.log('creativity: ' + ids.map(id => `${id} ${levels[id]} ${names[levels[id]]}`).join(', ') + ' (references/creativity.md)')
  return { levels, ...(meta.newProduct ? { newProduct: false } : {}), ...(app !== null ? { designApp: app } : {}) }
}

function hasDesign(project, app, apps) {
  if (designOf(project, app).docs.some(d => d.text.trim()) || codeTokens(project, app).length) return true
  return filesOf(project, ['*.tsx', '*.jsx', '*.vue', '*.svelte', '*.swift', '*.dart', '*.kt']).some(f =>
    !/(?:\.(?:test|spec|stories|d)\.|(?:^|\/)(?:tests?|__tests__|stories)\/)/i.test(f) &&
    [app, null].includes(appOfFile(apps, f)) && /(?:^|\/)(?:components|ui|views|screens)\/|\.(?:tsx|jsx|vue|svelte)$|View\.swift$/.test(f))
}

// Use the app's document values only where code has no counterpart.
function systemFor(project, app) {
  const { docs, components } = designOf(project, app)
  const tokens = new Map()
  const put = t => tokens.set(`${t.kind}/${t.name}/${t.dark}`, t)
  for (const d of docs) for (const [path, value] of Object.entries(docTokens(d.text))) {
    const t = docToken(path)
    if (t) put({ ...t, value })
  }
  for (const token of codeTokens(project, app)) put(token)
  const values = kind => [...tokens.values()].filter(t => t.kind === kind).map(t => t.value)
  const found = new Map()
  function match(name) {
    if (!found.has(name)) {
      const aliases = namesFor(name)
      const entry = components.find(c => c.status !== 'planned' && aliases.includes(keyOf(c.name)))
      found.set(name, entry ?? findComponents(project, app, name, 1)[0])
    }
    return found.get(name)
  }
  return { colors: values('color').filter(rgba), fonts: values('font'), match }
}

// Only literal values and local component definitions are evidence. A reference
// to an imported component or a token is not a reimplementation.
function inspect(source, level, { colors, fonts, match }) {
  if (!valid(level) || level === 5) return []
  const warnings = new Set()
  const text = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
  if (colors.length) for (const [value] of text.matchAll(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\([^()]+\)/gi)) {
    if (rgba(value) && !colors.some(c => sameValue('color', value, c))) warnings.add(`${value} is outside the product colors`)
  }
  if (fonts.length) for (const [, value] of text.matchAll(/(?:fontFamily\s*:\s*|font\(\s*|font-family:\s*)['"]([^'":]+)['"]/g)) {
    if (!fonts.some(f => sameValue('font', value, f))) warnings.add(`${value} is outside the product fonts`)
  }
  if (level >= 4) return [...warnings]
  // A named default export is the screen itself, not a component it created.
  const local = new Set([...text.matchAll(/\b(?:function\s+([A-Z]\w*)\s*\(|const\s+([A-Z]\w*)\s*=\s*(?:\([^)]*\)|\w+)\s*=>)/g)]
    .map(m => m[1] ?? m[2]).filter(name => new RegExp(`<${name}(?:\\s|/|>)`).test(text)))
  // A native control only suggests a rebuild if the product has its own equivalent.
  if (/<select\b/.test(text) && !local.has('Select') && match('Dropdown')) local.add('Dropdown')
  for (const name of local) {
    const hit = match(name)
    if (hit) warnings.add(`${name} may rebuild ${hit.name} (${hit.file ?? 'catalog'}). Check proto system find ${name}`)
    else if (level < 3) warnings.add(`${name} looks new. Reuse an existing component at this level`)
    else if (!new RegExp(`@new\\s+${name}\\b`).test(source)) warnings.add(`mark the new component with @new ${name}`)
  }
  return [...warnings]
}

export function checkLevels(project, dir, refs, readMeta, warn = console.warn) {
  const systems = new Map()
  for (const slug of new Set(refs.map(r => r.split('/')[0]))) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) continue
    try {
      const meta = readMeta(dir, slug)
      for (const [id, level] of Object.entries(meta?.levels ?? {})) {
        if (!valid(level) || level === 5 || !/^[A-Z]{1,2}$/.test(id) || !(refs.includes(slug) || refs.includes(`${slug}/${id}`))) continue
        const apps = meta.designApp == null ? appsOf(project) : [meta.designApp]
        if (apps.length !== 1) continue
        const app = apps[0]
        if (typeof app !== 'string' || app.split('/').includes('..')) continue
        if (!systems.has(app)) systems.set(app, systemFor(project, app))
        const file = VARIANT_EXTENSIONS.map(ext => join(dir, 'src', 'protos', slug, `${id}.${ext}`)).find(f => existsSync(f))
        if (file) for (const message of inspect(readFileSync(file, 'utf8'), level, systems.get(app))) {
          warn(`warning: ${slug}/${id} (level ${level} ${names[level]}): ${message}`)
        }
      }
    } catch (e) { warn(`warning: could not check creativity for ${slug}: ${e.message}`) }
  }
}
