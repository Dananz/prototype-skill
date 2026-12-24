import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { designOf, importLine, localDoc } from '../scripts/system.mjs'

const cli = fileURLToPath(new URL('../scripts/proto.mjs', import.meta.url))
function fixture(t) {
  const project = mkdtempSync(join(tmpdir(), 'kestrel-built-')), dir = '.prototypes/_project/src/protos/orders'
  t.after(() => rmSync(project, { recursive: true, force: true }))
  const put = (file, text) => {
    const path = join(project, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
    return path
  }
  const run = (args, ok = true) => {
    const r = spawnSync(process.execPath, [cli, ...args.split(' '), '--project', project, '--session', 'test'], {
      encoding: 'utf8', env: { ...process.env, HOME: project, USERPROFILE: project, PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1' },
    })
    assert.equal(r.status === 0, ok, args + ': ' + r.stdout + r.stderr)
    return r.stdout + r.stderr
  }
  put('.prototypes/_project/session.json', '{"stack":"react","name":"Kestrel"}')
  const file = put(dir + '/meta.ts', 'export default {"variants":{"A":"Compact","B":"Detailed"}}')
  for (const id of ['A', 'B']) put(dir + '/' + id + '.tsx', 'export default function Orders() { return null }')
  put(dir + '/parts.tsx', 'export function Chart() {}\nexport function Legend() {}\nexport function Dropdown() {}')
  put(dir + '/alt.tsx', 'export default function Chart() {}')
  return { project, run, put, dir, meta: () => JSON.parse(readFileSync(file, 'utf8').slice(15)), list: (app = '') => designOf(project, app).components }
}

test('picks expose only declared exports, follow a replacement and yield to existing kinds', t => {
  const { run, list, put, dir, project } = fixture(t)
  put('src/Select.tsx', 'export function Select() {}')
  put('DESIGN.md', '## Components\n\n- **Select**: `@src/Select.tsx`\n')
  for (const name of ['Chart', 'Legend', 'Dropdown']) run('component orders/A ' + name + ' --file parts.tsx')
  run('component orders/B Chart --file alt.tsx')
  assert.equal(list().length, 1)
  run('pick orders/1')
  assert.deepEqual(list().map(e => [e.name, e.status]), [['Select', 'existing'], ['Chart', 'planned'], ['Legend', 'planned']])
  assert.match(run('system find dropdown'), /@project\/src\/Select/)
  assert.equal(importLine(list()[1], { project, app: '' }), "import { Chart } from '@project/" + dir + "/parts'")
  run('pick orders B')
  assert.equal(list().length, 2)
  assert.equal(list()[1].from, 'orders/B')
  assert.match(run('system find chart'), /import Chart from '.*orders\/alt'/)
  run('pick orders --off')
  assert.deepEqual(list().map(e => e.name), ['Select'])
  run('pick orders B')
  run('system add Chart --file src/Select.tsx')
  run('pick orders A')
  assert.equal(list().find(e => e.name === 'Chart').file, 'src/Select.tsx')
})

test('archiving a pick restores the other plan for the same name and keeps real files', t => {
  const { run, list, put, dir } = fixture(t)
  const reports = join(dirname(dir), 'reports')
  put(join(reports, 'meta.ts'), 'export default {"variants":{"A":"Daily"}}')
  put(join(reports, 'A.tsx'), 'export default function Reports() { return null }')
  put(join(reports, 'parts.tsx'), 'export function Chart() {}')
  for (const slug of ['reports', 'orders']) {
    run(`component ${slug}/A Chart --file parts.tsx`)
    run(`pick ${slug} A`)
  }
  assert.deepEqual(list().map(e => e.from), ['reports/A'])
  run('archive reports')
  assert.deepEqual(list().map(e => e.from), ['orders/A'])
  run('archive orders')
  assert.deepEqual(list(), [])
  run('archive reports --off')
  assert.deepEqual(list().map(e => e.from), ['reports/A'])
  put('src/Chart.tsx', 'export function Chart() {}')
  run('built reports/A Chart=src/Chart.tsx')
  run('archive reports')
  assert.deepEqual(list().map(e => e.file), ['src/Chart.tsx'])
})

test('a verified Build records real imports and provenance, preserved after unpick and sharing', t => {
  const { run, list, meta, project, put } = fixture(t)
  const doc = put('DESIGN.md', '# Kestrel\n')
  for (const name of ['Chart', 'Legend']) run('component orders/A ' + name + ' --file parts.tsx')
  run('pick orders A')
  assert.match(run('handoff orders/A'), /proto built orders\/A Chart=.* Legend=/)
  put('src/chart.tsx', 'export default function Chart() {}')
  put('src/key.tsx', 'export const Legend = () => null')
  const command = 'built orders/A Chart=src/chart.tsx Legend=src/key.tsx'
  assert.match(run(command), /proto system share.*after they agree/)
  assert.equal(readFileSync(doc, 'utf8'), '# Kestrel\n')
  run(command)
  run('pick orders --off')
  assert.deepEqual(meta().built, ['A'])
  assert.deepEqual(list().map(e => [e.file, e.from, e.status]), [['src/chart.tsx', 'orders/A', 'existing'], ['src/key.tsx', 'orders/A', 'existing']])
  assert.match(run('system find chart'), /import Chart from '@project\/src\/chart'/)
  run('component orders/B Dropdown --file parts.tsx')
  run('pick orders B')
  run('system share --yes')
  assert.doesNotMatch(readFileSync(doc, 'utf8'), /Dropdown|orders|\.prototypes/)
  assert.deepEqual(list().map(e => e.from), ['orders/A', 'orders/A', 'orders/B'])
  run('pick orders --off')
  assert.equal(list().length, 2)
})

test('bad mappings never leave a partial catalog or a Built mark', t => {
  const { run, meta, project, put, dir } = fixture(t)
  run('component orders/A Chart --file parts.tsx')
  run('component orders/A Legend --file parts.tsx')
  put('src/Chart.tsx', 'export function Chart() {}')
  symlinkSync(join(project, dir, 'parts.tsx'), join(project, 'src/alias.tsx'))
  for (const arg of ['', 'Legend=missing.tsx', 'Legend=src/Chart.tsx', 'Legend=src/alias.tsx', 'Legend=' + dir + '/parts.tsx']) {
    run(('built orders/A Chart=src/Chart.tsx ' + arg).trim(), false)
    assert.equal(meta().built, undefined)
    assert.equal(existsSync(localDoc(project, '')), false)
  }
  run('component orders/A Legend --off')
  run('built orders/A Chart=src/Chart.tsx')
  run('built orders/B')
  assert.deepEqual(meta().built, ['A', 'B'])
})

test('a monorepo pick and its real shared package stay in the selected app', t => {
  const { put, run, list } = fixture(t)
  put('package.json', '{"workspaces":["apps/*"]}')
  for (const name of ['web', 'admin']) put('apps/' + name + '/package.json', JSON.stringify({ name, dependencies: { react: '*' } }))
  run('component orders/A Chart --file parts.tsx --app apps/web')
  run('pick orders A')
  assert.equal(list('apps/web')[0].status, 'planned')
  assert.deepEqual(list('apps/admin'), [])
  put('apps/admin/Chart.tsx', 'export function Chart() {}')
  run('built orders/A Chart=apps/admin/Chart.tsx', false)
  put('packages/ui/Chart.tsx', 'export function Chart() {}')
  run('built orders/A Chart=packages/ui/Chart.tsx')
  assert.equal(list('apps/web')[0].file, 'packages/ui/Chart.tsx')
  assert.deepEqual(list('apps/admin'), [])
})

test('a missing prototype export drops out and a native implementation points to the source for copying', t => {
  const { put, run, list, dir, project } = fixture(t)
  run('component orders/A Chart --file parts.tsx')
  run('pick orders A')
  assert.equal(list()[0].status, 'planned')
  put(dir + '/parts.tsx', 'export function Legend() {}')
  assert.deepEqual(list(), [])
  put('src/Chart.swift', 'struct Chart: View { var body: some View { EmptyView() } }')
  assert.doesNotMatch(run('built orders/A Chart=src/Chart.swift'), /proto system share/)
  const [chart] = list()
  assert.equal(chart.file, 'src/Chart.swift')
  assert.equal(importLine(chart, { project, app: '' }), null)
  assert.match(run('system find chart'), /copied from src\/Chart.swift/)
})
