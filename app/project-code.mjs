// The project's own components in a prototype: `import { Select } from '@project/src/ui/Select'`
// loads the real file, with the project's path aliases (resolve.tsconfigPaths in vite.config.mjs) and
// its installed packages. This adds what Vite leaves out for a file above its root:
// - an alias used in a .vue or .css file (a tsconfig's `include` usually covers only TS and JS), or
//   one written only in the project's bundler config (`@/` is then its src folder);
// - a package the project declares but hasn't installed, found among the prototype app's own;
// - the Tailwind classes of each project file a design loads (shell.css only scans this app);
// - an answer to "does this component load here?", for `proto system add`.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const slash = p => p.replaceAll('\\', '/')
const bare = id => slash(id.split('?')[0])
const real = p => { try { return realpathSync(p) } catch { return p } }
const inside = (dir, f) => f.startsWith(`${dir}/`)
const CODE = /\.(?:[jt]sx?|mjs|vue|svelte)$/

/** Whether a module is the project's own source: under root, not in this app and not a package's. */
export function projectFile({ root, appDir }) {
  const roots = [...new Set([root, real(root)].map(slash))], apps = [...new Set([appDir, real(appDir)].map(p => slash(p).replace(/\/$/, '')))]
  return id => { const f = bare(id); return !f.includes('/node_modules/') && !apps.some(a => inside(a, f)) && roots.some(r => inside(r, f)) }
}

