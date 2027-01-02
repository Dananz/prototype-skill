// A saved Current can be used from a linked Git worktree without sharing a running
// app, writing into the other checkout or making a machine-wide copy of its kit.
import { spawnSync } from 'node:child_process'
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { STACKS } from './app-sync.mjs'

const id = /^[a-z0-9][a-z0-9-]*$/
const leaf = s => typeof s === 'string' && s && !/[\\/:\0]/.test(s) && s !== '..' && s !== '.'
const directory = path => lstatSync(path).isDirectory()
const file = path => lstatSync(path).isFile()
function part(path) {
  return file(path) || (directory(path) && readdirSync(path).every(f => part(join(path, f))))
}

function* otherRoots(project) {
  // An explicit --project inside a larger repository is its own project.
  try {
    const git = join(project, '.git')
    if (directory(git) && !directory(join(git, 'worktrees'))) return
  } catch { return }
  const git = spawnSync('git', ['-C', project, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8' })
  if (git.status !== 0) return
  const here = realpathSync(project)
  for (const record of git.stdout.split('\0\0')) {
    const [entry, ...fields] = record.split('\0')
    if (!entry.startsWith('worktree ') || fields.some(f => /^(bare|prunable)( |$)/.test(f))) continue
    try {
      const root = realpathSync(entry.slice(9))
      if (root === here || !directory(join(root, '.prototypes')) || !directory(join(root, '.prototypes', '_kits'))) continue
      // Kits are local build artifacts. A branch must not supply executable
      // prototype code or package dependencies just by checking files in.
      const tracked = spawnSync('git', ['-C', root, 'ls-files', '--', '.prototypes/_kits'], { encoding: 'utf8' })
      if (tracked.status === 0 && !tracked.stdout) yield root
    } catch { /* removed or inaccessible worktree */ }
  }
}

// Both discovery and add check the destination's files. Never use commit age as
// evidence that a screen is still valid: the worktree may have uncommitted edits.
export function worktreeCurrents(project, stack, drift, kit, screen) {
  const found = []
  const matches = sources => Object.keys(sources).every(f => f.split('/').every(leaf)) && !drift(sources, project).n
  for (const root of otherRoots(project)) {
    const kits = join(root, '.prototypes', '_kits')
    let names
    try { names = readdirSync(kits) } catch { continue }
    for (const name of names) {
      if (!id.test(name) || (kit && kit !== name)) continue
      const kd = join(kits, name)
      try {
        if (!directory(kd) || !file(join(kd, 'kit.json'))) continue
        const k = JSON.parse(readFileSync(join(kd, 'kit.json'), 'utf8'))
        if (k.name !== name || !Object.hasOwn(STACKS, k.stack) || (stack && k.stack !== stack)) continue
        if (screen && !Object.hasOwn(k.screens, screen)) continue
        if (!matches(k.sources) || !file(join(kd, 'theme.css')) || !directory(join(kd, 'screens'))) continue
        if (!directory(join(kd, 'parts')) || !k.parts.every(f => leaf(f) && f !== 'meta.ts' && !/^[A-Z]{1,2}\.(tsx|vue)$/.test(f) && part(join(kd, 'parts', f)))) continue
        if (k.style && (!directory(join(kd, 'style')) || !k.style.every(f => leaf(f) && file(join(kd, 'style', f))))) continue
        for (const [sn, sc] of Object.entries(k.screens)) {
          if (!id.test(sn) || (screen && screen !== sn)) continue
          const sd = join(kd, 'screens', sn)
          if (!Object.keys(sc.sources).length || !matches(sc.sources) || !sc.refs.length) continue
          if (!directory(sd) || !file(join(sd, 'current.' + STACKS[k.stack].ext)) || !directory(join(sd, 'ref'))) continue
          if (sc.refs.every(f => leaf(f) && file(join(sd, 'ref', f)))) found.push({ name, k, kd, sn, root })
        }
      } catch { /* a partial save or incomplete kit is a cache miss */ }
    }
  }
  return found
}
