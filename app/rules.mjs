// Local design instructions. Each scope owns its Markdown. Resolve parents on read so
// a later correction follows a new version without editing any of its descendants.
import { existsSync, lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { numberOf, VARIANT_EXTENSIONS } from './numbers.mjs'

export const PROJECT = '_project'
export const phases = { always: 'Always', build: 'Build only' }
const routePattern = /^[a-z0-9][a-z0-9-]*(?:\/[A-Z]{1,2})?$/
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }) }
const valid = route => typeof route === 'string' && routePattern.test(route)
const meta = (app, slug) => {
  const file = join(app, 'src/protos', slug, 'meta.ts')
  if (!existsSync(file)) return null
  return JSON.parse(readFileSync(file, 'utf8').replace(/^[\s\S]*?export default\s*/, '').replace(/;?\s*$/, ''))
}

export function checkScope(app, scope) {
  if (scope === PROJECT) return
  if (!valid(scope)) fail('Give a prototype or variant such as orders/2.')
  const [slug, id] = scope.split('/')
  const m = meta(app, slug)
  if (!m || (id && !m.variants?.[id] && !VARIANT_EXTENSIONS.some(ext => existsSync(join(app, 'src/protos', slug, id + '.' + ext))))) {
    fail('Unknown prototype or variant ' + scope, 404)
  }
}

export function ruleFile(app, scope) {
  if (scope !== PROJECT && !valid(scope)) fail('Invalid rule scope.')
  const [slug, id] = scope.split('/')
  const root = join(app, '.proto', 'rules')
  const file = scope === PROJECT ? join(root, 'project.md') : join(root, slug, (id || 'all') + '.md')
  for (const path of new Set([dirname(root), root, dirname(file), file])) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) fail('Rule files must stay in .proto/rules.')
  }
  return file
}

export function scopeLabel(scope) {
  if (scope === PROJECT) return 'Project'
  const [slug, id] = scope.split('/')
  return id ? slug + ' #' + numberOf(id) : slug
}

function readScope(app, scope) {
  const file = ruleFile(app, scope)
  if (!existsSync(file)) return []
  const rules = []
  let when
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line === '# Rules') continue
    if (line === '## Always') { when = 'always'; continue }
    if (line === '## Build only') { when = 'build'; continue }
    if (!when || !/^[-*] +\S/.test(line)) fail('Expected one Markdown bullet per rule under ## Always or ## Build only in ' + file, 422)
    rules.push({ scope, when, text: line.slice(2).trim() })
  }
  return rules
}

// Only structural descendants inherit. A reference study or a second inspiration
// does not give its rules to an unrelated screen.
export function rulesFor(app, routes, { allVariants = false } = {}) {
  const scopes = new Set([PROJECT]), seen = new Set(), metas = new Map()
  function visit(route) {
    if (!valid(route) || seen.has(route)) return
    seen.add(route)
    const [slug, id] = route.split('/')
    if (!metas.has(slug)) metas.set(slug, meta(app, slug))
    const m = metas.get(slug)
    if (!m) return
    if (m.next || m.slot) visit(m.from)
    scopes.add(slug)
    if (id && m.polishFrom?.[id]) visit(slug + '/' + m.polishFrom[id])
    scopes.add(route)
  }
  if (!existsSync(join(app, '.proto/rules'))) return []
  for (const route of routes) {
    visit(route)
    if (allVariants && metas.has(route)) {
      for (const id of Object.keys(metas.get(route)?.variants || {})) visit(route + '/' + id)
    }
  }
  return [...scopes].flatMap(scope => readScope(app, scope))
}

export function ruleLines(rules, when) {
  return rules.filter(r => r.when === when).map(r => '[' + scopeLabel(r.scope) + '] ' + r.text)
}

function normalize(rule, allowed) {
  if (!rule || !allowed.includes(rule.scope) || !['always', 'build'].includes(rule.when)) fail('Invalid rule scope or phase.')
  if (typeof rule.text !== 'string' || !rule.text.trim() || /[\x00-\x1f\u2028\u2029]/.test(rule.text)) fail('Write one rule per line.')
  return { scope: rule.scope, when: rule.when, text: rule.text.trim() }
}

// The CLI and the page take the same app lock around this read/modify/write. Match
// the exact old line so a stale editor cannot replace another person's change.
export function changeRule(app, allowed, change, writeWhole) {
  if (!change?.before && !change?.after) fail('No rule supplied.')
  const before = change.before && normalize(change.before, allowed)
  const after = change.after && normalize(change.after, allowed)
  const scopes = [...new Set([after?.scope, before?.scope].filter(Boolean))]
  const writes = scopes.map(scope => {
    checkScope(app, scope)
    const rules = readScope(app, scope)
    const matches = entry => r => r.when === entry.when && r.text === entry.text
    const old = before?.scope === scope ? rules.findIndex(matches(before)) : -1
    if (before?.scope === scope && old < 0) fail('This rule changed. Reload the rules before editing it.', 409)
    if (old >= 0) rules.splice(old, 1)
    if (after?.scope === scope && !rules.some(matches(after))) rules.splice(old < 0 ? rules.length : old, 0, after)
    const lines = ['# Rules']
    for (const [when, heading] of Object.entries(phases)) {
      lines.push('', '## ' + heading, '', ...rules.filter(r => r.when === when).map(r => '- ' + r.text))
    }
    return { file: ruleFile(app, scope), text: lines.join('\n').trimEnd() + '\n' }
  })
  // Validate both ends of a move before writing. Add it at the destination first.
  for (const { file, text } of writes) {
    mkdirSync(dirname(file), { recursive: true })
    writeWhole(file, text)
  }
}