// What a component imports that only runs in its own framework or on a server. Each says why, for the
// catalog entry of the copy that takes its place.
const ELSEWHERE = [
  [/^(?:react-native|expo)(?:$|[-/])|^@react-native|^@expo\//, 'needs React Native'],
  [/^next\//, 'needs the Next.js runtime'],
  [/^(?:#app|#imports|nuxt)(?:$|\/)/, 'needs the Nuxt runtime'],
  [/^server-only$/, 'runs on the server only'],
  [/^(?:node:.+|fs|fs\/promises|path|child_process|crypto|net|http|https|os)$/, 'uses Node on the server'],
]
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*(['"])([^'"\n]+)\1/g
// Types vanish when the file is compiled, and a commented import never ran.
const importsOf = code => [...code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').replace(/\b(?:import|export)\s+type\b[^'"]*(['"])[^'"\n]+\1/g, '').matchAll(IMPORT)].map(m => m[2])

/** Why a file can't run in a prototype, read off its own text: a list, empty when nothing stands out. */
export function runsElsewhere(code) {
  const why = importsOf(code).flatMap(id => { const hit = ELSEWHERE.find(([re]) => re.test(id)); return hit ? [`${hit[1]} (${id})`] : [] })
  if (/^\s*(['"])use server\1/m.test(code)) why.push('is a server action (use server)')
  const env = code.match(/\bprocess\.env\.(?!NODE_ENV\b)(\w+)/)
  if (env) why.push(`reads process.env.${env[1]}, which a browser doesn't have`)
  return [...new Set(why)]
}

/** The project files a set of files loads, followed through their imports with the build's own resolver. */
export async function projectClosure(ctx, files, isProject) {
  const out = new Set(), seen = new Set(), todo = [...files]
  while (todo.length) {
    const file = todo.pop()
    if (seen.has(file)) continue
    seen.add(file)
    if (!CODE.test(file) || !existsSync(file)) continue
    if (isProject(file)) out.add(file)
    for (const id of importsOf(readFileSync(file, 'utf8'))) {
      const hit = await ctx.resolve(id, file).catch(() => null)
      if (hit && !hit.external && isProject(hit.id)) todo.push(hit.id.split('?')[0])
    }
  }
  return [...out].sort()
}

export function projectCode({ root, appDir }) {
  const isProject = projectFile({ root, appDir })
  const sheet = slash(join(real(appDir), 'shell', 'shell.css')), sheets = new Set([sheet, slash(join(appDir, 'shell', 'shell.css'))])
  // The scanned files live in a stylesheet of their own: Tailwind compiles again when a file it read
  // changes, not when a plugin hands it other text. In .proto/, so it survives a restart and the first
  // paint has its classes.
  const listFile = join(appDir, '.proto', 'project-sources.css')
  const listed = new Set()
  let server = null, timer = null, serving = false
  const save = () => {
    mkdirSync(dirname(listFile), { recursive: true })
    writeFileSync(listFile, `/* Project files the designs load, for Tailwind (project-code.mjs). */\n${[...listed].sort().map(f => `@source ${JSON.stringify(slash(relative(dirname(real(listFile)), f)))};\n`).join('')}`)
  }
  const list = file => {
    if (listed.has(file)) return
    listed.add(file)
    clearTimeout(timer)
    timer = setTimeout(() => {
      // Never the server's end: the classes then come with its next refresh.
      try {
        save()
        const env = server?.environments.client
        for (const m of env?.moduleGraph.getModulesByFile(sheet) ?? []) env.reloadModule(m).catch(() => {})
      } catch (e) { console.error(`project classes: ${e?.message || e}`) }
    }, 40)
  }
  return {
    name: 'proto-project-code',
    enforce: 'pre',
    configResolved(config) { serving = config.command === 'serve' },
    configureServer(s) {
      server = s
      try {
        for (const [, f] of readFileSync(listFile, 'utf8').matchAll(/@source ("[^"]+")/g)) { const p = slash(join(dirname(real(listFile)), JSON.parse(f))); if (existsSync(p)) listed.add(p) }
      } catch { /* none yet */ }
      save()
      s.middlewares.use('/__proto/loads', (req, res) => {
        const file = new URL(req.url, 'http://x').searchParams.get('file') || ''
        const answer = (code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)) }
        if (req.method !== 'GET' || !isProject(file) || !CODE.test(file) || !existsSync(file)) return answer(400, { error: 'file: a source file of the project' })
        loads(s, file, isProject).then(r => answer(200, r), e => answer(500, { error: String(e?.message || e).slice(0, 300) }))
      })
    },
    async resolveId(id, importer, options) {
      if (!importer || !isProject(importer) || /^(?:[./\0]|virtual:|https?:|data:)/.test(id)) return null
      const next = (what, from) => this.resolve(what, from, { ...options, skipSelf: true }).catch(() => null)
      const found = await next(id, importer)
      if (found) return found
      const from = importer.split('?')[0]
      if (!/\.[jt]sx?$/.test(from)) { const hit = await next(id, `${from}.ts`); if (hit) return hit }
      if (/^[@~]\//.test(id)) {
        for (let d = dirname(from); isProject(join(d, 'x')); d = dirname(d)) {
          if (!existsSync(join(d, 'package.json'))) continue
          const hit = await next(join(d, 'src', id.slice(2)), from) ?? await next(join(d, id.slice(2)), from)
          if (hit) return hit
          break
        }
        return null
      }
      return next(id, join(appDir, 'src', 'main.ts'))
    },
    transform(code, id) {
      const file = bare(id)
      if (serving && sheets.has(file)) return { code: code.replace(/@source\s+["']\.\.\/src["'];/, m => `${m}\n@import "../.proto/project-sources.css";`), map: null }
      if (serving && CODE.test(file) && isProject(file)) list(file)
      return null
    },
  }
}

/** Whether a project file, and every project file it imports, compiles in this app: what a browser
 *  would ask the dev server for, asked here. What fails only when it runs still needs a look. */
async function loads(server, file, isProject) {
  const env = server.environments.client, problems = [], missing = new Set(), files = []
  const seen = new Set(), todo = [real(file)] // Vite names modules by their real path
  while (todo.length && seen.size < 400) {
    const f = todo.shift()
    if (seen.has(f)) continue
    seen.add(f)
    files.push(slash(f))
    if (CODE.test(f)) for (const why of runsElsewhere(readFileSync(f, 'utf8'))) problems.push({ file: slash(f), why })
    const url = `/@fs/${slash(f).replace(/^\//, '')}`
    try {
      await env.transformRequest(url)
      for (const m of (await env.moduleGraph.getModuleByUrl(url))?.importedModules ?? []) if (m.file && isProject(m.file) && !/\.(?:css|scss|less|svg|png|jpe?g|webp|json)$/.test(m.file)) todo.push(m.file)
    } catch (e) {
      // The compiler stops at a file's first import it can't find; every one is wanted, in one go.
      const lost = []
      for (const id of new Set(importsOf(readFileSync(f, 'utf8')))) {
        const hit = await env.pluginContainer.resolveId(id, f).catch(() => null)
        if (!hit) lost.push(id)
        else if (isProject(hit.id) && CODE.test(bare(hit.id))) todo.push(hit.id.split('?')[0])
      }
      for (const id of lost) {
        const pkg = /^[./~#]|^@\//.test(id) ? null : id.split('/').slice(0, id.startsWith('@') ? 2 : 1).join('/')
        if (pkg) missing.add(pkg)
        problems.push({ file: slash(f), why: `can't find ${id}` })
      }
      if (!lost.length) problems.push({ file: slash(f), why: String(e?.message || e).split('\n')[0].slice(0, 200) })
    }
  }
  return { ok: !problems.length, files, problems, missing: [...missing] }
}
