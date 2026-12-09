// Deterministic fixture projects and local in-memory share host for the benchmark.
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TOKEN } from '../.github/share-memory-env.mjs'
import { startChrome, stopChrome } from '../scripts/chrome.mjs'

export const SKILL = process.env.PROTO_BENCH_SKILL_ROOT ? resolve(process.env.PROTO_BENCH_SKILL_ROOT) : dirname(dirname(fileURLToPath(import.meta.url)))
export const PROTO_CLI = join(SKILL, 'scripts', 'proto.mjs')

export function runProto(args, { env = {}, timeout = 120_000 } = {}) {
  const t0 = performance.now()
  const r = spawnSync(process.execPath, [PROTO_CLI, ...args], {
    env: {
      ...process.env,
      PROTO_NO_GC: '1',
      PROTO_NO_UPDATE: '1',
      ...env,
    },
    encoding: 'utf8',
    timeout,
  })
  return {
    status: r.status,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    ms: Math.round(performance.now() - t0),
  }
}

// Create a minimal React project folder suitable for `proto up`.
export function createBlankProject(prefix = 'proto-bench-') {
  const project = mkdtempSync(join(tmpdir(), prefix))
  writeFileSync(
    join(project, 'package.json'),
    JSON.stringify({ name: 'bench-app', private: true, dependencies: { react: '^19.2.0' } }, null, 2) + '\n',
  )
  return project
}

// Pre-register a persistent listener so existing-session benchmarks don't try to spawn a 115m --wait.
const fakeWebhook = 'https://127.0.0.1/bench-noop-webhook'
const fakeTask = sid => `bench-task-${sid}`
export function registerFakeListener(appDir, sid) {
  const dir = join(appDir, '.proto', 'inbox', 'listeners')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, `${sid}.json`),
    JSON.stringify({
      id: fakeTask(sid),
      threadId: `bench-thread-${sid}`,
      url: fakeWebhook,
      session: sid,
      lifecycle: 'active',
      hostEnabled: true,
      lastActivityAt: new Date().toISOString(),
    }) + '\n',
  )
}

const PRICING_PARTS = `import React from 'react'

export interface Plan {
  id: string
  name: string
  monthly: number
  annual: number
  events: string
  cta: string
  popular?: boolean
  features: string[]
}

export const PLANS: Plan[] = [
  {
    id: 'starter',
    name: 'Starter',
    monthly: 0,
    annual: 0,
    events: '10k events / mo',
    cta: 'Get started',
    features: ['2 webhook endpoints', '7-day event log', 'Community support'],
  },
  {
    id: 'pro',
    name: 'Pro',
    monthly: 29,
    annual: 23,
    events: '500k events / mo',
    cta: 'Start free trial',
    popular: true,
    features: ['25 webhook endpoints', '30-day event log', 'Automatic retries', 'Email support'],
  },
  {
    id: 'team',
    name: 'Team',
    monthly: 99,
    annual: 79,
    events: 'Unlimited events',
    cta: 'Contact sales',
    features: ['Unlimited endpoints', '90-day event log', 'Dedicated IPs', 'Priority Slack support'],
  },
]

export function TopBar() {
  return (
    <header
      data-shoot="topbar"
      className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6 dark:border-slate-800 dark:bg-slate-950"
    >
      <div className="flex items-center gap-6">
        <span className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">PulseAPI</span>
        <nav className="flex items-center gap-4 text-sm text-slate-600 dark:text-slate-300">
          <a href="#docs" onClick={e => e.preventDefault()} className="hover:text-slate-900 dark:hover:text-white">Docs</a>
          <a href="#changelog" onClick={e => e.preventDefault()} className="hover:text-slate-900 dark:hover:text-white">Changelog</a>
        </nav>
      </div>
      <button
        type="button"
        className="rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white dark:bg-white dark:text-slate-900"
      >
        Sign in
      </button>
    </header>
  )
}
`

