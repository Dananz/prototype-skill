import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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

test('headings inside HTML comment blocks are neither matched nor cut', () => {
  const open = '<' + '!--', close = '--' + '>'
  const real = `# Guide\n\n${open}\n## Ignore\nhidden notes\n${close}\n\n## Keep\nstays\n\n## Ignore\nRemove me\n`
  assert.equal(adaptMarkdown(real, [{ heading: ['Guide', 'Ignore'], ignore: true }], 'entry.md'),
    `# Guide\n\n${open}\n## Ignore\nhidden notes\n${close}\n\n## Keep\nstays\n`)
  const hidden = `# Guide\n\n${open} draft\n## Ignore\nold\n${close}\n\nVisible instructions\n`
  assert.throws(() => adaptMarkdown(hidden, [{ heading: ['Guide', 'Ignore'], ignore: true }], 'entry.md'), /missing heading/)
  const oneLine = `# Guide\n${open} one line ${close}\n## A\nx\n`
  assert.equal(adaptMarkdown(oneLine, [{ heading: ['Guide', 'A'], ignore: true }], 'entry.md'), `# Guide\n${open} one line ${close}\n`)
})

test('an intro override replaces only the text before the first subsection', () => {
  const doc = '# Guide\n\nTake risk if justified.\n\n## A\nkeep\n\n## B\nold\n'
  const out = adaptMarkdown(doc, [
    { heading: ['Guide'], intro: true, override: 'intro.md' },
    { heading: ['Guide', 'B'], override: 'b.md' },
  ], 'entry.md', name => name === 'intro.md' ? '# Guide\n\nOne real risk.' : '## B\nnew')
  assert.equal(out, '# Guide\n\nOne real risk.\n\n## A\nkeep\n\n## B\nnew\n')
  assert.throws(() => adaptMarkdown(doc, [{ heading: ['Guide'], intro: true, ignore: true }], 'entry.md'), /intro takes an override only/)
})

