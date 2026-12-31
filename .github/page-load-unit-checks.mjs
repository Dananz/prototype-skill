// What the dev server hands the browser when a prototype opens, without a browser or Vite.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { brotliDecompressSync } from 'node:zlib'
import { compression, linkMap } from '../app/compress.mjs'
import { preload } from '../app/preload.mjs'
import { plainData, registryData } from '../app/registry-data.mjs'
import { resumeHmr } from '../app/resume.mjs'
import { shellBundle } from '../app/shell-bundle.mjs'

const root = mkdtempSync(join(tmpdir(), 'proto-page-load-'))
after(() => rmSync(root, { recursive: true, force: true }))
const put = (file, text) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text) }

// ---- source maps ----
const MAP = '\n//# sourceMappingURL=data:application/json;base64,'
test('a module names its source map instead of carrying it', () => {
  assert.equal(linkMap(`let a${MAP}eyJ2IjozfQ==`, '/src/a.tsx'), 'let a\n//# sourceMappingURL=/src/a.tsx.map')
  assert.equal(linkMap(`let a${MAP}eyJ2IjozfQ==`, '/deps/a.js?v=1f'), 'let a\n//# sourceMappingURL=/deps/a.js.map?v=1f')
  assert.equal(linkMap(`let a${MAP}eyJ2IjozfQ==`, '/a.vue?vue&type=style&lang.css'), 'let a\n//# sourceMappingURL=/a.vue.map?vue&type=style&lang.css')
  // Text that only mentions one, a map in the middle, and a body that isn't text stay as they are.
  for (const body of ['let a', `const s = \`${MAP}\`\nlet b`, `${MAP}eyJ9\nlet after`, Buffer.from('x'), undefined]) assert.equal(linkMap(body, '/a.js'), body)
})

const serve = (url, type, body, accept = 'br') => new Promise(done => {
  const headers = {}
  const res = { statusCode: 200, headersSent: false, setHeader: (k, v) => { headers[k.toLowerCase()] = v }, getHeader: k => headers[k.toLowerCase()], end: out => done({ headers, out }) }
  compression()({ method: 'GET', url, headers: { 'accept-encoding': accept } }, res, () => { res.setHeader('content-type', type); res.setHeader('etag', '"1"'); res.end(body) })
})
test('the map stays out compressed or not, and only out of modules', async () => {
  const code = `${'export const a = 1\n'.repeat(200)}`, body = `${code}${MAP}${'A'.repeat(9000)}`
  const br = await serve('/src/a.ts', 'text/javascript', body)
  assert.equal(br.headers['content-encoding'], 'br')
  assert.equal(String(brotliDecompressSync(br.out)), `${code}\n//# sourceMappingURL=/src/a.ts.map`)
  assert.equal((await serve('/src/a.ts', 'text/javascript', body, '')).out, `${code}\n//# sourceMappingURL=/src/a.ts.map`)
  assert.equal((await serve('/a.html', 'text/html', body, '')).out, body)
  assert.equal((await serve('/__proto/x', 'text/javascript', body, '')).out, body)
})

// ---- meta.ts and version.json inside registry.ts ----
const registry = readFileSync(new URL('../app/src/registry.ts', import.meta.url), 'utf8')
test('plain data is read as the module would give it, anything else is left to the module', () => {
  const plain = text => { const json = plainData(text); return json === null ? null : JSON.parse(json) }
  assert.deepEqual(plain('// Prototype: Kestrel. Variant files are named by their letter; names live here.\nexport default {\n  "title": "Kestrel"\n}\n'), { title: 'Kestrel' })
  assert.deepEqual(plain("import type { Meta } from '../../registry-core'\n\nexport default { \"title\": \"A; b\" };\n"), { title: 'A; b' })
  for (const text of [
    '', 'export default', 'export default { "title": "Hal', 'export default { title: "Kestrel" }', 'export default { "title": "Kestrel", }',
    'export default { "title": "Kestrel" } satisfies Meta', 'const a = 1\nexport default { "title": "Kestrel" }', 'export default { "title": "Kestrel" }\nconsole.log(1)',
    "import x from './x'\nexport default { \"title\": \"Kestrel\" }", '/* export default */ export default { "a": 1 }', 'export default { "__proto__": { "title": "x" } }',
  ]) assert.equal(plainData(text), null, text)
  assert.equal(plainData('{"n":1}', true), '{"n":1}')
  assert.equal(plainData('{"n":', true), null)
})

