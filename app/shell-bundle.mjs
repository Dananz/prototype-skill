// The page's own shell (shell/) is some 150 files, and in dev the browser asks for each. Once it is up,
// the server bundles them, with the bundler Vite itself ships, and answers for each file with a line that
// hands on its exports from the bundle: whoever imports shell/tweaks.ts, the shell or a design, has the
// same module. Packages stay outside, so the page has one React. The bundling is a process of its own,
// which gives its memory back, and its result is kept in memory: nothing on disk to be stale or half
// written.
//
// Without a bundle (it didn't build, or PROTO_SHELL_SOURCE=1) the files are served one by one. So they
// are from the first change to one of them, until the server starts again: work on the shell keeps its
// hot updates, and no page mixes the two.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { inlineShellIcons } from './icons.mjs'

const slash = p => p.replaceAll('\\', '/')
const CODE = /(?<!\.d)\.(?:tsx?|mjs)$/
// What the page needs from the start; each panel behind an import() gets files of its own.
const START = ['shell.ts', 'sync-bar.ts', 'jsx.ts']
// The one file of the page's outside shell/ that goes in with it.
const ALSO = 'share/jsx-prod.ts'

const list = app => [...readdirSync(join(app, 'shell'), { recursive: true }).map(f => `shell/${slash(f)}`).filter(f => CODE.test(f)).sort(), ALSO]
/** Another one after any file the bundle could hold was written, added or removed. */
const stamp = app => list(app).map(f => { const s = statSync(join(app, f)); return `${f}:${s.size}:${s.mtimeMs}` }).join('\n')

/**
 * The shell as few files. `files`: [name, code] of each. `entries`: [f, code], what shell/<f> says instead
 * of its own code. `hash`: of it all. `stamp`: of the files it was made from. Throws when anything in it
 * isn't known to work from a bundle.
 */
