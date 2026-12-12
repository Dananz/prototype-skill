// Skills are resolved only for an explicit name or a workflow that deliberately uses one.
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const bundled = () => read(new URL('./skill-catalog.json', import.meta.url))
const defaults = () => read(new URL('./skill-defaults.json', import.meta.url))
const namePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const settingsFile = project => join(project, '.prototypes', 'skills.json')

function settings(project) {
  try {
    const value = read(settingsFile(project))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('expected a JSON object')
    return { value }
  } catch (error) {
    return { value: {}, ...(error.code === 'ENOENT' ? {} : { warning: `Invalid .prototypes/skills.json: ${error.message}` }) }
  }
}

function installed(project, id, value, home = homedir()) {
  const local = ['.agents', '.codex', '.claude', '.gemini', '.openclaw']
    .flatMap(host => [join(project, host, 'skills', id, 'SKILL.md'), join(home, host, 'skills', id, 'SKILL.md')])
  const registered = Object.hasOwn(value.skills ?? {}, id) ? value.skills[id] : undefined
  const candidates = registered === undefined ? local : [registered]
  const entries = new Set()
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate) continue
    const path = isAbsolute(candidate) ? candidate : resolve(project, candidate)
    try { if (statSync(path).isFile() && basename(path).toLowerCase().endsWith('.md')) entries.add(realpathSync(path)) } catch { /* missing */ }
  }
  return [...entries]
}

export function skillCatalog() {
  return bundled()
}

export function selectSkill(project, { workflow, choice, home } = {}) {
  const catalog = bundled()
  const { value, warning } = settings(project)
  if (workflow !== undefined && !namePattern.test(workflow)) throw new Error(`Invalid workflow ${workflow}`)
  const preference = workflow && Object.hasOwn(value, `${workflow}Skill`) ? value[`${workflow}Skill`] : undefined
  const workflowDefaults = workflow ? defaults() : {}
  const fallback = workflow && Object.hasOwn(workflowDefaults, workflow) ? workflowDefaults[workflow] : undefined
  const fromCatalog = id => ({ ...catalog[id], id, key: `prototype:${id}`, source: 'bundled' })
  const find = name => {
    const match = typeof name === 'string' && name.match(/^(?:(prototype|host):)?([a-z0-9]+(?:-[a-z0-9]+)*)$/)
    if (!match) throw new Error(`Invalid skill choice ${JSON.stringify(name)}; use a skill ID, optionally with prototype: or host:`)
    const [, scope, id] = match
    const inCatalog = scope !== 'host' && Object.hasOwn(catalog, id)
    const paths = scope === 'prototype' ? [] : installed(project, id, value, home)
    const conflictsWithHost = inCatalog && !catalog[id].preferInstalled
    if (paths.length + Number(conflictsWithHost) > 1) throw new Error(`Skill "${name}" is ambiguous. Use prototype:${id}, host:${id}, or register a single host path for ${id} in .prototypes/skills.json.`)
    if (paths.length) return { id, key: `host:${id}`, label: id, entry: paths[0], source: 'installed' }
    if (inCatalog) return fromCatalog(id)
    throw new Error(`Skill "${name}" is unavailable. Check proto skill --list or its installed path in .prototypes/skills.json.`)
  }
  if (choice !== undefined) return find(choice)
  if (preference !== undefined) {
    try { return find(preference) } catch (error) {
      if (!fallback) throw error
      return { ...fromCatalog(fallback), warning: `${error.message} Using ${fallback}.` }
    }
  }
  if (!fallback) throw new Error(workflow ? `No default for ${workflow}; choose a skill explicitly.` : 'Choose a skill by name or use proto skill --list.')
  return { ...fromCatalog(fallback), ...(warning ? { warning: `${warning}. Using ${fallback}.` } : {}) }
}
