// Instruction-only fixtures. The agent timing/quality cases in run.mjs still exercise whole workflows.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { runProto } from './fixtures.mjs'

export const SKILL_INPUT_CASES = [
  'inactive', 'catalog', 'large-catalog-inactive', 'current', 'default-design', 'design-once',
  'design-project', 'button-unslop', 'chat-unslop', 'alternate-polish',
]

const design = '# Editorial design\n\nUse a clear reading order, concise labels and stable focus states.\n'
const polish = '# Spacing review\n\nAudit spacing and visual rhythm. Keep content and product identity.\n'

export function skillInputFixture(root, project, id) {
  const candidate = existsSync(join(root, 'app/skill-catalog.json'))
  const catalog = candidate ? JSON.parse(readFileSync(join(root, 'app/skill-catalog.json'), 'utf8')) : {}
  project = realpathSync(project)
  root = realpathSync(root)
  const loaded = []
  const read = path => {
    loaded.push(path.startsWith(project) ? relative(project, path) : relative(root, path))
    return readFileSync(path, 'utf8')
  }
  const doc = file => read(join(root, file))
  const command = (...args) => {
    const result = runProto(args.concat('--project', project), { env: { PROTO_NO_UPDATE: '1' } })
    if (result.status !== 0) throw new Error(result.stderr || result.stdout)
    return result.stdout
  }
  const selection = (...args) => {
    const result = command('skill', ...args).trim()
    return read(result.slice(result.indexOf(': ') + 2))
  }
  const host = (id, text) => {
    const dir = join(project, '.agents', 'skills', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'SKILL.md'), text)
  }
  const configure = prefs => {
    const dir = join(project, '.prototypes')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'skills.json'), JSON.stringify(prefs))
  }
  let supported = true, parts = []
  if (id === 'catalog') {
    // Codex recursively discovers skill front matter. Show that baseline description separately.
    if (!candidate) {
      const source = doc('vendor/unslop/SKILL.md')
      parts = [source.split(/^---$/m)[1].trim()]
      loaded[0] += ' (front matter only)'
    } else {
      parts = [command('skill', '--list').trim()]
      loaded.push('proto skill --list (IDs and labels)')
    }
  }
  if (id === 'large-catalog-inactive') {
    Object.assign(catalog, Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`sample-${i}`, { entry: `vendor/sample-${i}/report.md`, label: `Sample ${i}` }])))
    writeFileSync(join(project, 'large-catalog.json'), JSON.stringify(catalog))
  }
  if (id === 'current') parts = [doc('references/current-match.md')]
  if (id === 'default-design') parts = candidate
    ? [selection('--for', 'design'), doc('references/design-qa.md')]
    : [doc('references/craft.md')]
  if (id === 'design-once' || id === 'design-project') {
    host('editorial', design)
    supported = candidate
    if (id === 'design-project') configure({ designSkill: 'host:editorial' })
    if (candidate) parts = [selection('--for', 'design', ...(id === 'design-once' ? ['--use', 'host:editorial'] : [])), doc('references/design-qa.md')]
  }
  if (id === 'button-unslop' || id === 'chat-unslop') {
    supported = id === 'button-unslop' || candidate
    if (supported) parts = candidate
      ? [doc('references/polish.md'), selection('--for', 'polish', '--use', 'prototype:unslop'), doc('vendor/unslop/references/signs.md')]
      : [doc('references/comments.md'), doc('vendor/unslop/SKILL.md'), doc('vendor/unslop/references/signs.md')]
  }
  if (id === 'alternate-polish') {
    host('spacing-review', polish)
    configure({ polishSkill: 'host:spacing-review' })
    supported = candidate
    if (candidate) parts = [doc('references/polish.md'), selection('--for', 'polish')]
  }
  return { supported, loaded, parts }
}
