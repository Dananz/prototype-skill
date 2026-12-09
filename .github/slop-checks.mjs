// The slop check (scripts/slop.mjs) and `proto done` refusing a variant that still has slop in it.
// Fast: no install, browser or server.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { slopIn, slopReport } from '../scripts/slop.mjs'

const signs = (code, name = 'A.tsx') => slopIn(name, code).map(h => h.sign)

test('each code-level sign is found, with its fix', () => {
  const cases = [
    ['<div className="transition-all duration-300" />', 'transition-all'],
    ['.card { transition: all .2s }', 'transition-all', 'theme.css'],
    ['<span className="animate-pulse" />', 'looping motion'],
    ['<div className="hover:scale-105" />', 'hover scale'],
    ['<h1 className="bg-gradient-to-r from-violet-500 to-blue-500 bg-clip-text text-transparent">Hi</h1>', 'gradient text'],
    ['<div className="bg-gradient-to-br from-purple-600 via-fuchsia-500 to-pink-500" />', 'hue gradient'],
    ['<div className="shadow-[0_0_20px_rgba(139,92,246,0.5)]" />', 'colored glow'],
    ['<div className="shadow-lg shadow-violet-500/50" />', 'colored glow'],
    ["<div style={{ boxShadow: '0 0 24px #8b5cf6' }} />", 'colored glow'],
    ['<p className="text-xs uppercase tracking-widest">Navigation</p>', 'tracked uppercase label'],
    ['<div className="mt-[13px]" />', 'off-scale spacing'],
    ['<div className="transition-[width] duration-200" />', 'animated layout property'],
    ["<div style={{ transition: 'height 200ms ease' }} />", 'animated layout property'],
    ['<button>Save changes!</button>', 'exclamation mark'],
    ["const label = 'Deploy now 🚀'", 'emoji in the interface', 'data.ts'],
    ['<h1>Supercharge your workflow</h1>', 'hype word'],
    ['<h1>Welcome back, Sam</h1>', 'greeting headline'],
    ["export const total = 'Lorem ipsum dolor'", 'fake-looking data', 'data.ts'],
  ]
  for (const [code, sign, name] of cases) {
    const hits = slopIn(name || 'A.tsx', code)
    assert.ok(hits.some(h => h.sign === sign && h.fix && h.n === 1), `${sign} not found in ${code}: ${JSON.stringify(hits)}`)
  }
})

test('designed code is not flagged', () => {
  const clean = [
    '<button className="transition-colors active:scale-[.97] hover:bg-stone-100">Reserve seats</button>',
    '<div className="transition-[transform,opacity]" />',
    "<path style={{ transition: 'fill 160ms, stroke-width 160ms' }} />",
    '<span className="shadow-[0_0_6px_rgba(90,169,255,.5)]" />',
    '<div className="shadow-[0_0_24px_rgba(0,0,0,.3)]" />',
    '<div className="bg-gradient-to-b from-stone-800 to-stone-900" />',
    '<div className="mt-[2px] gap-[6px] px-[28px]" />',
    '<p className="text-sm uppercase">Ok</p>',
    '{!open && <Menu />}',
    'if (a !== b) return null',
    'const pick = !!s.editing',
    '<small>© 2026 Fieldnotes · A ↔ B</small>',
    '<p>+12% vs last month</p>',
    '// a transition-all here is only a comment',
    '{/* <div className="animate-ping" /> */}',
  ]
  for (const code of clean) assert.deepEqual(signs(code), [], code)
})

test('slop-ok on the line or the line above keeps a sign, and only with a reason', () => {
  assert.deepEqual(signs('<span className="animate-ping" /> {/* slop-ok: live status dot */}'), [])
  assert.deepEqual(signs('// slop-ok: the feed is live\n<span className="animate-pulse" />'), [])
  assert.deepEqual(signs('// slop-ok:\n<span className="animate-pulse" />'), ['looping motion'])
  assert.deepEqual(signs('// slop-ok: live\n\n<span className="animate-pulse" />'), ['looping motion'])
})

test('the report lists file, line, sign, value and fix, capped', () => {
  const hits = slopIn('A.tsx', '<div className="transition-all" />\n<div className="mt-[13px]" />')
  const r = slopReport(new Map([['src/protos/x/A.tsx', hits]]), 1)
  assert.match(r, /src\/protos\/x\/A\.tsx:1 {2}transition-all: transition-all {2}→ name the properties/)
  assert.match(r, /… 1 more/)
  assert.equal(slopReport(new Map()), '')
})

