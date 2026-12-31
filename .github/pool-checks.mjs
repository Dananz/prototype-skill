// The shared package pool (scripts/app-sync.mjs): real folders and links, with only the package
// manager stubbed, so nothing is downloaded.
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import fs, { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { installApp, sessionCache } from '../scripts/app-sync.mjs'

const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
const nm = (dir, ...parts) => join(dir, 'node_modules', ...parts)
const read = path => readFileSync(path, 'utf8')
const isLink = path => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false
const symlink = fs.symlinkSync
const manifest = (dir, vite = '8.4.3') => put(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@kestrel/ui': '1.0.0' }, devDependencies: { vite } }))

// What an install leaves behind, pnpm's and npm's own files both.
function packages(dir) {
  const version = JSON.parse(read(join(dir, 'package.json'))).devDependencies.vite
  for (const f of ['.pnpm/state', '.bin/vite', '.modules.yaml', '.package-lock.json', 'vite/bin/vite.js', 'vite/package.json']) put(nm(dir, f), version)
  put(nm(dir, '@kestrel/ui/package.json'), '{}')
  return true
}

function fixture(t, install = packages) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'proto pool ')))
  const env = { ...process.env }, calls = []
  process.env.HOME = process.env.USERPROFILE = home
  delete process.env.PROTO_NO_CACHE
  t.mock.method(childProcess, 'spawnSync', (bin, args, options) => {
    if (bin === 'which' || bin === 'where') return { status: 0 }
    assert.ok(args.includes('--ignore-scripts'))
    calls.push(options.cwd)
    return { status: install(options.cwd, options) ? 0 : 1 }
  })
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
    for (const key of ['HOME', 'USERPROFILE', 'PROTO_NO_CACHE']) if (key in env) process.env[key] = env[key]; else delete process.env[key]
    rmSync(home, { recursive: true, force: true })
  })
  const cache = join(home, '.prototypes', '_cache')
  return { calls, cache, pools: () => readdirSync(cache).sort(), app: name => { const dir = join(home, name); manifest(dir); return dir } }
}

// A session as versions before this one linked it: the package manager's own files too.
function legacyLink(pool, dir) {
  mkdirSync(nm(dir), { recursive: true })
  for (const name of ['.bin', '.pnpm', 'vite']) symlinkSync(nm(pool, name), nm(dir, name), 'junction')
}

test('a damaged pool costs one install, not two in every new project', t => {
  const f = fixture(t), a = f.app('a'), b = f.app('b'), c = f.app('c')
  assert.ok(installApp(a))
  const old = sessionCache(a)
  rmSync(nm(old, 'vite'), { recursive: true })
  symlinkSync(nm(old, '.pnpm', 'pruned'), nm(old, 'vite'), 'junction')
  assert.ok(installApp(b))
  assert.ok(installApp(c))
  assert.equal(f.calls.length, 2)
  assert.equal(f.pools().length, 2)
  assert.equal(sessionCache(b), sessionCache(c))
  assert.notEqual(sessionCache(b), old)
  // Sessions still on the damaged one keep what is left of it.
  assert.ok(isLink(nm(old, 'vite')))
  assert.equal(read(nm(a, '@kestrel/ui/package.json')), '{}')
})

test('a pool without the framework plugin is damaged too', t => {
  const f = fixture(t), a = f.app('a'), b = f.app('b'), c = f.app('c')
  assert.ok(installApp(a))
  rmSync(nm(sessionCache(a), '@kestrel/ui'), { recursive: true })
  assert.ok(installApp(b))
  assert.ok(installApp(c))
  assert.equal(f.calls.length, 2)
  assert.equal(read(nm(c, '@kestrel/ui/package.json')), '{}')
})

test('a session shares packages and nothing the package manager writes to', t => {
  const f = fixture(t), a = f.app('a'), b = f.app('b')
  assert.ok(installApp(a))
  assert.ok(installApp(b))
  assert.equal(f.calls.length, 1)
  assert.deepEqual(readdirSync(nm(b)).sort(), ['.bin', '@kestrel', 'vite'])
  assert.ok(isLink(nm(b, 'vite')) && isLink(nm(b, '@kestrel/ui')) && !isLink(nm(b, '.bin')))
  put(nm(b, '.bin/vite'), 'mine')
  assert.equal(read(nm(a, '.bin/vite')), '8.4.3')
  assert.equal(read(nm(sessionCache(a), '.bin/vite')), '8.4.3')
})

