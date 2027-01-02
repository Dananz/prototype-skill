// One app per project: every conversation (session) works in .prototypes/_project, owns the
// prototypes it makes, and is listed in its registry. CLI only, no install, browser or server.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { test } from 'node:test'

const skill = dirname(dirname(fileURLToPath(import.meta.url)))
const identityVars = ['PROTO_SESSION_ID', 'CODEX_THREAD_ID', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'PROTO_AGENT', 'PROTO_AGENT_PID', 'CLAUDE_PID']
/** Where the project's one app lives; the browser and smoke checks read it through this too. */
export const appOf = project => join(project, '.prototypes', '_project')

export function projectFixture(fn) {
  const project = mkdtempSync(join(tmpdir(), 'proto project checks '))
  // HOME too: the global index of apps (~/.prototypes) stays the temporary project's.
  const env = { ...process.env, PROTO_NO_UPDATE: '1', PROTO_NO_GC: '1', HOME: project, USERPROFILE: project }
  identityVars.forEach(k => delete env[k])
  const call = (args, extra = {}, at = project) => spawnSync(process.execPath, [join(skill, 'scripts/proto.mjs'), ...args, '--project', at], { env: { ...env, ...extra }, encoding: 'utf8', timeout: 20_000 })
  const app = appOf(project)
  const json = f => JSON.parse(readFileSync(join(app, f), 'utf8'))
  try { return fn({ project, app, call, json }) } finally { rmSync(project, { recursive: true, force: true }) }
}
const ok = r => assert.equal(r.status, 0, r.stderr + r.stdout)

test('up creates one project app and registers the session', () => projectFixture(({ project, app, call, json }) => {
  ok(call(['up', '--session', 'one', '--no-serve']))
  assert.ok(existsSync(join(app, 'session.json')))
  assert.match(json('session.json').id, /^p-[0-9a-f]{8}$/)
  assert.ok(json('.proto/sessions.json').one.createdAt)
  assert.equal(existsSync(join(project, '.prototypes', 'one')), false)
}))

// Windows can name a folder two ways (C:\Users\THEARC~1 is C:\Users\The Arc). Vite serves files by the
// long name and refuses a project it was given by the short one, so the page never renders.
test('a project given by its Windows short name is used by its long one', { skip: process.platform !== 'win32' }, t => projectFixture(({ project, call, json, app }) => {
  const short = spawnSync('cmd', ['/d', '/c', 'for %I in (.) do @echo %~sI'], { cwd: project, encoding: 'utf8' }).stdout.trim()
  if (!/~\d/.test(short)) return t.skip('this drive keeps no short names')
  const long = realpathSync.native(project)
  ok(call(['up', '--session', 'one', '--no-serve'], {}, short))
  assert.equal(json('session.json').project, long)
  // An app made before short names were expanded kept the one it was given, and so did its server. The server
  // is stopped when the name is corrected, and not again on the next `up`.
  const server = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
  const running = () => { try { return process.kill(server.pid, 0) } catch { return false } }
  try {
    writeFileSync(join(app, 'session.json'), JSON.stringify({ ...json('session.json'), project: short, pid: server.pid }))
    ok(call(['up', '--session', 'one', '--no-serve'], {}, short))
    assert.equal(json('session.json').project, long)
    assert.equal(json('session.json').pid, null)
    assert.equal(running(), false)
  } finally { server.kill() }
  writeFileSync(join(app, 'session.json'), JSON.stringify({ ...json('session.json'), pid: process.pid }))
  ok(call(['up', '--session', 'one', '--no-serve'], {}, short))
  assert.equal(json('session.json').pid, process.pid)
}))

test('a second session joins the same app', () => projectFixture(({ call, json }) => {
  ok(call(['up', '--session', 'one', '--no-serve']))
  const id = json('session.json').id
  ok(call(['up', '--session', 'two', '--no-serve', '--name', 'Second']))
  assert.deepEqual(Object.keys(json('.proto/sessions.json')).sort(), ['one', 'two'])
  assert.equal(json('.proto/sessions.json').two.name, 'Second')
  assert.equal(json('session.json').id, id)
}))

