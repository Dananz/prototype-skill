// proto system: a product's design system, per app: what its DESIGN.md says, the tokens its code
// has, and a catalog of its components that grows as prototypes need them. It starts on this machine
// (.prototypes/_design/<app>/DESIGN.md, git-ignored) and moves into the repository only when the user
// agrees; from then on new entries wait in the local file, which is read over the shared one.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runsElsewhere } from '../app/project-code.mjs'
import { planned } from './components.mjs'
import { mergeThemes } from '../app/theme-merge.mjs'
import { aboutComponent, appOfFile, appsOf, inProject, codeTokens, filesOf, findComponents, namesFor, themeCss, tokenFiles } from './code-design.mjs'
import { conflicts, docComponents, entryText, frontMatter, keyOf, kitSection, mergeCatalog, splitForShare, withEntries, withoutEntry, KIT_NOTES } from './design-md.mjs'

const slash = p => p.split(sep).join('/')
const read = f => { try { return readFileSync(f, 'utf8') } catch { return null } }
const json = f => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const TEMPLATE = join(dirname(dirname(fileURLToPath(import.meta.url))), 'app', 'src', 'theme.css')
const appName = app => app || 'the project'

// ---------- where the documents are ----------

/** An app's folder of its own on this machine: the same path under _design/ as in the project. */
export const localDir = (project, app) => join(project, '.prototypes', '_design', app)
export const localDoc = (project, app) => join(localDir(project, app), 'DESIGN.md')
const docIn = dir => { try { const f = readdirSync(dir).find(n => n.toLowerCase() === 'design.md'); return f ? join(dir, f) : null } catch { return null } }
const DESIGN_DOC = /^(?:(?:docs|design|\.github)\/)?(?:design(?:[-_](?:system|tokens|guide|guidelines))?|style[-_]?guide|styling|ui[-_](?:guide|guidelines|system|kit))\.md$/i

function otherDocsIn(project, app) {
  // Look for the few names on disk first: git lists the whole project, once per app, to match "*.md".
  // Its answer still decides (ignored files, submodules), asked only about what is there. filesOf skips .github.
  const isDoc = rel => DESIGN_DOC.test(rel) && rel.toLowerCase() !== 'design.md'
  const ls = dir => { try { return readdirSync(join(project, dir)) } catch { return [] } }
  const there = [...new Set(['', app])].flatMap(at => {
    const top = ls(at), under = d => at ? `${at}/${d}` : d
    return [...top, ...top.filter(d => /^(?:docs|design)$/i.test(d)).flatMap(d => ls(under(d)).map(n => `${d}/${n}`))]
      .filter(isDoc).map(under)
  })
  if (!there.length) return []
  // Both spellings: git may know a file by another case, but misses some new files when told to ignore it.
  const md = filesOf(project, there.flatMap(f => [`:(literal)${f}`, `:(icase,literal)${f}`])).filter(f => f.endsWith('.md'))
  const at = prefix => md.filter(f => {
    const rel = prefix ? (f.startsWith(`${prefix}/`) ? f.slice(prefix.length + 1) : null) : f
    return rel && isDoc(rel)
  }).sort().map(f => join(project, f))
  return [...new Set([...at(''), ...(app ? at(app) : [])])]
}

/**
 * An app's design system as its documents have it, the repository's root first, then the app's own,
 * then the local one: { docs, components }. Each component is { name, file, export, use, props,
 * how: imported|copied, why, copy, status: existing|planned, from, in }.
 */
export function designOf(project, app) {
  const canonical = new Set([docIn(project), docIn(join(project, app))].filter(Boolean))
  const sharedPaths = [...new Set([...canonical, ...otherDocsIn(project, app)])]
  const paths = sharedPaths.map(path => ({ path, shared: true, canonical: canonical.has(path), base: dirname(path) }))
  if (existsSync(localDoc(project, app))) paths.push({ path: localDoc(project, app), shared: false, canonical: false, base: join(project, app) })
  const docs = paths.filter(d => inProject(project, d.path)).map(d => { const text = read(d.path) ?? ''; return { ...d, text, label: slash(relative(project, d.path)), components: docComponents(text, { base: d.base, project }) } })
  const sources = docs.map(d => ({ where: d.shared ? 'shared' : 'local', components: d.components }))
  const catalog = mergeCatalog(sources), picks = planned(project, app, catalog)
  return { app, docs, components: picks.length ? mergeCatalog([...sources, { where: 'local', components: picks }]) : catalog }
}