test('effective Unslop tokens: Phosphor only, AA text on every surface, headline faces from the catalog', () => {
  const tokens = readFileSync(join(repo, 'vendor/unslop/references/tokens.md'), 'utf8')
  const effective = [tokens, readFileSync(join(repo, 'vendor/unslop/guide.md'), 'utf8')].join('\n')
  assert.doesNotMatch(effective, /lucide/i)
  assert.match(tokens.split('## Icons')[1].split('\n## ')[0], /Phosphor/)
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
  let checked = 0
  for (const theme of ['Dark', 'Light']) {
    const rows = tokens.split(`### ${theme}`)[1].split(/\n#{2,3} /)[0].split('\n').filter(l => /^\| [^-]/.test(l) && /#[0-9a-f]{6}/i.test(l))
    const cells = row => row.split('|').slice(2, 5).map(c => c.trim())
    const surfaces = rows.filter(r => /surface|background|Card|Raised/.test(r)).map(cells)
    for (const text of rows.filter(r => /text/.test(r) && !/Hairline/.test(r)).map(r => [r.split('|')[1].trim(), cells(r)])) {
      for (const surface of surfaces) for (const ramp of [0, 1, 2]) {
        const ratio = contrast(text[1][ramp], surface[ramp])
        assert.ok(ratio >= 4.5, `${theme} ${text[0]} ${text[1][ramp]} on ${surface[ramp]}: ${ratio.toFixed(2)}`)
        checked++
      }
    }
  }
  assert.equal(checked, 3 * 3 * 4 + 3 * 3 * 3)
  const fonts = JSON.parse(readFileSync(join(repo, 'references/fonts.json'), 'utf8'))
  const display = new Set()
  JSON.stringify(fonts, (key, value) => { if (value?.display?.family && value.script === 'latin') display.add(value.display.family); return value })
  const headlines = [...tokens.matchAll(/\| ([^|]+?) for (?:the hero )?headlines? \|/g)].flatMap(m => m[1].split(/,| or /).map(s => s.trim()).filter(Boolean))
  assert.ok(headlines.length >= 3)
  for (const face of headlines) assert.ok(display.has(face), `${face} is not a Latin display face in references/fonts.json`)
})

test('overlapping refreshes of different skills keep both pins in step with their files', async t => {
  const { root, put, read } = fixture(t)
  const ids = ['alpha-notes', 'beta-notes']
  const spec = id => ({ repository: `owner/${id}`, revision: old, directory: '.', label: id, license: 'LICENSE', entry: `vendor/${id}/guide.md`, files: [], edits: [] })
  put('vendor/skills.json', Object.fromEntries(ids.map(id => [id, spec(id)])))
  put('app/skill-defaults.json', {})
  for (const id of ids) { put(`vendor/${id}/upstream/entry.md`, '# Guide\n\nold\n'); put(`vendor/${id}/LICENSE`, 'License\n') }
  const log = () => {}
  assert.deepEqual(await refresh({ root, mode: 'build', log }), [])
  // alpha's fetch is slow, so without a lock beta reads, fetches and writes while alpha still holds its old snapshot.
  const fetchFile = async (spec, rev, file) => {
    if (spec.repository === 'owner/alpha-notes') await new Promise(resolve => setTimeout(resolve, 300))
    return Buffer.from(file === 'LICENSE' ? 'License\n' : `# Guide\n\nnew ${spec.repository}\n`)
  }
  const results = await Promise.all(ids.map(id => refresh({ root, mode: 'update', chosen: [id], revision: next, fetchFile, log })))
  assert.deepEqual(results, [[], []])
  const pins = JSON.parse(read('vendor/skills.json'))
  for (const id of ids) {
    assert.equal(pins[id].revision, next, id)
    assert.match(read(`vendor/${id}/upstream/entry.md`), new RegExp(`new owner/${id}`))
  }
  assert.deepEqual(await refresh({ root, log }), [])
  put('vendor/.skills-refresh.lock', '')
  await assert.rejects(refresh({ root, mode: 'build', log, lock: { wait: 100 } }), /another refresh holds/)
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
  for (const id of ['emil-design-eng', 'gestures', 'mobile-native', 'interrupt-ui', 'break-ui']) {
    assert.equal(selectSkill(root, { ...opts, choice: id }).key, `prototype:${id}`)
    put(`fake-home/.agents/skills/${id}/SKILL.md`, '# Installed Emil guide\n')
    assert.equal(selectSkill(root, { ...opts, choice: id }).key, `host:${id}`)
    assert.equal(selectSkill(root, { ...opts, choice: `prototype:${id}` }).key, `prototype:${id}`)
  }
  put('.prototypes/skills.json', { designSkill: 'emil-design-eng', polishSkill: 'gestures' })
  assert.equal(selectSkill(root, { ...opts, workflow: 'design' }).key, 'host:emil-design-eng')
  assert.equal(selectSkill(root, { ...opts, workflow: 'polish' }).key, 'host:gestures')
  put('.codex/skills/gestures/SKILL.md', '# Second installed copy\n')
  assert.throws(() => selectSkill(root, { ...opts, choice: 'gestures' }), /ambiguous/)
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

test('a polish retry takes the copy over; a declined or empty audit discards the untouched copy and closes', t => {
  const { root, put, read } = fixture(t)
  const app = '.prototypes/_project'
  const folder = `${app}/src/protos/home`
  put(`${app}/session.json`, { id: 'owner', stack: 'react', url: 'http://localhost:5000/' })
  put(`${folder}/meta.ts`, 'export default ' + JSON.stringify({ title: 'Home', session: 'owner', owner: 'owner', picked: 'A', variants: { A: 'Original' } }))
  const source = 'export default function A() { return <main>Home</main> }\n'
  put(`${folder}/A.tsx`, source)
  const meta = () => JSON.parse(read(`${folder}/meta.ts`).split('export default ')[1])
  const building = () => JSON.parse(read(`${app}/session.json`)).building ?? {}
  const sent = receive({ comments: [{ route: 'home/A', text: 'Polish', action: 'unslop' }] }, join(root, app)).batch
  const ref = `${sent.id}/1`
  ok(cli(root, 'reviewer', 'inbox', '--ask'))
  // The first conversation makes the copy and leaves before answering; a second one retries the request.
  assert.match(ok(cli(root, 'first', 'polish', 'home/A', '--request', ref)), /copy home\/B/)
  assert.equal(meta().owner, 'first')
  assert.match(ok(cli(root, 'second', 'polish', 'home/A', '--request', ref)), /copy home\/B/)
  assert.equal(meta().owner, 'second')
  assert.equal(meta().session, 'owner')
  assert.deepEqual(Object.keys(meta().variants), ['A', 'B'])
  ok(cli(root, 'second', 'reply', ref, 'Audit ready', '--until', 'home/B'))
  assert.ok(building()['home/B'])
  // The user declines: the untouched copy goes, then the request closes.
  assert.match(ok(cli(root, 'second', 'polish', 'home/B', '--discard')), new RegExp(`discarded home/B\\. Close the request: proto reply ${ref}`))
  assert.equal(existsSync(join(root, folder, 'B.tsx')), false)
  assert.deepEqual(Object.keys(meta().variants), ['A'])
  assert.equal(meta().polishRequests?.B, undefined)
  assert.equal(building()['home/B'], undefined)
  ok(cli(root, 'second', 'reply', ref, 'Nothing to change; kept #1 as it is', '--done'))
  assert.equal(JSON.parse(read(`${app}/.proto/inbox/taken/${sent.id}/batch.json`)).comments[0].done, true)
  assert.equal(read(`${folder}/A.tsx`), source)
  // An edited copy, the source itself, or a variant that is not a polish copy is never discarded.
  assert.match(ok(cli(root, 'second', 'polish', 'home/A')), /copy home\/B/)
  put(`${folder}/B.tsx`, source.replace('Home', 'Polished'))
  assert.match(cli(root, 'second', 'polish', 'home/B', '--discard').stderr, /has been edited/)
  assert.match(cli(root, 'second', 'polish', 'home/A', '--discard').stderr, /not a polish copy/)
  assert.ok(existsSync(join(root, folder, 'B.tsx')))
})

test('legacy targeted Unslop requests on disk neither block nor disable whole-variant polish', async t => {
  const { root, put } = fixture(t)
  const app = join(root, '.prototypes/_project')
  // The page's status reads the inbox beside its own server.mjs, so load a copy that lives in the fixture app.
  mkdirSync(app, { recursive: true })
  for (const file of readdirSync(join(repo, 'app'))) if (/\.(?:mjs|json)$/.test(file)) copyFileSync(join(repo, 'app', file), join(app, file))
  put('.prototypes/_project/session.json', { id: 'owner', stack: 'react', url: 'http://localhost:5000/' })
  put('.prototypes/_project/src/protos/home/meta.ts', 'export default ' + JSON.stringify({ title: 'Home', session: 'owner', variants: { A: 'Original' } }))
  put('.prototypes/_project/src/protos/home/A.tsx', 'export default function A() { return <main>Home</main> }\n')
  // Written before whole-variant polish: an Unslop on highlighted words, taken and still open.
  const legacy = 'legacy-unslop'
  put(`.prototypes/_project/.proto/inbox/taken/${legacy}/batch.json`, {
    id: legacy, at: '2026-12-01T00:00:00.000Z',
    comments: [{ n: 1, route: 'home/A', text: 'Unslop this heading', action: 'unslop', target: { selector: 'h1', text: 'Home' }, images: [] }],
  })
  const { receive: send, inboxStatus } = await import(pathToFileURL(join(app, 'server.mjs')).href)
  const scoped = inboxStatus().batches.find(b => b.id === legacy).comments[0]
  assert.equal(scoped.scoped, true, 'the page does not read it as the variant\'s pending request')
  const fresh = send({ comments: [{ route: 'home/A', text: 'Polish', action: 'unslop' }] }, app).batch
  assert.notEqual(fresh.id, legacy)
  assert.equal(send({ comments: [{ route: 'home/A', text: 'Polish', action: 'unslop' }] }, app).batch.id, fresh.id)
  assert.match(ok(cli(root, 'reviewer', 'inbox', '--ask')), /legacy Unslop request on part of a variant/)
  assert.match(cli(root, 'reviewer', 'polish', 'home/A', '--request', `${legacy}/1`).stderr, /legacy targeted/)
  assert.match(ok(cli(root, 'reviewer', 'polish', 'home/A', '--request', `${fresh.id}/1`)), /copy home\/B/)
})

test('the weekly refresh opens a draft only after a maintainer opts in', () => {
  const workflow = readFileSync(join(repo, '.github/workflows/external-skills.yml'), 'utf8')
  const publish = workflow.split('- name: Publish reviewed refresh branch')[1].split('\n        shell:')[0]
  // A schedule payload has no repository object, so the scheduled arm must not compare against it.
  assert.match(publish, /\(github\.event_name == 'schedule' && vars\.SKILL_UPDATE_PUBLISH == 'true'\)\)/)
  assert.match(publish, /github\.event_name == 'workflow_dispatch' && inputs\.publish && github\.ref_name == github\.event\.repository\.default_branch\)/)
  assert.doesNotMatch(publish.replace(/\(github\.event_name == 'workflow_dispatch'[^)]*\)/, ''), /repository\.default_branch/)
  assert.match(workflow, /BASE_BRANCH: \$\{\{ github\.event\.repository\.default_branch \|\| github\.ref_name \}\}/)
  assert.match(publish, /steps\.refresh\.outputs\.status == '0'/)
  assert.match(workflow, /schedule:\n\s+- cron:/)
  assert.match(workflow, /GH_TOKEN: \$\{\{ secrets\.SKILL_UPDATE_TOKEN \}\}/)
  assert.match(workflow, /--draft/)
})

