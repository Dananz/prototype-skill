// The page's list of prototypes reads every meta.ts and every kept version.json (src/registry.ts), one
// request each: over a thousand in a large project. The dev server puts what they hold into registry.ts
// itself instead. A file that isn't plain data (half written, or with code of its own) stays an import
// of the real module, so it works, or fails, as it did. A share builds its own registry (share/plugin.mjs).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const slash = p => p.replaceAll('\\', '/')
const HEAD = /^\s*(?:(?:\/\/[^\n]*|import type [^\n;]*;?[ \t]*)\n\s*)*export default\s/
const GLOB = path => `import.meta.glob<${path.endsWith('.json') ? 'VersionMeta' : 'Meta'}>('${path}', { eager: true, import: 'default' })`
const METAS = './protos/*/meta.ts', VERSIONS = './history/*/*/*/version.json'

/** What a meta.ts or a version.json holds, as JSON; null when only running it can say. */
export function plainData(text, json = false) {
  const body = json ? text : HEAD.test(text) ? text.replace(HEAD, '').replace(/;?\s*$/, '') : null
  // `__proto__` is a plain key in JSON and sets the prototype in code.
  if (body === null || body.includes('__proto__')) return null
  try { return JSON.stringify(JSON.parse(body)) } catch { return null }
}

/** The files a glob like ./protos/*\/meta.ts finds, in the order import.meta.glob lists them. */
function find(src, glob) {
  let found = ['.']
  for (const part of glob.split('/').slice(1)) found = found.flatMap(dir => {
    let names = []
    try { names = readdirSync(join(src, dir)) } catch { /* a file, or gone */ }
    return names.filter(n => part === '*' ? !n.startsWith('.') && n !== 'node_modules' : n === part).map(n => `${dir}/${n}`)
  })
  return found.sort()
}

export function registryData(appDir) {
  const src = join(appDir, 'src'), registry = slash(join(src, 'registry.ts'))
  const mine = file => slash(file).startsWith(`${slash(src)}/`) && /^(?:protos\/[^/]+\/meta\.ts|history\/[^/]+\/[^/]+\/[^/]+\/version\.json)$/.test(slash(file).slice(src.length + 1))
  return {
    name: 'proto-registry-data', apply: 'serve', enforce: 'pre',
    transform(code, id) {
      if (slash(id.split('?')[0]) !== registry || ![METAS, VERSIONS].every(g => code.includes(GLOB(g)))) return null
      const imports = []
      const put = glob => `{${find(src, glob).map(f => {
        let data = null
        try { data = plainData(readFileSync(join(src, f), 'utf8'), f.endsWith('.json')) } catch { /* gone, or being written */ }
        return `\n  ${JSON.stringify(f)}: ${data === null ? `__data${imports.push(f) - 1}` : `JSON.parse(${JSON.stringify(data)})`}`
      }).join(',')}\n}`
      const next = [METAS, VERSIONS].reduce((text, glob) => { const data = put(glob); return text.replace(GLOB(glob), () => data) }, code)
      return { code: imports.map((f, i) => `import __data${i} from ${JSON.stringify(f)};`).join('') + next, map: null }
    },
    // One written, added or removed is a change of registry.ts, as it was through its imports.
    hotUpdate({ file, modules }) {
      if (!mine(file)) return
      const list = [...this.environment.moduleGraph.getModulesByFile(registry) ?? []].filter(m => !modules.includes(m))
      if (list.length) return [...modules, ...list]
    },
  }
}
