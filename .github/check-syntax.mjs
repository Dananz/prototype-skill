// Parse each tracked ES module independently. Never link imports or run the files.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { SourceTextModule } from 'node:vm'

const paths = execFileSync('git', ['ls-files', '-z', '*.mjs'], { encoding: 'utf8' }).split('\0').filter(Boolean)
for (const path of paths) {
  try {
    new SourceTextModule(readFileSync(path, 'utf8'), { identifier: path })
  } catch (error) {
    console.error(path, error.message)
    process.exitCode = 1
  }
}
console.log(`Parsed ${paths.length} ES modules`)
