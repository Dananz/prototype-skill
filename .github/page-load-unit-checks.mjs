// What the dev server hands the browser when a prototype opens, without a browser or Vite.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { brotliDecompressSync } from 'node:zlib'
import { compression, linkMap } from '../app/compress.mjs'

const root = mkdtempSync(join(tmpdir(), 'proto-page-load-'))
after(() => rmSync(root, { recursive: true, force: true }))
const put = (file, text) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text) }

// ---- source maps ----
const MAP = '\n//# sourceMappingURL=data:application/json;base64,'
test('a module names its source map instead of carrying it', () => {
  assert.equal(linkMap(`let a${MAP}eyJ2IjozfQ==`, '/src/a.tsx'), 'let a\n//# sourceMappingURL=/src/a.tsx.map')
  assert.equal(linkMap(`let a${MAP}eyJ2IjozfQ==`, '/deps/a.js?v=1f'), 'let a\n//# sourceMappingURL=/deps/a.js.map?v=1f')
  assert.equal(linkMap(`let a${MAP}eyJ2IjozfQ==`, '/a.vue?vue&type=style&lang.css'), 'let a\n//# sourceMappingURL=/a.vue.map?vue&type=style&lang.css')
  // Text that only mentions one, a map in the middle, and a body that isn't text stay as they are.
  for (const body of ['let a', `const s = \`${MAP}\`\nlet b`, `${MAP}eyJ9\nlet after`, Buffer.from('x'), undefined]) assert.equal(linkMap(body, '/a.js'), body)
})

const serve = (url, type, body, accept = 'br') => new Promise(done => {
  const headers = {}
  const res = { statusCode: 200, headersSent: false, setHeader: (k, v) => { headers[k.toLowerCase()] = v }, getHeader: k => headers[k.toLowerCase()], end: out => done({ headers, out }) }
  compression()({ method: 'GET', url, headers: { 'accept-encoding': accept } }, res, () => { res.setHeader('content-type', type); res.setHeader('etag', '"1"'); res.end(body) })
})
test('the map stays out compressed or not, and only out of modules', async () => {
  const code = `${'export const a = 1\n'.repeat(200)}`, body = `${code}${MAP}${'A'.repeat(9000)}`
  const br = await serve('/src/a.ts', 'text/javascript', body)
  assert.equal(br.headers['content-encoding'], 'br')
  assert.equal(String(brotliDecompressSync(br.out)), `${code}\n//# sourceMappingURL=/src/a.ts.map`)
  assert.equal((await serve('/src/a.ts', 'text/javascript', body, '')).out, `${code}\n//# sourceMappingURL=/src/a.ts.map`)
  assert.equal((await serve('/a.html', 'text/html', body, '')).out, body)
  assert.equal((await serve('/__proto/x', 'text/javascript', body, '')).out, body)
})
