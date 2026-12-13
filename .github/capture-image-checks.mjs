import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import https from 'node:https'
import { imageFor } from '../app/server.mjs'

test('capture only reads public images, even after redirects, and bounds streamed bytes', async t => {
  let requests = 0
  t.mock.method(https, 'get', (url, options, reply) => {
    requests++
    const redirect = url.pathname === '/redirect'
    const res = Readable.from(url.pathname === '/large'
      ? Array(21).fill(Buffer.alloc(1024 * 1024)) : [Buffer.from('ok')])
    res.statusCode = redirect ? 302 : 200
    res.headers = redirect ? { location: 'https://127.0.0.1/' } : { 'content-type': 'image/png' }
    reply(res)
    return new EventEmitter()
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  for (const ip of ['127.0.0.1', '10.1.2.3', '100.64.1.1', '[::1]', '[::ffff:127.0.0.1]'])
    await assert.rejects(imageFor('https://' + ip), /public address/)
  assert.equal(requests, 0)
  await assert.rejects(imageFor('https://8.8.8.8/redirect'), /public address/)
  assert.equal(requests, 1)
  await assert.rejects(imageFor('https://8.8.8.8/large'), /too large/)
  assert.equal(await imageFor('https://8.8.8.8/small'), 'data:image/png;base64,b2s=')
})