// The entries teammates don't have yet: not planned (its code is only here), and in no shared document.
const unshared = design => design.components.filter(e => e.status !== 'planned' && !e.in.includes('shared'))

function localHeader(project, app) {
  const pkg = json(join(project, app, 'package.json'))
  return `${frontMatter(pkg?.name || basename(app || project))}\n<!-- local: git-ignored, on this machine only. Paths are from ${app ? `${app}/` : 'the project root'}. proto system share puts it in the repository. -->\n`
}

function writeLocal(project, app, change) {
  const file = localDoc(project, app), outer = join(project, '.prototypes', '.gitignore')
  mkdirSync(dirname(file), { recursive: true })
  if (!existsSync(outer)) writeFileSync(outer, '# Prototype sessions, never committed.\n*\n')
  const was = read(file) ?? localHeader(project, app)
  writeFileSync(file, change(was))
  return file
}

/** Lists a component in the app's local document, or changes the facts it has there. A prototype's own
 *  goes in as { status: 'planned', file, from }, and as 'existing' with its real file once it is built. */
export const record = (project, app, ...entries) => writeLocal(project, app, was => withEntries(was, entries, { base: join(project, app), project }))
/** Takes a component out of the local document; false when it isn't in it. */
export function forget(project, app, name) {
  const file = localDoc(project, app), next = withoutEntry(read(file) ?? '', name)
  if (next !== null) writeFileSync(file, next)
  return next !== null
}

// ---------- old design kits ----------

// The lines kits' design-system.md started with, for the agent to fill in: not worth carrying unfilled.
const PROMPTS = [
  'Read this before prototyping on this project. `proto kit` says whether the app has moved on since it was saved.',
  '- What it is, its language and direction:', '- (no project files tracked: name them with --sources)',
  '- The colors, type and radii worth knowing by name:', '- Values that are invented, not from the source:', '- (none)',
  '- What each one is for, and what it does not cover yet:', '- Where fonts and images are imported from, and any stand-ins:',
  '- The guide and anchor every generated image follows (references/images.md), or the project images it takes its style from:',
  '- What took rounds to match, and why, so the next session gets it right the first time:',
]
/** The app a kit was saved from: where most of the files it tracks are. */
export function appOfKit(project, kit, apps = appsOf(project)) {
  const n = new Map()
  for (const f of Object.keys(kit?.sources ?? {})) { const a = appOfFile(apps, f); if (a !== null) n.set(a, (n.get(a) ?? 0) + 1) }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? apps[0]
}
/** Text in a kit's design-system.md, from before DESIGN.md, moves into the app's local document the
 *  first time either is read. The old file stays; its kit remembers it was carried. */
export function carryKits(project) {
  const root = join(project, '.prototypes', '_kits'), said = []
  let names = []
  try { names = readdirSync(root).filter(n => existsSync(join(root, n, 'design-system.md')) && existsSync(join(root, n, 'kit.json'))) } catch { return said }
  let apps
  for (const name of names) {
    const file = join(root, name, 'kit.json'), kit = json(file)
    if (!kit || kit.carried) continue
    const app = appOfKit(project, kit, apps ??= appsOf(project)), text = read(join(root, name, 'design-system.md')) ?? ''
    const section = kitSection(name, text, PROMPTS), title = section.split('\n')[0]
    if (section.trim() === title) {
      writeFileSync(file, JSON.stringify({ ...kit, carried: '' }, null, 2) + '\n')
      continue
    }
    const doc = writeLocal(project, app, was => was.includes(`\n${title}\n`) ? was : `${was.trimEnd()}\n\n${section}`)
    writeFileSync(file, JSON.stringify({ ...kit, carried: slash(relative(project, doc)) }, null, 2) + '\n')
    said.push(`kit ${name}: its design-system.md is now in ${slash(relative(project, doc))} (the old file is kept)`)
  }
  return said
}

/** The section of the app's local document that a kit's own notes go in, made when it isn't there. */
export function kitNotes(project, name, kit) {
  const title = `## ${KIT_NOTES} "${name}"`
  return writeLocal(project, appOfKit(project, kit), was => was.includes(title) ? was : `${was.trimEnd()}\n\n${title}\n`)
}

// ---------- reading ----------

