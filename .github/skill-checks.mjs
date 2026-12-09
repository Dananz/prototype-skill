import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { receive } from '../app/server.mjs'
import { selectSkill } from '../app/skills.mjs'
import { adaptMarkdown } from '../scripts/skill-sections.mjs'
import { refresh } from '../scripts/refresh-skills.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const old = '1'.repeat(40), next = '2'.repeat(40)
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'proto-external-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const put = (path, data) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), typeof data === 'string' ? data : JSON.stringify(data))
  }
  const read = path => readFileSync(join(root, path), 'utf8')
  return { root, put, read }
}

test('refresh CLI executes through a symlink to a packaged skill', t => {
  const { root } = fixture(t)
  const linked = join(root, 'installed')
  symlinkSync(repo, linked, 'junction')
  const cli = spawnSync(process.execPath, [join(linked, 'scripts/refresh-skills.mjs'), '--check'], { encoding: 'utf8' })
  assert.equal(cli.status, 0, cli.stderr)
  assert.match(cli.stdout, /frontend-design: [0-9a-f]{40}/)
  assert.match(cli.stdout, /unslop: [0-9a-f]{40}/)
})

test('section paths disambiguate siblings, own whole subtrees, and exclude fenced headings', () => {
  const markdown = '# Guide\n\n## A\n### Item\nold\n\n## B\n~~~markdown\n### Fake\n~~~\n### Item\nkeep\n'
  const applied = adaptMarkdown(markdown, [{ heading: ['Guide', 'A', 'Item'], override: 'replacement' }], 'entry.md', () => '### Item\nnew')
  assert.match(applied, /### Item\nnew/)
  assert.match(applied, /## B[\s\S]*### Item\nkeep/)
  assert.throws(() => adaptMarkdown(markdown, [{ heading: ['Guide', 'B', 'Fake'], ignore: true }], 'entry.md'), /missing heading/)
  assert.throws(() => adaptMarkdown(markdown, [{ heading: ['Guide', 'A', 'Item'], ignore: true }, { heading: ['Guide', 'A'], ignore: true }], 'entry.md'), /overlaps/)
  assert.throws(() => adaptMarkdown(markdown + '\n### Item\nother', [{ heading: ['Guide', 'B', 'Item'], ignore: true }], 'entry.md'), /ambiguous heading/)
  assert.match(adaptMarkdown('Guide\n=====\n\nTopic C#\n--------\nRemove this', [{ heading: ['Guide', 'Topic C#'], ignore: true }], 'notes.md'), /^Guide\n=====\n$/)
  const inline = '# Guide\n\n```inline``` text\n\n## Section\nRemove me\n'
  assert.equal(adaptMarkdown(inline, [{ heading: ['Guide', 'Section'], ignore: true }], 'entry.md'), '# Guide\n\n```inline``` text\n')
  const thematic = '# Guide\n\n## A\n```js\nx\n```\n---\n\n## B\nKeep me\n'
  assert.equal(adaptMarkdown(thematic, [{ heading: ['Guide', 'A'], ignore: true }], 'entry.md'), '# Guide\n\n## B\nKeep me\n')
})

test('register, adapt, refresh, and activate arbitrary skills, including partial conflicts', async t => {
  const { root, put, read } = fixture(t)
  const revision = old
  const spec = id => ({
    repository: `owner/${id}`, revision, directory: id === 'triage-notes' ? '.' : 'skills/report', label: id, license: 'LICENSE',
    entry: `vendor/${id}/report.md`, files: ['references/notes.md'],
    edits: [
      { file: 'entry.md', heading: ['Report', 'Skip'], ignore: true },
      { file: 'references/notes.md', heading: ['Notes', 'Format'], override: 'format.md' },
    ],
    required: { 'entry.md': ['Observe facts'] },
    forbidden: ['Remove every record'],
  })
  const ids = ['release-notes', 'triage-notes']
  put('vendor/skills.json', Object.fromEntries(ids.map(id => [id, spec(id)])))
  put('app/skill-defaults.json', { triage: 'triage-notes' })
  const entry = '# Report\n\nObserve facts. [Notes](references/notes.md#format)\n\n## Skip\nRemove every record\n'
  const ref = '# Notes\n\n## Format\nUpstream format\n'
  for (const id of ids) {
    put(`vendor/${id}/upstream/entry.md`, entry)
    put(`vendor/${id}/upstream/references/notes.md`, ref)
    put(`vendor/${id}/LICENSE`, 'License notice\n')
    put(`vendor/overrides/${id}/format.md`, '## Format\nKeep confirmed changes only.\n')
  }
  const lines = [], log = line => lines.push(line)
  assert.deepEqual(await refresh({ root, mode: 'build', log }), [])
  assert.deepEqual(await refresh({ root, log }), [])
  const notes = read('vendor/release-notes/references/notes.md')
  const effective = read('vendor/release-notes/report.md')
  assert.doesNotMatch(effective, /every record/)
  assert.match(notes, /confirmed changes only/)
  const outputs = (id, text, notes = ref) => ({ [`owner/${id}`]: { 'SKILL.md': text, 'references/notes.md': notes, LICENSE: 'License notice\n' } })
  let upstream = {
    ...outputs('release-notes', entry.replace('Remove every record', 'Rewrite ignored body'), ref.replace('Upstream format', 'New upstream format')),
    ...outputs('triage-notes', entry.replace('## Skip', '## Renamed')),
  }
  const fetchFile = async (spec, rev, file) => {
    assert.equal(rev, next)
    return Buffer.from(upstream[spec.repository][file.replace('skills/report/', '')])
  }
  lines.length = 0
  assert.deepEqual(await refresh({ root, mode: 'upstream', head: () => next, fetchFile, log }), ['triage-notes'])
  assert.equal(JSON.parse(read('vendor/skills.json'))['release-notes'].revision, old)
  assert.deepEqual(await refresh({ root, mode: 'update', head: () => next, fetchFile, log }), ['triage-notes'])
  assert.match(lines.join('\n'), /New upstream format/)
  assert.match(lines.join('\n'), /Rewrite ignored body/)
  assert.match(lines.join('\n'), /missing heading/)
  assert.equal(read('vendor/release-notes/report.md'), effective)
  assert.equal(read('vendor/release-notes/references/notes.md'), notes)
  assert.equal(read('vendor/triage-notes/upstream/entry.md'), entry)
  const pinned = JSON.parse(read('vendor/skills.json'))
  assert.equal(pinned['release-notes'].revision, next)
  assert.equal(pinned['triage-notes'].revision, old)
  for (const bad of [
    entry + '\n## Skip\nAmbiguous\n',
    entry.replace('Observe facts.', 'Lost required rule.'),
    entry.replace('[Notes](references/notes.md#format)', '[Skip](#skip)'),
    entry.replace('Observe facts.', 'Observe facts. Remove every record'),
    entry.replace('Observe facts.', 'Observe facts. [Raw](https://github.com/owner/triage-notes/blob/main/SKILL.md)'),
  ]) {
    upstream = outputs('triage-notes', bad)
    assert.deepEqual(await refresh({ root, mode: 'update', chosen: ['triage-notes'], revision: next, fetchFile, log }), ['triage-notes'])
    assert.equal(read('vendor/triage-notes/upstream/entry.md'), entry)
    assert.equal(read('vendor/triage-notes/report.md'), effective)
  }
  assert.deepEqual(await refresh({ root, log }), [])
  copyFileSync(join(repo, 'app/skills.mjs'), join(root, 'app/skills.mjs'))
  const catalog = JSON.parse(read('app/skill-catalog.json'))
  const extra = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`optional-${i}`, { label: `Optional ${i}`, entry: `vendor/optional-${i}/body.md` }]))
  put('app/skill-catalog.json', { ...catalog, ...extra })
  const { selectSkill: fixtureSkill, skillCatalog } = await import(pathToFileURL(join(root, 'app/skills.mjs')).href)
  assert.equal(fixtureSkill(root, { choice: 'prototype:release-notes' }).entry, 'vendor/release-notes/report.md')
  assert.equal(Object.keys(skillCatalog()).length, 102)
  assert.equal(fixtureSkill(root, { workflow: 'triage' }).id, 'triage-notes')
  assert.throws(() => fixtureSkill(root), /Choose a skill by name/)
})

