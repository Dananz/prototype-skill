// Real trees and links, with just the package manager stubbed so CI needs no downloads.
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { hasBrokenPoolLink, installApp, sessionCache } from '../scripts/app-sync.mjs'

const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
const nm = (dir, ...parts) => join(dir, 'node_modules', ...parts)
const read = path => readFileSync(path, 'utf8')
const link = path => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false
const pkg = (dir, version = '8.4.3') => put(join(dir, 'package.json'), JSON.stringify({
  dependencies: { '@kestrel/ui': '1.0.0' }, devDependencies: { vite: version },
}))

function fixture(t, install) {
  const home = mkdtempSync(join(tmpdir(), 'proto pool '))
  const env = { ...process.env }
  process.env.HOME = process.env.USERPROFILE = home
  delete process.env.PROTO_NO_CACHE
  const calls = []
  t.mock.method(childProcess, 'spawnSync', (bin, args, options) => {
    if (bin === 'which' || bin === 'where') return { status: 0 }
    const dir = options.cwd
    calls.push(dir)
    return { status: install(dir) ? 0 : 1 }
  })
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
    for (const key of ['HOME', 'USERPROFILE', 'PROTO_NO_CACHE']) {
      if (key in env) process.env[key] = env[key]
      else delete process.env[key]
    }
    rmSync(home, { recursive: true, force: true })
  })
  const app = name => { const dir = join(home, name); pkg(dir); return dir }
  return { calls, a: app('a'), b: app('b'), c: app('c') }
}

function packages(dir) {
  const version = JSON.parse(read(join(dir, 'package.json'))).devDependencies.vite
  put(nm(dir, '.pnpm', 'state'), version)
  put(nm(dir, '.bin', 'vite'), version)
  put(nm(dir, '.modules.yaml'), version)
  put(nm(dir, '@kestrel/ui/package.json'), '{}')
  put(nm(dir, 'vite/package.json'), '{}')
  put(nm(dir, 'vite/bin/vite.js'), version)
  return true
}

test('a damaged pool is rebuilt once, without moving the old tree or sharing writable state', t => {
  const { a, b, c, calls } = fixture(t, packages)
  assert.ok(installApp(a))
  const old = sessionCache(a)
  rmSync(nm(old, 'vite'), { recursive: true })
  symlinkSync(nm(old, '.pnpm', 'missing'), nm(old, 'vite'), 'junction')
  assert.ok(installApp(b))
  assert.ok(installApp(c))
  assert.equal(calls.length, 2)
  assert.equal(sessionCache(b), sessionCache(c))
  assert.notEqual(sessionCache(b), old)
  assert.equal(sessionCache(a), old)
  assert.ok(link(nm(old, 'vite')))
  assert.equal(read(nm(a, '@kestrel/ui/package.json')), '{}')
  assert.ok(link(nm(c, '@kestrel/ui')))
  assert.ok(!link(nm(b, '.bin')))
  assert.ok(!existsSync(nm(b, '.pnpm')))
  assert.ok(!existsSync(nm(b, '.modules.yaml')))
  put(nm(b, '.bin/vite'), 'mine')
  assert.equal(read(nm(c, '.bin/vite')), '8.4.3')
  assert.equal(read(nm(sessionCache(c), '.bin/vite')), '8.4.3')
})

test('the first new app can still use a healthy legacy pool offline, with private bins', t => {
  const { a, calls } = fixture(t, () => false)
  const old = sessionCache(a).replace(/-1$/, '')
  pkg(old)
  packages(old)
  assert.ok(installApp(a))
  assert.deepEqual(calls, [])
  assert.equal(sessionCache(a), old)
  assert.ok(!existsSync(nm(a, '.pnpm')))
  assert.ok(!link(nm(a, '.bin')))
  assert.equal(read(nm(a, '.bin/vite')), '8.4.3')
})

test('a template bump detaches legacy writable links, keeps local additions and leaves siblings alone', t => {
  const { a, b, calls } = fixture(t, dir => {
    assert.ok(!link(nm(dir, '.bin')))
    assert.ok(!link(nm(dir, '.pnpm')))
    assert.ok(!link(nm(dir, '.pnpm-workspace-state-v1.json')))
    rmSync(nm(dir, 'vite'))
    return packages(dir)
  })
  const old = sessionCache(a).replace(/-1$/, '')
  pkg(old)
  packages(old)
  for (const dir of [a, b]) {
    mkdirSync(nm(dir))
    for (const name of ['.bin', '.pnpm', 'vite']) symlinkSync(nm(old, name), nm(dir, name), 'junction')
  }
  if (process.platform !== 'win32') symlinkSync(nm(old, '.pnpm-workspace-state-v1.json'), nm(a, '.pnpm-workspace-state-v1.json'))
  put(nm(a, '@extra/local/index.js'), 'custom')
  pkg(a, '8.4.6')
  assert.equal(sessionCache(b), old)
  assert.notEqual(sessionCache(a), old)
  assert.ok(installApp(a))
  assert.deepEqual(calls, [a])
  assert.equal(read(nm(a, '@extra/local/index.js')), 'custom')
  assert.equal(read(nm(a, 'vite/bin/vite.js')), '8.4.6')
  for (const f of ['vite/bin/vite.js', '.pnpm/state', '.bin/vite']) assert.equal(read(nm(b, f)), '8.4.3')
})

