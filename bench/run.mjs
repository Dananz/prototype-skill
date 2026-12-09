#!/usr/bin/env node
// Repeatable end-to-end agent-latency & CLI benchmark covering Flows A to G.
// Usage:
//   node bench/run.mjs [--runs 3] [--only A,B,C,D,E,F,G | caseId,...] [--concurrency 3]
//                      [--model sonnet] [--effort medium] [--out <dir>] [--baseline <dir>]
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, watch, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { AGENT_CASES, CLI_CASES } from './cases.mjs'
import {
  cleanupWarmTemplate,
  createBlankProject,
  createCurrentMatchFixture,
  createPricingFixture,
  destroyProject,
  postCommentBatch,
  runProto,
  SKILL,
  startLocalShareHost,
} from './fixtures.mjs'
import { median, parseCodexTrace, parseTrace } from './trace.mjs'
import { SKILL_INPUT_CASES, skillInputFixture } from './skill-inputs.mjs'

const argv = process.argv.slice(2)
const argOf = (flag, fallback) => {
  const i = argv.indexOf(flag)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback
}
const INPUTS = argv.includes('--skill-inputs')
const RUNNER = argOf('--runner', 'claude')
const RUNS = Number(argOf('--runs', '3'))
const CONCURRENCY = Number(argOf('--concurrency', '3'))
const MODEL = argOf('--model', RUNNER === 'codex' ? 'gpt-6-astra' : 'sonnet')
const EFFORT = argOf('--effort', 'medium')
const ONLY = argOf('--only', '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean)
const OUT_DIR = resolve(argOf('--out', join(SKILL, '.bench-out', new Date().toISOString().replace(/[:.]/g, '-'))))
const BASELINE_DIR = argOf('--baseline', '') ? resolve(argOf('--baseline', '')) : null

mkdirSync(join(OUT_DIR, 'screenshots'), { recursive: true })
mkdirSync(join(OUT_DIR, 'traces'), { recursive: true })

const selected = c => {
  if (!ONLY.length) return true
  return ONLY.includes(c.id) || ONLY.includes(c.flow) || ONLY.some(f => c.id.startsWith(f))
}

// Run Claude Code non-interactively with ONLY this repo's prototype plugin loaded.
async function runClaude({ prompt, cwd, appDir, env = {}, timeoutMs = 420_000 }) {
  const startMs = Date.now()
  const fsEvents = []
  const watchers = []
  const initialFiles = new Set()
  const initialSig = new Map()

  const snapshotProtos = () => {
    const protosDir = join(appDir, 'src', 'protos')
    if (!existsSync(protosDir)) return
    for (const slug of readdirSync(protosDir)) {
      const pdir = join(protosDir, slug)
      let files
      try { files = readdirSync(pdir) } catch { continue }
      for (const f of files) {
        const full = join(pdir, f)
        try {
          const st = statSync(full)
          if (st.isFile()) {
            initialFiles.add(full)
            initialSig.set(full, `${st.mtimeMs}:${st.size}`)
          }
        } catch {}
      }
    }
  }
  snapshotProtos()

  // Observe variant files landing/updating on disk in real time for accurate time-to-first-visible.
  const watchProtos = () => {
    const seen = new Set([...initialSig.entries()].map(([k, v]) => `${k}:${v}`))
    const scan = () => {
      const protosDir = join(appDir, 'src', 'protos')
      if (!existsSync(protosDir)) return
      try {
        for (const slug of readdirSync(protosDir)) {
          const pdir = join(protosDir, slug)
          let files
          try { files = readdirSync(pdir) } catch { continue }
          for (const f of files) {
            if (!/\.(tsx|vue)$/.test(f)) continue
            const full = join(pdir, f)
            const st = statSync(full)
            const key = `${full}:${st.mtimeMs}:${st.size}`
            if (seen.has(key)) continue
            seen.add(key)
            const text = readFileSync(full, 'utf8')
            if (!text.includes('Building…') && text.length > 220) {
              const ms = Date.now() - startMs
              if (!fsEvents.some(e => e.kind === 'first_visible')) fsEvents.push({ kind: 'first_visible', ms, file: `${slug}/${f}` })
              if (!fsEvents.some(e => e.kind === 'usable_preview')) fsEvents.push({ kind: 'usable_preview', ms, file: `${slug}/${f}` })
            }
          }
        }
      } catch { /* mid-write */ }
    }
    const iv = setInterval(scan, 250)
    watchers.push(() => clearInterval(iv))
  }
  watchProtos()

  let stdout = ''
  let stderr = ''
  let exitCode = 1

  if (RUNNER === 'codex') {
    const skillText = readFileSync(join(SKILL, 'SKILL.md'), 'utf8')
    const codexPrompt = `You have loaded the prototype skill from "${SKILL}/SKILL.md" (resolved skill dir: "${SKILL}"). Follow it.\n\n<SKILL_MD>\n${skillText}\n</SKILL_MD>\n\nUser request:\n${prompt.replace(/^\/prototype:prototype\s+/, '')}`
    const codexArgs = [
      'exec',
      '--json',
      '--dangerously-bypass-approvals-and-sandbox',
      '--skip-git-repo-check',
      '-C', cwd,
      '-m', MODEL,
      '-c', `model_reasoning_effort="${EFFORT}"`,
      '-c', 'notify=[]',
      '--disable', 'codex_hooks',
      '-',
    ]
    exitCode = await new Promise(ok => {
      const child = spawn('codex', codexArgs, {
        cwd,
        env: { ...process.env, PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1', ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      const timer = setTimeout(() => { try { child.kill('SIGKILL') } catch {} }, timeoutMs)
      child.stdout.on('data', d => { stdout += d })
      child.stderr.on('data', d => { stderr += d })
      child.on('close', code => { clearTimeout(timer); ok(code ?? 1) })
      child.stdin.write(codexPrompt)
      child.stdin.end()
    })
    for (const stop of watchers) stop()
    const parsed = parseCodexTrace(stdout, { skillDir: SKILL, startMs, endMs: Date.now(), fsEvents, initialFiles })
    return { exitCode, stdout, stderr, parsed }
  }

  const args = [
    '-p',
    '--model', MODEL,
    '--effort', EFFORT,
    '--no-session-persistence',
    '--output-format', 'stream-json',
    '--verbose',
    '--forward-subagent-text',
    '--plugin-dir', SKILL,
    '--strict-mcp-config',
    '--mcp-config', '{"mcpServers":{}}',
    '--setting-sources', '',
    '--dangerously-skip-permissions',
    prompt,
  ]

  exitCode = await new Promise(ok => {
    const child = spawn('claude', args, {
      cwd,
      env: {
        ...process.env,
        PROTO_NO_GC: '1',
        PROTO_NO_UPDATE: '1',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch {}
    }, timeoutMs)
    child.stdout.on('data', d => { stdout += d })
    child.stderr.on('data', d => { stderr += d })
    child.on('close', code => {
      clearTimeout(timer)
      ok(code ?? 1)
    })
  })

  for (const stop of watchers) stop()
  const parsed = parseTrace(stdout, { skillDir: SKILL, projectDir: cwd, startMs, fsEvents, initialFiles })
  return { exitCode, stdout, stderr, parsed }
}

// Capture screenshots after an agent run for the quality baseline.
function captureRunShots({ project, app, sid, slugHint, outPrefix }) {
  const protosDir = join(app, 'src', 'protos')
  if (!existsSync(protosDir)) return []
  const slugs = slugHint && existsSync(join(protosDir, slugHint))
    ? [slugHint]
    : readdirSync(protosDir).filter(s => existsSync(join(protosDir, s, 'meta.ts')))
  const saved = []
  for (const slug of slugs) {
    const shotDir = join(app, '.proto', 'bench-shots')
    const r = runProto(['shoot', slug, '--sheet', '--out', shotDir, '--project', project, '--session', sid])
    if (r.status === 0 && existsSync(shotDir)) {
      for (const f of readdirSync(shotDir)) {
        if (!f.endsWith('.png')) continue
        const dest = join(OUT_DIR, 'screenshots', `${outPrefix}-${f}`)
        cpSync(join(shotDir, f), dest)
        saved.push(dest)
      }
    }
  }
  return saved
}

// ---------- Execute one agent benchmark run ----------
async function runAgentCase(c, runIdx) {
  const sid = `bench-${c.id}-r${runIdx}-${Date.now().toString(36)}`
  const outPrefix = `${c.id}-r${runIdx}`
  let project = null
  let app = null
  let shareHost = null
  const extraEnv = { PROTO_SESSION_ID: sid }
  let prompt = ''
  let slugHint = c.slug || null
  let refPath = null
  let originals = null

  try {
    if (c.kind === 'new-prototype') {
      project = createBlankProject(`proto-bench-${c.id}-`)
      app = join(project, '.prototypes', '_project')
      prompt = c.prompt({ project, session: sid })
    } else if (c.kind === 'comment-change' || c.kind === 'comment-batch') {
      const fix = await createPricingFixture(sid)
      project = fix.project
      app = fix.app
      const posted = await postCommentBatch(fix.localUrl, c.comments)
      prompt = `/prototype:prototype Prototype comments arrived (batch ${posted.id || 'pending'}). Handle all pending comments in the inbox for project "${project}" (session "${sid}"): run \`proto inbox --project "${project}" --session "${sid}"\`, apply the changes, check them, and reply \`--done\`.`
    } else if (c.kind === 'current-match') {
      const fix = await createCurrentMatchFixture(sid)
      project = fix.project
      app = fix.app
      refPath = fix.refPath
      prompt = c.prompt({ project, session: sid, refPath })
    } else if (c.kind === 'polish-audit') {
      const fix = await createPricingFixture(sid)
      project = fix.project
      app = fix.app
      const folder = join(app, 'src/protos/pricing')
      originals = new Map(readdirSync(folder).filter(name => name !== 'meta.ts').map(name => [name, readFileSync(join(folder, name))]))
      if (c.id === 'P1-button') {
        await postCommentBatch(fix.localUrl, [{ route: 'pricing/A', action: 'unslop', text: 'Run polish. Keep the interaction and wait after showing me the audit.' }])
      } else if (c.id === 'P3-alternate') {
        const host = join(project, '.agents/skills/spacing-review')
        mkdirSync(host, { recursive: true })
        writeFileSync(join(host, 'SKILL.md'), '# Spacing review\n\nAudit spacing, layout rhythm and readability. Preserve product identity. Show what you would change, and wait for confirmation.\n')
        writeFileSync(join(project, '.prototypes/skills.json'), '{"polishSkill":"host:spacing-review"}\n')
      }
      prompt = c.prompt({ project, session: sid })
    } else if (c.kind === 'share-agent') {
      const fix = await createPricingFixture(sid)
      project = fix.project
      app = fix.app
      prompt = c.prompt({ project, session: sid })
    }

    const res = await runClaude({ prompt, cwd: project, appDir: app, env: extraEnv })
    writeFileSync(join(OUT_DIR, 'traces', `${outPrefix}.ndjson`), res.stdout)

    // Quality & verification metrics per flow
    const quality = {}
    if (c.kind === 'comment-change' || c.kind === 'comment-batch') {
      const takenDir = join(app, '.proto', 'inbox', 'taken')
      let totalComments = c.comments.length
      let doneComments = 0
      if (existsSync(takenDir)) {
        for (const bid of readdirSync(takenDir)) {
          const bf = join(takenDir, bid, 'batch.json')
          if (!existsSync(bf)) continue
          const b = JSON.parse(readFileSync(bf, 'utf8'))
          for (const cm of b.comments || []) if (cm.done) doneComments++
        }
      }
      quality.comments_done = `${doneComments}/${totalComments}`
      quality.all_done = doneComments === totalComments
    } else if (c.kind === 'current-match' && refPath) {
      const cmp = runProto(['compare', 'status-card/A', '--ref', refPath, '--el', '[data-shoot=status-card]', '--project', project, '--session', sid])
      const m = cmp.stdout.match(/: ([\d.]+)% of pixels off/)
      quality.pixel_error_pct = m ? Number(m[1]) : null
      quality.kit_saved = existsSync(join(project, '.prototypes', '_kits'))
    } else if (c.kind === 'share-agent') {
      const htmlFile = join(app, '.proto', 'shares', 'pricing.html')
      quality.share_file_exists = existsSync(htmlFile)
      quality.share_file_bytes = quality.share_file_exists ? statSync(htmlFile).size : 0
    } else if (c.kind === 'new-prototype') {
      const protosDir = join(app, 'src', 'protos')
      let builtVariants = 0
      if (existsSync(protosDir)) {
        for (const slug of readdirSync(protosDir)) {
          const pdir = join(protosDir, slug)
          if (!existsSync(join(pdir, 'meta.ts'))) continue
          for (const f of readdirSync(pdir)) {
            if (/^[A-Z]+\.(tsx|vue)$/.test(f)) {
              const txt = readFileSync(join(pdir, f), 'utf8')
              if (!txt.includes('Building…') && txt.length > 220) builtVariants++
            }
          }
        }
      }
      quality.variants_built = builtVariants
      quality.expected_variants = c.expectedVariants
    }

    if (originals) {
      const folder = join(app, 'src/protos/pricing')
      quality.originals_unchanged = [...originals].every(([name, bytes]) => existsSync(join(folder, name)) && bytes.equals(readFileSync(join(folder, name))))
      quality.copied_variant = existsSync(join(folder, 'D.tsx'))
    }
    const shots = captureRunShots({ project, app, sid, slugHint, outPrefix })
    return {
      caseId: c.id,
      flow: c.flow,
      run: runIdx,
      exitCode: res.exitCode,
      ...res.parsed,
      quality,
      screenshots: shots,
    }
  } finally {
    if (project) destroyProject(project, sid)
    if (shareHost) await shareHost.close()
  }
}

// ---------- Execute CLI micro-benchmarks (C, D2, E, F1, G1-G3) ----------
async function runCliBenchmarks(runIdx) {
  const results = []
  const want = id => selected(CLI_CASES.find(c => c.id === id))
  const sid = `bench-cli-r${runIdx}-${Date.now().toString(36)}`

  // C1: Cold proto up (fresh project, full scaffold + install + Vite + optional tailscale)
  if (want('C1-cold-up')) {
    const project = createBlankProject(`proto-bench-cold-r${runIdx}-`)
    try {
      const r = runProto(['up', '--project', project, '--session', sid, '--name', 'Cold Up Bench'], { timeout: 180_000 })
      results.push({
        caseId: 'C1-cold-up', flow: 'C', run: runIdx, ok: r.status === 0,
        total_wall_ms: r.ms, time_to_first_visible_ms: r.ms, time_to_usable_preview_ms: r.ms,
        detail: r.stdout.split('\n').filter(l => /created|installed|url |link |local /.test(l)).join(' | '),
      })
      // C3: Warm proto up (running)
      if (want('C3-warm-up-running')) {
        const w = runProto(['up', '--project', project, '--session', sid, '--name', 'Warm Running'])
        results.push({
          caseId: 'C3-warm-up-running', flow: 'C', run: runIdx, ok: w.status === 0,
          total_wall_ms: w.ms, time_to_first_visible_ms: w.ms, time_to_usable_preview_ms: w.ms,
        })
      }
      // C2: Warm proto up (stopped)
      if (want('C2-warm-up-stopped')) {
        runProto(['stop', '--project', project, '--session', sid])
        const ws = runProto(['up', '--project', project, '--session', sid, '--name', 'Warm Stopped'])
        results.push({
          caseId: 'C2-warm-up-stopped', flow: 'C', run: runIdx, ok: ws.status === 0,
          total_wall_ms: ws.ms, time_to_first_visible_ms: ws.ms, time_to_usable_preview_ms: ws.ms,
        })
      }
    } finally {
      destroyProject(project, sid)
    }
  } else if (want('C2-warm-up-stopped') || want('C3-warm-up-running')) {
    const fix = await createPricingFixture(sid)
    try {
      if (want('C3-warm-up-running')) {
        const w = runProto(['up', '--project', fix.project, '--session', sid, '--name', 'Warm Running'])
        results.push({ caseId: 'C3-warm-up-running', flow: 'C', run: runIdx, ok: w.status === 0, total_wall_ms: w.ms, time_to_first_visible_ms: w.ms, time_to_usable_preview_ms: w.ms })
      }
      if (want('C2-warm-up-stopped')) {
        runProto(['stop', '--project', fix.project, '--session', sid])
        const ws = runProto(['up', '--project', fix.project, '--session', sid, '--name', 'Warm Stopped'])
        results.push({ caseId: 'C2-warm-up-stopped', flow: 'C', run: runIdx, ok: ws.status === 0, total_wall_ms: ws.ms, time_to_first_visible_ms: ws.ms, time_to_usable_preview_ms: ws.ms })
      }
    } finally {
      destroyProject(fix.project, sid)
    }
  }

  // D2: Kit reuse (save kit from pricing, then measure kit status + add --kit --current + ref shoot)
  if (want('D2-kit-reuse')) {
    const fix = await createCurrentMatchFixture(`${sid}-d2`)
    try {
      const pdir = join(fix.app, 'src', 'protos', 'status-card')
      runProto(['add', 'status-card', '--title', 'Status card', '--variants', 'A:Current', '--project', fix.project, '--session', fix.sid])
      writeFileSync(join(pdir, 'A.tsx'), `import { StatusCard } from '@project/src/StatusCard'\nexport default function A() { return <div className="p-6"><StatusCard /></div> }\n`)
      runProto(['done', 'status-card/A', '--project', fix.project, '--session', fix.sid])
      runProto(['kit', 'save', 'status-card', '--sources', 'src/tokens.css', '--project', fix.project, '--session', fix.sid])
      runProto(['kit', 'screen', 'status', 'status-card/A', '--sources', 'src/StatusCard.tsx', '--project', fix.project, '--session', fix.sid])

      const t0 = performance.now()
      const ks = runProto(['kit', '--project', fix.project, '--session', fix.sid])
      const ka = runProto(['add', 'status-v2', '--title', 'Status v2', '--variants', 'A:Current,B:Dense', '--kit', '--current', 'status', '--project', fix.project, '--session', fix.sid])
      const kr = runProto(['shoot', 'status-v2/A', '--ref', fix.refPath, '--project', fix.project, '--session', fix.sid])
      const total = Math.round(performance.now() - t0)
      results.push({
        caseId: 'D2-kit-reuse', flow: 'D', run: runIdx,
        ok: ks.status === 0 && ka.status === 0 && kr.status === 0,
        total_wall_ms: total, time_to_first_visible_ms: ks.ms + ka.ms, time_to_usable_preview_ms: total,
        breakdown: { kit_status_ms: ks.ms, add_kit_ms: ka.ms, shoot_ref_ms: kr.ms },
      })
    } finally {
      destroyProject(fix.project, fix.sid)
    }
  }

  // E1..E7, F1, G1..G3 on one shared pricing fixture per run
  const needPricingCli = ['E1-shoot-single', 'E2-shoot-sheet', 'E3-shoot-dark', 'E4-shoot-state', 'E5-shoot-pin', 'E6-compare', 'E7-perf', 'F1-comment-cli', 'G1-share-cli', 'G2-share-update-cli', 'G3-fork-cli'].some(want)
  if (needPricingCli) {
    const fix = await createPricingFixture(`${sid}-efg`)
    let shareHost = null
    try {
      const common = ['--project', fix.project, '--session', fix.sid]
      if (want('E1-shoot-single')) {
        const r = runProto(['shoot', 'pricing/A', ...common])
        results.push({ caseId: 'E1-shoot-single', flow: 'E', run: runIdx, ok: r.status === 0, total_wall_ms: r.ms })
      }
      if (want('E2-shoot-sheet')) {
        const r = runProto(['shoot', 'pricing', '--sheet', ...common])
        results.push({ caseId: 'E2-shoot-sheet', flow: 'E', run: runIdx, ok: r.status === 0, total_wall_ms: r.ms })
      }
      if (want('E3-shoot-dark')) {
        const r = runProto(['shoot', 'pricing', '--sheet', '--theme', 'dark', ...common])
        results.push({ caseId: 'E3-shoot-dark', flow: 'E', run: runIdx, ok: r.status === 0, total_wall_ms: r.ms })
      }
      if (want('E4-shoot-state')) {
        const r = runProto(['shoot', 'pricing', '--sheet', '--state', 'details', ...common])
        results.push({ caseId: 'E4-shoot-state', flow: 'E', run: runIdx, ok: r.status === 0, total_wall_ms: r.ms })
      }
      if (want('E6-compare')) {
        // First capture A as its own ref for pure compare timing
        runProto(['shoot', 'pricing/A', ...common])
        const refFile = join(fix.app, '.proto', 'shots', 'pricing-A-desktop.png')
        const r = runProto(['compare', 'pricing/A', '--ref', refFile, '--el', '[data-shoot=pricing-root]', ...common])
        results.push({ caseId: 'E6-compare', flow: 'E', run: runIdx, ok: r.status === 0, total_wall_ms: r.ms })
      }
      if (want('E7-perf')) {
        const r = runProto(['perf', 'pricing/A', '--seconds', '2', ...common])
        results.push({
          caseId: 'E7-perf', flow: 'E', run: runIdx,
          ok: r.status === 0 && /\bsmooth\b/.test(r.stdout),
          total_wall_ms: r.ms,
          verdict: (r.stdout.match(/^ {2}(smooth|drops frames.*)$/m) || [])[1] || '',
        })
      }
      if (want('E5-shoot-pin') || want('F1-comment-cli')) {
        const batch12 = AGENT_CASES.find(c => c.id === 'B6-batch-12').comments
        const posted = await postCommentBatch(fix.localUrl, batch12)
        const t0 = performance.now()
        const st = runProto(['inbox', '--status', ...common])
        const ib = runProto(['inbox', ...common])
        const batchId = (ib.stdout.match(/^batch (\S+)/m) || [])[1] || posted.id
        const a1 = runProto(['ask', '--to', 'pricing/A', '--each', ...batch12.filter(c => c.route === 'pricing/A').map(c => c.text), ...common])
        const a2 = runProto(['ask', '--to', 'pricing/B', '--each', ...batch12.filter(c => c.route === 'pricing/B').map(c => c.text), ...common])
        const pin = runProto(['shoot', '--pin', `${batchId}/1`, ...common])
        if (want('E5-shoot-pin')) {
          results.push({ caseId: 'E5-shoot-pin', flow: 'E', run: runIdx, ok: pin.status === 0, total_wall_ms: pin.ms })
        }
        const replyArgs = ['reply', batchId]
        for (let i = 1; i <= 12; i++) replyArgs.push(String(i), `Updated item ${i}.`)
        replyArgs.push('--done', ...common)
        const rep = runProto(replyArgs)
        const total = Math.round(performance.now() - t0)
        if (want('F1-comment-cli')) {
          results.push({
            caseId: 'F1-comment-cli', flow: 'F', run: runIdx,
            ok: st.status === 0 && ib.status === 0 && a1.status === 0 && a2.status === 0 && pin.status === 0 && rep.status === 0,
            total_wall_ms: total,
            breakdown: { status_ms: st.ms, inbox_ms: ib.ms, ask_ms: a1.ms + a2.ms, pin_ms: pin.ms, reply_ms: rep.ms },
          })
        }
      }
      if (want('G1-share-cli') || want('G2-share-update-cli') || want('G3-fork-cli')) {
        shareHost = await startLocalShareHost()
        const sh = runProto(['share', 'pricing/1', 'pricing/2', '--yes', ...common], { env: shareHost.env })
        const link = (sh.stdout.match(/^link (\S+)/m) || [])[1]
        const id = link?.replace(/\/+$/, '').split('/').pop()
        if (want('G1-share-cli')) {
          results.push({ caseId: 'G1-share-cli', flow: 'G', run: runIdx, ok: sh.status === 0 && !!id, total_wall_ms: sh.ms, stderr: sh.status ? sh.stderr.slice(-300) : '' })
        }
        if (want('G2-share-update-cli') && id) {
          const up = runProto(['share', 'update', id, '--note', 'Bench v2', '--yes', ...common], { env: shareHost.env })
          results.push({ caseId: 'G2-share-update-cli', flow: 'G', run: runIdx, ok: up.status === 0, total_wall_ms: up.ms })
        }
        if (want('G3-fork-cli') && link) {
          const fk = runProto(['fork', link, '--as', 'pricing-fork', '--yes', ...common], { env: shareHost.env })
          results.push({ caseId: 'G3-fork-cli', flow: 'G', run: runIdx, ok: fk.status === 0, total_wall_ms: fk.ms })
        }
      }
    } finally {
      if (shareHost) await shareHost.close()
      destroyProject(fix.project, fix.sid)
    }
  }

  return results
}

async function runSkillInputs() {
  const jobs = SKILL_INPUT_CASES.filter(id => selected({ id, flow: 'Skill input' }))
    .flatMap(id => Array.from({ length: RUNS }, (_, i) => ({ id, run: i + 1 })))
  const all = []
  let index = 0
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, async () => {
    while (index < jobs.length) {
      const { id, run } = jobs[index++]
      const project = createBlankProject('proto-bench-input-')
      try {
        const { supported, loaded, parts } = skillInputFixture(SKILL, project, id)
        const row = { id, run, supported, loaded: ['SKILL.md', ...loaded] }
        writeFileSync(join(OUT_DIR, `${id}-r${run}.packet.txt`), parts.join('\n\n'))
        if (supported) {
          const prompt = `Measure this Prototype instruction packet. Read it in the prompt, use no tools, and reply only OK.\n\n${parts.join('\n\n')}`
          const result = await runClaude({ prompt, cwd: project, appDir: join(project, '.prototypes', '_project'), timeoutMs: 90000 })
          writeFileSync(join(OUT_DIR, 'traces', `${id}-r${run}.ndjson`), result.stdout)
          Object.assign(row, { exitCode: result.exitCode, tokens: result.parsed.tokens_in, cached: result.parsed.tokens_cache_read, wallMs: result.parsed.total_wall_ms })
        }
        all.push(row)
        console.log(JSON.stringify(row))
      } finally { rmSync(project, { recursive: true, force: true }) }
    }
  }))
  writeFileSync(join(OUT_DIR, 'skill-inputs.json'), JSON.stringify({ model: MODEL, effort: EFFORT, rows: all }, null, 2) + '\n')
}

// ---------- Main orchestration ----------
async function main() {
  if (INPUTS) return runSkillInputs()
  const allRuns = []
  console.log(`Prototype Benchmark | runs=${RUNS} | concurrency=${CONCURRENCY} | model=${MODEL} (${EFFORT}) | out=${OUT_DIR}`)

  // 1. CLI micro-benchmarks (sequential per run so timings have zero CPU contention)
  const wantCli = CLI_CASES.some(selected)
  if (wantCli) {
    for (let r = 1; r <= RUNS; r++) {
      console.log(`\n[CLI] Run ${r}/${RUNS}...`)
      const res = await runCliBenchmarks(r)
      for (const row of res) {
        allRuns.push(row)
        console.log(`  ${row.caseId}: ${row.total_wall_ms}ms (${row.ok ? 'OK' : 'FAIL'})`)
      }
    }
  }

  // 2. Agent benchmarks (parallelized up to CONCURRENCY across isolated projects)
  const agentCases = AGENT_CASES.filter(selected)
  if (agentCases.length) {
    const jobs = []
    for (let r = 1; r <= RUNS; r++) {
      for (const c of agentCases) jobs.push({ c, r })
    }
    console.log(`\n[Agent] Running ${jobs.length} agent jobs (concurrency=${CONCURRENCY})...`)
    let idx = 0
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, async () => {
        while (idx < jobs.length) {
          const { c, r } = jobs[idx++]
          console.log(`  -> start ${c.id} (run ${r}/${RUNS})`)
          const row = await runAgentCase(c, r)
          allRuns.push(row)
          console.log(
            `  <- done  ${c.id} r${r}: wall=${(row.total_wall_ms / 1000).toFixed(1)}s, ` +
            `firstVis=${row.time_to_first_visible_ms != null ? (row.time_to_first_visible_ms / 1000).toFixed(1) + 's' : 'n/a'}, ` +
            `tools=${row.tool_calls}, in=${row.tokens_in}, out=${row.tokens_out}, ` +
            `rw=${row.files_rewritten}/ed=${row.files_edited}, skill=${row.skill_bytes_loaded}B+ref=${row.ref_bytes_loaded}B (${row.ok ? 'OK' : 'FAIL'})`,
          )
        }
      }),
    )
  }

  cleanupWarmTemplate()

  // Compute medians per case
  const byCase = new Map()
  for (const r of allRuns) {
    if (!byCase.has(r.caseId)) byCase.set(r.caseId, [])
    byCase.get(r.caseId).push(r)
  }

  const summary = {}
  for (const [id, list] of byCase) {
    summary[id] = {
      flow: list[0].flow,
      runs: list.length,
      ok_count: list.filter(x => x.ok).length,
      median_wall_ms: median(list.map(x => x.total_wall_ms)),
      median_link_ms: median(list.map(x => x.time_to_link_ms)),
      median_first_visible_ms: median(list.map(x => x.time_to_first_visible_ms)),
      median_usable_preview_ms: median(list.map(x => x.time_to_usable_preview_ms)),
      median_tokens_in: median(list.map(x => x.tokens_in)),
      median_tokens_in_uncached: median(list.map(x => x.tokens_in_uncached)),
      median_tokens_out: median(list.map(x => x.tokens_out)),
      median_thinking_tokens: median(list.map(x => x.thinking_tokens)),
      median_tool_calls: median(list.map(x => x.tool_calls)),
      median_files_rewritten: median(list.map(x => x.files_rewritten)),
      median_files_edited: median(list.map(x => x.files_edited)),
      median_skill_bytes: median(list.map(x => x.skill_bytes_loaded)),
      median_ref_bytes: median(list.map(x => x.ref_bytes_loaded)),
      ref_files_union: [...new Set(list.flatMap(x => x.ref_files_loaded || []))].sort(),
      median_api_ms: median(list.map(x => x.profile?.api_thinking_ms)),
      raw: list,
    }
  }

  const report = {
    createdAt: new Date().toISOString(),
    model: MODEL,
    effort: EFFORT,
    runs: RUNS,
    summary,
  }
  writeFileSync(join(OUT_DIR, 'results.json'), JSON.stringify(report, null, 2) + '\n')

  // Load baseline if provided
  let baseSummary = null
  if (BASELINE_DIR && existsSync(join(BASELINE_DIR, 'results.json'))) {
    baseSummary = JSON.parse(readFileSync(join(BASELINE_DIR, 'results.json'), 'utf8')).summary
  }

  // Write human-readable Markdown table
  const fmtS = ms => (ms == null ? '—' : `${(ms / 1000).toFixed(2)}s`)
  const fmtDelta = (now, prev) => {
    if (now == null || prev == null || prev === 0) return ''
    const pct = ((now - prev) / prev) * 100
    return ` (${pct <= 0 ? '' : '+'}${pct.toFixed(1)}%)`
  }
  const md = [
    `# Benchmark Results (${report.createdAt})`,
    `Model: \`${MODEL}\` (effort: \`${EFFORT}\`), runs per case: ${RUNS}`,
    '',
    '| Case | Flow | OK | Wall (med) | 1st Visible | Usable Preview | Tokens In | Tokens Out | Tools | Rewritten / Edited | Skill + Refs Loaded |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ]
  for (const [id, s] of Object.entries(summary)) {
    const b = baseSummary?.[id]
    const loaded = s.median_skill_bytes != null
      ? `${(s.median_skill_bytes / 1024).toFixed(1)}KB + ${((s.median_ref_bytes || 0) / 1024).toFixed(1)}KB`
      : '—'
    const rwEd = s.median_files_rewritten != null ? `${s.median_files_rewritten} / ${s.median_files_edited}` : '—'
    md.push(
      `| ${id} | ${s.flow} | ${s.ok_count}/${s.runs} | ${fmtS(s.median_wall_ms)}${fmtDelta(s.median_wall_ms, b?.median_wall_ms)} | ${fmtS(s.median_first_visible_ms)}${fmtDelta(s.median_first_visible_ms, b?.median_first_visible_ms)} | ${fmtS(s.median_usable_preview_ms)} | ${s.median_tokens_in ?? '—'} | ${s.median_tokens_out ?? '—'} | ${s.median_tool_calls ?? '—'} | ${rwEd} | ${loaded} |`,
    )
  }
  const mdText = md.join('\n') + '\n'
  writeFileSync(join(OUT_DIR, 'summary.md'), mdText)
  console.log('\n' + mdText)
}

main().catch(err => {
  cleanupWarmTemplate()
  console.error(err)
  process.exit(1)
})
