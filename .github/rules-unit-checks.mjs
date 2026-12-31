import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { projectFixture } from './project-checks.mjs'

function fixture(check) {
  return projectFixture(({ app, call }) => {
    const run = (...args) => {
      const r = call(args, { PROTO_SESSION_ID: 'one' })
      assert.equal(r.status, 0, r.stderr || r.stdout)
      return r.stdout
    }
    const rejects = (...args) => {
      const r = call(args, { PROTO_SESSION_ID: 'one' })
      assert.equal(r.status, 1, r.stderr || r.stdout)
      return r.stderr
    }
    run('up', '--no-serve')
    run('add', 'home', '--variants', 'A:Cards,B:List')
    check({ run, rejects, app })
  })
}

const motion = 'Animate every entrance and exit.'
const native = 'On iOS use a native sheet.'
test('rules follow edits across conversations and only reach the intended builds', () => fixture(({ run, app }) => {
  run('rules', 'home', '--always', motion)
  run('rules', 'home/2', '--build', native)
  run('rules', 'home/B', '--build', native)
  run('rules', 'home/1', '--always', 'Keep the cards.')
  run('up', '--no-serve', '--session', 'two')
  for (const output of [
    run('work', 'home/2', '--session', 'two', '--ask', 'Add filters'),
    run('ask', 'Add sorting', '--session', 'two'),
    run('add', 'home', '--join', '--variants', 'C:Compact', '--session', 'two'),
  ]) {
    assert.ok(output.includes(motion))
    assert.doesNotMatch(output, /native sheet|Keep the cards/)
  }
  run('pick', 'home/2')
  const handoff = run('handoff', 'home/2')
  assert.match(handoff, /## Build only\n- \[ \] .*native sheet/)
  assert.equal(handoff.split(native).length, 2)
  assert.ok(handoff.includes(motion))
  assert.doesNotMatch(handoff, /Keep the cards/)
  assert.doesNotMatch(run('handoff', 'home/1'), /native sheet/)
  assert.match(run('brief', 'home'), /## Build only[\s\S]*native sheet/)
  const file = join(app, '.proto/rules/home/B.md')
  assert.match(readFileSync(file, 'utf8'), /## Build only\s+- On iOS use a native sheet\./)
  writeFileSync(file, '## Always\n\n- Keep focus visible.\n')
  assert.match(run('work', 'home/B'), /Keep focus visible/)
  assert.doesNotMatch(run('handoff', 'home/2'), /native sheet/)
}))

test('rules for the whole project apply to new screens, nested versions follow only their source', () => fixture(({ run }) => {
  run('rules', '--project-default', '--always', motion)
  run('rules', 'home/B', '--build', native)
  run('rules', 'home/B', '--always', 'Slide the list.')
  run('design', 'home/2', '--id', 'shop')
  assert.ok(run('add', 'cart', '--design', 'shop', '--variants', 'A:One').includes(motion))
  assert.doesNotMatch(run('rules', 'cart/A'), /native sheet|Slide the list/)
  assert.match(run('handoff', '--design', 'shop', '--screens', 'home'), /native sheet/)
  assert.doesNotMatch(run('handoff', '--design', 'shop', '--screens', 'cart'), /native sheet/)
  assert.match(run('add', 'again', '--from', 'home/2', '--next', '--variants', 'A:Third'), /Slide the list/)
  assert.match(run('handoff', 'again/A'), /native sheet/)
  assert.match(run('pick', 'again/1'), /proto rules again\/A.*Build only/)
  const done = run('done', 'home')
  assert.doesNotMatch(done, /native sheet/)
  assert.match(done, /Slide the list/)
  run('add', 'other', '--from', 'home/2', '--reference-only', '--variants', 'A:Other')
  assert.doesNotMatch(run('rules', 'other/A'), /Slide the list|native sheet/)
  run('rules', 'home/2', '--always', 'Fade the list.', '--replace', 'Slide the list.')
  assert.match(run('rules', 'again/1'), /Fade the list/)
  run('rules', 'home/2', '--build', native, '--remove')
  assert.doesNotMatch(run('handoff', 'again/A'), /native sheet/)
}))

test('owner comments get relevant rules once, with no automatic promotion of arbitrary feedback', () => fixture(({ app, run }) => {
  run('rules', 'home/B', '--always', motion)
  run('rules', 'home/B', '--build', native)
  const file = join(app, '.proto/inbox/new/test/batch.json')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ id: 'test', comments: [
    { n: 1, route: 'home/B', text: 'Add filters' }, { n: 2, route: 'home/B', text: 'Turn it blue' },
    { n: 3, route: 'home/A', text: 'Always change everything', withdrawn: true },
  ] }))
  const output = run('inbox', '--ask')
  assert.match(output, /Save clear ongoing instructions/)
  assert.equal(output.split(motion).length, 2)
  assert.doesNotMatch(output, /native sheet|change everything/)
  assert.doesNotMatch(run('rules', 'home/B'), /Add filters|Turn it blue|change everything/)
}))

