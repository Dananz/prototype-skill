// A session's copy of the app, brought up to date with the template: every shell file replaced
// (the shell is one piece, never some of it), files the template dropped swept away, and the
// packages the shell needs set to the template's versions. `proto up` runs it before it starts the
// dev server, and `proto share` before it builds, since a share is built from the session's own
// copy (a session not re-upped would publish an old viewer). Nothing here stops a server or
// installs: the caller does what the result asks for.
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SKILL = dirname(dirname(fileURLToPath(import.meta.url)))
export const APP = join(SKILL, 'app')

export const BASE = { vite: '^8.3.0', tailwindcss: '^4.3.0', '@tailwindcss/vite': '^4.3.0' }
// The shell's own runtime, in every app whatever its stack: the phone's variant sheet is Base
// UI's Drawer, which is React, and so is the comment layer (which takes its screenshots with
// modern-screenshot). The few icons the shell takes from Phosphor are its own SVG files, so they
// work the same in a Vue app.
export const SHELL = { react: '^19.2.0', 'react-dom': '^19.2.0', '@base-ui/react': '^1.9.0', 'modern-screenshot': '^4.7.0', '@phosphor-icons/core': '^2.1.1', '@fontsource-variable/google-sans': '^5.3.2', 'qrcode-generator': '^2.0.4' }
// What a variant can reach for without an install (an install reloads the page): icons and
// motion. Fonts come from Google Fonts at run time (src/fonts.ts, `proto fonts`). New sessions
// only; `proto up` never adds them to an existing one, so a running session isn't reinstalled and
// restarted for packages it never asked for.
export const STACKS = {
  react: { deps: {}, craft: { '@phosphor-icons/react': '^2.1.10', motion: '^14.1.0' }, dev: { '@vitejs/plugin-react': '^6.1.0' }, ext: 'tsx', adapter: 'react.tsx', hints: 'hints.react.ts', tweaks: 'tweaks.react.ts', copy: 'copy.react.ts', motion: 'motion.react.ts', slot: 'slot.react.ts', go: 'go.react.ts', fit: 'fit.react.ts', stub: 'react.tsx', plan: 'react-plan.tsx' },
  vue: { deps: { vue: '^3.5.0' }, craft: { '@phosphor-icons/vue': '^2.2.1', 'motion-v': '^2.7.0' }, dev: { '@vitejs/plugin-vue': '^6.0.0' }, ext: 'vue', adapter: 'vue.ts', hints: 'hints.vue.ts', tweaks: 'tweaks.vue.ts', copy: 'copy.vue.ts', motion: 'motion.vue.ts', stub: 'vue.vue', plan: 'vue-plan.vue' },
}

// The files a running dev server holds in memory: a change to one takes a new server.
export const RESTART_WORTHY = ['vite.config.mjs', 'server.mjs', 'source.mjs', 'icons.mjs', 'registry-data.mjs', 'shell-bundle.mjs', 'preload.mjs', 'same-sheet.mjs', 'project-code.mjs', 'compress.mjs', 'assignment.mjs', 'listener.mjs', 'working.mjs', 'history.mjs', 'brief.mjs', 'rules.mjs', 'resume.mjs', 'skills.mjs', 'skill-catalog.json', 'skill-defaults.json']

const readJson = (f, fallback) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return fallback } }

// What a session's app takes from the template, by its path in the session: everything copied in
// except the session's own work (its prototypes and theme), plus the stack's adapters.
const OWN = new Set(['adapters', 'stubs', 'node_modules', join('src', 'protos'), join('src', 'theme.css')])
export function appFiles(stack) {
  const kit = STACKS[stack]
  if (!kit) throw new Error(`unknown stack "${stack}" in session.json`)
  const out = new Map()
  const walk = rel => {
    for (const e of readdirSync(join(APP, rel), { withFileTypes: true })) {
      const r = join(rel, e.name)
      if (OWN.has(r)) continue
      if (e.isDirectory()) walk(r)
      else out.set(r === 'gitignore' ? '.gitignore' : r, join(APP, r))
    }
  }
  walk('')
  out.set(join('src', `mount.${kit.adapter.split('.').pop()}`), join(APP, 'adapters', kit.adapter))
  out.set(join('src', 'hints.ts'), join(APP, 'adapters', kit.hints))
  out.set(join('src', 'tweaks.ts'), join(APP, 'adapters', kit.tweaks))
  out.set(join('src', 'copy.ts'), join(APP, 'adapters', kit.copy))
  out.set(join('src', 'motion.ts'), join(APP, 'adapters', kit.motion))
  if (kit.slot) out.set(join('src', 'slot.ts'), join(APP, 'adapters', kit.slot))
  if (kit.go) out.set(join('src', 'go.ts'), join(APP, 'adapters', kit.go))
  if (kit.fit) out.set(join('src', 'fit.ts'), join(APP, 'adapters', kit.fit))
  return out
}