export async function bundleShell(appDir, mode = 'development') {
  const app = slash(realpathSync(appDir)), shell = `${app}/shell`, stamped = stamp(app)
  const vite = createRequire(join(app, 'package.json')).resolve('vite/package.json')
  const { rolldown } = await import(pathToFileURL(createRequire(realpathSync(vite)).resolve('rolldown')))
  // The start's first, so their code runs in the order it does as separate files.
  const names = list(app).filter(f => f.startsWith('shell/')).map(f => f.slice(6)).filter(f => !START.includes(f))
  const inputs = [...START, ...names]
  const graph = new Map()
  let place
  // Which file a module goes in: the start's, else one with what the same panels load.
  const plan = () => {
    const reach = from => {
      const seen = new Set(), todo = [...from]
      for (let id; (id = todo.pop());) if (graph.has(id) && !seen.has(id)) { seen.add(id); todo.push(...graph.get(id).now) }
      return seen
    }
    const start = reach(START.map(f => `${shell}/${f}`))
    const panels = [...new Set([...graph.values()].flatMap(m => m.later))].filter(id => !start.has(id)).sort().map(id => reach([id]))
    return id => start.has(id) ? 'core' : panels.flatMap((p, i) => p.has(id) ? [i] : []).join('-') || null
  }
  const placeOf = id => (place ??= plan())(slash(id))
  const build = await rolldown({
    input: Object.fromEntries(inputs.map(f => [f, `${shell}/${f}`])), cwd: app, platform: 'browser', logLevel: 'silent', preserveEntrySignatures: 'strict',
    transform: { jsx: { runtime: 'automatic' }, define: { 'import.meta.env.MODE': JSON.stringify(mode) } },
    plugins: [inlineShellIcons(app), {
      name: 'proto-shell-files',
      resolveId(id, importer) {
        if (!importer) return null
        if (!id.startsWith('.')) return { id, external: true }
        // The session, a stylesheet and anything else of the page's stay modules of their own.
        const file = posix.join(posix.dirname(slash(importer)), id).slice(app.length)
        return (file.startsWith('/shell/') || file === `/${ALSO.replace(/\.ts$/, '')}`) && !/\.(?:css|json)$/.test(file) ? null : { id: file, external: 'absolute' }
      },
      transform(code, id) {
        const next = code.replace(/(import\.meta\.hot\.accept\(\s*)(['"])(\.[^'"]+)\2/g, (_, call, q, dep) => `${call}${q}${posix.join(posix.dirname(slash(id)), dep).slice(app.length)}${q}`)
        return next === code ? null : { code: next, map: null }
      },
      moduleParsed(m) { graph.set(slash(m.id), { now: m.importedIds.map(slash), later: m.dynamicallyImportedIds.map(slash) }) },
    }],
  })
  let output
  try {
    // Names are kept, so an error's stack still reads.
    ({ output } = await build.generate({
      format: 'esm', minify: { compress: false, mangle: false }, entryFileNames: '[name].mjs', chunkFileNames: '[name].mjs',
      codeSplitting: { groups: [
        { name: 'core', debugName: 'core', priority: 1, test: id => placeOf(id) === 'core' },
        { name: placeOf, debugName: 'panels' },
      ] },
    }))
  } finally { await build.close() }
  // import.meta.url, say, would name another file here, and an accept() not rewritten above another module.
  for (const x of output) if (x.type !== 'chunk' || /\bimport\.meta\.(?!hot\b|env\b)|\bhot\??\.accept\((?!\s*["'`]\/)/.test(x.code)) throw new Error(`${x.fileName} can't be bundled`)
  const chunks = new Map(output.map(x => [x.fileName, x])), hash = createHash('sha256')
  for (const [name, x] of chunks) hash.update(`${name}\n${x.code}\n`)
  const entries = inputs.map(f => {
    const x = chunks.get(`${f}.mjs`), from = `from './${posix.basename(f)}.mjs'`
    return [f, x.moduleIds.length ? `export * ${from}\n${x.exports.includes('default') ? `export { default } ${from}\n` : ''}` : x.code]
  })
  return { hash: hash.digest('hex').slice(0, 12), files: output.map(x => [x.fileName, x.code]), entries, stamp: stamped }
}

const CHILD = '--bundle-shell'
if (process.argv[2] === CHILD) {
  bundleShell(process.argv[3], process.argv[4]).then(b => process.stdout.write(JSON.stringify(b)), e => { process.stderr.write(String(e?.message || e)); process.exitCode = 1 })
}

const bundled = (appDir, mode) => new Promise((done, fail) => {
  execFile(process.execPath, [join(appDir, 'shell-bundle.mjs'), CHILD, appDir, mode], { maxBuffer: 1 << 28, timeout: 8000, windowsHide: true }, (e, out, err) => {
    try {
      if (e) throw new Error(err.trim().split('\n')[0] || e.message)
      const b = JSON.parse(out)
      done({ ...b, files: new Map(b.files), entries: new Map(b.entries) })
    } catch (x) { fail(x) }
  })
})

/** The dev server's side. `dropped` is told when the bundle is given up: every open page is then to load again. */
export function shellBundle(appDir, dropped) {
  let server, bundle = null, used = false, building
  // Settled once: a page gets either all of the bundle or none of it.
  const need = () => building ??= process.env.PROTO_SHELL_SOURCE ? Promise.resolve()
    : bundled(appDir, server.config.mode).then(b => { bundle = b; used = true }, e => console.error(`the shell is served file by file: ${e.message}`))
  // Vite names a file by its real path, and an app reached through a link has two.
  const inApp = id => { const f = slash(id), root = [server.config.root, slash(realpathSync(appDir))].find(d => f.startsWith(`${d}/`)); return root ? f.slice(root.length + 1) : '' }
  // The bundle's files have an address of their own, by its hash: a page left open over a restart can't
  // get one of another bundle. Imports between them are relative, also from the shell files' stand-ins.
  const nameOf = (id, importer) => {
    const home = `shell/~${bundle.hash}/`
    if (id.startsWith(`/${home}`)) return id.slice(home.length + 1)
    const from = importer && id.startsWith('.') ? inApp(importer) : ''
    return from.startsWith('shell/') ? posix.join(posix.dirname(from.startsWith(home) ? from.slice(home.length) : from.slice(6)), id) : ''
  }
  const fresh = () => { try { return stamp(appDir) === bundle.stamp } catch { return false } }
  // Its files keep their addresses, for a page that is still loading them: it is told to load again after.
  function drop() {
    used = false
    dropped()
    const { moduleGraph, hot } = server.environments.client
    moduleGraph.invalidateAll()
    hot.send({ type: 'full-reload' })
  }
  return {
    name: 'proto-shell-bundle', apply: 'serve', enforce: 'pre',
    configureServer(s) {
      server = s
      s.httpServer?.once('listening', need)
    },
    resolveId(id, importer) {
      const name = bundle && nameOf(id, importer)
      return name && bundle.files.has(name) ? `${server.config.root}/shell/~${bundle.hash}/${name}` : null
    },
    async load(id) {
      if (!CODE.test(id)) return null
      const file = inApp(id)
      if (!file.startsWith('shell/')) return null
      await need()
      const home = bundle && `shell/~${bundle.hash}/`
      const code = bundle && (file.startsWith(home) ? bundle.files.get(file.slice(home.length)) : used && bundle.entries.get(file.slice(6)))
      return typeof code !== 'string' ? null : { code, map: { mappings: '' } }
    },
    // Asked for each page too: a watcher can miss a change, or not be listening yet.
    async transformIndexHtml() {
      await need()
      if (used && !fresh()) drop()
    },
    async hotUpdate({ file }) {
      const f = inApp(file)
      if (!building || this.environment.name !== 'client' || !(f.startsWith('shell/') && CODE.test(f)) && f !== ALSO) return
      await building
      if (!used) return
      if (!fresh()) drop()
      return []
    },
  }
}
