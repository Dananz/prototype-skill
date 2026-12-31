// A page that names the stylesheet it has gets an empty module when that is what Vite would send, and
// whatever Vite sends in every other case.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sameSheet } from '../app/same-sheet.mjs'

const vite = css => `import { updateStyle as __vite__updateStyle } from "/@vite/client"\nconst __vite__css = ${JSON.stringify(css)}\n__vite__updateStyle(__vite__id, __vite__css)\nimport.meta.hot.accept()`
const plugin = sameSheet(), ID = '/app/shell/shell.css'
const made = css => plugin.transform.handler(vite(css), ID).code
const markOf = code => code.match(/\nglobalThis\.__protoSheet = "([\w-]+)"\n$/)[1]

// What a request gets: the plugin's own answer, or the address it hands on to Vite.
const ask = (url, transformRequest) => new Promise((done, fail) => {
  let handler
  plugin.configureServer({ middlewares: { use: f => { handler = f } }, environments: { client: { transformRequest } } })
  const req = { url }, headers = {}
  handler(req, { setHeader: (k, v) => { headers[k] = v }, end: body => done({ body, headers }) }, () => done({ next: req.url })).catch(fail)
})

test('the sheet notes which one it is, after it is on the page', () => {
  const code = made('.a{}')
  assert.ok(code.startsWith(vite('.a{}')))
  assert.equal(markOf(code), markOf(made('.a{}')))
  assert.notEqual(markOf(code), markOf(made('.b{}')))
  assert.ok(plugin.transform.handler(vite('.a{}'), 'C:\\app\\shell\\shell.css'), 'on Windows')
  for (const [text, id] of [['.a{}', ID], [vite('.a{}'), '/app/src/other.css'], [vite('.a{}'), `${ID}?direct`]]) assert.equal(plugin.transform.handler(text, id), undefined)
})

test('only the page that has this very sheet gets the empty module', async () => {
  const code = made('.a{}'), have = markOf(code), get = async url => { assert.equal(url, '/shell/shell.css'); return { code } }
  const same = await ask(`/shell/shell.css?t=5&have=${have}`, get)
  assert.equal(same.body, 'export {}')
  assert.match(same.headers['content-type'], /javascript/)
  // An older sheet, part of a hash, and a hash that the sheet only mentions.
  for (const other of [markOf(made('.b{}')), have.slice(1), 'x']) assert.deepEqual(await ask(`/shell/shell.css?t=5&have=${other}`, get), { next: '/shell/shell.css?t=5' })
  const mentions = made(`.a{content:"\nglobalThis.__protoSheet = "x"\n"}`)
  assert.deepEqual(await ask('/shell/shell.css?t=5&have=x', async () => ({ code: mentions })), { next: '/shell/shell.css?t=5' })
})

test('a sheet that fails, or one without a mark, is Vite\'s to answer', async () => {
  assert.deepEqual(await ask('/shell/shell.css?t=5&have=x', async () => { throw new Error('broken') }), { next: '/shell/shell.css?t=5' })
  assert.deepEqual(await ask('/shell/shell.css?t=5&have=x', async () => null), { next: '/shell/shell.css?t=5' })
  assert.deepEqual(await ask('/shell/shell.css?t=5&have=x', async () => ({ code: vite('.a{}') })), { next: '/shell/shell.css?t=5' })
})

test('any other request goes on untouched, and nothing is made for it', async () => {
  const never = () => assert.fail('made')
  for (const url of ['/shell/shell.css', '/shell/shell.css?t=5', '/shell/shell.css?direct', '/shell/shell.css?t=5&have=', '/src/protos/a/A.tsx?t=5&have=x', '/']) assert.deepEqual(await ask(url, never), { next: url })
})
