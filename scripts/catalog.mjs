// Runs in the session server's worker. Only ids issued by this catalog select files.
// No project code runs here. The parser and bundler are the session's Vite dependencies.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parentPort, workerData } from 'node:worker_threads'
import { gzipSync } from 'node:zlib'
import { aboutComponent, appsOf, codeTokens, filesOf } from './code-design.mjs'
import { sessionCache } from './app-sync.mjs'
import { designOf } from './system.mjs'

const slash = f => f.split(sep).join('/')
const web = /\.(?:[mc]?[jt]sx?|vue|svelte)$/
const code = /\.(?:[mc]?[jt]sx?|vue|svelte|swift|kt|dart)$/
const versionOf = s => [s.ino, s.mtimeMs, s.size].join(':')
const stamp = f => { try { return versionOf(statSync(f)) } catch { return '' } }
const dots = /(?:^|\/)(?:\.{1,2}|node_modules|\.git|\.proto)(?:\/|$)/
const local = '.prototypes/_design/'
const protos = '.prototypes/_project/src/protos/'
const clean = f => !!f && !dots.test(f) && !/^(?:\/|[A-Za-z]:)|[\\?#\0\r\n]/.test(f)
const key = s => createHash('sha256').update(s).digest('hex').slice(0, 12)

// Refuse links even in intermediate directories, including for a story yet to be written.
export function safePath(root, file, missing = false) {
  if (!clean(file)) return false
  let at = root
  for (const part of file.split('/')) {
    at = join(at, part)
    try { if (lstatSync(at).isSymbolicLink()) return false } catch (e) { return missing && e.code === 'ENOENT' }
  }
  try { return statSync(at).isFile() && realpathSync(at).startsWith(root + sep) } catch { return false }
}

// Only compare with an existing result. Never use this shortcut to choose
// files to read. On POSIX a canonical parent and a regular lstat leaf rule
// out links. Discard the parent checks after each poll.
function unchanged(root, files, version, fingerprint) {
  const dirs = new Set()
  let offset = 0
  try {
    for (const f of files) {
      if (!clean(f)) continue
      const path = root + '/' + f, dir = dirname(path)
      if (!dirs.has(dir)) {
        if (realpathSync(dir) !== dir) continue
        dirs.add(dir)
      }
      const s = lstatSync(path)
      if (!s.isFile()) continue
      const row = (offset ? '\n' : '') + f + ':' + versionOf(s)
      if (!version.startsWith(row, offset)) return false
      offset += row.length
    }
    return version.slice(offset) === fingerprint()
  } catch { return false }
}

// Every regular file without a link on its way, and its version. Like unchanged, only for comparing:
// what is read is checked with safePath first.
function versions(root, files) {
  if (sep !== '/') return files.filter(f => safePath(root, f)).map(f => [f, stamp(join(root, f))])
  const dirs = new Map(), out = []
  for (const f of files) {
    if (!clean(f)) continue
    const path = root + '/' + f, dir = dirname(path)
    try {
      if (!dirs.has(dir)) dirs.set(dir, realpathSync(dir) === dir)
      const s = dirs.get(dir) && lstatSync(path)
      if (s && s.isFile()) out.push([f, versionOf(s)])
    } catch { /* gone since git listed it */ }
  }
  return out
}

function walk(root, dir) {
  const out = []
  function visit(d) {
    try {
      if (realpathSync(join(root, d)) !== join(root, d.slice(0, -1))) return
      for (const e of readdirSync(join(root, d), { withFileTypes: true })) {
        const f = d + e.name
        if (e.isDirectory() && clean(f)) visit(f + '/')
        else if (e.isFile()) out.push(f)
      }
    } catch { /* no local overlay or prototypes yet */ }
  }
  visit(dir)
  return out
}

export function inventory(root, app, watch = () => {}) {
  const base = local + (app ? app + '/' : '')
  return designOf(root, app).components.map(e => {
    const name = e.name, simple = /^[A-Za-z_][\w-]*$/.test(name)
    const id = (simple ? name : 'component-' + key(name)) + (app ? '.' + key(app) : '')
    if (code.test(e.file) && clean(e.file)) watch(e.file)
    const source = code.test(e.file) && safePath(root, e.file) && (!e.file.startsWith('.prototypes/') || e.file.startsWith(protos) || e.file.startsWith(local)) ? e.file : null
    const copy = e.how === 'copied' && e.copy?.startsWith('copies/') && web.test(e.copy) && safePath(root, base + e.copy) ? base + e.copy : null
    const file = e.how === 'copied' ? copy : source
    const story = base + 'stories/' + (simple ? name : id.split('.')[0]) + '.tsx'
    watch(story)
    const canAsk = safePath(root, story, true)
    const preview = canAsk && existsSync(join(root, story)) ? story : web.test(file) ? file : null
    const about = file && aboutComponent(join(root, file))
    const infer = info => {
      const exp = info?.exports.find(x => x.name === name) ?? info?.exports[0]
      return exp?.default ? 'default' : exp?.name ?? name
    }
    const exported = (!copy && e.export) || infer(about)
    const originalExport = e.export?.split(' ')[0] ?? (source && source !== file ? infer(aboutComponent(join(root, source))) : undefined)
    const props = [...new Set([...(e.props?.match(/[\w$-]+/g) ?? []), ...about?.props ?? []])]
    const text = file && readFileSync(join(root, file), 'utf8')
    const from = /^[\w-]+\/[A-Z]{1,2}$/.test(e.from) ? e.from : undefined
    return { id, app, name, source, originalExport, file, preview, story: canAsk ? story : null, from, props, exported,
      status: e.how === 'copied' ? 'copied' : e.status, bytes: file && Buffer.byteLength(text),
      lines: file && text.replace(/\n$/, '').split('\n').length, version: preview && stamp(join(root, preview)) }
  }).sort((a, b) => a.name.localeCompare(b.name))
}

// Import bindings distinguish two components exported by one file. Re-exports build
// a reverse alias graph, so imports through an index also count, once per file.
export function usages(entries, edges) {
  const reverse = new Map()
  for (const edge of edges) {
    if (!reverse.has(edge.to)) reverse.set(edge.to, [])
    reverse.get(edge.to).push(edge)
  }
  for (const e of entries) {
    const found = new Set(), seen = new Set()
    function trace(file, name) {
      if (!file || seen.has(file + ':' + name)) return
      seen.add(file + ':' + name)
      for (const edge of reverse.get(file) ?? []) {
        if (edge.name !== '*' && edge.name !== name) continue
        if (edge.as) {
          if (edge.as !== '*' || name !== 'default') trace(edge.from, edge.as === '*' ? name : edge.as)
        } else found.add(edge.from)
      }
    }
    trace(e.file, e.exported.split(' ')[0])
    if (e.source !== e.file) trace(e.source, e.originalExport ?? e.name)
    e.uses = [...found].sort()
  }
}

function imports(parse, file, text) {
  if (/\.(vue|svelte)$/.test(file)) text = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n')
  const parsed = parse(file.replace(/\.(vue|svelte)$/, '.ts'), text)
  const mod = parsed.module
  const out = []
  for (const row of mod.staticImports) for (const i of row.entries) {
    if (!i.isType) out.push({ spec: row.moduleRequest.value, name: i.importName.name ?? (i.importName.kind === 'Default' ? 'default' : '*') })
  }
  for (const row of mod.staticExports) for (const i of row.entries) {
    if (i.moduleRequest && !i.isType) out.push({ spec: i.moduleRequest.value, name: i.importName.name ?? '*', as: i.exportName.name ?? '*' })
  }
  for (const row of mod.dynamicImports) {
    const s = text.slice(row.moduleRequest.start, row.moduleRequest.end).match(/^['"]([^'"]+)['"]$/)
    if (s) out.push({ spec: s[1], name: '*' })
  }
  // The module table covers ESM. Only decode the AST for possible CommonJS calls.
  if (/\brequire\s*\(/.test(text)) {
    const visit = (node, parent) => {
      if (node.type === 'CallExpression' && node.callee.name === 'require' && node.arguments.length === 1) {
        const spec = node.arguments[0].value
        if (typeof spec !== 'string') return
        const name = key => key.name ?? key.value ?? '*'
        if (parent.type === 'VariableDeclarator' && parent.id.type === 'ObjectPattern') {
          for (const prop of parent.id.properties) out.push({ spec, name: prop.key && !prop.computed ? name(prop.key) : '*' })
        } else if (parent.type === 'MemberExpression' && parent.object === node && !parent.computed) {
          out.push({ spec, name: name(parent.property) })
        } else out.push({ spec, name: '*' })
      }
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) { for (const child of value) if (child?.type) visit(child, node) }
        else if (value?.type) visit(value, node)
      }
    }
    visit(parsed.program)
  }
  return out
}