test('registry.ts holds what the files say, in the order the glob lists them, and imports what it cannot read', () => {
  const app = join(root, 'app'), meta = data => `export default ${JSON.stringify(data, null, 2)}\n`
  put('app/src/protos/b/meta.ts', meta({ title: 'B', note: "$& `it's`" }))
  put('app/src/protos/a-b/meta.ts', meta({ title: 'A-B' }))
  put('app/src/protos/a/meta.ts', 'export default { title: `Half')
  put('app/src/protos/a/parts.tsx', 'export const a = 1')
  put('app/src/protos/.hidden/meta.ts', meta({ title: 'hidden' }))
  put('app/src/protos/empty/A.tsx', '')
  put('app/src/history/b/A/2/version.json', '{"n":2}')
  put('app/src/history/b/A/1/version.json', '{"n":1')
  const plugin = registryData(app), { code } = plugin.transform(registry, join(app, 'src', 'registry.ts'))
  assert.match(code, /^import __data0 from "\.\/protos\/a\/meta\.ts";import __data1 from "\.\/history\/b\/A\/1\/version\.json";/)
  const read = name => runInNewContext(`const __data0 = 'a', __data1 = 'one'; JSON.stringify(Object.entries(${code.match(new RegExp(`const ${name} = (\\{[\\s\\S]*?\\n\\})`))[1]}))`)
  assert.deepEqual(JSON.parse(read('metas')), [['./protos/a-b/meta.ts', { title: 'A-B' }], ['./protos/a/meta.ts', 'a'], ['./protos/b/meta.ts', { title: 'B', note: "$& `it's`" }]])
  assert.deepEqual(JSON.parse(read('versionMetas')), [['./history/b/A/1/version.json', 'one'], ['./history/b/A/2/version.json', { n: 2 }]])
  // The designs, and every file that loads only when it is shown, stay Vite's.
  assert.equal(code.match(/import\.meta\.glob/g).length, 3)
  assert.equal(plugin.transform(registry, join(app, 'src', 'other.ts')), null)
  assert.equal(plugin.transform('export const protos = []', join(app, 'src', 'registry.ts')), null)
})

test('a meta.ts or version.json that changes is a change of registry.ts', () => {
  const app = join(root, 'app'), node = { id: 'registry' }, own = { id: 'meta' }
  const ctx = { environment: { moduleGraph: { getModulesByFile: f => f.endsWith('/src/registry.ts') ? new Set([node]) : undefined } } }
  const hot = (file, modules = []) => registryData(app).hotUpdate.call(ctx, { file: join(app, file), modules })
  assert.deepEqual(hot('src/protos/a/meta.ts', [own]), [own, node])
  assert.deepEqual(hot('src/history/b/A/2/version.json'), [node])
  for (const file of ['src/protos/a/A.tsx', 'src/protos/a/deep/meta.ts', 'src/theme.css', 'meta.ts']) assert.equal(hot(file), undefined, file)
})

// ---- a page whose server changed while it loaded ----
const handshake = plugin => {
  let hello
  plugin.configureServer({ ws: { on: (_, fn) => { hello = fn }, send() {} }, config: { logger: { warn() {} } }, environments: { client: { hot: { send() {} }, moduleGraph: { getModulesByFile: () => undefined } } } })
  return data => { let answer; hello(data, { send: m => { answer = m.data } }); return answer }
}
const bootOf = plugin => plugin.transformIndexHtml()[0].children.match(/'(\w+)'/)[1]
test('a page from another server, or from before the bundle was given up, loads again', () => {
  const plugin = resumeHmr(root), hello = handshake(plugin), boot = bootOf(plugin)
  assert.deepEqual(hello({ boot }), { boot, seq: 0 })
  assert.deepEqual(hello({ boot: bootOf(resumeHmr(root)) }), { reload: true })
  plugin.api.renew()
  assert.deepEqual(hello({ boot }), { reload: true })
  assert.deepEqual(hello({ boot: bootOf(plugin) }), { boot: bootOf(plugin), seq: 0 })
})

