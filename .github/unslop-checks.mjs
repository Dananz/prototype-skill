import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'

const skill = fileURLToPath(new URL('..', import.meta.url))
const read = path => readFileSync(join(skill, path), 'utf8')

// Git blob ids of heydamir/unslop@8091f22 skills/unslop/** and LICENSE. SKILL.md is stored as UNSLOP.md.
const UPSTREAM = {
  'LICENSE': 'da6ab6cc8f333d7e89a99812866df8f24374d47c',
  'UNSLOP.md': 'aa7d9af98332b4fc088a63d074d50b5a90e815af',
  'agents/openai.yaml': 'cfecf69e9d784ae3b2edee8efc4a20eb4eb89370',
  'references/cjk.md': '98602df16c5ad1c3c0035d6a5c81e3258c59a0ed',
  'references/effects.md': 'd40f9e23d37ec28a53fc2987768156967ccbaa21',
  'references/refs.md': 'e6c23aa433b9ef191a75f16a65ce1b4b1a2a8505',
  'references/refs/beacon-engraving.webp': 'cf8af41fa080808a3f715e8f3d7d58ea789abd1e',
  'references/refs/meadow-3d.webp': 'd8284c8d16fb3fd5f4436adbb04e8119819e36f1',
  'references/refs/story-dashboard-frames.webp': 'b9a08721f366269b234727d4f6eddc403a85fc21',
  'references/refs/unslop-dashboard-after.webp': '9836639938830aac335963b8d1536178bc107fce',
  'references/refs/unslop-hero-after.webp': 'ad9059318bd3ca85b008a622090f495ad42cf12e',
  'references/rtl.md': '4e635e70aaa5b862b92c121124316e75ee71a7af',
  'references/signs.md': '7b6ab40d8684a63c2156ed6910abcc960cf29c42',
  'references/tokens.md': '3d0459a464e6cde9fcf66e27e2c16f41b771b244',
  'references/visuals.md': 'd7e89c14ddc675def22a46435ef1f2053d8d9362',
  'scripts/snapshot.mjs': 'e30badcde225bdfc017bc7c342f8fd04fdf88131',
  'scripts/story-path.mjs': '3d25b67709ce958e7d85345d3d34b9dc40229dc8',
  'scripts/story.mjs': 'ce0f3d3b6cef9dfaf6a0cd66e7d3814d4dc46507',
}

const files = (root, skip = new Set(['node_modules', '.git'])) => readdirSync(root, { withFileTypes: true }).flatMap(e =>
  skip.has(e.name) ? [] : e.isDirectory() ? files(join(root, e.name), skip) : [join(root, e.name)])

test('vendor/unslop is upstream 8091f22 byte for byte', () => {
  const vendor = join(skill, 'vendor/unslop')
  const found = Object.fromEntries(files(vendor).map(f => {
    const raw = readFileSync(f)
    // Git stores text with LF; a CRLF checkout must not read as a change.
    const body = f.endsWith('.webp') ? raw : Buffer.from(raw.toString('binary').replace(/\r\n/g, '\n'), 'binary')
    const id = createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex')
    return [relative(vendor, f).replaceAll('\\', '/'), id]
  }))
  assert.deepEqual(found, UPSTREAM)
})