test('a dangling framework plugin needs repair even with working Vite and local packages', t => {
  const { a } = fixture(t, packages)
  assert.ok(installApp(a))
  const old = sessionCache(a), plugin = '@vitejs/plugin-react'
  mkdirSync(nm(a, '@vitejs'))
  symlinkSync(join(a, 'unavailable'), nm(a, 'motion'), 'junction')
  put(nm(a, 'extra/package.json'), '{}')
  symlinkSync(nm(old, plugin), nm(a, plugin), 'junction')
  assert.equal(hasBrokenPoolLink(a, 'react'), false)
  const file = join(a, 'package.json'), manifest = JSON.parse(read(file))
  manifest.dependencies.motion = '^14.1.0'
  manifest.devDependencies[plugin] = '^6.1.0'
  put(file, JSON.stringify(manifest))
  assert.equal(hasBrokenPoolLink(a, 'react'), true)
  assert.equal(hasBrokenPoolLink(a, 'vue'), false)
  put(nm(old, plugin, 'package.json'), '{}')
  assert.equal(hasBrokenPoolLink(a, 'react'), false)
})

test('a concurrent builder wins both publications without cleanup deleting its links', t => {
  const { a, calls } = fixture(t, dir => {
    if (calls.length === 1) {
      assert.ok(installApp(a))
      put(nm(a, 'local/extra'), 'keep')
    }
    return packages(dir)
  })
  assert.ok(installApp(a))
  assert.equal(calls.length, 2)
  assert.equal(read(nm(a, 'local/extra')), 'keep')
  assert.equal(readlinkSync(nm(a, 'vite')), nm(sessionCache(a), 'vite'))
  assert.equal(readdirSync(dirname(sessionCache(a))).length, 1)
  assert.deepEqual(readdirSync(a).sort(), ['node_modules', 'package.json'])
})

test('an add during a build cannot publish the old packages into the session', t => {
  const { a, b, calls } = fixture(t, dir => {
    if (calls.length === 1) pkg(a, '8.4.6')
    return packages(dir)
  })
  assert.ok(installApp(a))
  assert.equal(calls.at(-1), a)
  assert.equal(read(nm(a, 'vite/bin/vite.js')), '8.4.6')
  assert.ok(installApp(b))
  assert.equal(read(nm(b, 'vite/bin/vite.js')), '8.4.3')
  assert.equal(calls.length, 2)
})

test('failed linking discards only staging and falls back to a clean local install', t => {
  const { a, b, calls } = fixture(t, dir => {
    assert.ok(!existsSync(nm(dir)))
    return packages(dir)
  })
  assert.ok(installApp(a))
  put(nm(sessionCache(a), '@unreadable'), 'not a scope directory')
  assert.ok(installApp(b))
  assert.equal(calls.at(-1), b)
  assert.ok(!link(nm(b, 'vite')))
  assert.deepEqual(readdirSync(b).sort(), ['node_modules', 'package.json'])
  assert.ok(link(nm(a, 'vite')))
})

test('a broken dependency or cache link is skipped, a failed build falls back locally', t => {
  const { a, b, calls } = fixture(t, dir => dir === b || calls.length === 1 ? packages(dir) : false)
  mkdirSync(dirname(sessionCache(a)), { recursive: true })
  symlinkSync(join(a, 'missing'), sessionCache(a), 'junction')
  assert.ok(installApp(a))
  rmSync(nm(sessionCache(a), '@kestrel/ui'), { recursive: true })
  assert.ok(installApp(b))
  assert.equal(calls.length, 3)
  assert.equal(calls.at(-1), b)
  assert.ok(!link(nm(b, 'vite')))
  assert.ok(existsSync(nm(b, '@kestrel/ui/package.json')))
})

test('no-cache and failed installs preserve user files, the previous links and a dangling node_modules', t => {
  const { a, b, calls } = fixture(t, () => false)
  const pool = sessionCache(a)
  put(nm(a, 'local/index.js'), 'keep')
  symlinkSync(nm(pool, '.pnpm'), nm(a, '.pnpm'), 'junction')
  symlinkSync(join(b, 'missing'), nm(b), 'junction')
  process.env.PROTO_NO_CACHE = '1'
  assert.equal(installApp(a), false)
  assert.deepEqual(calls, [a])
  assert.equal(read(nm(a, 'local/index.js')), 'keep')
  assert.equal(readlinkSync(nm(a, '.pnpm')), nm(pool, '.pnpm'))
  assert.equal(installApp(b), false)
  assert.ok(link(nm(b)))
})
