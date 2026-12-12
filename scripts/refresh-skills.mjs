// Maintainer command. Runtime consumes only the generated catalog and selected effective files.
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adaptMarkdown, markdownAnchors, markdownLinks } from './skill-sections.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const registry = 'vendor/skills.json'
const catalog = 'app/skill-catalog.json'
const entry = 'entry.md'
const json = value => JSON.stringify(value, null, 2) + '\n'
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const safePath = path => typeof path === 'string' && !isAbsolute(path) && !path.includes('\\') && !path.split('/').some(part => !part || part === '.' || part === '..')
const asText = value => value.toString('utf8')

function registration(id, spec) {
  if (!idPattern.test(id) || !/^[\w.-]+\/[\w.-]+$/.test(spec.repository) || !/^[0-9a-f]{40}$/.test(spec.revision)
    || (spec.directory !== '.' && !safePath(spec.directory)) || !safePath(spec.entry) || !spec.entry.endsWith('.md')
    || (spec.entry !== `references/${id}.md` && !spec.entry.startsWith(`vendor/${id}/`))
    || posix.basename(spec.entry).toLowerCase() === 'skill.md' || spec.entry.includes('/upstream/')
    || typeof spec.label !== 'string' || !spec.label.trim() || /[\r\n]/.test(spec.label)
    || (spec.preferInstalled !== undefined && typeof spec.preferInstalled !== 'boolean')) throw new Error(`${id}: invalid registration`)
  const license = posix.normalize(posix.join(spec.directory, spec.license))
  if (!safePath(license)) throw new Error(`${id}: invalid upstream license path`)
  const localLicense = posix.basename(license)
  const files = [entry, ...spec.files]
  if (files.some(file => !safePath(file) || posix.basename(file).toLowerCase() === 'skill.md') || new Set(files).size !== files.length) throw new Error(`${id}: invalid or repeated source file`)
  const base = `vendor/${id}`
  const sources = new Map(files.map(file => [file, {
    raw: posix.join(spec.directory, file === entry ? 'SKILL.md' : file),
    local: file.endsWith('.md') ? `${base}/upstream/${file}` : `${base}/${file}`,
    output: file === entry ? spec.entry : posix.join(posix.dirname(spec.entry), file),
  }]))
  if (sources.has(localLicense)) throw new Error(`${id}: include the license only in license`)
  sources.set(localLicense, { raw: license, local: `${base}/${localLicense}`, output: `${base}/${localLicense}`, license: true })
  return sources
}