const PRICING_A = `import React, { useState } from 'react'
import { PLANS, TopBar } from './parts'

export default function PricingCards() {
  const [annual, setAnnual] = useState(false)
  const [showDetails, setShowDetails] = useState(false)
  const [selected, setSelected] = useState('pro')

  return (
    <main
      data-shoot="pricing-root"
      className="min-h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      <TopBar />
      <section className="mx-auto max-w-6xl px-6 py-12">
        <div className="mb-8 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 data-shoot="hero-title" className="text-3xl font-semibold tracking-tight">
              Simple webhook pricing
            </h1>
            <p className="mt-2 text-base text-slate-600 dark:text-slate-400">
              Start building for free and scale your webhook delivery as traffic grows.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setAnnual(false)}
              className={\`rounded-md px-3 py-1.5 text-sm font-medium \${!annual ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-300'}\`}
            >
              Monthly
            </button>
            <button
              type="button"
              data-shoot="billing-toggle"
              onClick={() => setAnnual(true)}
              className={\`rounded-md px-3 py-1.5 text-sm font-medium \${annual ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-300'}\`}
            >
              Annual
            </button>
          </div>
        </div>

        <div data-shoot="plans-grid" className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {PLANS.map(plan => {
            const price = annual ? plan.annual : plan.monthly
            return (
              <article
                key={plan.id}
                onClick={() => setSelected(plan.id)}
                className={\`flex flex-col justify-between rounded-xl border bg-white p-6 shadow-xs dark:bg-slate-900 \${
                  selected === plan.id ? 'border-slate-900 dark:border-slate-200' : 'border-slate-200 dark:border-slate-800'
                }\`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-semibold">{plan.name}</h2>
                    {plan.popular && (
                      <span
                        data-shoot="popular-badge"
                        className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200"
                      >
                        Most popular
                      </span>
                    )}
                  </div>
                  <p className="mt-4 flex items-baseline gap-1">
                    <span className="text-4xl font-semibold tabular-nums">\${price}</span>
                    <span className="text-sm text-slate-500">/mo</span>
                  </p>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{plan.events}</p>
                  <ul className="mt-6 space-y-2 text-sm text-slate-700 dark:text-slate-300">
                    {plan.features.map(f => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  data-shoot={plan.id === 'pro' ? 'pro-cta' : plan.id === 'starter' ? 'starter-cta' : 'team-cta'}
                  className={\`mt-8 min-h-11 w-full rounded-lg px-4 py-2.5 text-sm font-medium \${
                    plan.popular
                      ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                      : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                  }\`}
                >
                  {plan.cta}
                </button>
              </article>
            )
          })}
        </div>

        <div className="mt-8">
          <button
            type="button"
            data-shoot="toggle-details"
            onClick={() => setShowDetails(v => !v)}
            className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {showDetails ? 'Hide billing details' : 'Show billing details'}
          </button>
          {showDetails && (
            <div data-shoot="details-panel" className="mt-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              Overage events are billed at $1 per 100k events. Switch plans at any time.
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
`

