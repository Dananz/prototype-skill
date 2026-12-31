import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs, { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { catalog, inventory, safePath, usages } from '../scripts/catalog.mjs'
import { codeTokens } from '../scripts/code-design.mjs'
import { receive } from '../app/server.mjs'

function fixture(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'kestrel-catalog-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'Kestrel'), app = '.prototypes/_project', local = '.prototypes/_design/'
  function put(f, body) {
    const path = join(root, f)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, body)
    return path
  }
  put('package.json', '{}')
  put('src/Button.tsx', 'export function Button() { return <button /> }\n')
  put('DESIGN.md', '## Components\n\n- **Button**: `@src/Button.tsx`\n  - Export: `Button`\n')
  return { root, app, local, put, ask: catalog(root, join(root, app)) }
}

test('merges the local overlay, validates the copy and follows story creation and removal', async t => {
  const { root, local, put, ask } = fixture(t)
  put(local + 'DESIGN.md', '## Components\n\n- **Button**\n  - Prototypes: copied\n  - Copy: `copies/Button.tsx`\n  - Props: `children`, `disabled`\n')
  const copy = local + 'copies/Button.tsx'
  put(copy, 'export default function Button() {}')
  const [entry] = inventory(root, '')
  assert.equal(entry.status, 'copied')
  assert.equal(entry.source, 'src/Button.tsx')
  assert.equal(entry.preview, copy)
  assert.equal(entry.exported, 'default')
  assert.deepEqual(entry.props, ['children', 'disabled'])
  assert.equal(entry.lines, 1)
  const preview = () => ask({ op: 'preview', id: 'Button' })
  assert.equal(await preview(), copy)
  const f = put(entry.story, 'export default function Example() {}')
  assert.equal(await preview(), local + 'stories/Button.tsx')
  rmSync(f)
  assert.equal(await preview(), copy)
  assert.equal(await ask({ op: 'preview', id: '../src/Button.tsx' }), null)
  assert.equal(await ask({ op: 'weight', id: 'Button/../Button' }), null)
})

test('planned entries follow only picked, unbuilt variants and carry a source route', async t => {
  const { root, put, app, ask } = fixture(t)
  const dir = app + '/src/protos/orders/'
  put(dir + 'parts.tsx', 'export function Badge() {}')
  const meta = { variants: { A: 'One' }, picked: 'A', components: { A: [{ name: 'Badge', app: '', file: 'parts.tsx' }] } }
  put(dir + 'meta.ts', 'export default ' + JSON.stringify(meta))
  const [badge] = inventory(root, '')
  assert.equal(badge.from, 'orders/A')
  assert.equal(badge.status, 'planned')
  assert.equal(badge.preview, dir + 'parts.tsx')
  assert.equal((await ask({ op: 'summary' })).count, 2)
  put(dir + 'meta.ts', 'export default ' + JSON.stringify({ ...meta, built: ['A'] }))
  assert.equal((await ask({ op: 'summary' })).count, 1)
})

test('app-specific routes and stories stay distinct when two apps share a component', async t => {
  const { root, put, local, ask } = fixture(t)
  put('package.json', '{"workspaces":["apps/*"]}')
  for (const app of ['shop', 'admin']) put('apps/' + app + '/package.json', JSON.stringify({ name: app, dependencies: { react: '*' } }))
  const [shop, admin] = ['apps/shop', 'apps/admin'].map(a => inventory(root, a)[0])
  assert.notEqual(shop.id, admin.id)
  put(shop.story, 'export default function Story() {}')
  assert.equal(await ask({ op: 'preview', id: shop.id }), local + 'apps/shop/stories/Button.tsx')
  assert.equal(await ask({ op: 'preview', id: admin.id }), 'src/Button.tsx')
  assert.ok(!JSON.stringify(await ask({ op: 'context', id: shop.id })).includes(root))
})