function render(id, spec, sources, bytes, read) {
  const result = new Map(), docs = new Map()
  for (const { file, heading, override } of spec.edits) {
    if (!sources.has(file) || !file.endsWith('.md') || !Array.isArray(heading) || !heading.length || heading.some(h => typeof h !== 'string' || !h)
      || (override !== undefined && !safePath(override))) throw new Error(`${id}: invalid section selector for ${file}`)
  }
  for (const [file, { output, license }] of sources) {
    const input = bytes.get(file)
    if (!file.endsWith('.md') || license) { result.set(output, input); continue }
    const effective = adaptMarkdown(asText(input), spec.edits.filter(e => e.file === file), file, name => asText(read(`vendor/overrides/${id}/${name}`)))
    if (!effective.trim()) throw new Error(`${file}: effective document is empty`)
    docs.set(output, effective)
    result.set(output, Buffer.from(effective))
  }
  for (const [file, strings] of Object.entries(spec.required ?? {})) {
    const text = docs.get(sources.get(file)?.output)
    for (const rule of strings) if (!text?.includes(rule)) throw new Error(`${file}: mandatory guidance missing: ${rule}`)
  }
  for (const [file, body] of docs) {
    for (const instruction of spec.forbidden ?? []) if (body.includes(instruction)) throw new Error(`${file}: ignored instruction is still present: ${instruction}`)
    for (const link of markdownLinks(body)) {
      if (/^(?:[a-z][\w+.-]*:|\/)/i.test(link)) {
        const rawUpstream = link.includes(`github.com/${spec.repository}/blob/`) || link.includes(`raw.githubusercontent.com/${spec.repository}/`)
        if (rawUpstream && /(?:\/SKILL\.md|\/references\/[^#?]+\.md)(?:[?#]|$)/i.test(link)) {
          throw new Error(`${file}: link bypasses effective guidance: ${link}`)
        }
        continue
      }
      const [href, anchor] = link.split('#', 2)
      const target = href ? posix.normalize(posix.join(posix.dirname(file), decodeURIComponent(href))) : file
      if (!result.has(target) || (anchor && docs.has(target) && !markdownAnchors(docs.get(target)).has(decodeURIComponent(anchor)))) {
        throw new Error(`${file}: link to missing effective material: ${link}`)
      }
    }
  }
  return result
}

async function remoteFile(spec, revision, file) {
  const url = `https://raw.githubusercontent.com/${spec.repository}/${revision}/${file}`
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(`${file}: upstream HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

function latest(spec) {
  const run = spawnSync('git', ['ls-remote', `https://github.com/${spec.repository}.git`, 'HEAD'], { encoding: 'utf8', timeout: 20000 })
  const sha = run.stdout?.split(/\s+/)[0]
  if (run.status !== 0 || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`could not resolve ${spec.repository} HEAD`)
  return sha
}

function showDiff(path, old, next, log) {
  if (old?.equals(next)) return
  const temp = mkdtempSync(join(tmpdir(), 'prototype-skill-diff-'))
  try {
    writeFileSync(join(temp, 'before'), old ?? '')
    writeFileSync(join(temp, 'after'), next)
    const result = spawnSync('git', ['-c', 'core.quotePath=false', 'diff', '--no-index', '--', 'before', 'after'], { cwd: temp, encoding: 'utf8' })
    if (result.status !== 1 && result.status !== 0) throw new Error(`${path}: could not generate diff: ${result.stderr}`)
    log(`${path}\n${result.stdout.trimEnd()}`)
  } finally { rmSync(temp, { recursive: true, force: true }) }
}

// One writer per checkout: a refresh reads the registry, may wait on the network, then rewrites it.
// Two overlapping writers would each write their own earlier snapshot and revert the other's pin.
const lockFile = 'vendor/.skills-refresh.lock'
async function acquire(root, { wait = 120000, stale = 600000 } = {}) {
  const path = join(root, lockFile), until = Date.now() + wait
  for (;;) {
    try {
      closeSync(openSync(path, 'wx'))
      return () => rmSync(path, { force: true })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try { if (Date.now() - statSync(path).mtimeMs > stale) { rmSync(path, { force: true }); continue } } catch { continue }
      if (Date.now() > until) throw new Error(`another refresh holds ${lockFile}; wait for it, or delete the file if no refresh is running`)
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
}

export async function refresh(options) {
  if ((options.mode ?? 'check') === 'check' || options.mode === 'upstream') return refreshUnlocked(options)
  const release = await acquire(options.root ?? repo, options.lock)
  try { return await refreshUnlocked(options) } finally { release() }
}

async function refreshUnlocked({ root = repo, mode = 'check', chosen = [], revision, fetchFile = remoteFile, head = latest, log = console.log }) {
  const read = file => readFileSync(join(root, file))
  const optional = file => existsSync(join(root, file)) ? read(file) : undefined
  const specs = JSON.parse(asText(read(registry)))
  const entries = Object.entries(specs).sort(([a], [b]) => a.localeCompare(b, 'en'))
  const remote = mode === 'upstream' || mode === 'update'
  if (chosen.some(id => !Object.hasOwn(specs, id))) throw new Error(`unknown skill: ${chosen.filter(id => !Object.hasOwn(specs, id)).join(', ')}`)
  if (revision && (chosen.length !== 1 || !/^[0-9a-f]{40}$/.test(revision))) throw new Error('a revision needs one skill and a full commit SHA')
  const allOutputs = new Set([registry, catalog])
  const gathered = new Map(), problems = []
  const registrations = entries.map(([id, spec]) => {
    const sources = registration(id, spec)
    for (const { local, output, license } of sources.values()) {
      for (const path of new Set([local, output])) {
        if (allOutputs.has(path)) throw new Error(`${id}: duplicate path ${path}`)
        allOutputs.add(path)
      }
      if (!license && !output.endsWith('.md') && local !== output) throw new Error(`${id}: keep runtime assets next to the effective entry`)
    }
    return [id, spec, sources]
  })
  const nextCatalog = Buffer.from(json(Object.fromEntries(entries.map(([id, { entry, label, preferInstalled }]) =>
    [id, { entry, label, ...(preferInstalled ? { preferInstalled } : {}) }]))))
  const defaults = JSON.parse(asText(read('app/skill-defaults.json')))
  for (const [workflow, id] of Object.entries(defaults)) {
    if (!idPattern.test(workflow) || !Object.hasOwn(specs, id)) throw new Error(`${workflow}: invalid default skill ${id}`)
  }
  for (const [id, spec, sources] of registrations) {
    if (chosen.length && !chosen.includes(id)) continue
    try {
      const next = remote ? revision ?? await head(spec) : spec.revision
      const previous = new Map([...sources].map(([file, { local }]) => [file, optional(local)]))
      const inputs = remote && (revision || next !== spec.revision || [...previous.values()].some(v => !v))
        ? new Map(await Promise.all([...sources].map(async ([file, { raw }]) => [file, await fetchFile(spec, next, raw)])))
        : previous
      for (const [file, value] of inputs) if (!value) throw new Error(`${file}: missing pinned source (refresh the explicit SHA)`)
      if (remote && next !== spec.revision && [...inputs].every(([file, value]) => previous.get(file)?.equals(value))) {
        log(`${id}: upstream skill files unchanged`)
        continue
      }
      if (remote) for (const [file, value] of inputs) showDiff(`${id} upstream ${file}`, previous.get(file), value, log)
      for (const [file, { license }] of sources) if (license && !inputs.get(file).length) throw new Error('upstream license is empty')
      const effective = render(id, spec, sources, inputs, read)
      if (mode !== 'check') for (const [path, value] of effective) {
        const input = [...sources.values()].find(source => source.output === path)
        if (input?.local !== path) showDiff(`${id} effective ${path}`, optional(path), value, log)
      }
      if (mode === 'check') {
        for (const [path, value] of effective) if (!optional(path)?.equals(value)) throw new Error(`${path}: stale effective artifact (run --build)`)
      } else if (mode === 'build' || mode === 'update') {
        for (const [file, { local }] of sources) if (mode === 'update') gathered.set(local, inputs.get(file))
        for (const [path, value] of effective) gathered.set(path, value)
        spec.revision = next
      }
      log(`${id}: ${next}`)
    } catch (error) {
      problems.push(id)
      log(`${id}: ${error.message}; kept existing usable files`)
    }
  }
  if (mode === 'check' && !optional(catalog)?.equals(nextCatalog)) problems.push('stale runtime catalog (run --build)')
  // A selected skill is validated in full before its sources, pin, or effective files are written.
  // A conflict blocks the affected skill independently of successful updates to other entries.
  if (mode === 'update') gathered.set(registry, Buffer.from(json(specs)))
  if (mode === 'build' && !problems.length && !chosen.length) gathered.set(catalog, nextCatalog)
  for (const [path, value] of gathered) {
    if (optional(path)?.equals(value)) continue
    const target = join(root, path), tmp = `${target}.${process.pid}.tmp`
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(tmp, value)
    renameSync(tmp, target)
  }
  return problems
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [option = '--check', id, revision, extra] = process.argv.slice(2)
  const mode = option.slice(2)
  try {
    if (!['check', 'build', 'upstream', 'update'].includes(mode) || extra || (revision && !['upstream', 'update'].includes(mode))) throw new Error('Usage: node scripts/refresh-skills.mjs --check | --build | --upstream [id [sha]] | --update [id [sha]]')
    const problems = await refresh({ mode, chosen: id ? [id] : [], revision })
    if (problems.length) throw new Error(`Check failed: ${problems.join(', ')}`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
