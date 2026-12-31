// DESIGN.md and the component catalog (scripts/design-md.mjs, code-design.mjs, system.mjs): reading and
// writing the format, the code's tokens and where they differ, a theme that leaves the page alone, and
// the CLI from a first component to a shared file, with the project's git status clean until then.
import assert from 'node:assert/strict'
import child, { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { projectFile, runsElsewhere } from '../app/project-code.mjs'
import { aboutComponent, appOfFile, appsOf, codeTokens, findComponents, themeCss, tokenFiles } from '../scripts/code-design.mjs'
import { conflicts, docComponents, docTokens, entryText, frontMatter, mergeCatalog, rgba, sameValue, withEntries, withoutEntry } from '../scripts/design-md.mjs'
import { classOf, designLines, designOf, forget, importLine, record, writeTheme } from '../scripts/system.mjs'

const skill = dirname(dirname(fileURLToPath(import.meta.url)))
const made = []
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })
function project(files, { git = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'proto-design-'))
  made.push(dir)
  for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text) }
  if (git) { run(dir, 'git', 'init', '-q'); run(dir, 'git', 'add', '-A'); run(dir, 'git', '-c', 'user.name=Kestrel', '-c', 'user.email=kestrel@example.com', 'commit', '-qm', 'start') }
  return dir
}
const run = (cwd, bin, ...args) => { const r = spawnSync(bin, args, { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout }
const proto = (dir, args, { ok = true } = {}) => {
  const r = spawnSync(process.execPath, [join(skill, 'scripts', 'proto.mjs'), ...args, '--project', dir, '--session', 'checks'], { encoding: 'utf8', env: { ...process.env, HOME: join(dir, '.home'), USERPROFILE: join(dir, '.home'), PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1' } })
  assert.equal(r.status === 0, ok, `proto ${args.join(' ')}: ${r.stdout}${r.stderr}`)
  return r.stdout + r.stderr
}
const status = dir => run(dir, 'git', 'status', '--short', '--', '.', ':!.home')

const SELECT = 'type SelectProps = {\n  label: string\n  options: string[]\n  onChange?: (v: string) => void\n}\nexport function Select({ label, options }: SelectProps) { return <button aria-label={label}>{options[0]}</button> }\n'
const CSS = '@import "tailwindcss";\n@theme { --color-brand: #0f5e52; --radius-control: 10px; }\nbody { background: #221100; }\n'
const single = extra => project({ 'package.json': '{"name":"kestrel","dependencies":{"react":"^19.2.0"}}', 'src/ui/Select.tsx': SELECT, 'src/index.css': CSS, ...extra })

const DOC = `---
version: alpha
name: Kestrel
colors:
  primary: "#1A1C1E"
  brand: '#ff0000'
  accent: #b8422e
  dark:
    surface: "#10130E"
rounded:
  control: 0.625rem
  pill: 50%
spacing:
  gutter: clamp(1rem, 2vw, 2rem)
typography:
  body-md:
    fontFamily: Public Sans
    letterSpacing: normal
    lineHeight: 0
components:
  button-primary:
    backgroundColor: "{colors.primary}"
---

## Overview

Calm and dense.

## Components

Read each file before use.

- **Buttons** \u2192 \`@src/ui/Button.tsx\` \u2014 one primary action per screen
- **Select**: \`@src/ui/Select.tsx\`
  - Use: one choice from a short list
  - Prototypes: copied: needs a store

## Do's and Don'ts

- Don't mix corners
`

test('tokens: front matter, yaml blocks, references, and values the format\'s linter rejects', () => {
  const t = docTokens(DOC)
  assert.equal(t['colors.primary'], '#1A1C1E')
  assert.equal(t['colors.accent'], '#b8422e', 'an unquoted color is not a comment')
  assert.equal(t['colors.dark.surface'], '#10130E')
  assert.equal(t['rounded.pill'], '50%')
  assert.equal(t['spacing.gutter'], 'clamp(1rem, 2vw, 2rem)')
  assert.equal(t['typography.body-md.letterSpacing'], 'normal')
  assert.equal(t['components.button-primary.backgroundColor'], '#1A1C1E')
  assert.equal(docTokens('# Notes\n\n## Colors\n\n```yaml\ncolors:\n  ink: "#111"\n```\n')['colors.ink'], '#111')
  assert.deepEqual(docTokens('Our brand is green.\nNo tokens here.'), {})
})

test('components: our entries, the format\'s own example, and a path that leads out', () => {
  const list = docComponents(DOC, { base: '/p/apps/web', project: '/p' })
  assert.deepEqual(list.map(e => [e.name, e.file]), [['Buttons', 'apps/web/src/ui/Button.tsx'], ['Select', 'apps/web/src/ui/Select.tsx']])
  assert.equal(list[0].use, 'one primary action per screen')
  assert.deepEqual([list[1].how, list[1].why], ['copied', 'needs a store'])
  const [out] = docComponents('## Components\n\n- **Bad**: `@../../../etc/passwd.txt`\n', { base: '/p', project: '/p' })
  assert.equal(out.file, undefined)
  const entry = { name: 'Dialog', file: 'packages/ui/src/Dialog.tsx', export: 'Dialog', use: 'confirm', props: '`open`', how: 'imported', status: 'existing' }
  const text = entryText(entry, { base: '/p/apps/web', project: '/p' })
  assert.match(text, /^- \*\*Dialog\*\*: `packages\/ui\/src\/Dialog\.tsx`\n/, 'a file outside the app\'s folder is a plain path')
  assert.deepEqual(docComponents(`## Components\n${text}\n`, { base: '/p/apps/web', project: '/p' }), [entry])
  const atPaths = docComponents('## Components\n- **Modal**: `@src/app/@modal/Dialog.tsx`\n- **Scoped**: `packages/@acme/ui/Select.tsx`\n- **Email**: `support@example.com`\n', { base: '/p', project: '/p' })
  assert.deepEqual(atPaths.map(e => [e.name, e.file]), [['Modal', 'src/app/@modal/Dialog.tsx'], ['Scoped', 'packages/@acme/ui/Select.tsx'], ['Email', undefined]])
})

test('writing an entry leaves every other line as it was', () => {
  const at = { base: '/p', project: '/p' }, add = { name: 'Dialog', file: 'src/ui/Dialog.tsx', how: 'imported', status: 'existing' }
  const next = withEntries(DOC, [add], at)
  assert.equal(next.replace(`${entryText(add, at)}\n`, ''), DOC)
  assert.ok(next.indexOf('**Dialog**') < next.indexOf('Do\'s and Don\'ts'))
  assert.equal(withoutEntry(next, 'dialog'), DOC)
  const crlf = DOC.replace(/\n/g, '\r\n')
  assert.equal(withoutEntry(withEntries(crlf, [add], at), 'Dialog'), crlf, 'Windows line ends stay')
  const plain = 'Our own notes.\n\nButtons are green.\n'
  assert.ok(withEntries(plain, [add], at).startsWith(plain), 'a document in another format only gains a section')
  const again = withEntries(DOC, [{ name: 'select', file: 'src/ui/Pick.tsx' }], at)
  assert.equal(docComponents(again, at).length, 2, 'the same name is replaced, not repeated')
})

test('several documents read as one: local facts go over shared ones, a planned one never hides an existing one', () => {
  const list = mergeCatalog([
    { where: 'shared', components: [{ name: 'Select', file: 'a.tsx', use: 'one choice', how: 'copied' }] },
    { where: 'local', components: [{ name: 'select', copy: 'copies/Select.tsx' }, { name: 'Select', file: 'proto.tsx', status: 'planned' }, { name: 'Chart', file: 'proto.tsx', status: 'planned', from: 'home/B' }] },
  ])
  assert.deepEqual(list.map(e => [e.name, e.file, e.status, e.how, e.copy]), [['select', 'a.tsx', 'existing', 'copied', 'copies/Select.tsx'], ['Chart', 'proto.tsx', 'planned', 'imported', undefined]])
  const built = mergeCatalog([{ where: 'local', components: [{ name: 'Chart', file: 'proto.tsx', status: 'planned', from: 'home/B' }, { name: 'Chart', file: 'src/Chart.tsx' }] }])
  assert.deepEqual([built[0].status, built[0].file, built[0].from], ['existing', 'src/Chart.tsx', undefined])
})

test('the same value written differently is no conflict; a different one is a line', () => {
  for (const [k, a, b] of [['color', '#fff', 'white'], ['color', 'oklch(1 0 0)', '#ffffff'], ['color', 'hsl(0 100% 50%)', 'rgb(255 0 0)'], ['radius', '1rem', '16px'], ['radius', '0', '0px'], ['font', '"Public Sans", sans-serif', 'Public Sans']]) assert.ok(sameValue(k, a, b), `${a} is ${b}`)
  assert.ok(!sameValue('color', '#0f5e52', '#0f5e62'))
  const dir = single({ 'DESIGN.md': DOC }), tokens = codeTokens(dir, '')
  const said = conflicts({ text: DOC, label: 'DESIGN.md', tokens, components: docComponents(DOC, { base: dir, project: dir }), exists: f => existsSync(join(dir, f)) })
  assert.equal(said.length, 2, said.join('\n'))
  assert.match(said[0], /^colors\.brand is #ff0000 in DESIGN\.md and #0f5e52 in the code \(--color-brand, src\/index\.css\)/)
  assert.match(said[1], /^Buttons is src\/ui\/Button\.tsx in DESIGN\.md, and that file is gone/)
})

test('apps: one package is one app; in a monorepo a library belongs to the apps that use it', () => {
  assert.deepEqual(appsOf(single({})), [''])
  const dir = project({
    'package.json': '{"name":"mono"}', 'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n  - packages/*\n',
    'apps/web/package.json': '{"name":"web","dependencies":{"react":"1","@kestrel/ui":"workspace:*"}}', 'apps/admin/package.json': '{"name":"admin","dependencies":{"vue":"1"}}',
    'apps/api/package.json': '{"name":"api","dependencies":{"hono":"1"}}', 'packages/ui/package.json': '{"name":"@kestrel/ui","peerDependencies":{"react":"1"}}',
    'packages/ui/src/select/index.tsx': 'function Root() {}\nexport { Root as Select }\n', 'apps/admin/src/Dropdown.vue': '<template><b /></template>', 'apps/web/src/Home.tsx': 'export default function Home() { return null }',
  })
  const apps = appsOf(dir)
  assert.deepEqual(apps, ['apps/admin', 'apps/web'])
  assert.equal(appOfFile(apps, 'apps/web/src/x.tsx'), 'apps/web')
  assert.equal(appOfFile(apps, 'packages/ui/src/x.tsx'), null)
  assert.deepEqual(findComponents(dir, 'apps/web', 'dropdowns').map(c => [c.name, c.file]), [['Select', 'packages/ui/src/select/index.tsx']], 'another app\'s component is not offered')
  assert.match(proto(dir, ['system'], { ok: false }), /--app apps\/admin \| --app apps\/web/)
})

test('a monorepo is not listed again for every app: design documents by name, styles once and in the app only', t => {
  const app = n => ({ [`apps/${n}/package.json`]: `{"name":"${n}","dependencies":{"react":"1"}}` })
  const doc = name => `## Components\n\n- **${name}**: \`@src/x.tsx\`\n`
  const files = { 'package.json': '{"workspaces":["apps/*"]}', '.gitignore': 'ui-kit.md\n', ...app('web'), ...app('admin'), ...app('[id]') }
  const dir = project(files), asked = [], real = child.spawnSync
  t.mock.method(child, 'spawnSync', (bin, args, ...rest) => { if (args.includes('ls-files')) asked.push(args.slice(args.indexOf('--') + 1)); return real(bin, args, ...rest) })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  designLines(dir)
  assert.deepEqual(asked, [], 'no such document anywhere: git has nothing to say')
  const put = (f, text) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text) }
  put('apps/web/src/index.css', ':root { --color-brand: #0f5e52; }')
  put('apps/web/src/_more.scss', '$accent: #aa3311;\n')
  put('apps/[id]/src/index.css', ':root { --color-paper: #ffffff; }')
  put('apps/admin/src/theme.ts', 'export const colors = { brand: "#112233" }')
  const listed = (app, n) => { asked.length = 0; const out = tokenFiles(dir, app); assert.equal(asked.length, n); assert.ok(asked.flat().every(p => p.startsWith('apps/'))); return out }
  assert.deepEqual(listed('apps/web', 1), ['apps/web/src/index.css', 'apps/web/src/_more.scss'])
  assert.deepEqual(listed('apps/[id]', 1), ['apps/[id]/src/index.css'], 'a folder named like a pattern')
  assert.deepEqual(listed('apps/admin', 2), ['apps/admin/src/theme.ts'])

  // Git still decides: new and renamed documents count, ignored ones and another repository's don't.
  const labels = app => designOf(dir, app).docs.map(d => d.label)
  put('docs/style-guide.md', doc('Shared'))
  put('ui-kit.md', doc('Ignored'))
  put('notes.md', doc('Notes'))
  put('apps/web/Styling.md', doc('Own'))
  put('apps/web/design/design-guide.md', doc('Nested'))
  put('apps/admin/docs/styling.md', doc('Elsewhere'))
  run(join(dir, 'apps/admin/docs'), 'git', 'init', '-q')
  assert.deepEqual(labels('apps/web'), ['docs/style-guide.md', 'apps/web/Styling.md', 'apps/web/design/design-guide.md'])
  assert.deepEqual(labels('apps/admin'), ['docs/style-guide.md'])
  run(dir, 'git', 'add', 'docs')
  renameSync(join(dir, 'docs/style-guide.md'), join(dir, 'docs/ui-guide.md'))
  assert.deepEqual(labels(''), ['docs/ui-guide.md'])
  const plain = project({ ...files, 'docs/styling.md': doc('Plain'), 'dist/styling.md': doc('Built') }, { git: false })
  assert.deepEqual(designOf(plain, 'apps/web').docs.map(d => d.label), ['docs/styling.md'], 'and without git')
})

test('tokens in the code: var() followed, dark ones apart, a theme written in JS', () => {
  const dir = project({ 'package.json': '{}', 'app/globals.css': '@import "tailwindcss";\n@import "./tokens.css";\n@theme inline { --color-primary: var(--primary); --color-card: var(--surface); --radius-lg: var(--radius); }\n:root { --primary: #234567; --surface: #ffffff; }\n.dark { --primary: oklch(1 0 0); --surface: #111111; }\n', 'app/tokens.css': ':root { --primary: #123456; --radius: 0.5rem; }' })
  assert.deepEqual(tokenFiles(dir, ''), ['app/globals.css'])
  const t = codeTokens(dir, ''), of = (kind, name, dark = false) => t.find(x => x.kind === kind && x.name === name && x.dark === dark)?.value
  assert.deepEqual([of('color', 'primary'), of('color', 'primary', true), of('color', 'card'), of('color', 'card', true), of('radius', 'lg')], ['#234567', 'oklch(1 0 0)', '#ffffff', '#111111', '0.5rem'])
  const native = project({ 'package.json': '{"dependencies":{"react-native":"1"}}', 'src/theme.ts': 'export const theme = {\n  // the brand\n  colors: { brand: \'#0f5e52\', dark: { surface: "#111111" } },\n  spacing: { md: 16 },\n}\n' })
  assert.deepEqual(codeTokens(native, '').map(x => [x.kind, x.name, x.dark, x.value]), [['color', 'brand', false, '#0f5e52'], ['color', 'surface', true, '#111111'], ['spacing', 'md', false, '16px']])
})

test('a theme brings the tokens and leaves the page around the designs alone', () => {
  const dir = project({ 'package.json': '{}', 'src/app.css': `@import "tailwindcss";
@import "missing-pkg/x.css";
@plugin "@tailwindcss/typography";
@custom-variant dark (&:is(.dark *));
@theme { --color-*: initial; --color-brand: #0f5e52; --font-sans: Inter; --breakpoint-sm: 30rem; }
@theme inline { --radius-lg: var(--radius); --color-card: var(--card); }
:root { --radius: 10px; --card: #fff; --proto-focus: red; }
.dark { --card: #111; }
@media (prefers-color-scheme: dark) { :root { --glow: 1; } }
@layer base { * { border-color: red; } body { background: black; color: white; font-family: Inter; min-height: 100vh; } button, .btn { text-transform: uppercase; } .dark body { background: #050505; } .dark button { color: yellow; } .dark * { outline: none; } }
@font-face { font-family: K; src: url("./k.woff2"); }
` })
  const { css, notes } = themeCss({ project: dir, files: ['src/app.css'], dir: join(dir, '.prototypes', '_project', 'src'), cls: 'app', defaults: new Set(['--font-sans', '--radius-lg', '--breakpoint-sm']) })
  const at = css.lastIndexOf('@layer base'), base = css.slice(at), page = css.slice(0, at)
  assert.match(page, /@theme \{\n {2}--color-brand: #0f5e52;\n\}/)
  assert.match(page, /@theme inline \{\n {2}--color-card: var\(--card\);\n\}/)
  assert.match(page, /:root \{ --radius: 10px; --card: #fff; \}/)
  assert.match(page, /\.dark \{ --card: #111; \}/)
  assert.match(page, /\.dark \{ --glow: 1; \}/, 'the page\'s dark mode is a class')
  assert.match(page, /@layer base \{\n\.btn \{ text-transform: uppercase; \}\n\}/, 'a class stays under the utilities')
  assert.match(page, /url\("\.\.\/\.\.\/\.\.\/src\/k\.woff2"\)/)
  for (const no of ['--font-sans', '--radius-lg', '--proto-focus', '--breakpoint-sm', 'initial', 'tailwindcss', '@plugin', 'custom-variant', 'body {', '.dark button', '.dark *']) assert.ok(!page.includes(no), `${no} would reach the page`)
  for (const line of base.split('\n').slice(1).filter(l => l.includes('{'))) assert.match(line, /^(?:\.dark )?:where\(\.app[,)]/, line)
  assert.match(base, /--font-sans: Inter;/)
  assert.ok(!base.includes('100vh'))
  assert.equal(notes.length, 4, notes.join('\n'))
})

test('numeric spacing keeps the Tailwind scale outside a design, including inline tokens', () => {
  const dir = project({ 'theme.css': `
@theme { --spacing-8: 11px; --spacing-1_5: 3px; --spacing-card: 19px; }
@theme inline { --spacing-12: var(--tall); }
:root { --tall: 17px; --spacing-4: 9px; }
.dark { --spacing-8: 13px; }
` })
  const { css, hasBase } = themeCss({ project: dir, files: ['theme.css'], dir, cls: 'app', defaults: new Set(['--spacing']) })
  const [page, design] = css.split('@layer base')
  assert.ok(hasBase)
  assert.match(page, /--spacing-card: 19px;/)
  assert.ok(page.includes('--spacing-1_5: calc(var(--spacing) * 1.5);'))
  assert.match(design, /--spacing-1_5: 3px;/)
  for (const n of [8, 12]) assert.ok(page.includes(`--spacing-${n}: calc(var(--spacing) * ${n});`))
  assert.doesNotMatch(page, /--spacing-\d+: (?:\d|var)/)
  assert.match(design, /--spacing-8: 11px;/)
  assert.match(design, /--spacing-12: var\(--tall\);/)
  assert.match(design, /--spacing-4: 9px;/)
  assert.match(design, /\.dark :where\(\.app, .*--spacing-8: 13px;/)
})

test('what can\'t run in a prototype is read off a component\'s imports', () => {
  assert.deepEqual(runsElsewhere("'use client'\nimport Link from 'next/link'\nimport type { X } from 'next/types'\nimport { type Y, type Z } from 'next/navigation'\n// import fs from 'fs'\nconst x = 1 // copied from 'next/image'\nexport const Help = () => <span>Switch from 'http' to 'https'</span>"), ['needs the Next.js runtime (next/link)'])
  assert.deepEqual(runsElsewhere("import { View } from 'react-native'"), ['needs React Native (react-native)'])
  assert.deepEqual(runsElsewhere("'use server'\nexport async function save() {}"), ['is a server action (use server)'])
  assert.deepEqual(runsElsewhere("import { a } from '@/lib/fs'\nimport path from './path'\nif (process.env.NODE_ENV) {}"), [])
})

test('projectFile blocks traversal, relative ids, and appDir escapes; theme re-run updates tokens-only CSS', async () => {
  const dir = single({ 'src/tokens.css': '@import "tailwindcss";\n@theme { --color-brand: #0f5e52; }\n', 'src/ui/OTP.tsx': 'const OTPInput = () => null\nexport { OTPInput }\n' })
  const appDir = join(dir, '.prototypes', '_project')
  const isProject = projectFile({ root: dir, appDir })
  assert.equal(isProject(join(dir, 'src/ui/Select.tsx')), true)
  assert.equal(isProject(`${dir}/../../outside.mjs`), false)
  assert.equal(isProject(`${dir}/src/../.prototypes/_project/server.mjs`), false)
  assert.equal(isProject('relative/path.ts'), false)
  assert.deepEqual(aboutComponent(join(dir, 'src/ui/OTP.tsx')).exports.map(e => e.name), ['OTPInput'])
  assert.notEqual(classOf('apps/web'), classOf('packages/marketing/web'))

  // Re-running writeTheme on a tokens-only stylesheet (no base/element rules) overwrites whole rather than scoping.
  mkdirSync(join(appDir, 'src'), { recursive: true })
  mkdirSync(join(appDir, 'node_modules', 'tailwindcss'), { recursive: true })
  writeFileSync(join(appDir, 'node_modules', 'tailwindcss', 'theme.css'), '@theme {\n  --font-sans: sans-serif;\n}\n')
  writeFileSync(join(appDir, 'src', 'theme.css'), readFileSync(join(skill, 'app', 'src', 'theme.css'), 'utf8'))
  const first = await writeTheme({ project: dir, app: '', dir: appDir, files: ['src/tokens.css'] })
  assert.ok(first.ok && !first.hasBase && !first.scope)
  writeFileSync(join(dir, 'src/tokens.css'), '@import "tailwindcss";\n@theme { --color-brand: #112233; }\n')
  const second = await writeTheme({ project: dir, app: '', dir: appDir, files: ['src/tokens.css'] })
  assert.ok(second.ok && !second.scope)
  const themeText = readFileSync(join(appDir, 'src', 'theme.css'), 'utf8')
  assert.match(themeText, /--color-brand: #112233;/)
  assert.ok(!themeText.includes('#0f5e52') && !themeText.includes('[data-proto-theme='))

  // proto system runs without --session too, and share handles CRLF and a missing local marker comment.
  const noSession = spawnSync(process.execPath, [join(skill, 'scripts', 'proto.mjs'), 'system', '--project', dir], { encoding: 'utf8', env: { ...process.env, HOME: join(dir, '.home'), USERPROFILE: join(dir, '.home'), PROTO_SESSION_ID: '', CODEX_THREAD_ID: '', CLAUDE_CODE_SESSION_ID: '', CLAUDE_SESSION_ID: '', PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1' } })
  assert.equal(noSession.status, 0, noSession.stderr)
  proto(dir, ['system', 'add', 'Select', '--file', 'src/ui/Select.tsx', '--use', 'pick one'])
  const local = join(dir, '.prototypes', '_design', 'DESIGN.md')
  writeFileSync(local, readFileSync(local, 'utf8').replace(/<!-- local[\s\S]*?-->\n*/, '').replace(/\n/g, '\r\n'))
  proto(dir, ['system', 'share', '--yes'])
  const shared = readFileSync(join(dir, 'DESIGN.md'), 'utf8')
  assert.equal((shared.match(/^---$/gm) || []).length, 2, 'single YAML front matter even from CRLF local doc')
  assert.ok(!readFileSync(local, 'utf8').includes('**Select**'), 'shared entry removed from local even without marker comment')
})

test('CLI: found once, then in the catalog; the repository is untouched until the user agrees', () => {
  const dir = single({})
  proto(dir, ['up', '--no-serve'])
  assert.match(proto(dir, ['system', 'find', 'dropdown']), /Select: src\/ui\/Select\.tsx[\s\S]*props: label, options, onChange[\s\S]*proto system add Select/)
  const said = proto(dir, ['system', 'add', 'Select', '--file', 'src/ui/Select.tsx', '--use', 'one choice from a short list'])
  assert.match(said, /import \{ Select \} from '@project\/src\/ui\/Select'/)
  const again = proto(dir, ['system', 'find', 'dropdown'])
  assert.match(again, /^in the catalog, use it as it is/)
  assert.ok(!again.includes('in the code'))
  assert.match(proto(dir, ['add', 'orders', '--variants', 'A:One']), /components Select\. Read it first: proto system/)
  assert.equal(status(dir), '', 'nothing shows in git status')
  assert.match(proto(dir, ['system', 'share']), /DESIGN\.md would be created[\s\S]*brand: "#0f5e52"[\s\S]*ask the user first/)
  assert.equal(status(dir), '', 'showing the change writes nothing')
  proto(dir, ['system', 'share', '--yes'])
  assert.equal(status(dir), '?? DESIGN.md\n', 'written, not committed')
  assert.match(proto(dir, ['system', 'share']), /nothing new to share/)
  const design = designOf(dir, '')
  assert.deepEqual(design.components.map(e => [e.name, e.file, e.in]), [['Select', 'src/ui/Select.tsx', ['shared']]])
  assert.deepEqual(conflicts({ text: readFileSync(join(dir, 'DESIGN.md'), 'utf8'), label: 'DESIGN.md', tokens: codeTokens(dir, ''), components: [], exists: () => true }), [], 'what it writes agrees with the code')
})

test('CLI: the team\'s DESIGN.md is read, its differences are said, and it stays as it was', () => {
  const dir = single({ 'DESIGN.md': DOC })
  proto(dir, ['up', '--no-serve'])
  assert.match(proto(dir, ['system']), /colors\.brand is #ff0000 in DESIGN\.md and #0f5e52 in the code/)
  writeFileSync(join(dir, 'src', 'ui', 'Dialog.tsx'), 'export default function Dialog() { return null }\n')
  run(dir, 'git', 'add', '-A', '--', 'src')
  run(dir, 'git', '-c', 'user.name=K', '-c', 'user.email=k@example.com', 'commit', '-qm', 'dialog')
  assert.match(proto(dir, ['system', 'add', 'Dialog', '--file', 'src/ui/Dialog.tsx', '--use', 'confirm']), /import Dialog from '@project\/src\/ui\/Dialog'[\s\S]*worth offering once/)
  assert.ok(!proto(dir, ['system']).includes('worth offering'), 'offered once')
  assert.equal(readFileSync(join(dir, 'DESIGN.md'), 'utf8'), DOC)
  assert.equal(status(dir), '')
  proto(dir, ['system', 'share', '--yes'])
  const next = readFileSync(join(dir, 'DESIGN.md'), 'utf8')
  assert.equal(withoutEntry(next, 'Dialog'), DOC, 'only the entry was added')
})

test('CLI: a component that can\'t be imported asks for one copy, linked to its source', () => {
  const dir = single({ 'src/ui/NavMenu.tsx': "import Link from 'next/link'\nexport function NavMenu() { return <Link href=\"/\">Home</Link> }\n" })
  proto(dir, ['up', '--no-serve'])
  assert.match(proto(dir, ['system', 'add', 'NavMenu', '--file', 'src/ui/NavMenu.tsx', '--use', 'sections']), /can't be imported here:[\s\S]*needs the Next\.js runtime/)
  assert.deepEqual(designOf(dir, '').components, [], 'not listed before there is something to use')
  proto(dir, ['system', 'add', 'NavMenu', '--file', 'src/ui/NavMenu.tsx', '--copied'], { ok: false })
  mkdirSync(join(dir, '.prototypes', '_design', 'copies'), { recursive: true })
  writeFileSync(join(dir, '.prototypes', '_design', 'copies', 'NavMenu.tsx'), 'export function NavMenu() { return <a>Home</a> }\n')
  assert.match(proto(dir, ['system', 'add', 'NavMenu', '--file', 'src/ui/NavMenu.tsx', '--use', 'sections', '--copied']), /import \{ NavMenu \} from '@project\/\.prototypes\/_design\/copies\/NavMenu'/)
  const [e] = designOf(dir, '').components
  assert.deepEqual([e.file, e.how, e.copy], ['src/ui/NavMenu.tsx', 'copied', 'copies/NavMenu.tsx'])
  assert.match(e.why, /Next\.js/)
  proto(dir, ['system', 'share', '--yes'])
  assert.ok(!readFileSync(join(dir, 'DESIGN.md'), 'utf8').includes('copies/'), 'a teammate has no copy')
  assert.equal(designOf(dir, '').components[0].copy, 'copies/NavMenu.tsx', 'this machine still does')
})

test('a prototype\'s own component can wait in the catalog as planned: usable here, never shared', () => {
  const dir = single({}), file = '.prototypes/_project/src/protos/home/Chart.tsx'
  proto(dir, ['up', '--no-serve'])
  mkdirSync(join(dir, dirname(file)), { recursive: true })
  writeFileSync(join(dir, file), 'export function Chart() { return null }\n')
  record(dir, '', { name: 'Chart', file, export: 'Chart', status: 'planned', from: 'home/B' })
  const [e] = designOf(dir, '').components
  assert.deepEqual([e.status, e.from], ['planned', 'home/B'])
  assert.equal(importLine(e, { project: dir, app: '' }), "import { Chart } from '@project/.prototypes/_project/src/protos/home/Chart'")
  proto(dir, ['system', 'add', 'Select', '--file', 'src/ui/Select.tsx'])
  proto(dir, ['system', 'share', '--yes'])
  assert.ok(!readFileSync(join(dir, 'DESIGN.md'), 'utf8').includes('Chart'))
  assert.deepEqual(designOf(dir, '').components.map(c => [c.name, c.status]), [['Select', 'existing'], ['Chart', 'planned']])
  record(dir, '', { name: 'Chart', file: 'src/ui/Select.tsx', status: 'existing' })
  assert.equal(designOf(dir, '').components.find(c => c.name === 'Chart').status, 'existing')
  assert.ok(forget(dir, '', 'Chart') && !forget(dir, '', 'Chart'))
})

test('CLI: an old kit\'s text is carried over once, and the old file stays', () => {
  const dir = single({}), kit = join(dir, '.prototypes', '_kits', 'main')
  proto(dir, ['up', '--no-serve'])
  mkdirSync(kit, { recursive: true })
  const old = '# Design kit: main\n\n## The product\n\n- What it is, its language and direction:\n- Dense, for traders. Ink is never pure black.\n\n## Icons, fonts and assets\n\n- Where fonts and images are imported from, and any stand-ins:\n\n## Traps\n\n- The header is 57px, not 56.\n'
  writeFileSync(join(kit, 'design-system.md'), old)
  writeFileSync(join(kit, 'theme.css'), '@theme { --color-brand: #0f5e52; }\n')
  mkdirSync(join(kit, 'parts'))
  writeFileSync(join(kit, 'kit.json'), JSON.stringify({ name: 'main', stack: 'react', savedAt: '2026-01-01T00:00:00Z', from: 'x', kind: 'web', parts: [], packages: {}, sources: {}, screens: {} }))
  assert.match(proto(dir, ['kit']), /its design-system\.md is now in \.prototypes\/_design\/DESIGN\.md/)
  const doc = readFileSync(join(dir, '.prototypes', '_design', 'DESIGN.md'), 'utf8')
  assert.match(doc, /## From the design kit "main"\n\n### The product\n\n- Dense, for traders\. Ink is never pure black\.\n\n### Traps\n\n- The header is 57px, not 56\./)
  assert.ok(!doc.includes('stand-ins') && !doc.includes('### Icons'), 'unfilled prompts are not carried')
  proto(dir, ['system'])
  assert.equal(readFileSync(join(dir, '.prototypes', '_design', 'DESIGN.md'), 'utf8'), doc, 'carried once')
  assert.equal(readFileSync(join(kit, 'design-system.md'), 'utf8'), old)
  assert.match(proto(dir, ['add', 'next', '--variants', 'A:One', '--kit']), /on kit main: theme\.css/)
  proto(dir, ['system', 'add', 'Select', '--file', 'src/ui/Select.tsx'])
  proto(dir, ['system', 'share', '--yes'])
  assert.ok(!readFileSync(join(dir, 'DESIGN.md'), 'utf8').includes('57px'), 'a kit\'s notes are about files only this machine has')
  assert.ok(readFileSync(join(dir, '.prototypes', '_design', 'DESIGN.md'), 'utf8').includes('57px'))
  assert.equal(status(dir), '?? DESIGN.md\n')
})

test('front matter holds only values the format takes', () => {
  const text = frontMatter('Kestrel', [{ kind: 'color', name: 'brand', value: '#0f5e52' }, { kind: 'color', name: 'dark', value: '#222222' }, { kind: 'spacing', name: 'zero', value: '0' }, { kind: 'text', name: 'hero', value: 'clamp(1rem, 2vw, 3rem)' }, { kind: 'radius', name: 'pill', value: '50%' }, { kind: 'color', name: 'surface', value: '#111', dark: true }])
  assert.deepEqual(docTokens(text), { 'colors.brand': '#0f5e52', 'colors.dark.surface': '#111' })
  assert.equal(docTokens('---\ntypography:\n  body:\n    fontFamily: "Public Sans", sans-serif\n---\n')['typography.body.fontFamily'], '"Public Sans", sans-serif')
  assert.deepEqual(docTokens('```yaml\ncolors:\n  a: "#111"\n```\n```yaml\ncolors:\n  b: "#222"\n```\n'), { 'colors.a': '#111', 'colors.b': '#222' })
  assert.deepEqual(rgba('hsl(-60 100% 50%)')?.map(Math.round), [255, 0, 255, 1])
})

test('auto-discovery finds Tailwind 3 config, SCSS tokens, separate CSS token files, and non-DESIGN.md docs', async () => {
  // 1. Tailwind 3 config + separate CSS token file imported from JS (not via @import)
  const tw3 = project({
    'package.json': '{"name":"kestrel-tw3","dependencies":{"react":"^18.3.0","tailwindcss":"^3.4.0"}}',
    'src/global.css': '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n',
    'src/tokens.css': ':root { --color-paper: #f6f4ee; }\n',
    'tailwind.config.ts': `export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { brand: { DEFAULT: '#0f5e52', soft: '#d8ebe6' } },
      borderRadius: { control: '10px' },
      fontFamily: { sans: ['Inter', 'sans-serif'], display: ['"Plus Jakarta Sans"', 'sans-serif'] },
    },
  },
  plugins: [],
}\n`,
  })
  assert.deepEqual(tokenFiles(tw3, ''), ['src/tokens.css', 'src/global.css', 'tailwind.config.ts'])
  const t3 = codeTokens(tw3, ''), find3 = (k, n) => t3.find(x => x.kind === k && x.name === n)?.value
  assert.equal(find3('color', 'paper'), '#f6f4ee')
  assert.equal(find3('color', 'brand'), '#0f5e52')
  assert.equal(find3('color', 'brand-soft'), '#d8ebe6')
  assert.equal(find3('radius', 'control'), '10px')
  assert.equal(find3('font', 'sans'), 'Inter, sans-serif')
  const built3 = themeCss({ project: tw3, files: tokenFiles(tw3, ''), dir: join(tw3, '.prototypes', '_project', 'src'), cls: 'app', defaults: new Set(['--font-sans']) })
  assert.match(built3.css, /--color-brand: #0f5e52;/)
  assert.match(built3.css, /--color-paper: #f6f4ee;/)
  assert.match(built3.css, /:where\(\.app,.*--font-sans: Inter, sans-serif;/)
  assert.ok(!built3.notes.some(n => n.includes('tailwind.config')), 'no missing-config note when tailwind.config was read')

  // 2. SCSS variables + CSS custom properties
  const scss = project({
    'package.json': '{"name":"kestrel-scss","dependencies":{"react":"^19.0.0"}}',
    'src/styles/_tokens.scss': '$brand: #0f5e52 !default;\n$accent: $brand;\n$surface-dark: #111111;\n$radius-control: 10px;\n:root { --color-ink: #1a1c1e; }\n',
  })
  assert.deepEqual(tokenFiles(scss, ''), ['src/styles/_tokens.scss'])
  const ts = codeTokens(scss, ''), findS = (k, n, d = false) => ts.find(x => x.kind === k && x.name === n && !!x.dark === d)?.value
  assert.equal(findS('color', 'brand'), '#0f5e52')
  assert.equal(findS('color', 'accent'), '#0f5e52')
  assert.equal(findS('color', 'surface', true), '#111111')
  assert.equal(findS('radius', 'control'), '10px')
  assert.equal(findS('color', 'ink'), '#1a1c1e')
  const builtS = themeCss({ project: scss, files: tokenFiles(scss, ''), dir: join(scss, '.prototypes', '_project', 'src'), cls: 'app', defaults: new Set() })
  assert.match(builtS.css, /--color-brand: #0f5e52;/)
  assert.match(builtS.css, /\.dark \{ --color-surface: #111111; \}/)

  // 3. Existing design doc under another name/folder (docs/design-system.md): read automatically, untouched by share
  const altDoc = '# Design System\n\nUse calm teal accents.\n\n## Components\n\n- **Select**: `@src/ui/Select.tsx`\n  - Use: pick one\n'
  const other = single({ 'docs/design-system.md': altDoc })
  const d = designOf(other, '')
  assert.equal(d.docs[0].label, 'docs/design-system.md')
  assert.equal(d.components[0].name, 'Select')
  assert.match(proto(other, ['system']), /read for its intent and rules: docs\/design-system\.md/)
  writeFileSync(join(other, 'src', 'ui', 'Dialog.tsx'), 'export function Dialog() { return null }\n')
  proto(other, ['system', 'add', 'Dialog', '--file', 'src/ui/Dialog.tsx', '--use', 'confirm'])
  proto(other, ['system', 'share', '--yes'])
  assert.equal(readFileSync(join(other, 'docs', 'design-system.md'), 'utf8'), altDoc, 'existing non-DESIGN.md doc is never mutated')
  assert.match(readFileSync(join(other, 'DESIGN.md'), 'utf8'), /\*\*Dialog\*\*/)
})
