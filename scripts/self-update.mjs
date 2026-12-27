// Keeps an installed skill current. `proto up` reads the cached update state synchronously (no
// subprocess or network work) and schedules a detached background check at most once every few
// hours: a clean git clone on main is fast-forwarded for the next run, and a Claude Code plugin
// install that fell behind GitHub's main gets a line asking the agent to update it. A checkout on
// another branch, with edits, or inside another repository is a developer's: left alone.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const CHECK_HOURS = 6
const REPO = 'https://github.com/Dananz/prototype-skill'

const readJson = (f, fallback) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return fallback } }
const real = p => { try { return realpathSync(p) } catch { return p } }
const git = (args, opts = {}) => spawnSync('git', args, { encoding: 'utf8', timeout: 30_000, windowsHide: true, ...opts })
const out = r => r.status === 0 ? r.stdout.trim() : null
const short = sha => sha?.slice(0, 7)
const isFresh = (at, now) => typeof at === 'number' && now >= at && now - at < CHECK_HOURS * 3600_000

function lockState(stateFile, fn) {
  const lock = `${stateFile}.lock`
  let mine = false
  try {
    mkdirSync(dirname(stateFile), { recursive: true })
    for (let i = 0; i < 100 && !mine; i++) {
      try { mkdirSync(lock); mine = true } catch {
        try { if (Date.now() - statSync(lock).mtimeMs > 5000) rmSync(lock, { recursive: true, force: true }) } catch {}
        if (!mine) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
      }
    }
  } catch {}
  try { return fn() } finally { if (mine) try { rmSync(lock, { recursive: true, force: true }) } catch {} }
}