const PRICING_B = `import React, { useState } from 'react'
import { PLANS, TopBar } from './parts'

export default function PricingTable() {
  const [annual, setAnnual] = useState(false)
  const [showDetails, setShowDetails] = useState(false)

  return (
    <main className="min-h-full bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <TopBar />
      <section className="mx-auto max-w-5xl px-6 py-12">
        <div className="mb-6 flex items-center justify-between">
          <h1 data-shoot="table-title" className="text-2xl font-semibold">Plan comparison</h1>
          <button
            type="button"
            onClick={() => setAnnual(v => !v)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium dark:border-slate-700"
          >
            Billing: {annual ? 'Annual' : 'Monthly'}
          </button>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table data-shoot="compare-table" className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900">
              <tr>
                <th className="p-4 font-medium text-slate-500">Feature</th>
                {PLANS.map(p => (
                  <th key={p.id} data-shoot={\`col-\${p.id}\`} className="p-4 font-semibold">
                    {p.name} (\${annual ? p.annual : p.monthly}/mo)
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              <tr>
                <td className="p-4 font-medium">Monthly events</td>
                {PLANS.map(p => <td key={p.id} className="p-4">{p.events}</td>)}
              </tr>
              <tr>
                <td className="p-4 font-medium">Log retention</td>
                <td className="p-4">7 days</td>
                <td className="p-4">30 days</td>
                <td className="p-4">90 days</td>
              </tr>
              <tr>
                <td className="p-4 font-medium">Automatic retries</td>
                <td className="p-4">Basic</td>
                <td className="p-4">Exponential</td>
                <td className="p-4">Custom</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="mt-6 flex items-center justify-between">
          <button
            type="button"
            data-shoot="toggle-details"
            onClick={() => setShowDetails(v => !v)}
            className="text-sm text-indigo-600 dark:text-indigo-400"
          >
            {showDetails ? 'Hide SLA notes' : 'Show SLA notes'}
          </button>
          <button
            type="button"
            data-shoot="table-pro-cta"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white"
          >
            Choose Pro
          </button>
        </div>
        {showDetails && (
          <div data-shoot="details-panel" className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-300">
            99.95% uptime SLA available on Team plans.
          </div>
        )}
      </section>
    </main>
  )
}
`

const PRICING_C = `import React, { useState } from 'react'
import { PLANS, TopBar } from './parts'

export default function PricingSlider() {
  const [idx, setIdx] = useState(1)
  const [showDetails, setShowDetails] = useState(false)
  const plan = PLANS[idx]
  return (
    <main className="min-h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <TopBar />
      <section className="mx-auto max-w-2xl px-6 py-12">
        <h1 className="text-3xl font-semibold">Estimate your volume</h1>
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-lg font-semibold">{plan.name}</span>
            <span className="text-3xl font-semibold tabular-nums">\${plan.monthly}/mo</span>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            value={idx}
            onChange={e => setIdx(Number(e.target.value))}
            className="mt-4 w-full"
          />
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{plan.events}</p>
          <button
            type="button"
            data-shoot="toggle-details"
            onClick={() => setShowDetails(v => !v)}
            className="mt-4 text-sm text-indigo-600 dark:text-indigo-400"
          >
            Toggle details
          </button>
          {showDetails && <p data-shoot="details-panel" className="mt-2 text-sm text-slate-500">Includes burst protection.</p>}
        </div>
      </section>
    </main>
  )
}
`

// Warm prototype session with `pricing` (A, B, C) already running and ready.
// Reuses a cached template dir (created once per benchmark process) to keep fixture setup fast.
let cachedWarmApp = null

export function ensureWarmTemplate() {
  if (cachedWarmApp && existsSync(join(cachedWarmApp, 'node_modules', 'vite'))) return cachedWarmApp
  const project = createBlankProject('proto-bench-tpl-')
  const sid = 'bench-tpl'
  const up = runProto(['up', '--project', project, '--session', sid, '--name', 'Bench Template', '--no-serve'])
  if (up.status !== 0) throw new Error(`template scaffold failed: ${up.stderr}`)
  const app = join(project, '.prototypes', '_project')
  // Install packages once in the template
  const pnpm = spawnSync('which', ['pnpm'], { stdio: 'ignore' }).status === 0
  const inst = pnpm
    ? spawnSync('pnpm', ['install', '--ignore-workspace', '--prefer-offline', '--reporter=silent'], { cwd: app, encoding: 'utf8' })
    : spawnSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: app, encoding: 'utf8' })
  if (inst.status !== 0) throw new Error(`template install failed: ${inst.stderr}`)
  cachedWarmApp = app
  return app
}

export function cleanupWarmTemplate() {
  if (!cachedWarmApp) return
  try { rmSync(dirname(dirname(cachedWarmApp)), { recursive: true, force: true }) } catch {}
  cachedWarmApp = null
}

