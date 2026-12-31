// buildShare(): a share of some of a session's variants, as the gzipped page that gets published.
// Vite runs in a child process (`vite build --mode share` with the session's own Vite, so the
// session's dev server, if it runs, is left alone) into a fresh temporary folder, never the
// session's dist/. One share of a session is built at a time: they share the session's files and
// the machine's memory, so a second one waits for the first.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { isCurrent } from '../assignment.mjs'
import { metaOf } from '../server.mjs'
import { review } from './review.mjs'
import { ShareError } from './scope.mjs'
import { filesOf, inlineHtml } from './inline.mjs'
import { shareTags } from './plugin.mjs'
import { localPath } from './paths.mjs'

const LOCK_WAIT = 5 * 60e3
const sleep = ms => new Promise(r => setTimeout(r, ms))
const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

/**
 * Takes the lock folder (mkdir is atomic) with this process's pid in it, and gives back its
 * release. A holder that died (a build killed halfway) is taken over at once rather than waited
 * out; a live one is waited for, up to five minutes.
 */
async function lock(path) {
  mkdirSync(dirname(path), { recursive: true })
  const pidFile = join(path, 'pid')
  for (const end = Date.now() + LOCK_WAIT; ; await sleep(200)) {
    try {
      mkdirSync(path)
      writeFileSync(pidFile, String(process.pid))
      return () => rmSync(path, { recursive: true, force: true })
    } catch (e) { if (e.code !== 'EEXIST') throw e }
    let pid = 0, age = 0
    try { pid = Number(readFileSync(pidFile, 'utf8')) } catch { /* not written yet, or just released */ }
    try { age = Date.now() - statSync(path).mtimeMs } catch { continue }
    // No pid after 10 s means its maker died between the mkdir and the write.
    if (pid ? !alive(pid) : age > 10e3) { rmSync(path, { recursive: true, force: true }); continue }
    if (Date.now() > end) throw new ShareError(`Another share of this session has been building for over 5 minutes (process ${pid}). Try again when it is done.`)
  }
}

/** Runs a command and resolves with its exit code and the last of what it printed. */
function run(cmd, args, options) {
  return new Promise((ok, no) => {
    const child = spawn(cmd, args, { ...options, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    const keep = d => { out = (out + d).slice(-8000) }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    child.on('error', no)
    child.on('close', code => ok({ code, out }))
  })
}

/** Content hash of all inputs that affect the compiled Vite bundle (excluding version/title/updatedAt). */
function bundleCacheKey(sessionDir, session, scope, fork) {
  const h = createHash('sha256')
  h.update(JSON.stringify({ dir: realpathSync(sessionDir), scope, fork: fork !== false, lang: session.lang || 'en', stack: session.stack }))
  const addStat = p => {
    try { const st = statSync(p); h.update(`\0${p}:${Math.trunc(st.mtimeMs)}:${st.size}`) } catch {}
  }
  const addDir = d => {
    if (!existsSync(d)) return
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, e.name)
      if (e.isDirectory()) addDir(p)
      else addStat(p)
    }
  }
  addStat(join(sessionDir, 'package.json'))
  addStat(join(sessionDir, 'vite.config.mjs'))
  addStat(join(sessionDir, 'index.html'))
  addStat(join(sessionDir, 'src', 'theme.css'))
  addDir(join(sessionDir, 'shell', 'viewer'))
  addDir(join(sessionDir, 'src', 'assets'))
  addDir(join(sessionDir, 'src', 'designs'))
  for (const p of scope.protos) addDir(join(sessionDir, 'src', 'protos', p.id))
  return h.digest('hex').slice(0, 16)
}

/** Stamps share metadata (__PROTO_SHARE__ and <title>/OG tags) into a compiled share HTML template. */
function stampShareHtml(templateHtml, scope, info, lang) {
  const payload = JSON.stringify({ ...info, scope }).replace(/<\/(script)/gi, '<\\/$1')
  const withData = templateHtml.replace('<script type="module">', () => `<script type="module">globalThis.__PROTO_SHARE__=${payload};`)
  return shareTags(withData, info, lang)
}