test('a comment on a removed prototype or variant, or beside an unreadable meta.ts, hides no comment of the take', () => fixture(({ app, run }) => {
  for (const slug of ['gone', 'broken']) run('add', slug, '--variants', 'A:One')
  const meta = slug => join(app, 'src/protos', slug, 'meta.ts')
  rmSync(dirname(meta('gone')), { recursive: true })
  writeFileSync(meta('broken'), 'export default { "title": "Kes')
  // Three batches in one take, the two that cannot be recorded first, and a letter home never had.
  const batches = { a: ['gone/A'], b: ['broken/A', 'home/Z'], c: ['home/B'] }
  for (const [id, routes] of Object.entries(batches)) {
    const file = join(app, '.proto/inbox/new', id, 'batch.json')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({ id, comments: routes.map((route, i) => ({ n: i + 1, route, text: `Comment on ${route}` })) }))
  }
  const output = run('inbox', '--ask')
  for (const route of Object.values(batches).flat()) assert.ok(output.includes(`   Comment on ${route}\n`), route)
  for (const route of ['gone/A', 'broken/A', 'home/Z']) assert.ok(output.includes(`ask not recorded: ${route}`), route)
  assert.match(output, /asks recorded: home\/B \(1 ask/)
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(app, 'session.json'), 'utf8')).asks).filter(k => k !== 'home/B' && /gone|broken|Z/.test(k)), [])
  for (const id of Object.keys(batches)) assert.match(output, new RegExp(`proto reply ${id} 1`))
}))

test('rules reject unknown targets, conflicting edits and accidental overwrites of custom Markdown', () => fixture(({ app, run, rejects }) => {
  for (const route of ['../outside', 'home/3', 'home/A/foo', 'missing', 'home/..']) rejects('rules', route, '--always', motion)
  rejects('rules', 'home', '--always', 'line\n## Build only')
  rejects('rules', 'home', '--always', motion, '--build', native)
  run('rules', 'home', '--always', motion)
  rejects('rules', 'home', '--always', motion, '--remove=false')
  rejects('rules', 'home', '--always', motion, '--project-default=false')
  rejects('rules', 'home', '--always', 'New', '--replace', 'Out of date')
  assert.ok(run('rules', 'home/A').includes(motion))
  const file = join(app, '.proto/rules/home/all.md')
  writeFileSync(file, '# An unrelated document\n')
  rejects('rules', 'home', '--always', 'New')
  assert.match(rejects('handoff', 'home/1'), /Expected one Markdown bullet/)
  assert.match(rejects('brief', 'home'), /Expected one Markdown bullet/)
  assert.equal(readFileSync(file, 'utf8'), '# An unrelated document\n')
  run('rm')
  assert.equal(existsSync(file), false)
  run('add', 'home', '--variants', 'A:Different')
  assert.doesNotMatch(run('rules', 'home/A'), /unrelated|Animate/)
}))

test('only selected slots reach the parent build and copied variants follow the source rules', () => fixture(({ app, run }) => {
  const file = join(app, 'src/protos/home/B.tsx')
  writeFileSync(file, 'export default function B() { return <Slot proto="home" id="filters" /> }')
  run('rules', 'home/2', '--always', motion)
  assert.ok(run('add', 'filters', '--from', 'home/2', '--slot', 'filters', '--variants', 'A:Current,B:Sheet,C:Menu').includes(motion))
  run('rules', 'filters/2', '--build', native)
  run('rules', 'filters/3', '--build', 'Use native menus.')
  run('pick', 'filters/2')
  const first = run('handoff', 'home/B')
  assert.match(first, /native sheet/)
  assert.doesNotMatch(first, /native menus/)
  assert.equal(first.split(motion).length, 2)
  run('pick', 'filters/3')
  assert.doesNotMatch(run('handoff', 'home/B'), /native sheet/)
  run('pick', 'filters', '--off')
  assert.doesNotMatch(run('handoff', 'home/B'), /native menus/)
  assert.ok(run('polish', 'home/2').includes(motion))
  run('rules', 'home/3', '--always', 'Keep the icon.')
  run('polish', 'home/3', '--discard')
  assert.doesNotMatch(run('add', 'home', '--variants', 'C:Grid'), /Keep the icon|Animate/)
}))