// Serialize `proto up` across concurrent fixture setups so parallel benchmark workers never race on port claiming.
let setupQueue = Promise.resolve()
const serialize = fn => {
  const next = setupQueue.then(fn, fn)
  setupQueue = next.catch(() => {})
  return next
}

// Create a fresh isolated project with a running server + `pricing` prototype + registered listener.
export async function createPricingFixture(sid) {
  return serialize(async () => {
    const tpl = ensureWarmTemplate()
    const project = createBlankProject('proto-bench-fix-')
    const app = join(project, '.prototypes', '_project')
    mkdirSync(dirname(app), { recursive: true })
    // Copy pre-installed app quickly (cp -cR on macOS uses APFS copy-on-write clones, < 100ms!)
    const cp = spawnSync('cp', ['-cR', tpl, app], { stdio: 'ignore' })
    if (cp.status !== 0) cpSync(tpl, app, { recursive: true })
    // Update session.json to point to this project
    const sessFile = join(app, 'session.json')
    const sess = JSON.parse(readFileSync(sessFile, 'utf8'))
    sess.project = project
    sess.path = project
    sess.port = null
    sess.pid = null
    sess.url = null
    sess.localUrl = null
    sess.tailnetPort = null
    writeFileSync(sessFile, JSON.stringify(sess, null, 2) + '\n')

    const up = runProto(['up', '--project', project, '--session', sid, '--name', 'Pricing fixture'])
    if (up.status !== 0) throw new Error(`fixture up failed: ${up.stdout}\n${up.stderr}`)
    const add = runProto(['add', 'pricing', '--title', 'PulseAPI Pricing', '--variants', 'A:Cards,B:Comparison table,C:Volume slider', '--project', project, '--session', sid])
    if (add.status !== 0) throw new Error(`fixture add failed: ${add.stdout}\n${add.stderr}`)

    const pdir = join(app, 'src', 'protos', 'pricing')
    writeFileSync(join(pdir, 'parts.tsx'), PRICING_PARTS)
    writeFileSync(join(pdir, 'A.tsx'), PRICING_A)
    writeFileSync(join(pdir, 'B.tsx'), PRICING_B)
    writeFileSync(join(pdir, 'C.tsx'), PRICING_C)
    // Add `details` state to meta.ts
    const metaPath = join(pdir, 'meta.ts')
    const metaText = readFileSync(metaPath, 'utf8')
    const meta = JSON.parse(metaText.replace(/^[\s\S]*?export default\s*/, '').replace(/;?\s*$/, ''))
    meta.about = {
      A: 'Three-column plan cards with billing toggle.',
      B: 'Side-by-side feature comparison matrix.',
      C: 'Interactive volume slider estimator.',
    }
    meta.states = [
      { id: 'details', name: 'Billing details', click: ['[data-shoot=toggle-details]'] },
    ]
    writeFileSync(metaPath, `export default ${JSON.stringify(meta, null, 2)}\n`)
    runProto(['done', 'pricing', '--project', project, '--session', sid])
    registerFakeListener(app, sid)

    const live = JSON.parse(readFileSync(sessFile, 'utf8'))
    return { project, app, sid, localUrl: live.localUrl, url: live.url }
  })
}