const statKey = p => {
  try { const st = statSync(p); return `${Math.trunc(st.mtimeMs)}:${st.size}` } catch { return '' }
}

/**
 * Brings the session at `dir` up to date with the template. Says what changed: the files (by their
 * path in the session), whether package.json moved (an install is then needed), and whether any
 * of it is something a running dev server would only pick up when started again.
 */
export function syncApp(dir) {
  const s = readJson(join(dir, 'session.json'), null)
  const kit = STACKS[s?.stack]
  if (!kit) throw new Error(`unknown stack "${s?.stack}" in ${join(dir, 'session.json')}`)
  const files = appFiles(s.stack)
  const stampFile = join(dir, '.proto', 'sync-stamp.json')
  const stamp = readJson(stampFile, null)
  const pkgFile = join(dir, 'package.json')
  const pkgStat = statKey(pkgFile)

  // Fast path: when every template file and destination file matches its recorded mtime+size,
  // and shell/ has the exact same file set, skip reading ~160 files from disk.
  if (stamp && stamp.stack === s.stack && stamp.pkg === pkgStat && stamp.files && Object.keys(stamp.files).length === files.size) {
    let same = true
    for (const [rel, from] of files) {
      const rec = stamp.files[rel]
      if (!rec || rec[0] !== statKey(from) || rec[1] !== statKey(join(dir, rel))) { same = false; break }
    }
    if (same && existsSync(join(dir, 'shell'))) {
      const checkExtra = rel => {
        for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
          const r = join(rel, e.name)
          if (e.isDirectory()) { if (!checkExtra(r)) return false }
          else if (!files.has(r)) return false
        }
        return true
      }
      if (!checkExtra('shell')) same = false
    }
    if (same) return { changed: [], deps: false, restartWorthy: false }
  }

  const changed = []
  const nextStamp = {}
  for (const [rel, from] of files) {
    const to = join(dir, rel), next = readFileSync(from)
    if (!(existsSync(to) && readFileSync(to).equals(next))) {
      mkdirSync(dirname(to), { recursive: true })
      writeFileSync(to, next)
      changed.push(rel)
    }
    nextStamp[rel] = [statKey(from), statKey(to)]
  }
  // A shell file the template dropped or renamed would otherwise linger beside its replacement.
  const sweep = rel => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const r = join(rel, e.name)
      if (e.isDirectory()) { sweep(r); if (!readdirSync(join(dir, r)).length) rmSync(join(dir, r), { recursive: true }) }
      else if (!files.has(r)) { rmSync(join(dir, r)); changed.push(r) }
    }
  }
  if (existsSync(join(dir, 'shell'))) sweep('shell')
  const pkg = readJson(pkgFile, {})
  let deps = false
  for (const [key, want] of [['dependencies', { ...SHELL, ...kit.deps }], ['devDependencies', { ...BASE, ...kit.dev }]]) {
    pkg[key] ||= {}
    for (const [name, v] of Object.entries(want)) if (pkg[key][name] !== v) { pkg[key][name] = v; deps = true }
  }
  if (deps) {
    const tmp = `${pkgFile}.${process.pid}.${randomBytes(4).toString('hex')}`
    writeFileSync(tmp, JSON.stringify(pkg, null, 2) + '\n')
    renameSync(tmp, pkgFile)
  }
  try {
    mkdirSync(dirname(stampFile), { recursive: true })
    writeFileSync(stampFile, JSON.stringify({ stack: s.stack, pkg: statKey(pkgFile), files: nextStamp }))
  } catch { /* non-fatal cache write */ }
  return { changed, deps, restartWorthy: changed.some(f => RESTART_WORTHY.includes(f)) }
}

/** Deterministic key for a session app's package.json dependencies (for node_modules cache). */
function depsKey(pkg) {
  const norm = obj => Object.keys(obj || {}).sort().map(k => `${k}@${obj[k]}`).join(',')
  const raw = `${norm(pkg.dependencies)}|${norm(pkg.devDependencies)}`
  return createHash('sha256').update(raw).digest('hex').slice(0, 12)
}
const cacheRoot = () => join(homedir(), '.prototypes', '_cache')
const isLink = path => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false

/** Whether every package the app asks for is there. A link to a package that is gone doesn't count. */
const complete = (nm, pkg) => existsSync(join(nm, 'vite', 'bin', 'vite.js')) &&
  Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).every(name => existsSync(join(nm, name, 'package.json')))

// The pool to link a new session to, built or still to be. A damaged one is never repaired in place:
// sessions still run on what is left of it, so the next number takes over.
function poolFor(pkg) {
  for (let n = 1; ; n++) {
    const pool = join(cacheRoot(), `base${n > 1 ? n : ''}-${depsKey(pkg)}`)
    if (!existsSync(pool) || complete(join(pool, 'node_modules'), pkg)) return pool
  }
}

