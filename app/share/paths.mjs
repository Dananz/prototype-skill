import { lstatSync, realpathSync, readdirSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { ShareError } from './scope.mjs'

export function within(dir, file) {
  const path = relative(dir, file)
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

/** Validate each component under a known root, including directories and dangling links. */
export function localPath(root, file, { missing = false } = {}) {
  const absolute = resolve(file)
  if (!within(root, absolute)) throw new ShareError('A share path leaves its source folder.')
  const parts = relative(root, absolute).split(sep).filter(Boolean)
  let cursor
  try { cursor = realpathSync(root) } catch (error) {
    if (missing && error.code === 'ENOENT') return null
    throw error
  }
  let stat = lstatSync(cursor)
  for (const part of parts) {
    cursor = join(cursor, part)
    try { stat = lstatSync(cursor) } catch (error) {
      if (missing && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null
      throw error
    }
    if (stat.isSymbolicLink()) throw new ShareError('A share source path contains a symbolic link.')
    if (!stat.isFile() && !stat.isDirectory()) throw new ShareError('A share path is not a regular file or folder.')
  }
  return stat
}

export function filesInside(root, directory) {
  if (!localPath(root, directory, { missing: true })?.isDirectory()) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name)
    const stat = localPath(root, path)
    return stat.isDirectory() ? filesInside(root, path) : [path]
  })
}