test('up records the conversation that started the app', () => projectFixture(({ call, json }) => {
  ok(call(['up', '--session', 'one', '--no-serve']))
  assert.equal(json('session.json').conversation, 'one')
  ok(call(['up', '--session', 'two', '--no-serve']))
  assert.equal(json('session.json').conversation, 'two')
}))

test('up --stack on an existing project app says it is ignored', () => projectFixture(({ call }) => {
  ok(call(['up', '--session', 'one', '--no-serve']))
  const r = call(['up', '--session', 'two', '--no-serve', '--stack', 'vue'])
  ok(r)
  assert.match(r.stdout, /the project app is react; --stack only applies when it is made/)
}))

test('url prints the project app url for any session', () => projectFixture(({ call }) => {
  ok(call(['up', '--session', 'one', '--no-serve']))
  ok(call(['up', '--session', 'two', '--no-serve']))
  const a = call(['url', '--session', 'one']), b = call(['url', '--session', 'two'])
  ok(a); ok(b)
  assert.equal(a.stdout, b.stdout)
}))

// Who made a prototype (session) and who works on it now (owner), and taken names.
const metaOf = (app, slug) => JSON.parse(readFileSync(join(app, 'src', 'protos', slug, 'meta.ts'), 'utf8').replace(/^[\s\S]*?export default\s*/, '').replace(/;?\s*$/, ''))
function twoSessions(fn) {
  return projectFixture(f => {
    ok(f.call(['up', '--session', 'one', '--no-serve']))
    ok(f.call(['up', '--session', 'two', '--no-serve']))
    ok(f.call(['add', 'home', '--title', 'Home page', '--variants', 'A:Current,B:Calm', '--session', 'one']))
    return fn(f)
  })
}

test('add stamps session and owner', () => twoSessions(({ app }) => {
  const m = metaOf(app, 'home')
  assert.equal(m.session, 'one')
  assert.equal(m.owner, 'one')
}))

test("another session's slug gets a new one", () => twoSessions(({ app, call }) => {
  const r = call(['add', 'home', '--title', 'Other home', '--variants', 'A:One', '--session', 'two'])
  ok(r)
  assert.match(r.stdout, /home-2/)
  assert.equal(metaOf(app, 'home-2').session, 'two')
  assert.equal(metaOf(app, 'home').title, 'Home page')
  assert.deepEqual(Object.keys(metaOf(app, 'home').variants), ['A', 'B'])
}))

test('--join adds variants and takes ownership', () => twoSessions(({ app, call }) => {
  ok(call(['add', 'home', '--join', '--variants', 'D:Extra', '--session', 'two']))
  const m = metaOf(app, 'home')
  assert.equal(m.owner, 'two')
  assert.equal(m.session, 'one')
  assert.ok(existsSync(join(app, 'src', 'protos', 'home', 'D.tsx')))
}))

test('work moves ownership', () => twoSessions(({ app, call }) => {
  ok(call(['add', 'home', '--join', '--variants', 'D:Extra', '--session', 'two']))
  ok(call(['work', 'home/A', '--session', 'one']))
  assert.equal(metaOf(app, 'home').owner, 'one')
}))

test('same session adds as today', () => twoSessions(({ app, call }) => {
  ok(call(['add', 'home', '--variants', 'E:More', '--session', 'one']))
  assert.ok(metaOf(app, 'home').variants.E)
  assert.equal(existsSync(join(app, 'src', 'protos', 'home-2')), false)
}))

// ---------- the project world: gc, rm, ls, shares and kits ----------
import { utimesSync } from 'node:fs'
import { shareSession } from '../app/share/publish.mjs'

