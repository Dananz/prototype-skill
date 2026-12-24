import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { receive } from '../app/server.mjs'
import { trimMeta } from '../app/share/scope.mjs'
import { checkLevels, projectFile, spread } from '../scripts/creativity.mjs'
import { record } from '../scripts/system.mjs'

function fixture(t) {
  const project = mkdtempSync(join(tmpdir(), 'kestrel-'))
  t.after(() => rmSync(project, { recursive: true, force: true }))
  const app = join(project, '.prototypes/_project')
  const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
  put(join(app, 'session.json'), JSON.stringify({ id: 'unit', stack: 'react', project }))
  put(join(app, 'src/theme.css'), '/* Kestrel */')
  const file = id => join(app, 'src/protos/list', id)
  const meta = () => JSON.parse(readFileSync(file('meta.ts'), 'utf8').split('export default ')[1])
  const run = (...args) => {
    const ok = args[0] !== 'reject'
    if (!ok) args.shift()
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/proto.mjs', import.meta.url)), ...args, '--project', project, '--session', 'unit'], { encoding: 'utf8' })
    assert.equal(r.status, ok ? 0 : 1, r.stdout + r.stderr)
    return r.stdout + r.stderr
  }
  return { app, project, run, put, file, meta }
}

test('spread follows the request and skips a new product, even with a saved preference', t => {
  const { project, run, meta } = fixture(t)
  assert.deepEqual(spread(5), [1, 2, 3, 4, 5])
  assert.deepEqual(spread(3, 'bold ideas'), [3, 4, 5])
  assert.deepEqual(spread(2, 'שינוי קטן'), [1, 2])
  assert.match(run('reject', 'level', '--project-default', '4'), /confirmation/)
  assert.equal(existsSync(projectFile(project)), false)
  run('level', '--project-default', '4', '--yes')
  run('add', 'list', '--variants', 'A:First,B:Second')
  assert.equal(meta().levels, undefined)
  run('add', 'list', '--new-product', '--variants', 'C:Third')
  writeFileSync(join(project, 'App.tsx'), 'export default () => null')
  run('add', 'list', '--variants', 'D:Fourth')
  assert.equal(meta().levels, undefined)
  run('level', '--project-default', 'off', '--yes')
  assert.equal(existsSync(projectFile(project)), false)
})

test('request beats prototype, project and agent, without relabeling previous variants', t => {
  const { project, run, meta, put } = fixture(t)
  put(join(project, 'DESIGN.md'), '# Kestrel')
  run('add', 'list', '--variants', 'A:Current,B:One,C:Two', '--spread', '2,4')
  run('level', '--project-default', '3', '--yes')
  run('add', 'list', '--variants', 'D:Three', '--spread', '5')
  run('level', 'list', '2')
  run('add', 'list', '--variants', 'E:Four')
  run('add', 'list', '--variants', 'F:Five', '--level', '5')
  run('add', 'list', '--variants', 'G:Six')
  assert.deepEqual(meta().levels, { A: 1, B: 2, C: 4, D: 3, E: 2, F: 5, G: 2 })
  run('level', 'list/7', '4')
  assert.equal(meta().levels.G, 4)
  run('reject', 'level', 'list/1', '5')
  run('reject', 'add', 'list', '--variants', 'H:Invalid', '--level', '6')
  assert.equal(meta().variants.H, undefined)
  assert.deepEqual(trimMeta(meta(), ['A', 'G'], new Set()), { title: 'list', kind: 'web', created: meta().created, variants: { A: 'Current', G: 'Six' }, levels: { A: 1, G: 4 } })
})

test('done warns on literal drift and a duplicate, respecting code over DESIGN.md, imports, markers and level 5', t => {
  const { project, run, put, file } = fixture(t)
  put(join(project, 'DESIGN.md'), '---\ncolors:\n  brand: "#abc"\n---\n')
  put(join(project, 'theme.css'), ':root { --color-brand: #123456; --font-brand: Inter; }')
  put(join(project, 'src/ui/Select.tsx'), 'export function Select() { return <select /> }')
  record(project, '', { name: 'Select', file: 'src/ui/Select.tsx', status: 'existing' })
  run('add', 'list', '--variants', 'A:Original,B:New,C:Free,D:Product,E:Style', '--spread', '2,3,5,1,4')
  const duplicate = 'function Dropdown() { return <select /> }\nexport default () => <main style={{color: "#abc"}}><Dropdown /></main>'
  put(file('A.tsx'), duplicate)
  put(file('C.tsx'), duplicate)
  put(file('D.tsx'), "import { Select } from '@project/src/ui/Select'\nexport default () => <div style={{color:'rgb(18,52,86)'}}><Select /></div>")
  put(file('E.tsx'), "export default () => <main style={{fontFamily: 'Georgia'}} />")
  const fresh = 'const Stepper = () => <section />\nexport default () => <Stepper />'
  put(file('B.tsx'), fresh)
  const out = run('done', 'list')
  assert.match(out, /built: list\/A/)
  assert.match(out, /warning: list\/A .*#abc is outside/)
  assert.match(out, /Dropdown may rebuild Select/)
  assert.match(out, /warning: list\/B .*@new Stepper/)
  assert.match(out, /warning: list\/E .*Georgia/)
  assert.doesNotMatch(out, /warning: list\/[CD]/)
  put(file('B.tsx'), '// @new Stepper\n' + fresh)
  assert.doesNotMatch(run('done', 'list/2'), /warning:/)
  const warnings = []
  checkLevels(project, '', ['list'], () => { throw Error('broken metadata') }, w => warnings.push(w))
  assert.match(warnings[0], /broken metadata/)
})

test('server enforces the endpoints and ignores a client-supplied destination', t => {
  const { app, run } = fixture(t)
  run('add', 'list', '--existing', '--variants', 'A:One,B:Two,C:Three', '--spread', '1,2,5')
  const step = (id, action) => receive({ comments: [{ route: 'list/' + id, text: action, action, level: 5 }] }, app, { check: true }).comments[0].level
  assert.throws(() => step('A', 'closer'), /end of the creativity scale/)
  assert.throws(() => step('C', 'bolder'), /end of the creativity scale/)
  assert.equal(step('B', 'closer'), 1)
  assert.equal(step('B', 'bolder'), 3)
})

test('an app uses its own tokens and checks one uncataloged control against the code', t => {
  const { project, run, put, file } = fixture(t)
  put(join(project, 'package.json'), JSON.stringify({ workspaces: ['apps/*'] }))
  for (const [name, color] of [['site', '#123'], ['store', '#abc']]) {
    put(join(project, 'apps', name, 'package.json'), JSON.stringify({ name, dependencies: { react: '*' } }))
    put(join(project, 'apps', name, 'theme.css'), `:root { --color-brand: ${color}; }`)
  }
  put(join(project, 'apps/site/Select.tsx'), 'export function Select() { return <select /> }')
  run('add', 'list', '--app', 'apps/site', '--variants', 'A:Menu', '--level', '2')
  put(file('A.tsx'), 'export default () => <select style={{ color: "#abc" }} />')
  const out = run('done', 'list')
  assert.match(out, /#abc is outside/)
  assert.match(out, /Dropdown may rebuild Select .*apps\/site\/Select/)
})