/** How a design imports a component, or its copy. */
export function importLine(e, { project, app }) {
  const file = e.how === 'copied' ? e.copy && slash(relative(project, join(localDir(project, app), e.copy))) : e.file
  if (!file || (e.how === 'copied' && !existsSync(join(project, file)))) return null
  const name = e.export?.replace(/^default as /, '') || e.name.replace(/[^\w$]/g, ''), path = `@project/${file.replace(/\/index\.[jt]sx?$/, '').replace(/\.[jt]sx?$/, '')}`
  const isDefault = /\.(?:vue|svelte)$/.test(file) || e.export?.startsWith('default as ')
  return `import ${isDefault ? name : `{ ${name} }`} from '${path}'`
}
function componentLines(e, where) {
  const how = importLine(e, where)
  return [
    `  ${e.name}${e.status === 'planned' ? ' (planned: a prototype\'s, not built yet)' : ''}${e.use ? `: ${e.use}` : ''}`,
    how ? `    ${how}` : e.how === 'copied' ? `    copied from ${e.file}${e.why ? ` (${e.why})` : ''}; the copy isn't on this machine: make it again from that file` : `    ${e.file ?? 'no file recorded'}`,
    e.from && `    from ${e.from}`,
    e.how === 'copied' && how && `    a copy of ${e.file}${e.why ? ` (${e.why})` : ''}`,
    e.props && `    props: ${e.props}`,
  ].filter(Boolean)
}

/** Why sharing is worth offering, or null. Offered once per app: a declined offer isn't repeated. */
function offer(project, design, many = false) {
  const mine = unshared(design), stateFile = join(localDir(project, design.app), 'state.json')
  if (!mine.length || json(stateFile)?.offered) return null
  const doc = design.docs.find(d => d.shared && d.canonical)
  const authors = new Set((spawnSync('git', ['-C', project, 'log', '--since=1.year', '--format=%aN', '-n', '2000', '--', design.app || '.'], { encoding: 'utf8' }).stdout || '').split('\n').filter(a => a && !/\[bot\]/.test(a))).size
  const why = [doc && `${doc.label} is already in the repository`, authors > 1 && mine.length >= 3 && `${authors} people work on this code`, mine.length >= 8 && `the catalog has ${mine.length} components`].filter(Boolean)
  if (!why.length) return null
  mkdirSync(dirname(stateFile), { recursive: true })
  writeFileSync(stateFile, JSON.stringify({ offered: new Date().toISOString() }, null, 2) + '\n')
  return `worth offering once to the user, with the reason (${why.join('; ')}): put ${plural(mine.length, 'component')} into the repository's DESIGN.md. On their yes: proto system share --yes${many && design.app ? ` --app ${design.app}` : ''}`
}

/** For proto up and proto add: what is known, in a line per app; nothing for a project with no UI. */
export function designLines(project) {
  const apps = appsOf(project), pkg = json(join(project, 'package.json')), many = apps.length > 1
  const known = apps.map(app => designOf(project, app)).filter(d => d.docs.length || d.components.length)
  const flag = app => many ? ` --app ${app}` : ''
  const out = known.map(d => `design system${many || d.app ? ` of ${appName(d.app)}` : ''}: ${d.docs.map(x => x.label).join(' + ') || 'local picks'}, ${d.components.length ? `components ${d.components.slice(0, 12).map(e => e.name).join(', ')}${d.components.length > 12 ? ` +${d.components.length - 12}` : ''}` : 'no components listed yet'}. Read it first: proto system${flag(d.app)}`)
  const hasCode = apps[0] || Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies }).length || ['ios', 'android', 'App', 'Sources', 'lib', 'src'].some(d => existsSync(join(project, d)))
  if (hasCode) out.push(`before you build any element this product may already have (a dropdown, a button, a dialog): proto system find <element>${many ? ` --app <${apps.join('|')}>` : ''} (references/design-system.md)`)
  return out
}

// ---------- the theme ----------

const HEADER = /^\/\* Read from [^\n]*\(proto system theme(?:: ([^)]+))?\)/
export const classOf = app => app ? `app-${app.toLowerCase().replace(/[^a-z\d]+/g, '-').replace(/^-|-$/g, '')}` : 'app'