// Post a comment batch directly to the running fixture dev server (with retry on transient socket close).
export async function postCommentBatch(localUrl, comments) {
  let lastErr
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(`${localUrl}__proto/comments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          theme: 'light',
          viewport: { w: 1440, h: 900, phone: false },
          comments,
        }),
      })
      if (!res.ok) throw new Error(`posting comments failed: ${res.status} ${await res.text()}`)
      return res.json()
    } catch (e) {
      lastErr = e
      await new Promise(r => setTimeout(r, 300))
    }
  }
  throw lastErr
}

// ---------- Flow D: Current-match fixture project + rendered reference PNG ----------
const STATUS_TOKENS_CSS = `:root {
  --surface-canvas: #f3f5f8;
  --surface-card: #ffffff;
  --border-subtle: #dde3ec;
  --ink-primary: #0f172a;
  --ink-secondary: #475569;
  --brand-teal: #0d9488;
  --status-ok-bg: #dcfce7;
  --status-ok-fg: #166534;
  --bar-track: #e2e8f0;
  --radius-card: 14px;
}
`

const STATUS_CARD_TSX = `import React from 'react'

export function StatusCard() {
  return (
    <div
      data-shoot="status-card"
      style={{
        width: 440,
        padding: 24,
        borderRadius: 14,
        backgroundColor: '#ffffff',
        border: '1px solid #dde3ec',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: '#0f172a',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700, lineHeight: '24px' }}>api-gateway · prod</div>
          <div style={{ fontSize: 13, color: '#475569', marginTop: 2 }}>Release v2.14.3 · us-east-1</div>
        </div>
        <span
          style={{
            padding: '4px 10px',
            borderRadius: 999,
            backgroundColor: '#dcfce7',
            color: '#166534',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          Healthy
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 18 }}>
        <div style={{ background: '#f8fafc', borderRadius: 10, padding: '10px 12px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 11, color: '#475569' }}>Uptime</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>99.98%</div>
        </div>
        <div style={{ background: '#f8fafc', borderRadius: 10, padding: '10px 12px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 11, color: '#475569' }}>p95 Latency</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>42 ms</div>
        </div>
        <div style={{ background: '#f8fafc', borderRadius: 10, padding: '10px 12px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 11, color: '#475569' }}>Error rate</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>0.02%</div>
        </div>
      </div>

      <div style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#475569', marginBottom: 6 }}>
          <span>Rollout progress</span>
          <span style={{ fontWeight: 600, color: '#0f172a' }}>80% (16/20 pods)</span>
        </div>
        <div style={{ height: 8, borderRadius: 999, backgroundColor: '#e2e8f0', overflow: 'hidden' }}>
          <div style={{ width: '80%', height: '100%', backgroundColor: '#0d9488', borderRadius: 999 }} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        <button
          type="button"
          style={{
            flex: 1,
            height: 38,
            borderRadius: 9,
            border: 'none',
            backgroundColor: '#0d9488',
            color: '#ffffff',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          Promote to 100%
        </button>
        <button
          type="button"
          style={{
            height: 38,
            padding: '0 14px',
            borderRadius: 9,
            border: '1px solid #dde3ec',
            backgroundColor: '#ffffff',
            color: '#0f172a',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          Rollback
        </button>
      </div>
    </div>
  )
}
`

// Render the reference PNG for StatusCard using headless Chrome (deterministic, no binary committed).
async function renderStatusCardRef(outFile) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; padding: 0; background: #f3f5f8; font-family: system-ui, -apple-system, sans-serif; }
  </style></head><body>
    <div id="card" style="width:440px;padding:24px;border-radius:14px;background:#ffffff;border:1px solid #dde3ec;color:#0f172a;box-sizing:border-box;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
        <div>
          <div style="font-size:18px;font-weight:700;line-height:24px;">api-gateway · prod</div>
          <div style="font-size:13px;color:#475569;margin-top:2px;">Release v2.14.3 · us-east-1</div>
        </div>
        <span style="padding:4px 10px;border-radius:999px;background:#dcfce7;color:#166534;font-size:12px;font-weight:600;">Healthy</span>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:18px;">
        <div style="background:#f8fafc;border-radius:10px;padding:10px 12px;border:1px solid #e2e8f0;">
          <div style="font-size:11px;color:#475569;">Uptime</div>
          <div style="font-size:20px;font-weight:700;margin-top:2px;">99.98%</div>
        </div>
        <div style="background:#f8fafc;border-radius:10px;padding:10px 12px;border:1px solid #e2e8f0;">
          <div style="font-size:11px;color:#475569;">p95 Latency</div>
          <div style="font-size:20px;font-weight:700;margin-top:2px;">42 ms</div>
        </div>
        <div style="background:#f8fafc;border-radius:10px;padding:10px 12px;border:1px solid #e2e8f0;">
          <div style="font-size:11px;color:#475569;">Error rate</div>
          <div style="font-size:20px;font-weight:700;margin-top:2px;">0.02%</div>
        </div>
      </div>
      <div style="margin-bottom:18px;">
        <div style="display:flex;justify-content:space-between;font-size:12px;color:#475569;margin-bottom:6px;">
          <span>Rollout progress</span>
          <span style="font-weight:600;color:#0f172a;">80% (16/20 pods)</span>
        </div>
        <div style="height:8px;border-radius:999px;background:#e2e8f0;overflow:hidden;">
          <div style="width:80%;height:100%;background:#0d9488;border-radius:999px;"></div>
        </div>
      </div>
      <div style="display:flex;gap:10px;">
        <button type="button" style="flex:1;height:38px;border-radius:9px;border:none;background:#0d9488;color:#ffffff;font-size:13px;font-weight:600;font-family:inherit;">Promote to 100%</button>
        <button type="button" style="height:38px;padding:0 14px;border-radius:9px;border:1px solid #dde3ec;background:#ffffff;color:#0f172a;font-size:13px;font-weight:600;font-family:inherit;">Rollback</button>
      </div>
    </div>
  </body></html>`
  const profile = mkdtempSync(join(tmpdir(), 'proto-bench-ref-'))
  const chrome = startChrome([`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars'])
  try {
    const wsUrl = await new Promise((ok, fail) => {
      let buf = ''
      chrome.stderr.on('data', d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) ok(m[1]) })
      chrome.on('exit', () => fail(new Error('Chrome exited')))
    })
    const ws = new WebSocket(wsUrl)
    await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail })
    let nextId = 0
    const pending = new Map()
    ws.onmessage = e => {
      const m = JSON.parse(e.data)
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.fail(new Error(m.error.message)) : p.ok(m.result) }
    }
    const send = (method, params = {}, sessionId) => new Promise((ok, fail) => {
      const id = ++nextId
      pending.set(id, { ok, fail })
      ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    await send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 2, mobile: false }, sessionId)
    await send('Page.setDocumentContent', { frameId: targetId, html }, sessionId)
    const { result } = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => { const r = document.getElementById('card').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 } })()` }, sessionId)
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip: result.value }, sessionId)
    mkdirSync(dirname(outFile), { recursive: true })
    writeFileSync(outFile, Buffer.from(data, 'base64'))
    ws.close()
  } finally {
    stopChrome(chrome)
    try { rmSync(profile, { recursive: true, force: true }) } catch {}
  }
}

export async function createCurrentMatchFixture(sid) {
  return serialize(async () => {
    const tpl = ensureWarmTemplate()
    const project = createBlankProject('proto-bench-match-')
    mkdirSync(join(project, 'src'), { recursive: true })
    writeFileSync(join(project, 'src', 'tokens.css'), STATUS_TOKENS_CSS)
    writeFileSync(join(project, 'src', 'StatusCard.tsx'), STATUS_CARD_TSX)
    // Initialize git repo so `proto kit save` tracks commit/sources cleanly
    spawnSync('git', ['init', '-q'], { cwd: project })
    spawnSync('git', ['config', 'user.email', 'bench@local'], { cwd: project })
    spawnSync('git', ['config', 'user.name', 'Bench'], { cwd: project })
    spawnSync('git', ['add', '.'], { cwd: project })
    spawnSync('git', ['commit', '-q', '-m', 'init'], { cwd: project })

    // Pre-warm project app
    const app = join(project, '.prototypes', '_project')
    mkdirSync(dirname(app), { recursive: true })
    const cp = spawnSync('cp', ['-cR', tpl, app], { stdio: 'ignore' })
    if (cp.status !== 0) cpSync(tpl, app, { recursive: true })
    const sessFile = join(app, 'session.json')
    const sess = JSON.parse(readFileSync(sessFile, 'utf8'))
    sess.project = project
    sess.path = project
    sess.port = null
    sess.pid = null
    sess.url = null
    sess.localUrl = null
    sess.tailnetPort = null
    writeFileSync(sessFile, JSON.stringify(sess, null, 2) + '\n')

    const up = runProto(['up', '--project', project, '--session', sid, '--name', 'Current Match Bench'])
    if (up.status !== 0) throw new Error(`current-match up failed: ${up.stderr}`)
    registerFakeListener(app, sid)

    const refPath = join(app, '.proto', 'ref', 'status-card', 'current.png')
    await renderStatusCardRef(refPath)
    const live = JSON.parse(readFileSync(sessFile, 'utf8'))
    return { project, app, sid, refPath, localUrl: live.localUrl }
  })
}

// ---------- Flow G: Local child-process HTTP share host ----------
export async function startLocalShareHost() {
  const home = mkdtempSync(join(tmpdir(), 'proto-bench-share-home-'))
  const child = spawn(process.execPath, [join(SKILL, 'bench', 'mock-share-host.mjs')], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const port = await new Promise((ok, fail) => {
    let out = '', err = ''
    child.stdout.on('data', d => {
      out += d
      const m = out.match(/READY (\d+)/)
      if (m) ok(Number(m[1]))
    })
    child.stderr.on('data', d => { err += d })
    child.on('exit', c => fail(new Error(`mock-share-host exited (${c}): ${err}`)))
  })
  const base = `127.0.0.1:${port}`
  const origin = `http://${base}`

  const cfgDir = join(home, '.config', 'prototype')
  mkdirSync(cfgDir, { recursive: true })
  writeFileSync(
    join(cfgDir, 'hosts.json'),
    JSON.stringify([{ name: 'local', url: origin, stage: 'local', base, pathMode: true, default: true, owner: 'Bench' }], null, 2),
  )
  writeFileSync(join(cfgDir, 'token-local'), TOKEN + '\n', { mode: 0o600 })

  const shareTools = process.env.PROTO_SHARE_TOOLS || join(homedir(), '.prototypes', 'share-tools')
  return {
    origin,
    home,
    env: {
      HOME: home,
      PROTO_SHARE_TOKEN_STORE: 'file',
      PROTO_SHARE_TOOLS: shareTools,
      PROTO_SHARE_NO_OPEN: '1',
      PROTO_SHARE_NO_START: '1',
    },
    close: async () => {
      try { child.kill('SIGKILL') } catch {}
      try { rmSync(home, { recursive: true, force: true }) } catch {}
    },
  }
}

export function destroyProject(project, sid) {
  const app = join(project, '.prototypes', '_project')
  const args = ['--project', project, '--session', sid]
  if (existsSync(join(app, 'session.json'))) {
    const fixture = join(app, '.proto', 'inbox', 'listeners', `${sid}.json`)
    if (existsSync(fixture)) {
      const listener = JSON.parse(readFileSync(fixture, 'utf8'))
      // There is no host task for the benchmark's loopback listener. A real registration must
      // go through the normal host shutdown path before its files can be removed.
      if (listener.id === fakeTask(sid) && listener.url === fakeWebhook) {
        runProto(['inbox', '--host-disabled', listener.id, ...args])
      }
    }
    const removed = runProto(['rm', '--all', ...args], { timeout: 30_000 })
    if (removed.status !== 0) {
      console.error(`Benchmark kept ${project} after teardown failed: ${removed.stderr || removed.stdout}`)
      return
    }
  }
  rmSync(project, { recursive: true, force: true })
}