test('rejects traversal, linked files, linked ancestors, non-source entries and unsafe story targets', async t => {
  const { root, put, local, ask } = fixture(t)
  const outside = put('../other/out.tsx', 'export function Outside() {}')
  for (const path of ['../other/out.tsx', 'src/../../other/out.tsx', '/etc/passwd', 'src/..\\other', 'C:/outside', '.git/config', 'node_modules/pkg/index.js']) assert.equal(safePath(root, path, true), false)
  mkdirSync(join(root, local), { recursive: true })
  symlinkSync(dirname(outside), join(root, local, 'stories'), 'dir')
  symlinkSync(outside, join(root, 'src/Link.tsx'))
  symlinkSync(put('../other/DESIGN.md', '## Components\n- **Private**'), join(root, local, 'DESIGN.md'))
  put('DESIGN.md', '## Components\n- **Button**: `@src/Button.tsx`\n- **Link**: `@src/Link.tsx`\n- **Other**: `@../other/out.tsx`\n- **Secret**: `@package.json`')
  const rows = inventory(root, '')
  assert.equal(rows.length, 4)
  assert.equal(rows.filter(e => e.preview).length, 1)
  assert.ok(rows.every(e => e.story === null))
  assert.equal(await ask({ op: 'preview', id: 'Link' }), null)
  put('src/theme.css', '@import "./escape.css";\n:root{--color-paper:#ffffff;}')
  symlinkSync(put('../other/theme.css', ':root{--color-private:#aa2233;}'), join(root, 'src/escape.css'))
  assert.deepEqual(codeTokens(root, '').map(t => t.name), ['paper'])
})

test('tracks the selected export through barrel aliases, cycles, copies and duplicate imports', () => {
  const entries = [{ file: 'copy', source: 'ui', name: 'Button', exported: 'default' }]
  usages(entries, [
    { from: 'barrel', to: 'ui', name: 'Button', as: 'Action' },
    { from: 'ui', to: 'barrel', name: 'Action', as: 'Button' },
    { from: 'page', to: 'barrel', name: 'Action' }, { from: 'page', to: 'ui', name: 'Button' },
    { from: 'other', to: 'ui', name: 'Icon' }, { from: 'prototype', to: 'copy', name: 'default' },
  ])
  assert.deepEqual(entries[0].uses, ['page', 'prototype'])
})

test('only server-resolved catalog subjects reach the inbox, never a pick or forged path', t => {
  const { root } = fixture(t)
  const route = '__catalog/Button', context = { name: 'Button', source: 'src/Button.tsx', story: '.prototypes/_design/stories/Button.tsx' }
  const send = (c, catalog) => receive({ comments: [{ route, text: 'Improve preview', ...c }] }, root, { check: true, catalog })
  assert.throws(() => send({ catalog: context }), /route/)
  const known = new Map([[route, context]])
  assert.throws(() => send({ action: 'pick' }, known), /catalog/)
  assert.throws(() => send({ ask: 'variants', target: { tag: 'button' } }, known), /catalog/)
  const [item] = send({ story: true, catalog: { source: '../outside' } }, known).comments
  assert.equal(item.request, 'story')
  assert.deepEqual(item.catalog, context)
})

test('cached paths notice a newly created component and a replaced stories directory', async t => {
  const { root, put, local, ask } = fixture(t)
  rmSync(join(root, 'src/Button.tsx'))
  const context = () => ask({ op: 'context', id: 'Button' })
  assert.equal((await context()).file, null)
  put('src/Button.tsx', 'export function Button() {}')
  assert.equal((await context()).file, 'src/Button.tsx')
  assert.equal((await context()).story, local + 'stories/Button.tsx')
  const outside = put('../other/Button.tsx', 'export default function Story() {}')
  mkdirSync(join(root, local), { recursive: true })
  symlinkSync(dirname(outside), join(root, local, 'stories'), 'dir')
  assert.equal((await context()).story, null)
  assert.equal(await ask({ op: 'preview', id: 'Button' }), 'src/Button.tsx')
})

test('a named copy and its default-exported original have independent import bindings', t => {
  const { root, local, put } = fixture(t)
  put('src/Button.tsx', 'export default function Button(){}')
  put('DESIGN.md', '## Components\n- **Button**: `@src/Button.tsx`\n  - Prototypes: copied\n  - Copy: `copies/Button.tsx`')
  put(local + 'copies/Button.tsx', 'export function Button(){}')
  const [entry] = inventory(root, '')
  assert.equal(entry.exported, 'Button')
  assert.equal(entry.originalExport, 'default')
  usages([entry], [
    { from: 'product', to: entry.source, name: 'default' },
    { from: 'prototype', to: entry.file, name: 'Button' },
    { from: 'unrelated', to: entry.source, name: 'Icon' },
  ])
  assert.deepEqual(entry.uses, ['product', 'prototype'])
})