/**
 * sessionDir: the session app. scope: parseScope's { protos, start }. info: { title, owner,
 * version } for the viewer. Resolves with the gzipped page and what the owner sees before it is
 * published; started and ended are when this build held the session's share lock.
 */
export async function buildShare({ sessionDir, scope, info, localOnly = false }) {
  const sessionPath = join(sessionDir, 'session.json')
  if (!localPath(sessionDir, sessionPath).isFile()) throw new ShareError('The share session is not a regular file.')
  const session = JSON.parse(readFileSync(sessionPath, 'utf8'))
  const fullInfo = { ...info, updatedAt: new Date().toISOString() }
  const cacheKey = process.env.PROTO_NO_CACHE === '1' ? null : bundleCacheKey(sessionDir, session, scope, info.fork)
  const cacheDir = cacheKey ? join(homedir(), '.prototypes', '_cache', 'share-builds', cacheKey) : null
  const finalize = (templateHtml, reportData, files, started) => {
    const html = stampShareHtml(templateHtml, scope, fullInfo, session.lang)
    const gz = gzipSync(html, { level: 6 })
    const { projectImports, warnings } = reportData
    const currents = scope.protos.flatMap(p => {
      const file = join(sessionDir, 'src', 'protos', p.id, 'meta.ts')
      if (!localPath(sessionDir, file).isFile()) throw new ShareError('A share prototype metadata file is not a regular file.')
      const names = metaOf(readFileSync(file, 'utf8')).variants ?? {}
      return p.variants.filter(v => isCurrent(names[v])).map(v => `${p.id}/${v}`)
    })
    const either = path => { let real = path; try { real = realpathSync(path) } catch { /* gone */ } return html.includes(path) || !html.includes(real) ? path : real }
    const checked = review({ html, gzBytes: gz.length, projectPath: either(reportData.projectRoot ?? session.project), home: either(homedir()), projectImports, currents, forkable: info.fork !== false })
    return { gz, html, rawBytes: Buffer.byteLength(html), gzBytes: gz.length, review: checked, warnings, files, started, ended: Date.now() }
  }

  // Instant cache hit: re-uses compiled Vite JS+CSS when prototype/shell sources didn't change
  // (e.g., --yes confirmation after warnings, or version/note/message update).
  if (cacheDir && existsSync(join(cacheDir, 'template.html')) && existsSync(join(cacheDir, 'report.json'))) {
    const started = Date.now()
    try {
      const templateHtml = readFileSync(join(cacheDir, 'template.html'), 'utf8')
      const reportData = JSON.parse(readFileSync(join(cacheDir, 'report.json'), 'utf8'))
      const files = JSON.parse(readFileSync(join(cacheDir, 'files.json'), 'utf8'))
      // The key covers this app's scoped files; a project component or planned component outside
      // scope.protos may have changed since (including reverting to an older mtime or same-tick edit).
      const tracked = Array.isArray(reportData.trackedFiles) ? reportData.trackedFiles : null
      const fresh = tracked
        ? tracked.every(t => { const st = statSync(t.path); return Math.trunc(st.mtimeMs) === t.mtimeMs && st.size === t.size })
        : reportData.projectImports.every(f => statSync(join(reportData.projectRoot ?? session.project, f)).mtimeMs <= statSync(join(cacheDir, 'template.html')).mtimeMs)
      if (fresh) return finalize(templateHtml, reportData, files, started)
    } catch { /* corrupt cache, rebuild */ }
  }

  // Fast path: when invoked from CLI while the session's Vite dev server is running, delegate
  // to the warm Vite process so Vite/Rolldown/Tailwind are already loaded in memory.
  if (!localOnly && process.env.PROTO_SHARE_SUBPROCESS !== '1' && session.port && session.pid && alive(session.pid) && session.pid !== process.pid) {
    const tmp = mkdtempSync(join(tmpdir(), 'proto-share-fast-'))
    try {
      const res = await fetch(`http://127.0.0.1:${session.port}/__proto/share/buildRaw`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scope, info, outDir: tmp }),
        signal: AbortSignal.timeout(120_000),
      })
      if (res.ok) {
        const meta = await res.json()
        const html = readFileSync(join(tmp, 'share.html'), 'utf8')
        const gz = readFileSync(join(tmp, 'share.html.gz'))
        return { gz, html, ...meta }
      }
      if (res.status === 400) {
        const err = await res.json().catch(() => ({}))
        if (err?.error) throw new ShareError(err.error)
      }
    } catch (e) {
      if (e instanceof ShareError) throw e
      // Server doesn't have buildRaw or is restarting: fall through to local build.
    } finally {
      try { rmSync(tmp, { recursive: true, force: true }) } catch {}
    }
  }
  const release = await lock(join(sessionDir, '.proto', 'shares', '.lock'))
  const started = Date.now()
  let tmp
  try {
    mkdirSync(tmpdir(), { recursive: true }) // it may have gone with the agent run that started the server (stills.mjs)
    tmp = mkdtempSync(join(tmpdir(), 'proto-share-'))
    const scopeFile = join(tmp, 'scope.json'), out = join(tmp, 'out')
    writeFileSync(scopeFile, JSON.stringify({ scope, info: fullInfo }))
    const viteEntry = join(sessionDir, 'node_modules', 'vite', 'dist', 'node', 'index.js')
    let builtInProcess = false
    if (process.env.PROTO_SHARE_SUBPROCESS !== '1' && existsSync(viteEntry)) {
      const prevEnv = { NODE_ENV: process.env.NODE_ENV, PROTO_SHARE_SCOPE: process.env.PROTO_SHARE_SCOPE, PROTO_SHARE_OUT: process.env.PROTO_SHARE_OUT }
      try {
        process.env.NODE_ENV = 'production'
        process.env.PROTO_SHARE_SCOPE = scopeFile
        process.env.PROTO_SHARE_OUT = out
        const { build } = await import(pathToFileURL(viteEntry).href)
        await build({ root: sessionDir, configFile: join(sessionDir, 'vite.config.mjs'), mode: 'share', logLevel: 'warn' })
        builtInProcess = true
      } catch (e) {
        throw new ShareError(`The share build failed:\n${e?.message || e}`)
      } finally {
        for (const [k, v] of Object.entries(prevEnv)) {
          if (v === undefined) delete process.env[k]
          else process.env[k] = v
        }
      }
    }
    if (!builtInProcess) {
      const vite = join(sessionDir, 'node_modules', 'vite', 'bin', 'vite.js')
      const { code, out: log } = await run(process.execPath, [vite, 'build', '--mode', 'share', '--logLevel', 'warn'], {
        cwd: sessionDir,
        env: { ...process.env, NODE_ENV: 'production', PROTO_SHARE_SCOPE: scopeFile, PROTO_SHARE_OUT: out },
      })
      if (code !== 0) throw new ShareError(`The share build failed:\n${log.trim()}`)
    }
    const files = filesOf(out)
    const templateHtml = inlineHtml(out)
    const reportData = JSON.parse(readFileSync(join(tmp, 'report.json'), 'utf8'))
    if (cacheDir) {
      try {
        mkdirSync(cacheDir, { recursive: true })
        writeFileSync(join(cacheDir, 'template.html'), templateHtml)
        writeFileSync(join(cacheDir, 'report.json'), JSON.stringify(reportData))
        writeFileSync(join(cacheDir, 'files.json'), JSON.stringify(files))
      } catch { /* non-fatal cache populate */ }
    }
    return finalize(templateHtml, reportData, files, started)
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true })
    release()
  }
}