test('unslop is never discovered as a skill of its own, so it only runs when chosen', () => {
  // Claude Code and Codex find skills by SKILL.md. The only one in this folder is Prototype's.
  const skills = files(skill).filter(f => f.endsWith('SKILL.md')).map(f => relative(skill, f).replaceAll('\\', '/'))
  assert.deepEqual(skills, ['SKILL.md'])
  // Both explicit entry points (the button's request and naming it in chat) go to one workflow, and a
  // general polish request does not.
  const row = read('SKILL.md').split('\n').find(l => l.includes('Unslop'))
  assert.match(row, /only when the user names it, or `action: unslop`/)
  assert.match(row, /general "polish" or "clean up" request is not one/)
  assert.match(row, /`references\/unslop\.md`/)
  const doc = read('references/unslop.md')
  assert.match(doc, /`action: unslop`/)
  assert.match(doc, /The user names it in a Prototype conversation/)
  assert.match(doc, /A general request to polish, clean up or redesign a screen is not a request for unslop/)
  assert.match(read('references/comments.md'), /\| `unslop` \| Queued \|.*\[unslop\.md\]\(unslop\.md\)/)
  assert.match(read('scripts/proto.mjs'), /unslop: 'run unslop on a new variant copied from this one, never on this one: read references\/unslop\.md/)
})

test('the unslop workflow copies into the same prototype and keeps Prototype rules in force', () => {
  const doc = read('references/unslop.md')
  // Taken in another conversation, a bare `proto add <slug>` makes <slug>-2 and `--until <slug>/<new>` fails.
  assert.match(doc, /proto add <slug> --join --variants/)
  assert.match(doc, /--until <slug>\/<new>/)
  assert.match(doc, /proto done <slug>\/<new>/)
  // A copied global stylesheet still restyles the source when both are mounted.
  assert.match(doc, /CSS module, or every selector in it\s+is prefixed with a class on the copy's root/)
  assert.match(doc, /stays loaded after\s+the user moves to another variant/)
  assert.match(doc, /hash the same as before the run/)
  assert.doesNotMatch(doc, /--sheet/)
  // Where unslop's guidance conflicts with Prototype's.
  assert.match(doc, /`proto fonts`/)
  assert.match(doc, /never redrawn or recolored/)
  assert.match(doc, /WCAG AA/)
  assert.match(doc, /Phosphor/)
  assert.match(doc, /Damir Sokolovsky/)
})

test('unslop requests: one open request per variant, whole variants only', async () => {
  const root = mkdtempSync(join(tmpdir(), 'proto-unslop-'))
  try {
    for (const name of ['server', 'compress', 'assignment', 'listener', 'history', 'brief', 'numbers']) {
      copyFileSync(new URL(`../app/${name}.mjs`, import.meta.url), join(root, `${name}.mjs`))
    }
    const proto = join(root, 'src/protos/home')
    mkdirSync(proto, { recursive: true })
    writeFileSync(join(proto, 'meta.ts'), 'export default { "about": { "A": "First" } };\n')
    writeFileSync(join(proto, 'A.tsx'), 'export default function Page() { return null }\n')
    const { receive } = await import(pathToFileURL(join(root, 'server.mjs')))
    const ask = extra => receive({ comments: [{ route: 'home/A', text: 'Unslop #1 into a new variant', action: 'unslop', ...extra }] }, root)
    const words = { selector: ':scope h1', text: 'Make room' }

    // Part of a variant is refused, before Send marks anything and when sent, and twice in a row.
    for (const check of [true, false, false]) {
      assert.throws(() => receive({ comments: [{ route: 'home/A', text: 'Unslop', action: 'unslop', target: words }] }, root, { check }),
        e => e.status === 400 && /unslop runs on a whole variant/.test(e.message))
    }

    const first = ask().batch
    assert.ok(first?.id)
    // Retries, reloads and a second tab get the open request back instead of a second one.
    assert.equal(ask().batch.id, first.id)
    assert.equal(ask({ text: 'Unslop, keep the meters' }).batch.id, first.id)
    // Other requests on the variant are separate.
    assert.notEqual(receive({ comments: [{ route: 'home/A', text: 'Copy options', action: 'copy-options' }] }, root).batch.id, first.id)

    // Answered, it can be asked for again.
    const file = join(root, '.proto/inbox/new', first.id, 'batch.json')
    const done = JSON.parse(readFileSync(file, 'utf8'))
    done.comments[0].done = true
    writeFileSync(file, JSON.stringify(done))
    assert.notEqual(ask().batch.id, first.id)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

// The CLI in a temporary project with its own HOME, as .github/project-checks.mjs runs it.
async function projectFixture(fn) {
  const project = mkdtempSync(join(tmpdir(), 'proto unslop checks '))
  const env = { ...process.env, PROTO_NO_UPDATE: '1', PROTO_NO_GC: '1', HOME: project, USERPROFILE: project }
  for (const k of ['PROTO_SESSION_ID', 'CODEX_THREAD_ID', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'PROTO_AGENT', 'PROTO_AGENT_PID', 'CLAUDE_PID']) delete env[k]
  const call = args => spawnSync(process.execPath, [join(skill, 'scripts/proto.mjs'), ...args, '--project', project], { env, encoding: 'utf8', timeout: 20_000 })
  try { return await fn({ app: join(project, '.prototypes', '_project'), call }) } finally { rmSync(project, { recursive: true, force: true }) }
}

test('an unslop request taken in another conversation lands beside its variant and closes', async () => {
  const inboxOf = app => sub => { try { return readdirSync(join(app, '.proto/inbox', sub)) } catch { return [] } }
  await projectFixture(async ({ app, call }) => {
    const ok = r => assert.equal(r.status, 0, r.stderr + r.stdout)
    ok(call(['up', '--session', 'one', '--no-serve']))
    ok(call(['up', '--session', 'two', '--no-serve']))
    ok(call(['add', 'home', '--title', 'Home page', '--variants', 'A:Calm', '--session', 'one']))
    // The page's own server, the app copy the request is sent to.
    const { receive } = await import(pathToFileURL(join(app, 'server.mjs')))
    const { batch } = receive({ comments: [{ route: 'home/A', text: 'Unslop #1 into a new variant', action: 'unslop' }] }, app)

    // Conversation two picks it up and follows references/unslop.md.
    const asked = call(['inbox', '--ask', '--session', 'two'])
    ok(asked)
    assert.match(asked.stdout, /action: unslop \(run unslop on a new variant copied from this one, never on this one: read references\/unslop\.md/)
    ok(call(['add', 'home', '--join', '--variants', 'B:Calm unslopped', '--session', 'two']))
    assert.ok(existsSync(join(app, 'src/protos/home/B.tsx')))
    assert.equal(existsSync(join(app, 'src/protos/home-2')), false)
    writeFileSync(join(app, 'src/protos/home/B.tsx'), 'export default function B() { return null }\n')
    ok(call(['reply', `${batch.id}/1`, 'Unslopping a copy as #2', '--until', 'home/B', '--session', 'two']))
    ok(call(['done', 'home/B', '--session', 'two']))
    const where = inboxOf(app)
    const file = ['new', 'taken', 'done'].flatMap(sub => where(sub).filter(id => id === batch.id).map(id => join(app, '.proto/inbox', sub, id, 'batch.json')))[0]
    assert.ok(file, 'the batch is still on disk')
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).comments[0].done, true)
  })
})