test('gc never deletes the project app', () => projectFixture(({ project, app, call }) => {
  ok(call(['up', '--session', 'one', '--no-serve']))
  const s = JSON.parse(readFileSync(join(app, 'session.json'), 'utf8')), old = new Date(Date.now() - 60 * 864e5)
  writeFileSync(join(app, 'session.json'), JSON.stringify({ ...s, createdAt: old.toISOString(), deleteDays: 1 }))
  for (const f of ['session.json', 'package.json']) utimesSync(join(app, f), old, old)
  // No tailscale on the PATH: gc's tailnet sweep must never see this Mac's real rules from a test.
  const r = call(['gc', '--session', 'one'], { PROTO_NO_GC: '', PATH: '/usr/bin:/bin' })
  ok(r)
  assert.match(r.stdout, /gc done/)
  assert.ok(existsSync(join(app, 'session.json')))
  assert.ok(existsSync(join(project, '.prototypes', 'gc.json')))
}))

test('gc --quiet cleans expired legacy sessions without printing', () => projectFixture(({ project, call }) => {
  const legacy = join(project, '.prototypes', 'expired-legacy')
  const old = new Date(Date.now() - 30 * 864e5)
  mkdirSync(join(legacy, 'src', 'protos', 'old'), { recursive: true })
  writeFileSync(join(legacy, 'session.json'), JSON.stringify({ id: 'expired-legacy', stack: 'react', createdAt: old.toISOString(), deleteDays: 1 }))
  writeFileSync(join(legacy, 'src', 'protos', 'old', 'meta.ts'), 'export default {}\n')
  utimesSync(join(legacy, 'src', 'protos', 'old', 'meta.ts'), old, old)
  mkdirSync(join(project, '.prototypes'), { recursive: true })
  writeFileSync(join(project, '.prototypes', 'sessions.json'), JSON.stringify([legacy]))
  const r = call(['gc', '--quiet'], { PROTO_NO_GC: '', PATH: '/usr/bin:/bin' })
  ok(r)
  assert.equal(r.stdout, '')
  assert.equal(existsSync(legacy), false)
  assert.ok(existsSync(join(project, '.prototypes', 'gc.json')))
}))

const waitFor = async (fn, ms = 5000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (fn()) return true
    await new Promise(r => setTimeout(r, 25))
  }
  return false
}