async function toolsFor(dir) {
  const req = createRequire(createRequire(join(dir, 'package.json')).resolve('vite'))
  const load = id => import(pathToFileURL(req.resolve(id)).href)
  const { parseSync, ResolverFactory } = await load('rolldown/experimental')
  const { rolldown } = await load('rolldown')
  return { parseSync, ResolverFactory, rolldown }
}

export function catalog(project, dir) {
  const root = realpathSync(project), stamps = new Map(), bundles = new Map()
  let tools
  const tracked = new Set()
  const cached = (id, version, make) => {
    const hit = stamps.get(id)
    if (hit?.version !== version) stamps.set(id, { version, value: make() })
    return stamps.get(id).value
  }
  function scan(full) {
    const files = [...filesOf(root, full ? [] : ['*.md', 'package.json', '*/package.json', 'pnpm-workspace.yaml']), ...walk(root, local), ...walk(root, protos)]
    const candidates = files.filter(f => web.test(f) || /\.(css|scss|json|md|yaml|swift|kt|dart)$/i.test(f))
    const fingerprint = () => [...tracked].map(f => !safePath(root, f, true) ? 'blocked' : stamp(join(root, f))).join('|')
    const hit = stamps.get(full ? 'detail' : 'inventory')
    if (hit && sep === '/' && unchanged(root, candidates, hit.version, fingerprint)) return hit.value
    const src = versions(root, candidates)
    const version = src.map(([f, v]) => f + ':' + v).join('\n') + fingerprint()
    const apps = cached(full ? 'full' : 'inventory', version, () => {
      tracked.clear()
      return appsOf(root).filter(app => !app || safePath(root, app + '/package.json')).map(app => ({
        app, entries: inventory(root, app, f => tracked.add(f)),
      }))
    })
    if (!full) return apps
    return cached('detail', version, () => {
      const resolver = new tools.ResolverFactory({
        extensions: ['.tsx', '.ts', '.jsx', '.js', '.vue', '.mjs', '.svelte', '.cjs', '.mts', '.cts'],
        extensionAlias: { '.js': ['.js', '.ts', '.tsx', '.jsx'], '.jsx': ['.jsx', '.tsx'], '.mjs': ['.mjs', '.mts'], '.cjs': ['.cjs', '.cts'] },
        tsconfig: 'auto', alias: { '@project': [root] },
      })
      const edges = []
      // Imports only say where a listed component is used. With none listed no source is read.
      const users = apps.some(a => a.entries.length) ? src.filter(([f]) => web.test(f) && safePath(root, f)) : []
      for (const [f] of users) {
        const abs = join(root, f)
        const rows = cached(f, stamp(abs), () => imports(tools.parseSync, f, readFileSync(abs, 'utf8')))
        for (const row of rows) {
          const from = dirname(abs)
          const app = apps.find(a => a.app && f.startsWith(a.app + '/'))?.app ?? ''
          const path = resolver.sync(from, row.spec).path ?? (/^[@~]\//.test(row.spec) && resolver.sync(join(root, app), './src/' + row.spec.slice(2)).path)
          if (path && path.startsWith(root + sep)) edges.push({ ...row, from: f, to: slash(relative(root, path)) })
        }
      }
      return apps.map(({ app, entries }) => {
        const items = entries.map(e => ({ ...e }))
        usages(items, edges)
        const tokens = codeTokens(root, app).map(({ as, name, value, kind, dark }) => ({ name: as || name, value, kind, dark }))
        return { app, entries: items, tokens }
      })
    })
  }

  async function weight(entry) {
    if (!entry.file || !web.test(entry.file)) return null
    const hit = bundles.get(entry.id)
    if (hit?.file === entry.file && hit.exported === entry.exported && hit.deps.every(([f, v]) => stamp(f) === v)) return hit.bytes
    const file = join(root, entry.file)
    // pnpm resolves the session's package links into its content-addressed pool.
    // Only that pool can supply dependencies outside the project, never entry files.
    const cache = sessionCache(dir)
    const pool = cache && join(cache, 'node_modules') + sep
    const deps = new Map()
    const build = await tools.rolldown({
      input: 'catalog:entry', platform: 'browser', logLevel: 'silent',
      external: /^react(?:-dom)?(?:\/|$)/,
      resolve: { alias: { '@project': [root], '@': [join(root, entry.app, 'src'), join(root, 'src')] }, modules: ['node_modules', join(dir, 'node_modules')] },
      plugins: [{
        name: 'catalog-entry',
        resolveId(id) { if (id === 'catalog:entry') return '\0catalog' },
        load(id) {
          if (id === '\0catalog') {
            const name = entry.exported.split(' ')[0]
            if (!/^[\w$]+$/.test(name)) throw Error('unsupported export')
            return 'export { ' + name + ' } from ' + JSON.stringify(file)
          }
          if (id.startsWith('\0')) return
          const [path, query] = id.split('?')
          const real = realpathSync(path)
          if (!real.startsWith(root + sep) && !(pool && real.startsWith(pool))) throw Error('outside project')
          deps.set(path, stamp(path))
          if (query === 'raw') return 'export default ' + JSON.stringify(readFileSync(real, 'utf8'))
        },
      }],
    })
    try {
      const { output } = await build.generate({ format: 'es', minify: true })
      const bytes = gzipSync(output.map(o => o.code ?? o.source).join('\n')).length
      bundles.set(entry.id, { bytes, file: entry.file, exported: entry.exported, deps: [...deps] })
      return bytes
    } finally { await build.close() }
  }
  return async ({ op, id }) => {
    if (op === 'summary') return { count: scan(false).reduce((n, a) => n + a.entries.length, 0) }
    if (op === 'list') { tools ??= await toolsFor(dir); return scan(true) }
    const e = scan(false).flatMap(a => a.entries).find(e => e.id === id)
    if (!e || [e.file, e.preview, e.source].some(f => f && !safePath(root, f))) return null
    if (op === 'weight') { tools ??= await toolsFor(dir); return { bytes: await weight(e).catch(() => null) } }
    if (op === 'preview') return e.preview
    if (op === 'context') return { name: e.name, source: e.source, file: e.file, story: safePath(root, e.story, true) ? e.story : null, exported: e.exported }
    return null
  }
}

if (parentPort && workerData?.catalog) {
  const ask = catalog(workerData.project, workerData.dir)
  parentPort.on('message', async ({ seq, data }) => {
    try { parentPort.postMessage({ seq, result: await ask(data) }) }
    catch (e) { console.error('catalog', e); parentPort.postMessage({ seq, error: true }) }
  })
}