test('a shell that cannot be bundled is served as it is', async () => {
  put('plain/shell/shell.ts', 'export const createShell = 1')
  const app = realpathSync(join(root, 'plain')), plugin = shellBundle(app, () => assert.fail('nothing to give up'))
  plugin.configureServer({ config: { root: app, mode: 'development' } })
  const say = console.error, said = []
  console.error = m => said.push(m)
  try {
    assert.equal(await plugin.load(join(app, 'shell', 'shell.ts')), null)
    await plugin.transformIndexHtml()
  } finally { console.error = say }
  assert.match(said.join(), /^the shell is served file by file: /)
  assert.equal(plugin.resolveId('./x.mjs', join(app, 'shell', 'shell.ts')), null)
})

// ---- what the page names up front ----
const FILES = {
  '/@vite/client': 'import "/@fs/env.mjs";', '/@fs/env.mjs': '',
  '/src/main.ts': 'import { a } from "/shell/a.ts?t=5";import session from "/session.json?import";\nimport "/broken.ts";const later = () => import("/shell/panel.ts")',
  '/shell/a.ts?t=5': 'import{b}from"/shell/b.mjs";export*from"/deps/react.js?v=1"', '/shell/b.mjs': 'import"/src/main.ts"', '/deps/react.js?v=1': '', '/session.json': '',
  '/src/registry.ts': 'const files = {"./protos/home/A.tsx": () => import("/src/protos/home/A.tsx?t=9").then(m => m.default)}',
  '/src/protos/home/A.tsx?t=9': 'import "/src/protos/home/parts.tsx";import{b}from"/shell/b.mjs"', '/src/protos/home/parts.tsx': '',
}
const page = async (originalUrl, api = {}, cold = []) => {
  const plugin = preload({ now: () => 7, quiet: () => true, sent: (since, files = []) => `${since}:${[...files].sort()}`, ...api }), transformRequest = async url => { if (!(url in FILES)) throw new Error('500'); return { code: FILES[url] } }
  plugin.configureServer({ environments: { client: { transformRequest, moduleGraph: { getModuleByUrl: async url => ({ file: url.split('?')[0], transformResult: url in FILES && !cold.includes(url) ? { code: FILES[url] } : null }) } } } })
  const tags = await plugin.transformIndexHtml.handler('', { originalUrl })
  return { hints: tags.filter(t => t.attrs?.rel === 'modulepreload').map(t => t.attrs.href).sort(), scripts: tags.filter(t => t.tag === 'script').map(t => t.children) }
}
const START = ['/@fs/env.mjs', '/@vite/client', '/deps/react.js?v=1', '/session.json?import', '/shell/a.ts?t=5', '/shell/b.mjs', '/src/main.ts']
test('the page names what it loads at its start, at the addresses it will ask for', async () => {
  assert.deepEqual(await page('/'), { hints: START, scripts: ['globalThis.__protoPage = 7:'] })
})