test('up schedules background GC, skips reviving expired legacy sessions, throttles, and respects PROTO_NO_GC=1', async () => {
  const project = mkdtempSync(join(tmpdir(), 'proto project bg-gc '))
  const env = { ...process.env, PROTO_NO_UPDATE: '1', HOME: project, USERPROFILE: project, PATH: '/usr/bin:/bin' }
  identityVars.forEach(k => delete env[k])
  delete env.PROTO_NO_GC
  const call = (args, extra = {}) => spawnSync(process.execPath, [join(skill, 'scripts/proto.mjs'), ...args, '--project', project], { env: { ...env, ...extra }, encoding: 'utf8', timeout: 20_000 })
  try {
    const app = appOf(project)
    const legacy = join(project, '.prototypes', 'expired-old')
    const old = new Date(Date.now() - 30 * 864e5)
    mkdirSync(join(legacy, 'src', 'protos', 'hero'), { recursive: true })
    writeFileSync(join(legacy, 'session.json'), JSON.stringify({ id: 'expired-old', name: 'Old', stack: 'react', createdAt: old.toISOString(), deleteDays: 1 }))
    writeFileSync(join(legacy, 'src', 'protos', 'hero', 'meta.ts'), `export default ${JSON.stringify({ title: 'Hero', variants: { A: 'One' } })}\n`)
    writeFileSync(join(legacy, 'src', 'protos', 'hero', 'A.tsx'), 'export default function A() { return null }\n')
    for (const f of ['meta.ts', 'A.tsx']) utimesSync(join(legacy, 'src', 'protos', 'hero', f), old, old)
    writeFileSync(join(project, '.prototypes', 'sessions.json'), JSON.stringify([legacy]))

    // With PROTO_NO_GC=1: gc.json is not created.
    ok(call(['up', '--session', 'one', '--no-serve'], { PROTO_NO_GC: '1' }))
    assert.equal(existsSync(join(project, '.prototypes', 'gc.json')), false)

    // Remove _project so up tests expired legacy skip + background GC together.
    rmSync(app, { recursive: true, force: true })
    const r = call(['up', '--session', 'one', '--no-serve'])
    ok(r)
    // Expired legacy session must NOT be revived into _project.
    assert.equal(existsSync(join(app, 'src', 'protos', 'hero')), false)
    assert.ok(existsSync(join(project, '.prototypes', 'gc.json')))
    const stamp1 = JSON.parse(readFileSync(join(project, '.prototypes', 'gc.json'), 'utf8')).at
    // Background GC deletes the expired legacy session.
    const gone = await waitFor(() => !existsSync(legacy))
    assert.equal(gone, true, 'background GC did not delete expired legacy session')

    // Second immediate up is throttled (does not re-run GC for a fresh expired session).
    const legacy2 = join(project, '.prototypes', 'expired-second')
    mkdirSync(join(legacy2, 'src', 'protos', 'old'), { recursive: true })
    writeFileSync(join(legacy2, 'session.json'), JSON.stringify({ id: 'expired-second', stack: 'react', createdAt: old.toISOString(), deleteDays: 1 }))
    writeFileSync(join(legacy2, 'src', 'protos', 'old', 'meta.ts'), 'export default {}\n')
    utimesSync(join(legacy2, 'src', 'protos', 'old', 'meta.ts'), old, old)
    const idx = JSON.parse(readFileSync(join(project, '.prototypes', 'sessions.json'), 'utf8'))
    writeFileSync(join(project, '.prototypes', 'sessions.json'), JSON.stringify([...idx, legacy2]))
    ok(call(['up', '--session', 'one', '--no-serve']))
    await new Promise(r => setTimeout(r, 150))
    assert.equal(existsSync(legacy2), true, 'throttled up should not spawn another GC immediately')
    assert.ok(JSON.parse(readFileSync(join(project, '.prototypes', 'gc.json'), 'utf8')).at >= stamp1)

    // Even when up fails via die(), maintenance is still scheduled when due.
    rmSync(join(project, '.prototypes', 'gc.json'), { force: true })
    const fail = call(['up', '--session', 'one', '--lang', 'invalid'])
    assert.notEqual(fail.status, 0)
    const goneAfterFail = await waitFor(() => !existsSync(legacy2))
    assert.equal(goneAfterFail, true, 'failed up did not schedule background GC')

    // An expired legacy session missing from sessions.json (e.g. moved project) is still imported rather than stranded.
    const unindexed = join(project, '.prototypes', 'expired-unindexed')
    mkdirSync(join(unindexed, 'src', 'protos', 'moved'), { recursive: true })
    writeFileSync(join(unindexed, 'session.json'), JSON.stringify({ id: 'expired-unindexed', name: 'Moved', stack: 'react', createdAt: old.toISOString(), deleteDays: 1 }))
    writeFileSync(join(unindexed, 'src', 'protos', 'moved', 'meta.ts'), `export default ${JSON.stringify({ title: 'Moved', variants: { A: 'One' } })}\n`)
    writeFileSync(join(unindexed, 'src', 'protos', 'moved', 'A.tsx'), 'export default function A() { return null }\n')
    for (const f of ['meta.ts', 'A.tsx']) utimesSync(join(unindexed, 'src', 'protos', 'moved', f), old, old)
    const imp = call(['up', '--session', 'one', '--no-serve'])
    ok(imp)
    assert.match(imp.stdout, /imported Moved \(1 prototype\)/)
    assert.ok(existsSync(join(app, 'src', 'protos', 'moved', 'meta.ts')))
  } finally {
    await new Promise(r => setTimeout(r, 100))
    rmSync(project, { recursive: true, force: true })
  }
})

test("rm removes only this conversation's prototypes", () => twoSessions(({ app, call }) => {
  ok(call(['add', 'cart', '--variants', 'A:One', '--session', 'two']))
  mkdirSync(join(app, 'src', 'history', 'cart', 'A', '1'), { recursive: true })
  ok(call(['rm', '--session', 'two']))
  assert.ok(existsSync(join(app, 'src', 'protos', 'home', 'meta.ts')))
  assert.equal(existsSync(join(app, 'src', 'protos', 'cart')), false)
  assert.equal(existsSync(join(app, 'src', 'history', 'cart')), false)
  assert.equal('two' in JSON.parse(readFileSync(join(app, '.proto', 'sessions.json'), 'utf8')), false)
}))

