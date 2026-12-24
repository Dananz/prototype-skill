// The pick in meta.ts is the single source of truth for both the CLI and the page. Read only
// declarations, never infer components from a screen's imports, helpers or default export.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { runsElsewhere } from '../app/project-code.mjs'
import { aboutComponent, appOfFile, appsOf, inProject, namesFor } from './code-design.mjs'
import { keyOf } from './design-md.mjs'
import { projectApp } from './project.mjs'

const slash = p => p.split(sep).join('/')
const inside = path => path && !isAbsolute(path) && !/^\.\.(?:[/\\]|$)/.test(path)
const validName = name => typeof name === 'string' && /^[A-Z]\w*$/.test(name)
const cleanPath = path => typeof path === 'string' && !/[\s#?'`]/.test(path)
const same = (a, b) => keyOf(a) === keyOf(b) || namesFor(a).includes(keyOf(b)) || namesFor(b).includes(keyOf(a))

export function declarations(meta, id) {
  const rows = meta?.components?.[id]
  return Array.isArray(rows) ? rows.filter(e => validName(e?.name) && cleanPath(e.file)) : []
}

export function planned(project, app, catalog) {
  const root = join(projectApp(project), 'src', 'protos'), entries = []
  if (!inProject(project, root)) return entries
  // mergeCatalog keeps the last plan per name. Use slug order on every filesystem.
  for (const slug of readdirSync(root).sort()) {
    if (!inProject(project, join(root, slug, 'meta.ts'))) continue
    let meta
    try { meta = JSON.parse(readFileSync(join(root, slug, 'meta.ts'), 'utf8').replace(/^[\s\S]*?export default\s*/, '').replace(/;?\s*$/, '')) } catch { continue }
    const id = meta?.picked
    if (!id || meta.archived || !meta.variants?.[id] || (Array.isArray(meta.built) && meta.built.includes(id))) continue
    for (const e of declarations(meta, id)) {
      if (e.app !== app || catalog.some(c => c.status === 'existing' && same(c.name, e.name))) continue
      const folder = join(root, slug), full = resolve(folder, e.file)
      // A variant can outlive the file or export it used. Never suggest a broken import.
      try {
        if (!inProject(project, full)) continue
        const entry = component(folder, e.file, e.name, true)
        entries.push({ ...entry, file: slash(relative(project, full)), use: e.use, status: 'planned', from: `${slug}/${id}` })
      } catch { continue }
    }
  }
  return entries
}

function component(base, path, name, prototype) {
  if (!validName(name) || !cleanPath(path)) throw Error('give an exported component name and a file path, like OrderStatus=src/OrderStatus.tsx')
  const full = resolve(base, path), file = slash(relative(base, full))
  if (!inside(file) || !existsSync(full) || !statSync(full).isFile()) throw Error(`no file ${path} in ${base}`)
  const real = slash(relative(realpathSync(base), realpathSync(full)))
  if (!inside(real) || (!prototype && [real, file].some(f => /(^|\/)(\.prototypes|node_modules)(\/|$)/.test(f)))) throw Error(`${path} must be a real file in ${base}`)
  const web = /\.(?:[jt]sx?|vue|svelte)$/.test(file)
  if (prototype && !web) throw Error(`${file} needs to be an importable prototype file`)
  const about = aboutComponent(full), exp = about.exports.find(e => e.name === name) ?? about.exports.find(e => e.default)
  if (!exp) throw Error(`${file} needs a named export ${name} or a default export`)
  const props = about.props.slice(0, 10).map(p => `\`${p}\``).join(', ') || undefined
  const entry = { name, file, export: exp.default ? `default as ${name}` : name, props }
  if (prototype) return entry
  const why = web ? runsElsewhere(readFileSync(full, 'utf8'))[0] : 'native component'
  return why ? { ...entry, how: 'copied', why } : entry
}

export function componentApp(project, flag, rows) {
  const apps = appsOf(project)
  const app = typeof flag === 'string' ? slash(relative(project, resolve(project, flag))) : rows[0]?.app ?? (apps.length === 1 ? apps[0] : null)
  if (!apps.includes(app)) throw Error(`choose the app with --app ${apps.join(' | --app ')}`)
  if (rows.some(e => e.app !== app)) throw Error(`this variant belongs to ${rows[0].app || 'the project root'}`)
  return app
}

export function declare(folder, app, rows, name, flags) {
  const rest = rows.filter(e => e.name !== name)
  if (flags.off) return rest
  if (typeof flags.file !== 'string') throw Error('usage: proto component <slug>/<letter> <Name> --file parts.tsx [--app <folder>] [--use "…"]')
  const entry = component(folder, flags.file, name, true)
  return [...rest, { name, file: entry.file, app, use: typeof flags.use === 'string' ? flags.use : undefined }]
}

// Validate the whole set before writing a single entry or marking the variant built.
export function builtEntries(project, app, route, rows, mappings, catalog) {
  const apps = appsOf(project)
  const entries = mappings.map(mapping => {
    const [name, path] = mapping.split(/=(.*)/)
    const entry = component(project, path, name, false), owner = appOfFile(apps, entry.file)
    if (owner != null && owner !== app) throw Error(`${entry.file} belongs to ${owner}, not ${app}`)
    return { how: 'imported', ...entry, use: rows.find(r => r.name === name)?.use, status: 'existing', from: route }
  })
  if (new Set(entries.map(e => keyOf(e.name))).size !== entries.length) throw Error('give each component once')
  for (const row of rows) {
    if (catalog.some(e => e.status === 'existing' && same(e.name, row.name))) continue
    if (!entries.some(e => e.name === row.name)) throw Error(`missing ${row.name}=<project file> for ${route}. If it was left out, run proto component ${route} ${row.name} --off`)
  }
  return entries
}