/**
 * Puts an app's tokens in the prototype app's theme.css. A theme that is still the template's, or
 * that this wrote before, is written whole; any other keeps its values, and names that differ go in
 * the scope `app:<class>`, which `proto add --app` puts on a prototype (app/theme-merge.mjs).
 * check: says whether the page's stylesheet still compiles; when it doesn't, the old theme is back.
 */
export async function writeTheme({ project, app, dir, files, check = async () => true }) {
  const cls = classOf(app), readable = files.filter(f => /\.(?:css|scss)$/.test(f) || /^tailwind\.config\.(?:ts|js|mjs|cjs)$/i.test(basename(f)))
  if (!readable.length) return { ok: false, why: files.length ? `its tokens are in ${files.join(', ')}: copy the values into src/theme.css by hand` : 'no stylesheet with tokens found (name one: --sources <file.css>)' }
  const defaults = new Set([...(read(join(dir, 'node_modules', 'tailwindcss', 'theme.css')) ?? '').matchAll(/^\s*(--[\w-]+):/gm)].map(m => m[1]))
  if (!defaults.size) return { ok: false, why: 'the prototype app is not installed yet: proto up' }
  const made = themeCss({ project, files: readable, dir: join(dir, 'src'), cls, defaults })
  if (!made.names && !made.hasBase) return { ok: false, why: `${readable.join(', ')} ${readable.length === 1 ? 'sets' : 'set'} no tokens` }
  const file = join(dir, 'src', 'theme.css'), was = read(file) ?? '', scope = `app:${cls}`
  const head = was.match(HEADER)
  const sameOwner = head ? (head[1] ? head[1] === cls : was.includes(`.${cls})`)) : false
  const whole = was === read(TEMPLATE) || (sameOwner && !was.includes('[data-proto-theme='))
  const next = whole ? made.css : mergeThemes(was, [{ scope, css: made.css }]).css
  if (next !== was) writeFileSync(file, next)
  if (next !== was && !await check()) { writeFileSync(file, was); return { ok: false, why: `${readable.join(', ')} did not compile here, so theme.css is as it was: copy the values you need by hand` } }
  return { ok: true, files: readable, names: made.names, notes: made.notes, cls, hasBase: made.hasBase, scope: next.includes(`[data-proto-theme="${scope}"]`) ? scope : null }
}
export const themeSaid = t => t.ok
  ? [`tokens: ${plural(t.names, 'name')} from ${t.files.join(', ')} in src/theme.css${t.hasBase ? `. Put className="${t.cls}" on a design's root for the product's own font, text and element styles` : ''}`, ...t.notes.map(n => `  ${n}`)]
  : [`tokens: ${t.why}`]

// ---------- the command ----------

const USAGE = 'proto system [--app <folder>] | find <element> | add <Name> --file <path> [--use "…"] [--props "…"] [--export <name>] [--copied [--why "…"]] | drop <Name> | theme [--sources <a.css,b.css>] | share [--yes]'