function writeStateUnlocked(stateFile, skill, patch) {
  try {
    mkdirSync(dirname(stateFile), { recursive: true })
    const cur = readJson(stateFile, {})
    const nextEntry = { ...(cur[skill] || {}), ...patch }
    for (const [k, v] of Object.entries(nextEntry)) if (v === undefined) delete nextEntry[k]
    const next = { ...cur, [skill]: nextEntry }
    const tmp = `${stateFile}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n')
    try { renameSync(tmp, stateFile) } catch (e) { rmSync(tmp, { force: true }); throw e }
  } catch {}
}

const writeState = (stateFile, skill, patch) => lockState(stateFile, () => writeStateUnlocked(stateFile, skill, patch))

const pluginNotice = (plugin, latest) =>
  !latest || !plugin?.sha || latest === plugin.sha
    ? []
    : [`skill: a newer prototype skill is out (installed ${short(plugin.sha)}, latest ${short(latest)}): run \`claude plugin update ${plugin.key}\` now, and tell the user once that it applies from their next session (or after /reload-plugins)`]

/** The plugin install this skill directory is, from Claude Code's record of installed plugins. */
export function pluginInstall(skill, configDir, realSkill = real(skill)) {
  const installed = readJson(join(configDir, 'plugins', 'installed_plugins.json'), null)
  for (const [key, list] of Object.entries(installed?.plugins || {})) {
    const entry = (Array.isArray(list) ? list : [list]).find(e => e?.installPath && real(e.installPath) === realSkill)
    if (entry) return { key, sha: entry.gitCommitSha || null }
  }
  return null
}

/** The commit at the head of the repository's main, or null when it can't be reached. */
function latestOf(repo) {
  const r = git(['ls-remote', repo, 'refs/heads/main'], { timeout: 8_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
  return out(r)?.split(/\s/)[0] || null
}

/** A clone of this skill on main with no edits to tracked files, else null. */
function cleanClone(skill, realSkill = real(skill)) {
  const info = out(git(['-C', skill, 'rev-parse', '--show-toplevel', 'HEAD', '--abbrev-ref', 'HEAD']))
  if (!info) return null
  const lines = info.split(/\r?\n/)
  if (lines.length !== 3) return null
  const [top, head, branch] = lines
  if (!top || !head || branch !== 'main' || real(top) !== realSkill) return null
  if (!/prototype-skill(\.git)?\/?$/.test(out(git(['-C', skill, 'remote', 'get-url', 'origin'])) || '')) return null
  if (out(git(['-C', skill, 'status', '--porcelain', '--untracked-files=no'])) !== '') return null
  return { head }
}

/**
 * Fast, synchronous check of cached update state (zero subprocesses, zero network).
 * Returns `{ lines, due }`: any cached update notice to print now, and whether a background
 * remote check is due.
 */
export function skillUpdateCached(skill, {
  env = process.env, now = Date.now(),
  stateFile = join(homedir(), '.prototypes', 'update.json'),
  configDir = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
} = {}) {
  if (env.PROTO_NO_UPDATE === '1') return { lines: [], due: false }
  const state = readJson(stateFile, {})
  const mine = state[skill] || {}
  const due = !isFresh(mine.checkedAt, now)
  const realSkill = real(skill)

  const plugin = pluginInstall(skill, configDir, realSkill)
  if (plugin) return { lines: pluginNotice(plugin, mine.latest), due }

  if (realSkill.startsWith(real(join(configDir, 'plugins')) + sep)) return { lines: [], due: false }
  let lines = []
  if (Array.isArray(mine.notice) && mine.notice.length) {
    lines = lockState(stateFile, () => {
      const cur = readJson(stateFile, {})[skill] || {}
      const found = Array.isArray(cur.notice) ? cur.notice.filter(l => typeof l === 'string') : []
      if (found.length) writeStateUnlocked(stateFile, skill, { notice: undefined })
      return found
    })
  }
  if (!existsSync(join(skill, '.git'))) return { lines, due: false }
  return { lines, due }
}

/**
 * Spawns a detached background process to run `skillUpdate` when due, pre-stamping `checkedAt`
 * under a lock so concurrent invocations do not duplicate network work. Returns true if spawned.
 */
export function scheduleSkillUpdate(skill, {
  env = process.env, now = Date.now(),
  stateFile = join(homedir(), '.prototypes', 'update.json'),
  configDir = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
} = {}) {
  if (env.PROTO_NO_UPDATE === '1') return false
  const claimed = lockState(stateFile, () => {
    const mine = readJson(stateFile, {})[skill] || {}
    if (isFresh(mine.checkedAt, now)) return false
    writeStateUnlocked(stateFile, skill, { checkedAt: now })
    return true
  })
  if (!claimed) return false
  try {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--run', skill, stateFile, configDir], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      env,
    })
    child.on('error', () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}

/**
 * Checks for a newer skill and applies it when that is safe. Returns { lines, updated }: lines for
 * the agent to read, and updated when a git clone moved, so the caller runs again on the new code.
 */
export function skillUpdate(skill, {
  env = process.env, now = Date.now(),
  stateFile = join(homedir(), '.prototypes', 'update.json'),
  configDir = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
  force = false,
  recordNotice = false,
} = {}) {
  const none = { lines: [], updated: false }
  if (env.PROTO_NO_UPDATE === '1') return none
  const state = readJson(stateFile, {})
  const mine = state[skill] || {}
  const due = force || !isFresh(mine.checkedAt, now)
  const save = patch => writeState(stateFile, skill, patch)
  const realSkill = real(skill)

  const plugin = pluginInstall(skill, configDir, realSkill)
  if (plugin) {
    let latest = mine.latest
    if (due) {
      const repo = readJson(join(skill, '.claude-plugin', 'plugin.json'), {}).repository || REPO
      latest = latestOf(repo) || latest
      save({ checkedAt: now, latest })
    }
    const lines = pluginNotice(plugin, latest)
    return lines.length ? { updated: false, lines } : none
  }

  // Claude Code's plugin cache is its own to change, even when its record of this copy is missing.
  if (realSkill.startsWith(real(join(configDir, 'plugins')) + sep)) return none
  if (!due || !existsSync(join(skill, '.git'))) return none
  const clone = cleanClone(skill, realSkill)
  if (!clone) {
    save({ checkedAt: now })
    return none
  }
  save({ checkedAt: now })
  const gitEnv = { ...env, GIT_TERMINAL_PROMPT: '0' }
  const fetch = git(['-C', skill, 'fetch', '--quiet', 'origin', 'main'], { env: gitEnv })
  if (fetch.status !== 0) {
    const why = (fetch.stderr || '').trim().split('\n')[0] || (fetch.error ? fetch.error.message : 'git fetch failed')
    const lines = [`skill: could not update the prototype skill (${why}); carrying on with ${short(clone.head)}`]
    if (recordNotice) save({ checkedAt: now, notice: lines })
    return { updated: false, lines }
  }
  const fetched = out(git(['-C', skill, 'rev-parse', 'FETCH_HEAD']))
  if (!fetched || fetched === clone.head) return none
  const merge = git(['-C', skill, 'merge', '--ff-only', '--quiet', 'FETCH_HEAD'], { env: gitEnv })
  if (merge.status !== 0) {
    const why = (merge.stderr || '').trim().split('\n')[0] || (merge.error ? merge.error.message : 'git merge failed')
    const lines = [`skill: could not update the prototype skill (${why}); carrying on with ${short(clone.head)}`]
    if (recordNotice) save({ checkedAt: now, notice: lines })
    return { updated: false, lines }
  }
  const head = out(git(['-C', skill, 'rev-parse', 'HEAD']))
  if (!head || head === clone.head) return none
  const lines = [`skill: updated the prototype skill ${short(clone.head)} -> ${short(head)}: re-read SKILL.md before going on, it may have changed`]
  if (recordNotice) save({ checkedAt: now, notice: lines })
  return { updated: true, lines }
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url)) && process.argv[2] === '--run') {
  const [, , , skill, stateFile, configDir] = process.argv
  if (skill) skillUpdate(skill, { stateFile: stateFile || undefined, configDir: configDir || undefined, force: true, recordNotice: true })
}