/** The package pool this session is linked to, or null when its packages are its own. */
export function sessionCache(dir) {
  try {
    const root = realpathSync(cacheRoot()) + sep, vite = realpathSync(join(dir, 'node_modules', 'vite'))
    return vite.startsWith(root) ? root + vite.slice(root.length).split(sep)[0] : null
  } catch { return null }
}

/**
 * Link top-level node_modules entries into `nm` in ~2 ms, giving each session its own .vite cache.
 * Only packages: through a link to the pool's .pnpm or .bin, a `pnpm add` in one session prunes the
 * packages of every other one.
 */
function linkModules(cacheNm, nm) {
  mkdirSync(nm, { recursive: true })
  const type = process.platform === 'win32' ? 'junction' : 'dir'
  for (const e of readdirSync(cacheNm, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const src = join(cacheNm, e.name), dst = join(nm, e.name)
    if (e.name.startsWith('@')) {
      mkdirSync(dst, { recursive: true })
      for (const sub of readdirSync(src, { withFileTypes: true })) {
        symlinkSync(join(src, sub.name), join(dst, sub.name), type)
      }
    } else {
      const st = lstatSync(src)
      symlinkSync(src, dst, st.isDirectory() || st.isSymbolicLink() ? type : 'file')
    }
  }
  // For `npx vite` in the session's folder. A file of its own, never a link a package manager could write through.
  mkdirSync(join(nm, '.bin'))
  writeFileSync(join(nm, '.bin', 'vite'), '#!/bin/sh\nexec node "$(dirname "$0")/../vite/bin/vite.js" "$@"\n', { mode: 0o755 })
  return existsSync(join(nm, 'vite', 'bin', 'vite.js'))
}

// No package runs code of its own while it is installed: none of the kit's needs to.
function runPackageInstall(dir) {
  const win = process.platform === 'win32'
  const pnpm = spawnSync(win ? 'where' : 'which', ['pnpm'], { stdio: 'ignore' }).status === 0
  const [bin, args] = pnpm
    ? ['pnpm', ['install', '--ignore-workspace', '--ignore-scripts', '--ignore-pnpmfile', '--prefer-offline', '--reporter=silent']]
    : ['npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error']]
  return spawnSync(bin, args, { cwd: dir, stdio: 'inherit', ...(win ? { shell: true } : {}) }).status === 0
}

// Installs in the session's own folder. Older versions linked .pnpm and .bin to the pool, and an
// install would write through those links, so they go first, and vite's with them: an install cut
// short then shows as one to do again. All come back if it fails: packages an agent added in such a
// session are only reached through .pnpm.
function installOwn(dir, nm) {
  const shared = []
  try {
    for (const name of isLink(nm) ? [] : readdirSync(nm)) {
      const path = join(nm, name)
      if (!(name === 'vite' || name.startsWith('.')) || !isLink(path) || !readlinkSync(path).startsWith(cacheRoot() + sep)) continue
      shared.push([path, readlinkSync(path)])
      unlinkSync(path)
    }
    // pnpm's notes on a .pnpm that just went: with them it can ask before it installs, or do nothing.
    if (shared.length) rmSync(join(nm, '.modules.yaml'), { force: true })
  } catch { /* no node_modules yet, or a link that can't be removed */ }
  if (runPackageInstall(dir)) return true
  for (const [path, to] of shared) {
    try { rmSync(path, { recursive: true, force: true }); symlinkSync(to, path, path.endsWith('.json') ? 'file' : 'junction') } catch { /* the next install makes its own */ }
  }
  return false
}

/** Installs the session's packages (instant cached top-level symlink pool when available, else pnpm/npm). */
export function installApp(dir) {
  const nm = join(dir, 'node_modules')
  const pkg = readJson(join(dir, 'package.json'), null)

  if (pkg && process.env.PROTO_NO_CACHE !== '1' && !existsSync(nm)) {
    const cacheBase = poolFor(pkg), cacheNm = join(cacheBase, 'node_modules')
    if (!existsSync(cacheBase)) {
      // Populate shared base once in an isolated staging dir so concurrent callers never clash.
      const tmp = `${cacheBase}.${process.pid}.${randomBytes(4).toString('hex')}`
      try {
        mkdirSync(tmp, { recursive: true })
        writeFileSync(join(tmp, 'package.json'), JSON.stringify(pkg))
        if (runPackageInstall(tmp) && complete(join(tmp, 'node_modules'), pkg)) renameSync(tmp, cacheBase)
      } catch { /* no pool, or another caller's got there first */ }
      try { rmSync(tmp, { recursive: true, force: true }) } catch {}
    }
    if (complete(cacheNm, pkg)) {
      try {
        if (linkModules(cacheNm, nm)) return true
      } catch { /* fall through to normal install */ }
      try { rmSync(nm, { recursive: true, force: true }) } catch {}
    }
  }
  return installOwn(dir, nm)
}