test('a page that starts is sent what changed since it was read', () => {
  const plugin = resumeHmr(root), hello = handshake(plugin), boot = bootOf(plugin), registry = { isSelfAccepting: false }
  const edit = file => plugin.hotUpdate.call({ environment: { name: 'client' } }, { type: 'update', file, modules: [registry] })
  const reloaded = []
  plugin.configureServer({ ws: { on: (_, fn) => { hello.now = data => { let answer; fn(data, { send: m => { answer = m.data } }); return answer } }, send() {} }, config: { logger: { warn() {} } }, environments: { client: { hot: { send() {} }, reloadModule: async m => { reloaded.push(m) }, moduleGraph: { getModulesByFile: f => f.endsWith('/registry.ts') ? [registry] : undefined } } } })
  edit(join(root, 'src/protos/home/meta.ts'))
  const sent = plugin.api.sent(plugin.api.now())
  assert.deepEqual(hello.now({ boot, page: sent }), { boot, seq: 1 })
  assert.equal(reloaded.length, 0)
  edit(join(root, 'src/protos/away/meta.ts'))
  assert.deepEqual(hello.now({ boot, page: sent }), { boot, seq: 2 })
  assert.deepEqual(reloaded, [registry])
})

test('a file that came and went while a page loaded does not send it back', () => {
  const plugin = resumeHmr(root), boot = bootOf(plugin), updated = [], module = (name, importers) => ({ name, importers: new Set(importers) })
  const graph = { 'src/protos/home/A.tsx.tmp.1': module('gone', []), 'src/protos/home/A.tsx': module('design', ['registry']), 'src/main.ts': module('main', []) }
  let hello
  plugin.configureServer({ ws: { on: (_, fn) => { hello = data => { let answer; fn(data, { send: m => { answer = m.data } }); return answer } }, send() {} }, config: { logger: { warn() {} } }, environments: { client: { hot: { send() {} }, reloadModule: async m => { updated.push(m.name) }, moduleGraph: { getModulesByFile: f => { const m = graph[f.slice(root.replaceAll('\\', '/').length + 1)]; return m && [m] } } } } })
  const page = plugin.api.sent(plugin.api.now())
  for (const file of Object.keys(graph)) plugin.hotUpdate.call({ environment: { name: 'client' } }, { type: 'update', file: join(root, file), modules: [{}] })
  assert.deepEqual(hello({ boot, page }), { boot, seq: 3 })
  assert.deepEqual(updated, ['design', 'main'])
})

test('the design in the address comes along when it is compiled and nobody is editing it', async () => {
  const design = ['/src/protos/home/A.tsx?t=9', '/src/protos/home/parts.tsx'], alone = { hints: START, scripts: ['globalThis.__protoPage = 7:'] }
  for (const url of ['/home/A', '/home/A?dv=1', '/home/A/state']) assert.deepEqual(await page(url), { hints: [...START, ...design].sort(), scripts: ['globalThis.__protoPage = 7:/src/protos/home/A.tsx,/src/protos/home/parts.tsx'] })
  assert.deepEqual(await page('/home/A', { quiet: () => false }), alone)
  assert.deepEqual(await page('/home/A', {}, ['/src/protos/home/A.tsx?t=9']), alone)
  for (const url of ['/home', '/home/B', '/other/A', '/home/a']) assert.deepEqual(await page(url), alone)
})

test('a page whose design changed on the way loads again, once', () => {
  const plugin = resumeHmr(root), hello = handshake(plugin), boot = bootOf(plugin), files = new Set(['/app/src/protos/home/A.tsx'])
  const edit = file => plugin.hotUpdate.call({ environment: { name: 'client' } }, { type: 'update', file, modules: [{}] })
  const first = plugin.api.sent(plugin.api.now(), files)
  assert.equal(plugin.api.quiet(files), true)
  edit('/app/src/protos/other/A.tsx')
  assert.deepEqual(hello({ boot, page: first }), { boot, seq: 1 })
  edit('/app/src/protos/home/A.tsx')
  assert.deepEqual(hello({ boot, page: first }), { reload: true })
  // What it gets then is the design as it was read after the edit, and it isn't sent ahead again.
  assert.equal(plugin.api.quiet(files), false)
  assert.deepEqual(hello({ boot, page: plugin.api.sent(plugin.api.now(), files) }), { boot, seq: 2 })
  // A page that knows its place gets the changes themselves, and one without a design just goes on.
  assert.deepEqual(hello({ boot, seen: 2, page: first }), { boot, seq: 2 })
  assert.deepEqual(hello({ boot }), { boot, seq: 2 })
})
