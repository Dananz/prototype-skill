// What a share build and the page's server may read: the app, the project and installed packages,
// never a link out of them, a session's own state or a key.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { sharePlugins } from '../app/share/plugin.mjs'
import { filesInside, localPath } from '../app/share/paths.mjs'

const skip = process.platform === 'win32' ? 'links need rights on Windows' : false
const put = (file, text = '') => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text) }

function fixture(t) {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'proto-boundary-')))
  t.after(() => rmSync(top, { recursive: true, force: true }))
  const project = join(top, 'project'), app = join(project, '.prototypes', '_project')
  put(join(app, 'src/protos/demo/meta.ts'), "export default { title: 'Demo', variants: { A: 'One' } }\n")
  put(join(app, 'src/protos/demo/A.tsx'), 'export default () => null\n')
  put(join(app, 'shell/shell.ts')); put(join(app, 'session.json'), '{}')
  put(join(project, 'src/Button.tsx')); put(join(project, '.env.local')); put(join(project, 'server.key'))
  put(join(top, 'outside/notes.ts')); put(join(top, 'store/node_modules/pkg/index.js'))
  const plugins = () => sharePlugins({ scope: { protos: [{ id: 'demo', variants: ['A'] }], start: 'demo/A' }, info: { title: 'Demo' }, session: { project, stack: 'react' }, sharp: null, appDir: app, outDir: join(top, 'out'), report: join(top, 'report.json') })
  return { top, project, app, plugins }
}

test('a share build loads the app, the project and packages, and refuses everything else', t => {
  const { top, project, app, plugins } = fixture(t)
  const boundary = plugins().find(p => p.name === 'proto-share-path-boundary')
  const load = file => boundary.load.handler(file)
  for (const file of [join(app, 'src/protos/demo/A.tsx'), join(project, 'src/Button.tsx?url'), join(top, 'store/node_modules/pkg/index.js'), '\0virtual:x', '/@react-refresh']) assert.equal(load(file), null, file)
  for (const file of [join(top, 'outside/notes.ts'), join(project, '.env.local?raw'), join(project, 'server.key?raw'), join(app, 'session.json?raw')]) assert.throws(() => load(file), /share/i, file)
})

test('a link is judged by where it leads', { skip }, t => {
  const { top, project, app, plugins } = fixture(t)
  mkdirSync(join(project, 'packages'), { recursive: true })
  symlinkSync(join(project, 'src'), join(project, 'packages/ui'))
  symlinkSync(join(top, 'outside'), join(project, 'packages/out'))
  const boundary = plugins().find(p => p.name === 'proto-share-path-boundary')
  assert.equal(boundary.load.handler(join(project, 'packages/ui/Button.tsx')), null)
  assert.throws(() => boundary.load.handler(join(project, 'packages/out/notes.ts')), /outside its allowed source/)
  // One inside the app's own source stops the build before Tailwind scans the folder.
  symlinkSync(join(top, 'outside'), join(app, 'src/linked'))
  assert.throws(plugins, /symbolic link/)
})

test('share paths stay under their folder', { skip }, t => {
  const { top, app } = fixture(t)
  assert.ok(localPath(app, join(app, 'session.json')).isFile())
  assert.equal(localPath(app, join(app, 'nope'), { missing: true }), null)
  assert.throws(() => localPath(app, join(app, '../../server.key')), /leaves its source folder/)
  symlinkSync(join(top, 'outside/notes.ts'), join(app, 'src/notes.ts'))
  assert.throws(() => filesInside(app, join(app, 'src')), /symbolic link/)
})

test('installs run no package code, and the share tools come from the shipped lockfile', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
  const installs = read('scripts/app-sync.mjs').match(/\['(?:install|ci)',[^\]]*\]/g)
  assert.ok(installs.length >= 2 && installs.every(a => a.includes("'--ignore-scripts'")))
  const host = read('scripts/share-host.mjs')
  const pins = host.match(/PINS = \{ wrangler: '([^']+)', sharp: '([^']+)' \}/)
  const lock = JSON.parse(read('scripts/locks/share-tools/package-lock.json')).packages
  assert.equal(lock['node_modules/wrangler'].version, pins[1])
  assert.equal(lock['node_modules/sharp'].version, pins[2])
  assert.ok(read('scripts/locks/share-tools/pnpm-lock.yaml').includes(`version: ${pins[1]}`))
})