test('fast paths keep optional skill bodies out of discovery and ordinary edits', () => {
  const read = file => readFileSync(join(repo, file), 'utf8')
  const skill = read('SKILL.md')
  assert.match(skill, /Generic polish and cleanup follow normal edits/)
  assert.match(skill, /Load a design guide only for genuinely new directions after Current/)
  assert.match(skill, /Critic \+ Round 1[\s\S]*Round 2 \+ Finish/)
  assert.doesNotMatch(skill.slice(skill.indexOf('## Comments & Edits'), skill.indexOf('## New Prototype Flow')), /proto skill|proto polish/)
  assert.doesNotMatch(read('references/current-match.md').split('## 1.')[0], /frontend-design\.md|unslop/)
  const nativeEntries = readdirSync(join(repo, 'vendor'), { recursive: true }).filter(path => /(?:^|[\\/])skill\.md$/i.test(path))
  assert.deepEqual(nativeEntries, [], 'vendored inputs never register as separate host skills')
  const catalog = JSON.parse(read('app/skill-catalog.json'))
  const defaults = Object.values(JSON.parse(read('app/skill-defaults.json')))
  const interactionRoutes = skill.split('### Interaction guides')[1].split('\n---')[0]
  for (const id of ['emil-design-eng', 'gestures', 'mobile-native', 'interrupt-ui', 'break-ui']) {
    assert.ok(interactionRoutes.includes(catalog[id].entry))
    assert.ok(!defaults.includes(id), `${id} must be read only for its interaction trigger`)
  }
  for (const { entry } of Object.values(catalog)) {
    assert.doesNotMatch(read(entry), /^---\nname:/)
    assert.doesNotMatch(entry, /upstream|overrides|SKILL\.md/)
  }
})

test('inline sketches stay an opt-in fast path with host, contrast, and escalation guards', () => {
  const read = file => readFileSync(join(repo, file), 'utf8')
  const skill = read('SKILL.md')
  const inline = read('references/inline.md')
  assert.match(skill, /Quick inline sketch[\s\S]*references\/inline\.md/)
  assert.match(inline, /Host capability gate/i)
  assert.match(inline, /Default to the localhost app/i)
  assert.match(inline, /Never pair a host `?\*-foreground`? token with a solid colored fill/i)
  assert.match(inline, /Auto-promote immediately/i)
})