test('rm keeps a prototype another conversation joined and works on now', () => twoSessions(({ app, call }) => {
  ok(call(['add', 'cart', '--variants', 'A:One', '--session', 'two']))
  ok(call(['add', 'cart', '--join', '--variants', 'B:Two', '--session', 'one']))
  const r = call(['rm', '--session', 'two'])
  ok(r)
  assert.ok(existsSync(join(app, 'src', 'protos', 'cart', 'B.tsx')))
  assert.match(r.stdout, /kept cart/)
}))

test("one conversation's waiter neither blocks another's nor takes its comments", () => twoSessions(({ app, call }) => {
  ok(call(['add', 'cart', '--variants', 'A:One', '--session', 'two']))
  const inbox = join(app, '.proto', 'inbox')
  mkdirSync(join(inbox, 'waiters'), { recursive: true })
  writeFileSync(join(inbox, 'waiters', 'two.json'), JSON.stringify({ pid: process.pid, at: new Date().toISOString() }))
  mkdirSync(join(inbox, 'new', '20990101T000000-held'), { recursive: true })
  writeFileSync(join(inbox, 'new', '20990101T000000-held', 'batch.json'), JSON.stringify({ id: '20990101T000000-held', owner: 'two', comments: [{ n: 1, route: 'cart/A', text: 'For two' }] }))
  const r = call(['inbox', '--session', 'one'])
  ok(r)
  assert.ok(existsSync(join(inbox, 'new', '20990101T000000-held')), 'one took the batch two waits for')
  assert.match(r.stdout, /1 batch held for two/)
  const w = call(['inbox', '--wait', '--timeout', '.001', '--session', 'one'])
  ok(w)
  assert.match(w.stdout, /listening for comments/)
}))

test('ls shows the project, then each conversation', () => twoSessions(({ call }) => {
  const r = call(['ls', '--session', 'one'])
  ok(r)
  const lines = r.stdout.split('\n')
  assert.match(lines[0], /^project /)
  assert.equal(lines.filter(l => l.startsWith('  session ')).length, 2)
  assert.match(r.stdout, /session one .*1 prototype/)
}))

test('ls counts exact creator IDs in registry order and --mine includes joined prototypes', () => projectFixture(({ project, app, call }) => {
  const root = join(project, '.prototypes'), legacy = join(root, 'legacy'), moved = join(root, 'moved')
  const createdAt = new Date().toISOString(), seenAt = '2026-01-02T03:04:05Z'
  const save = (file, value) => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
  }
  save(join(root, 'sessions.json'), [app, moved, legacy])
  save(join(app, 'session.json'), { name: 'Kestrel', createdAt })
  save(join(moved, 'session.json'), { name: 'Moved', migratedTo: app, createdAt })
  save(join(legacy, 'session.json'), { name: 'Legacy', keep: true, createdAt })
  save(join(app, '.proto', 'sessions.json'), { '7': { seenAt }, maker: { name: 'Maker', seenAt }, editor: { name: 'Editor' } })
  const meta = (slug, data) => save(join(app, 'src', 'protos', slug, 'meta.ts'), 'export default ' + JSON.stringify(data))
  meta('home', { session: 'maker', owner: 'editor', title: 'Home', variants: { A: {}, B: {} } })
  meta('archive', { session: 'maker', archived: true })
  meta('string', { session: '7' })
  meta('number', { session: 7 })
  meta('unknown', { session: 'missing' })
  meta('unassigned', {})
  save(join(app, 'src', 'protos', 'broken', 'meta.ts'), 'export default {')
  mkdirSync(join(app, 'src', 'protos', 'empty'))

  const all = call(['ls'])
  ok(all)
  assert.equal(all.stdout, [
    'project Kestrel  -  stopped  last edit 0.0d ago',
    '  session 7  -  1 prototype  seen 2026-01-02 03:04',
    '  session maker  Maker  2 prototypes  seen 2026-01-02 03:04',
    '  session editor  Editor  0 prototypes  seen ',
    '  ' + join('~', '.prototypes', '_project'),
    'stopped  Legacy  -  last edit 0.0d ago  kept',
    '  ' + join('~', '.prototypes', 'legacy'),
    '',
  ].join('\n'))
  const mine = call(['ls', '--mine', '--session', 'editor'])
  ok(mine)
  assert.equal(mine.stdout, 'home  Home  2 variants  (joined)\n')
}))

