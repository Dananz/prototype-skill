// A star is drawn by the gallery, so the stills stay as they are. Anything else that changes with it,
// or a variant that could show the star itself, has them taken again. Goes through the page's own route.
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import fs, { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

test('a star keeps the gallery stills, and nothing else does', async t => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'proto-star-')))
  t.after(() => rmSync(project, { recursive: true, force: true }))
  const root = join(project, '.prototypes', '_project'), src = join(root, 'src'), folder = join(src, 'protos', 'home')
  cpSync(new URL('../app', import.meta.url), root, { recursive: true })
  for (const name of ['tweaks', 'slot', 'go']) cpSync(join(root, 'adapters', `${name}.react.ts`), join(src, `${name}.ts`))
  writeFileSync(join(root, 'session.json'), '{}')
  const put = (path, text) => { const to = join(src, path); mkdirSync(join(to, '..'), { recursive: true }); writeFileSync(to, text); return to }
  const meta = { title: 'Home', variants: { A: 'One', B: 'Two' } }
  const setMeta = fields => put('protos/home/meta.ts', `// Prototype: Home.\nexport default ${JSON.stringify({ ...meta, ...fields }, null, 2)}\n`)
  const variant = "import { Tile } from './parts'\nexport default () => <Tile />\n"
  const parts = "import { useTweaks } from '../../tweaks'\nimport { Row } from '../about/row'\nexport const Tile = () => <Row />\n"
  put('protos/home/B.tsx', variant); put('protos/home/parts.tsx', parts); put('protos/about/row.tsx', 'export const Row = () => <p>Row</p>\n')
  put('protos/home/A.tsx', variant); setMeta()

  const was = process.env.PROTO_SKILL
  process.env.PROTO_SKILL = '' // no Chrome: a still that isn't on disk is unavailable
  t.after(() => { if (was === undefined) delete process.env.PROTO_SKILL; else process.env.PROTO_SKILL = was })
  const load = name => import(pathToFileURL(join(root, name)))
  const [{ prototypeServer }, { stillKey }] = await Promise.all(['server.mjs', 'stills.mjs', 'share/routes.mjs'].map(load))
  t.mock.method(fs, 'watch', () => new EventEmitter())
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  const clock = t.mock.timers
  clock.enable({ apis: ['Date', 'setInterval'], now: Date.now() })
  const routes = new Map(), httpServer = new EventEmitter()
  prototypeServer({}).configureServer({ ws: { clients: new Set(), send() {} }, httpServer, watcher: new EventEmitter(), middlewares: { use: (path, fn) => { if (typeof path === 'string') routes.set(path, fn) } } })
  const site = createServer((req, res) => { req.url = req.url.slice('/__proto'.length); routes.get('/__proto')(req, res) })
  site.listen(0, '127.0.0.1')
  await once(site, 'listening')
  t.after(() => { httpServer.emit('close'); site.closeAllConnections(); site.close() })
  const post = async (path, body) => {
    const r = await fetch(`http://127.0.0.1:${site.address().port}/__proto/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    assert.equal(r.status, 200, await r.clone().text())
    return r.json()
  }
  const at = { route: 'home/A', w: 1200, h: 750, theme: 'light' }
  const key = () => { clock.tick(1001); return stillKey(root, at) } // the folders are walked once a second at most
  const star = (on = true, variant = 'B') => post('fav', { proto: 'home', variant, on })
  const tick = () => sleep(20) // some file systems keep times to a few milliseconds
  await post('still', at) // the stills are loaded

  const first = key(), dir = join(root, '.proto', 'stills')
  mkdirSync(dir, { recursive: true })
  for (const end of ['.webp', '-s.webp']) writeFileSync(join(dir, first + end), '')
  await star()
  assert.match(readFileSync(join(folder, 'meta.ts'), 'utf8'), /"favorites": \[\n\s*"B"\n\s*\]/)
  assert.equal(key(), first, 'starred')
  assert.equal((await post('still', at)).hash, first, 'the page gets the still that is there')
  await star(true, 'A')
  assert.equal(key(), first, 'another star')
  await star(false); await star(false, 'A')
  assert.equal(key(), first, 'unstarred')

  // Whatever changes before, with or after a star still has the stills taken again.
  const row = join(src, 'protos/about/row.tsx'), tile = join(folder, 'parts.tsx'), theme = join(src, 'theme.css')
  for (const [what, before, after] of [
    ['an edit just before the star', () => writeFileSync(tile, parts + '// 1\n')],
    ['an edit just after it', null, () => writeFileSync(tile, parts + '// 2\n')],
    ['an edit that keeps the old time', null, () => { const { atime, mtime } = statSync(tile); writeFileSync(tile, parts + '// 3\n'); utimesSync(tile, atime, mtime) }],
    ['a new file', null, () => writeFileSync(join(folder, 'extra.ts'), '')],
    ['a file moved away', null, () => renameSync(join(folder, 'extra.ts'), join(project, 'extra.ts'))],
    ['a pick', null, () => setMeta({ favorites: ['B'], picked: 'B' })],
    ['a star written by someone else', null, () => setMeta({ favorites: ['A', 'B'] })],
    ['the shared theme', null, () => writeFileSync(theme, '/* new */')],
  ]) {
    await star(false); await star(false, 'A')
    const base = key()
    await tick()
    before?.()
    await star()
    after?.()
    assert.notEqual(key(), base, what)
  }

  // A variant that could draw the star, itself or through a file it imports, gives up the shortcut.
  for (const [path, code] of [
    ['protos/home/A.tsx', "import meta from './meta'\nexport default () => <p>{String(meta)}</p>\n"],
    ['protos/home/A.tsx', "import { protos } from '../../registry'\nexport default () => <p>{protos.length}</p>\n"],
    ['protos/home/A.tsx', "import { Slot } from '../../slot'\nexport default () => <Slot proto=\"home\" id=\"x\" />\n"],
    ['protos/home/A.tsx', "const all = import.meta.glob('../*/*.ts')\nexport default () => <p>{Object.keys(all)}</p>\n"],
    ['protos/home/A.tsx', 'export default () => { void import(`./${name}`); return null }\n'],
    ['protos/home/A.tsx', "import { gone } from './gone'\nexport default () => <p>{gone}</p>\n"],
    ['protos/home/A.tsx', "import x from '../../../shell/shell'\nexport default () => <p>{x}</p>\n"],
    ['protos/about/row.tsx', "export const Row = () => { void fetch('/src/protos/home/meta.ts'); return null }\n"],
    ['protos/about/row.tsx', "export { Row } from '../../ledger/row'\n"],
  ]) {
    put('ledger/row.ts', "import all from '../registry'\nexport const Row = () => all\n")
    const file = join(src, path), old = readFileSync(file)
    writeFileSync(file, code)
    await star(false)
    const base = key()
    await tick()
    await star()
    assert.notEqual(key(), base, code)
    writeFileSync(file, old)
  }
  await star(false)
  const base = key()
  await star()
  assert.equal(key(), base, 'and has it back without that code')
  unlinkSync(row)
  await star(false)
  assert.notEqual(key(), base, 'a file it needs is gone')
})