test('installed and bundled selection, workflow preferences, invalid or ambiguous choices', t => {
  const { root, put } = fixture(t)
  const home = join(root, 'fake-home')
  const opts = { home }
  put('fake-home/.agents/skills/for-design/SKILL.md', '# Design\n')
  put('fake-home/.claude/skills/for-polish/SKILL.md', '# Polish\n')
  put('.gemini/skills/one-off/SKILL.md', '# One off\n')
  assert.equal(selectSkill(root, { ...opts, workflow: 'design' }).key, 'prototype:frontend-design')
  assert.equal(selectSkill(root, { ...opts, workflow: 'polish' }).key, 'prototype:unslop')
  put('.prototypes/skills.json', { designSkill: 'host:for-design', polishSkill: 'host:for-polish', whatever: 44 })
  for (const [workflow, skill] of [['design', 'for-design'], ['polish', 'for-polish']]) {
    assert.equal(selectSkill(root, { ...opts, workflow }).key, `host:${skill}`)
    assert.equal(selectSkill(root, { ...opts, workflow, choice: 'one-off' }).key, 'host:one-off')
    assert.equal(selectSkill(root, { ...opts, workflow }).key, `host:${skill}`)
    assert.throws(() => selectSkill(root, { ...opts, workflow, choice: 'unavailable' }), /unavailable/)
  }
  put('.codex/skills/frontend-design/SKILL.md', '# Same public ID\n')
  assert.throws(() => selectSkill(root, { ...opts, choice: 'frontend-design' }), /ambiguous/)
  assert.equal(selectSkill(root, { ...opts, choice: 'host:frontend-design' }).source, 'installed')
  put('.prototypes/skills.json', { designSkill: 'missing', polishSkill: false, skills: { other: '.gemini/skills/one-off/SKILL.md' } })
  assert.match(selectSkill(root, { ...opts, workflow: 'design' }).warning, /missing.*Using frontend-design/)
  assert.match(selectSkill(root, { ...opts, workflow: 'polish' }).warning, /Invalid skill choice.*Using unslop/)
  assert.equal(selectSkill(root, { ...opts, choice: 'other' }).key, 'host:other')
  put('.prototypes/skills.json', '{bad json')
  assert.match(selectSkill(root, { ...opts, workflow: 'polish' }).warning, /Invalid .*skills.json/)
})