test('ls reads each meta.ts once regardless of session count and skips an empty registry', () => projectFixture(({ project, app, call }) => {
  // Count actual reads in the CLI child, independent of the file timestamps used for last edit.
  const preload = join(project, 'reads.mjs')
  writeFileSync(preload, `
    import fs from 'node:fs'
    import { syncBuiltinESMExports } from 'node:module'
    import { basename, dirname } from 'node:path'
    const read = fs.readFileSync
    fs.readFileSync = (file, ...args) => {
      if (typeof file === 'string' && basename(file) === 'meta.ts') console.error('read', basename(dirname(file)))
      return read(file, ...args)
    }
    syncBuiltinESMExports()
  `)
  mkdirSync(join(app, '.proto'), { recursive: true })
  writeFileSync(join(project, '.prototypes', 'sessions.json'), JSON.stringify([app]))
  writeFileSync(join(app, 'session.json'), JSON.stringify({ name: 'Kestrel' }))
  const slugs = ['cart', 'home', 'search']
  for (const slug of slugs) {
    const dir = join(app, 'src', 'protos', slug)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'meta.ts'), 'export default {"session":"s0"}')
  }
  for (const n of [0, 1, 40]) {
    const sessions = Object.fromEntries(Array.from({ length: n }, (_, i) => ['s' + i, {}]))
    writeFileSync(join(app, '.proto', 'sessions.json'), JSON.stringify(sessions))
    const r = call(['ls'], { NODE_OPTIONS: '--import=' + pathToFileURL(preload).href })
    ok(r)
    const reads = r.stderr.split(/\r?\n/).filter(line => line.startsWith('read ')).sort()
    assert.deepEqual(reads, n ? slugs.map(s => 'read ' + s) : [])
  }
}))

test('an update publishes under the session the share was made in', () => {
  assert.equal(shareSession({ session: 'two' }, { id: 'p-1234abcd' }, '/x/_project'), 'two')
  assert.equal(shareSession({}, { id: 'p-1234abcd' }, '/x/_project'), 'p-1234abcd')
  assert.equal(shareSession(null, {}, '/x/legacy'), 'legacy')
})