test('polls check sibling metadata once and notice a linked parent even with the same files', { skip: process.platform === 'win32' }, async t => {
  const { root, put, ask } = fixture(t)
  const dir = join(root, 'docs')
  const paths = [put('docs/design-guide.md', '## Components\n- **Badge**\n'), put('docs/notes.md', 'Notes')]
  execFileSync('git', ['init', '-q', root])
  execFileSync('git', ['-C', root, 'add', 'docs'])
  const poll = () => ask({ op: 'summary' })
  await poll()
  await poll()
  const calls = []
  let failOnce = false
  for (const name of ['lstatSync', 'statSync', 'realpathSync']) {
    const original = fs[name]
    t.mock.method(fs, name, (path, ...args) => {
      if (failOnce && path === dir && name === 'realpathSync') {
        failOnce = false
        throw Error('transient directory error')
      }
      if (path === dir || paths.includes(path)) calls.push(path)
      return original(path, ...args)
    })
  }
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  assert.equal((await poll()).count, 2)
  assert.deepEqual(calls.sort(), [dir, ...paths].sort())
  const outside = join(root, '../docs')
  renameSync(dir, outside)
  symlinkSync(outside, dir, 'dir')
  assert.equal((await poll()).count, 1)
  rmSync(dir)
  renameSync(outside, dir)
  assert.equal((await poll()).count, 2)
  failOnce = true
  put('docs/design-guide.md', 'No components')
  assert.equal((await poll()).count, 1)
  assert.equal(failOnce, false)
})

test('reads no source until a component is listed, then finds where it is used', async t => {
  const { root, app, put, ask } = fixture(t)
  // Stands in for the session's Vite: reports each parse, and resolves an import to its .tsx file.
  const lib = app + '/node_modules/', parsed = globalThis.kestrelParsed = []
  t.after(() => { delete globalThis.kestrelParsed })
  put(lib + 'vite/package.json', '{"main":"index.js"}')
  put(lib + 'vite/index.js', '')
  put(lib + 'rolldown/package.json', '{"exports":{".":"./index.js","./experimental":"./experimental.js"}}')
  put(lib + 'rolldown/index.js', '')
  put(lib + 'rolldown/experimental.js', `const { join } = require('node:path')
exports.parseSync = (file, text) => {
  globalThis.kestrelParsed.push(file)
  const rows = [...text.matchAll(/import \\{ (\\w+) \\} from '([^']+)'/g)]
  return { module: { staticImports: rows.map(m => ({ moduleRequest: { value: m[2] }, entries: [{ importName: { name: m[1] } }] })), staticExports: [], dynamicImports: [] } }
}
exports.ResolverFactory = class { sync(from, spec) { return { path: join(from, spec) + '.tsx' } } }`)
  put('src/Page.tsx', "import { Button } from './Button'\n")
  put('src/theme.css', ':root { --color-paper: #ffffff; }')
  const list = async () => { parsed.length = 0; return (await ask({ op: 'list' }))[0] }
  put('DESIGN.md', '# Kestrel\n')
  const none = await list()
  assert.deepEqual([none.entries, none.tokens.map(t => t.name), parsed], [[], ['--color-paper'], []])
  put('src/theme.css', ':root { --color-ink: #000000; }')
  assert.deepEqual([(await list()).tokens.map(t => t.name), parsed], [['--color-ink'], []])
  put('DESIGN.md', '## Components\n- **Button**: `@src/Button.tsx`\n')
  assert.deepEqual((await list()).entries.map(e => e.uses), [['src/Page.tsx']])
  assert.deepEqual(parsed.sort(), ['src/Button.tsx', 'src/Page.tsx'])
  // Edits, a file moved behind a link and a deletion are each seen by the next list.
  put('src/Other.tsx', "import { Button } from './Button'\n")
  assert.deepEqual((await list()).entries[0].uses, ['src/Other.tsx', 'src/Page.tsx'])
  assert.deepEqual(parsed, ['src/Other.tsx'])
  renameSync(join(root, 'src/Other.tsx'), join(root, '../Other.tsx'))
  if (process.platform !== 'win32') symlinkSync(join(root, '../Other.tsx'), join(root, 'src/Other.tsx'))
  assert.deepEqual((await list()).entries[0].uses, ['src/Page.tsx'])
  rmSync(join(root, 'src/Page.tsx'))
  assert.deepEqual((await list()).entries[0].uses, [])
})