// `proto done` in a project with one registered session and a prototype written by hand.
const skill = dirname(dirname(fileURLToPath(import.meta.url)))
function fixture(fn) {
  const project = mkdtempSync(join(tmpdir(), 'proto slop checks '))
  const dir = join(project, '.prototypes', '_project')
  const env = { ...process.env, PROTO_SESSION_ID: 'slop-one' }
  for (const k of ['CODEX_THREAD_ID', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID']) delete env[k]
  mkdirSync(join(dir, '.proto'), { recursive: true })
  writeFileSync(join(dir, 'session.json'), JSON.stringify({ id: 'p-0000test', localUrl: 'http://example.test/app', building: { 'menu/A': 1, 'menu/B': 1 } }))
  writeFileSync(join(dir, '.proto', 'sessions.json'), JSON.stringify({ 'slop-one': { createdAt: new Date().toISOString() } }))
  const p = join(dir, 'src', 'protos', 'menu')
  mkdirSync(p, { recursive: true })
  const write = (f, text) => writeFileSync(join(p, f), text)
  write('meta.ts', `export default ${JSON.stringify({ title: 'Menu', variants: { A: 'Current', B: 'Ledger' } })}\n`)
  const done = (...refs) => spawnSync(process.execPath, [join(skill, 'scripts/proto.mjs'), 'done', ...refs, '--project', project], { env, encoding: 'utf8', timeout: 20000 })
  try { fn({ dir, write, done }) } finally { rmSync(project, { recursive: true, force: true }) }
}
const building = dir => Object.keys(JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8')).building || {})

test('proto done refuses a variant with slop and keeps it building', () => fixture(({ dir, write, done }) => {
  write('A.tsx', 'export default () => <main />\n')
  write('data.ts', "export const cta = 'Get started now!'\n")
  write('B.tsx', "import { cta } from './data'\nexport default () => <main className=\"transition-all\"><button>{cta}</button></main>\n")
  const r = done('menu')
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /slop left/)
  assert.match(r.stderr, /src\/protos\/menu\/B\.tsx:2 {2}transition-all/)
  assert.match(r.stderr, /src\/protos\/menu\/data\.ts:1 {2}exclamation mark/)
  assert.match(r.stderr.trim().split('\n').pop(), /^not done: fix each sign above.*slop-ok: <why>/)
  assert.deepEqual(building(dir).sort(), ['menu/A', 'menu/B'])
}))

test('proto done passes once fixed or kept on purpose', () => fixture(({ dir, write, done }) => {
  write('A.tsx', 'export default () => <main />\n')
  write('B.tsx', 'export default () => <main className="transition-colors">\n  {/* slop-ok: the queue is live */}\n  <span className="animate-pulse" />\n</main>\n')
  const r = done('menu/2')
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(building(dir), ['menu/A'])
}))

test('Current is not checked, and a sign it already has is the product\'s own', () => fixture(({ write, done }) => {
  write('A.tsx', 'export default () => <nav><p className="uppercase tracking-widest">Orders</p><div className="px-[9px] animate-pulse" /></nav>\n')
  write('B.tsx', 'export default () => <nav><p className="uppercase tracking-widest">Returns</p><div className="px-[9px]" /></nav>\n')
  assert.equal(done('menu').status, 0)
  write('B.tsx', 'export default () => <nav><div className="mt-[13px]" /></nav>\n')
  assert.match(done('menu/B').stderr, /off-scale spacing: mt-\[13px\]/)
}))

test('a bare slug checks only the variants still building; a named one is checked', () => fixture(({ dir, write, done }) => {
  writeFileSync(join(dir, 'session.json'), JSON.stringify({ id: 'p-0000test', localUrl: 'http://example.test/app', building: { 'menu/C': 1 } }))
  write('meta.ts', `export default ${JSON.stringify({ title: 'Menu', variants: { A: 'As built', B: 'Ledger', C: 'Board' } })}\n`)
  write('A.tsx', 'export default () => <main className="animate-pulse" />\n')
  write('B.tsx', 'export default () => <main className="transition-all" />\n')
  write('C.tsx', 'export default () => <main className="transition-colors" />\n')
  const r = done('menu')
  assert.equal(r.status, 0, r.stderr)
  assert.match(done('menu/B').stderr, /B\.tsx:1 {2}transition-all/)
}))

test('files imported from another prototype are that one\'s, not checked here', () => fixture(({ dir, write, done }) => {
  const other = join(dir, 'src', 'protos', 'home')
  mkdirSync(other, { recursive: true })
  writeFileSync(join(other, 'meta.ts'), `export default ${JSON.stringify({ title: 'Home', variants: { A: 'Old' } })}\n`)
  writeFileSync(join(other, 'A.tsx'), 'export const Hero = () => <h1 className="animate-pulse">Hi</h1>\nexport default Hero\n')
  write('A.tsx', 'export default () => <main />\n')
  write('B.tsx', "import { Hero } from '../home/A'\nexport default () => <main><Hero /></main>\n")
  const r = done('menu')
  assert.equal(r.status, 0, r.stderr)
}))

test('a variant still on its placeholder is not checked', () => fixture(({ write, done }) => {
  write('A.tsx', 'export default () => <main />\n')
  write('B.tsx', '// Placeholder while B is built\nexport default () => <div className="animate-pulse" />\n')
  assert.equal(done('menu').status, 0)
}))