test('a healthy pool from an older version is used as it is, offline', t => {
  const f = fixture(t), a = f.app('a')
  assert.ok(installApp(a))
  const pool = sessionCache(a)
  assert.match(basename(pool), /^base-[a-f0-9]{12}$/)
  t.mock.method(childProcess, 'spawnSync', () => assert.fail('installed'))
  syncBuiltinESMExports()
  const b = f.app('b')
  assert.ok(installApp(b))
  assert.equal(sessionCache(b), pool)
})

test('new packages in a session linked by an older version leave the pool alone', t => {
  const f = fixture(t, dir => {
    // Cut short here, the next proto up finds no vite and installs again.
    for (const name of ['.bin', '.pnpm', '.modules.yaml', 'vite']) assert.equal(lstatSync(nm(dir, name), { throwIfNoEntry: false }), undefined)
    return packages(dir)
  })
  const pool = join(f.cache, 'base-0123456789ab'), a = f.app('a'), b = f.app('b')
  manifest(pool)
  packages(pool)
  legacyLink(pool, a)
  legacyLink(pool, b)
  put(nm(a, 'local/index.js'), 'custom')
  put(nm(a, '.modules.yaml'), 'of the shared .pnpm')
  symlinkSync(join(f.cache, '..', 'elsewhere'), nm(a, '.vite'), 'junction')
  manifest(a, '8.4.6')
  assert.ok(installApp(a))
  assert.deepEqual(f.calls, [a])
  assert.equal(read(nm(a, 'vite/bin/vite.js')), '8.4.6')
  assert.equal(read(nm(a, 'local/index.js')), 'custom')
  assert.ok(isLink(nm(a, '.vite')), 'a link of the user\'s own went')
  assert.equal(sessionCache(a), null)
  assert.equal(sessionCache(b), pool)
  for (const file of ['vite/bin/vite.js', '.pnpm/state', '.bin/vite']) assert.equal(read(nm(b, file)), '8.4.3')
})

test('an install that fails gives the session its links back', t => {
  const f = fixture(t, dir => { put(nm(dir, '.pnpm/half'), ''); return false }), pool = join(f.cache, 'base-0123456789ab'), a = f.app('a')
  manifest(pool)
  packages(pool)
  legacyLink(pool, a)
  assert.equal(installApp(a), false)
  for (const file of ['vite/bin/vite.js', '.pnpm/state', '.bin/vite']) assert.equal(read(nm(a, file)), '8.4.3')
})

test('of two builders at once the first pool stays, and nothing is left over', t => {
  const f = fixture(t, dir => {
    if (f.calls.length === 1) assert.ok(installApp(b))
    return packages(dir)
  })
  const a = f.app('a'), b = f.app('b')
  assert.ok(installApp(a))
  assert.equal(f.calls.length, 2)
  assert.equal(f.pools().length, 1)
  assert.equal(sessionCache(a), sessionCache(b))
})

test('without a pool to use, the session gets its own packages', t => {
  const f = fixture(t), a = f.app('a'), b = f.app('b')
  process.env.PROTO_NO_CACHE = '1'
  assert.ok(installApp(a))
  assert.ok(!existsSync(f.cache))
  delete process.env.PROTO_NO_CACHE
  put(f.cache, 'a file where the pools go')
  assert.ok(installApp(b))
  assert.deepEqual(f.calls, [a, b])
  assert.ok(!isLink(nm(b, 'vite')))
})

test('on Windows a session is linked with junctions alone, which need no privilege', t => {
  const f = fixture(t, (dir, options) => { assert.equal(options.shell, true); return packages(dir) })
  const real = process.platform, types = []
  t.after(() => Object.defineProperty(process, 'platform', { value: real }))
  Object.defineProperty(process, 'platform', { value: 'win32' })
  t.mock.method(fs, 'symlinkSync', (to, path, type) => { types.push(type); symlink(to, path, type) })
  syncBuiltinESMExports()
  const a = f.app('a'), b = f.app('b')
  assert.ok(installApp(a))
  assert.ok(installApp(b))
  assert.equal(f.calls.length, 1)
  assert.deepEqual([...new Set(types)], ['junction'])
})