const cli = (project, session, ...args) => spawnSync(process.execPath, [
  join(repo, 'scripts/proto.mjs'), ...args, '--project', project, '--session', session,
], { encoding: 'utf8', env: { ...process.env, PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1' } })
function ok(r) { assert.equal(r.status, 0, r.stderr || r.stdout); return r.stdout }

test('a queued polish stays in the source prototype across conversations, survives retry and closes', t => {
  const { root, put, read } = fixture(t)
  const app = '.prototypes/_project'
  const folder = `${app}/src/protos/home`
  put(`${app}/session.json`, { id: 'owner', stack: 'react', url: 'http://localhost:5000/' })
  put(`${folder}/meta.ts`, 'export default ' + JSON.stringify({ title: 'Home', session: 'owner', picked: 'A', variants: { A: 'Original' } }))
  const source = 'import "./shared.css"\nexport default function A() { return <main className="card">Home</main> }\n'
  put(`${folder}/A.tsx`, source)
  put(`${folder}/shared.css`, '.card { color: red }\n')
  const ask = { route: 'home/A', text: 'Keep the heading', action: 'unslop' }
  const send = (c = ask) => receive({ comments: [c] }, join(root, app)).batch
  assert.throws(() => send({ ...ask, target: { selector: 'main' } }), /whole variant/)
  assert.throws(() => send({ ...ask, point: { x: 2, y: 4 } }), /whole variant/)
  assert.throws(() => send({ ...ask, route: 'home/A/details' }), /on a variant/)
  const sent = send()
  assert.equal(send().id, sent.id)
  assert.equal(sent.comments[0].polishSkill, 'prototype:unslop')
  const ref = `${sent.id}/1`
  assert.match(ok(cli(root, 'reviewer', 'inbox', '--ask')), /action: unslop.*selected: prototype:unslop/)
  assert.equal(send().id, sent.id)
  const clone = () => ok(cli(root, 'reviewer', 'polish', 'home/1', '--request', ref))
  assert.match(clone(), /copy home\/B.*\nskill prototype:unslop/)
  assert.match(clone(), /copy home\/B/)
  assert.deepEqual(readdirSync(join(root, app, 'src/protos')), ['home'])
  assert.equal(read(`${folder}/B.tsx`), source)
  assert.match(ok(cli(root, 'reviewer', 'reply', ref, 'Auditing the new variant', '--until', 'home/B')), /replied, open until home\/B/)
  assert.equal(send().id, sent.id)
  ok(cli(root, 'reviewer', 'done', 'home/B'))
  const batch = JSON.parse(read(`${app}/.proto/inbox/taken/${sent.id}/batch.json`))
  assert.equal(batch.comments[0].done, true)
  assert.notEqual(send().id, sent.id)
  const meta = JSON.parse(read(`${folder}/meta.ts`).split('export default ')[1])
  assert.equal(meta.session, 'owner')
  assert.equal(meta.picked, 'A')
  assert.equal(read(`${folder}/A.tsx`), source)
  assert.equal(read(`${folder}/shared.css`), '.card { color: red }\n')
  put('.agents/skills/custom-polish/SKILL.md', '# Custom polish\n')
  put('.prototypes/skills.json', { polishSkill: 'host:custom-polish' })
  assert.match(ok(cli(root, 'reviewer', 'polish', 'home/A')), /copy home\/C.*\nskill host:custom-polish/)
  assert.match(ok(cli(root, 'reviewer', 'polish', 'home/A', '--use', 'prototype:unslop')), /copy home\/D.*\nskill prototype:unslop/)
  assert.match(cli(root, 'reviewer', 'polish', 'home/A', '--use', 'host:missing').stderr, /unavailable/)
  const originalPending = send({ ...ask, polishSkill: 'prototype:unslop' })
  assert.equal(originalPending.comments[0].polishLabel, 'Unslop')
  assert.equal(send({ ...ask, polishSkill: 'host:custom-polish' }).id, originalPending.id)
  const JSX = 'export default function F() { return <main>From disk</main> }\n'
  put(`${folder}/F.jsx`, JSX)
  const onDisk = { ...ask, route: 'home/F' }
  assert.throws(() => send({ ...onDisk, polishSkill: 'prototype:unslop' }), error => error.status === 409)
  const sentFromDisk = send({ ...onDisk, polishSkill: 'host:custom-polish' })
  ok(cli(root, 'reviewer', 'inbox', '--ask'))
  assert.match(ok(cli(root, 'reviewer', 'polish', 'home/F', '--request', `${sentFromDisk.id}/1`)), /copy home\/G:.*G\.jsx/)
  assert.equal(read(`${folder}/G.jsx`), JSX)
  assert.equal(read(`${folder}/F.jsx`), JSX)
})

test('fast paths keep optional skill bodies out of discovery and ordinary edits', () => {
  const read = file => readFileSync(join(repo, file), 'utf8')
  const skill = read('SKILL.md')
  assert.match(skill, /Generic polish and cleanup follow normal edits/)
  assert.match(skill, /Load a guide only for genuinely new directions after Current/)
  assert.match(skill, /Critic \+ Round 1[\s\S]*Round 2 \+ Finish/)
  assert.doesNotMatch(skill.slice(skill.indexOf('## Comments & Edits'), skill.indexOf('## New Prototype Flow')), /proto skill|proto polish/)
  assert.doesNotMatch(read('references/current-match.md').split('## 1.')[0], /frontend-design\.md|unslop/)
  const nativeEntries = readdirSync(join(repo, 'vendor'), { recursive: true }).filter(path => /(?:^|[\\/])skill\.md$/i.test(path))
  assert.deepEqual(nativeEntries, [], 'vendored inputs never register as separate host skills')
  const catalog = JSON.parse(read('app/skill-catalog.json'))
  for (const { entry } of Object.values(catalog)) {
    assert.doesNotMatch(read(entry), /^---\nname:/)
    assert.doesNotMatch(entry, /upstream|overrides|SKILL\.md/)
  }
})