test('a kit whose look differs from the project gets its own scope', () => twoSessions(({ project, app, call }) => {
  writeFileSync(join(app, 'src', 'theme.css'), '@theme { --color-brand: #111; }\n')
  const kd = join(project, '.prototypes', '_kits', 'main')
  mkdirSync(join(kd, 'parts'), { recursive: true })
  writeFileSync(join(kd, 'kit.json'), JSON.stringify({ stack: 'react', parts: [], screens: {}, packages: {}, sources: [] }))
  writeFileSync(join(kd, 'theme.css'), '@theme { --color-brand: #222; }\n')
  ok(call(['add', 'pay', '--kit', '--variants', 'A:One', '--session', 'one']))
  const css = readFileSync(join(app, 'src', 'theme.css'), 'utf8')
  assert.match(css, /--color-brand: #111/)
  assert.match(css, /\[data-proto-theme="kit:main"\]/)
  assert.equal(metaOf(app, 'pay').theme, 'kit:main')
  ok(call(['add', 'pay2', '--kit', '--variants', 'A:One', '--session', 'one']))
  assert.equal(readFileSync(join(app, 'src', 'theme.css'), 'utf8').match(/data-proto-theme="kit:main"/g).length, 1)
}))

test('a batch received for another app (a viewer comment taken by the CLI) is owned by its prototype', async () => {
  const { receive } = await import('../app/server.mjs')
  projectFixture(({ app, call }) => {
    ok(call(['up', '--session', 'one', '--no-serve']))
    ok(call(['add', 'home', '--variants', 'A:One', '--session', 'two']))
    const { batch } = receive({ comments: [{ route: 'home/A', text: 'From a link' }] }, app)
    assert.equal(batch.owner, 'two')
  })
})

test('a named Current is reusable locally and in a clean linked worktree, never across drift', () => projectFixture(({ project, app, call }) => {
  const git = (...args) => ok(spawnSync('git', ['-C', project, ...args], { encoding: 'utf8' }))
  git('init', '-q')
  writeFileSync(join(project, 'panel.ts'), 'panel')
  writeFileSync(join(project, 'tokens.css'), 'theme')
  git('add', 'panel.ts', 'tokens.css')
  git('-c', 'user.name=Prototype', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'screen')
  const tree = join(project, '.worktrees', 'new tree')
  git('worktree', 'add', '--detach', tree, 'HEAD')
  const run = (args, at = project) => call([...args, '--session', 'test'], {}, at)
  for (const root of [project, tree]) ok(run(['up', '--no-serve'], root))
  ok(run(['add', 'original', '--kind', 'phone', '--screen', '402x874', '--variants', 'A:Current']))
  const original = join(app, 'src', 'protos', 'original')
  const body = "export { default } from './parts'"
  writeFileSync(join(original, 'A.tsx'), body)
  writeFileSync(join(original, 'parts.tsx'), 'export default () => null')
  mkdirSync(join(app, '.proto', 'ref', 'original'), { recursive: true })
  writeFileSync(join(app, '.proto', 'ref', 'original', 'panel.png'), 'ref')
  const save = name => {
    ok(run(['kit', 'save', 'original', '--kit=' + name, '--sources', 'tokens.css']))
    ok(run(['kit', 'screen', 'panel', 'original/A', '--kit=' + name, '--sources', 'panel.ts']))
  }
  save('comments')
  ok(run(['add', 'local', '--current', 'panel']))
  assert.equal(readFileSync(join(app, 'src', 'protos', 'local', 'A.tsx'), 'utf8'), body)
  const reuse = ['--kit=comments', '--current', 'panel', '--from-worktree']
  assert.match(run(['kit'], tree).stdout, /--kit=comments --current panel --from-worktree/)
  assert.notEqual(run(['add', 'absent', '--current', 'panel'], tree).status, 0)
  ok(run(['add', 'borrowed', ...reuse, '--variants', 'B:New'], tree))
  const dest = appOf(tree)
  const made = join(dest, 'src', 'protos', 'borrowed')
  assert.equal(readFileSync(join(made, 'A.tsx'), 'utf8'), body)
  assert.equal(readFileSync(join(made, 'parts.tsx'), 'utf8'), 'export default () => null')
  assert.equal(readFileSync(join(dest, '.proto', 'ref', 'borrowed', 'panel.png'), 'utf8'), 'ref')
  assert.deepEqual(metaOf(dest, 'borrowed').screen, [402, 874])
  assert.equal(existsSync(join(tree, '.prototypes', '_kits', 'comments')), false)
  assert.notEqual(run(['add', 'borrowed', ...reuse], tree).status, 0)
  save('another')
  assert.match(run(['add', 'ambiguous', '--current', 'panel']).stderr, /multiple kits/)
  assert.match(run(['add', 'ambiguous', '--current', 'panel', '--from-worktree'], tree).stderr, /multiple worktrees or kits/)
  for (const file of ['tokens.css', 'panel.ts']) {
    const source = join(tree, file)
    writeFileSync(source, 'changed locally')
    assert.doesNotMatch(run(['kit'], tree).stdout, /--from-worktree/)
    assert.match(run(['add', 'stale', ...reuse], tree).stderr, /no matching Current/)
    assert.equal(existsSync(join(dest, 'src', 'protos', 'stale')), false)
    writeFileSync(source, readFileSync(join(project, file)))
  }
  rmSync(join(project, '.prototypes', '_kits', 'comments', 'screens', 'panel', 'ref', 'panel.png'))
  assert.match(run(['add', 'missing', ...reuse], tree).stderr, /no matching Current/)
  git('add', '-f', '.prototypes/_kits/another/kit.json')
  assert.doesNotMatch(run(['kit'], tree).stdout, /--from-worktree/)
}))