/** ctx: { project, dir (the prototype app), session (null before proto up), die, lock, addPackages }. */
export async function main(args, flags, ctx) {
  const { project, die } = ctx, apps = appsOf(project)
  const pickApp = file => {
    if (typeof flags.app === 'string') {
      const app = slash(relative(project, resolve(project, flags.app))).replace(/^\.$/, '')
      if (app.startsWith('..') || !existsSync(join(project, app))) die(`--app: no folder ${flags.app} in the project`)
      return app
    }
    const own = file && appOfFile(apps, file)
    if (own != null) return own
    return apps.length === 1 ? apps[0] : die(`this project has several apps, each with its own design system: --app ${apps.join(' | --app ')}`)
  }
  for (const line of carryKits(project)) console.log(line)
  const [what, name] = args
  if (!what) return show(pickApp())
  if (what === 'find') return find(pickApp(), args.slice(1).join(' '))
  if (what === 'add') return add(name)
  if (what === 'drop') return drop(pickApp(), name)
  if (what === 'theme') return theme(pickApp())
  if (what === 'share') return share(pickApp())
  die(`proto system ${what}? It is: ${USAGE}`)

  function show(app) {
    const design = designOf(project, app), files = tokenFiles(project, app), tokens = codeTokens(project, app, files)
    console.log(`design system of ${appName(app)}`)
    if (design.docs.length) console.log(`  read for its intent and rules: ${design.docs.map(d => `${d.label}${d.shared ? '' : ' (this machine only)'}`).join(', ')}`)
    else console.log('  no DESIGN.md yet: the first component you add starts a local one')
    console.log(tokens.length ? `  tokens in the code: ${tokens.length}, in ${[...new Set(tokens.map(t => t.file))].join(', ')} (proto system theme puts them in src/theme.css)` : '  no tokens found in the code')
    const off = design.docs.flatMap(d => conflicts({ text: d.text, label: d.label, tokens, components: d.components, exists: f => existsSync(join(project, f)) }))
    if (off.length) console.log(`differs from the code, which wins (tell the user; don't edit their document unasked):\n${off.map(l => `  ${l}`).join('\n')}`)
    if (design.components.length) console.log(`components:\n${design.components.flatMap(e => componentLines(e, { project, app })).join('\n')}`)
    console.log('an element that isn\'t listed: proto system find <element>')
    const say = offer(project, design, apps.length > 1)
    if (say) console.log(say)
  }

  function find(app, word) {
    if (!word) die('usage: proto system find <element>, like: proto system find dropdown')
    const names = namesFor(word), design = designOf(project, app), hits = design.components.filter(e => { const n = keyOf(e.name); return names.some(x => n === x || (x.length > 3 && (n.startsWith(x) || n.endsWith(x)))) })
    const there = hits.filter(e => e.status === 'planned' || !e.file || existsSync(join(project, e.file)))
    if (there.length) return console.log(`in the catalog, use it as it is:\n${there.flatMap(e => componentLines(e, { project, app })).join('\n')}`)
    for (const e of hits) console.log(`${e.name} is in the catalog, but ${e.file} is gone; looked in the code again`)
    const found = findComponents(project, app, word)
    if (!found.length) return console.log(`nothing for "${word}" in the catalog or the code: build one in the product's own look`)
    console.log(`in the code, best first (not in the catalog yet):`)
    for (const c of found) console.log(`  ${c.name}: ${c.file}${c.uses ? `, used in ${plural(c.uses, 'file')}` : ''}${c.props.length ? `\n    props: ${c.props.slice(0, 10).join(', ')}` : ''}`)
    const best = found[0]
    console.log(`read the one that fits, then add it (this tests the import and prints it):\n  proto system add ${best.name} --file ${best.file}${apps.length > 1 ? ` --app ${app}` : ''} --use "<when to use it>"`)
  }

  async function add(given) {
    if (!given || typeof flags.file !== 'string') die('usage: proto system add <Name> --file <path in the project> --use "<when to use it>" [--copied --why "<why it can\'t be imported>"]')
    const file = slash(relative(project, resolve(project, flags.file.replace(/^@project\//, ''))))
    if (file.startsWith('..') || file.startsWith('.prototypes/')) die(`--file: ${flags.file} is not one of the project's files`)
    if (!existsSync(join(project, file))) die(`--file: no file ${file} in the project`)
    const app = pickApp(file), about = aboutComponent(join(project, file)), wanted = typeof flags.export === 'string' ? flags.export : given
    const exp = about.exports.find(e => e.name === wanted) ?? about.exports.find(e => keyOf(e.name) === keyOf(wanted)) ?? (flags.export ? null : about.exports[0])
    if (!exp && flags.export) die(`${file} doesn't export ${flags.export} (it has: ${about.exports.map(e => e.name).join(', ') || 'none'})`)
    const text = v => typeof v === 'string' ? v : undefined
    const entry = {
      name: given, file, export: exp ? `${exp.default ? 'default as ' : ''}${exp.name}` : undefined, use: text(flags.use),
      props: text(flags.props) ?? (about.props.slice(0, 10).map(p => `\`${p}\``).join(', ') || undefined), status: 'existing',
    }
    const copyName = join('copies', `${(exp?.name ?? given).replace(/[^\w-]/g, '')}.${ctx.session?.stack === 'vue' ? 'vue' : 'tsx'}`), copyAt = join(localDir(project, app), copyName)
    const native = !/\.(?:[jt]sx?|vue|svelte)$/.test(file) ? `${extname(file).slice(1)} code, not web` : null
    const test = native ? { ok: false, problems: [{ file, why: native }] } : flags.copied && flags.why ? { ok: true, problems: [] } : await loads(file)
    const why = [...new Set(test.problems.map(p => p.why))].slice(0, 2).join('; ')
    if (flags.copied) {
      if (!existsSync(copyAt)) die(`--copied: no copy yet. Write it to ${copyAt}, then run this again`)
      Object.assign(entry, { how: 'copied', why: text(flags.why) ?? (why || undefined), copy: slash(copyName) })
    } else if (!test.ok) {
      console.log(`${given} can't be imported here:\n${test.problems.slice(0, 6).map(p => `  ${p.file}: ${p.why}`).join('\n')}`)
      console.log(`build one faithful copy from its source (same look, states and props, sample data in place of the server) in\n  ${copyAt}\nthen record it: proto system add ${given} --file ${file}${apps.length > 1 ? ` --app ${app}` : ''} --use "…" --copied`)
      return
    } else entry.how = 'imported'
    ctx.lock(() => {
      const prior = designOf(project, app).components.find(e => keyOf(e.name) === keyOf(given))
      if (prior?.file === file && prior.from) entry.from = prior.from
      record(project, app, entry)
    })
    const e = designOf(project, app).components.find(c => keyOf(c.name) === keyOf(given)) ?? entry
    console.log(`added ${given} to ${slash(relative(project, localDoc(project, app)))}\n  ${importLine(e, { project, app }) ?? file}`)
    if (test.untested) console.log(`  not tested: ${test.untested}`)
    else if (!flags.copied) console.log(`  it loads${test.files.length > 1 ? `, with ${plural(test.files.length - 1, 'file')} of the project it imports` : ''}. Check how it looks and opens with proto shoot; if it needs data or a provider it can't get here, copy it instead (--copied --why "…")`)
    if (!entry.use) console.log('  say when to use it: run this again with --use "…"')
    const say = offer(project, designOf(project, app), apps.length > 1)
    if (say) console.log(say)
  }

  // Asks the running dev server to load it, as the page would. Packages the project declares but
  // hasn't installed (a fresh worktree) are added to the prototype app, at the project's versions.
  async function loads(file) {
    const s = ctx.session, full = join(project, file)
    const still = () => { const list = runsElsewhere(readFileSync(full, 'utf8')); return { ok: !list.length, problems: list.map(why => ({ file, why })), files: [file], untested: 'the prototype app is not running (proto up, then add it again to test the import)' } }
    const ask = async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${s.port}/__proto/loads?file=${encodeURIComponent(full)}`, { signal: AbortSignal.timeout(60_000) })
        const body = await r.json().catch(() => null)
        return r.ok ? { state: 'ok', body } : { state: 'http', status: r.status, error: body?.error || `HTTP ${r.status}` }
      } catch { return { state: 'down' } }
    }
    let res = s?.port ? await ask() : { state: 'down' }
    for (let i = 0; res.state === 'ok' && !res.body.ok && res.body.missing.length && i < 3; i++) {
      const wanted = Object.fromEntries(res.body.missing.flatMap(p => { const v = declared(dirname(full), p); return v ? [[p, v]] : [] }))
      if (!Object.keys(wanted).length || !ctx.addPackages(wanted)) break
      res = await ask()
    }
    if (res.state === 'down') return still()
    if (res.state === 'http') return { ok: false, files: [file], problems: [{ file, why: `load check failed (${res.error})` }], missing: [] }
    const home = realpathSync(project)
    return { ...res.body, problems: res.body.problems.map(p => ({ ...p, file: slash(relative(home, p.file)) })) }
  }
  // The version the nearest package.json asks for; workspace: and catalog: ones only its own install can give.
  function declared(from, pkg) {
    for (let d = from; ; d = dirname(d)) {
      const p = json(join(d, 'package.json')), v = { ...p?.peerDependencies, ...p?.devDependencies, ...p?.dependencies }[pkg]
      if (v) return /^[\^~]?\d[\w.+-]*$/.test(v) ? v : null
      if (d === project || d === dirname(d)) return null
    }
  }

  function drop(app, given) {
    if (given && ctx.lock(() => forget(project, app, given))) return console.log(`took ${given} out of ${slash(relative(project, localDoc(project, app)))}`)
    const shared = designOf(project, app).docs.find(d => d.shared && d.components.some(e => keyOf(e.name) === keyOf(given ?? '')))
    die(shared ? `${given} is in ${shared.label}, which is the repository's: edit it there if the user asks` : `no component "${given ?? ''}" in the local catalog`)
  }

  async function theme(app) {
    if (!ctx.session) die('no prototype app here yet: proto up')
    const files = typeof flags.sources === 'string' ? flags.sources.split(',').map(f => slash(relative(project, resolve(project, f.trim())))) : tokenFiles(project, app)
    for (const f of files) if (f.startsWith('..') || !existsSync(join(project, f))) die(`--sources: no file ${f} in the project`)
    const t = await writeTheme({ project, app, dir: ctx.dir, files, check: ctx.compiles })
    if (!t.ok) die(t.why)
    console.log(themeSaid(t).join('\n'))
    if (t.scope) console.log(`  some names had another value in theme.css already: this app's are in the scope ${t.scope}, which proto add <slug> --app ${app || '.'} puts on a prototype`)
  }

  function share(app) {
    const design = designOf(project, app), file = localDoc(project, app), opts = { base: join(project, app), project }
    const target = docIn(join(project, app)), at = target ?? join(project, app, 'DESIGN.md'), label = slash(relative(project, at)), mine = unshared(design)
    if (!mine.length && target) return console.log(`nothing new to share: every component is in ${label}${design.components.some(e => e.status === 'planned') ? ' (planned ones stay here, their code is only on this machine)' : ''}`)
    const text = read(file) ?? '', { repo, notes } = splitForShare(text, docComponents(text, opts), opts)
    // A new document gets the code's tokens as they are now; one that is there keeps every line it has.
    const front = frontMatter(json(join(project, app, 'package.json'))?.name || basename(app || project), codeTokens(project, app))
    const next = target ? withEntries(read(target), mine, { ...opts, shared: true }) : `${front}\n${repo.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n*/, '')}`
    if (!flags.yes) {
      console.log(target ? `${label} would get ${plural(mine.length, 'component')}, and nothing else in it changes:\n${mine.map(e => entryText(e, { ...opts, shared: true })).join('\n')}` : `${label} would be created:\n\n${next}`)
      return console.log(`\nask the user first. On their yes: proto system share --yes${apps.length > 1 ? ` --app ${app}` : ''} (it writes the file and never commits it)`)
    }
    writeFileSync(at, next)
    if (!text) return console.log(`wrote ${label}, not committed`)
    const sharedNames = new Set(mine.map(e => keyOf(e.name)))
    const keep = docComponents(text, opts)
      .filter(e => !target || sharedNames.has(keyOf(e.name)))
      .filter(e => e.status === 'planned' || e.copy || e.from)
      .map(e => e.status === 'planned' ? e : { name: e.name, copy: e.copy, from: e.from })
    ctx.lock(() => {
      cpSync(file, join(localDir(project, app), 'before-share.md'))
      // What wasn't shared stays: a kit's notes, planned components, where copies are, and with a
      // document that was already there, everything written here beside the components.
      let left = target ? mine.reduce((t, e) => withoutEntry(t, e.name) ?? t, text) : `${localHeader(project, app)}${notes ? `\n${notes}\n` : ''}`
      if (keep.length) left = withEntries(left, keep, opts)
      writeFileSync(file, left)
    })
    console.log(`${target ? 'added' : 'wrote'} ${plural(mine.length, 'component')} ${target ? 'to' : 'in'} ${label}, not committed. New ones go to the local file again; proto system share adds them when the user agrees`)
    if (target && text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').split(/\r?\n/).some(l => /^##\s/.test(l) && !/^##\s+Components/i.test(l) && !l.startsWith(`## ${KIT_NOTES}`))) console.log(`its other sections stayed in ${slash(relative(project, file))}: ${label} is the team's, so offer them as an edit`)
  }
}

/** For the end of a build: the components teammates don't have yet, as one line, or null. */
export function syncLine(project, app) {
  const apps = appsOf(project), many = apps.length > 1
  if (app !== undefined && !docIn(join(project, app))) return offer(project, designOf(project, app), many)
  const waiting = (app === undefined ? apps : [app]).map(a => designOf(project, a)).filter(d => unshared(d).length)
  if (!waiting.length) return null
  const cmds = waiting.map(d => `proto system share${many && d.app ? ` --app ${d.app}` : ''}`)
  return `Offer the user once to put ${waiting.map(d => `${plural(unshared(d).length, 'component')} (${unshared(d).map(e => e.name).join(', ')})${d.app ? ` of ${d.app}` : ''}`).join(' and ')} in the repository's DESIGN.md: \`${cmds.join(' && ')}\` shows the change, \`--yes\` writes it after they agree`
}
