#!/usr/bin/env node
// Standalone in-memory HTTP share host for the benchmark (runs in its own process so sync CLI
// invocations never deadlock on the event loop). Prints `READY <port>` on stdout when listening.
import { createServer } from 'node:http'
import { memoryEnv } from '../.github/share-memory-env.mjs'
import worker from '../host/worker.mjs'

let port = 0
let env
const srv = createServer(async (req, res) => {
  try {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = chunks.length ? Buffer.concat(chunks) : undefined
    const url = `http://127.0.0.1:${port}${req.url}`
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
    }
    const request = new Request(url, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : body,
    })
    const response = await worker.fetch(request, env)
    const outHeaders = {}
    for (const [k, v] of response.headers.entries()) outHeaders[k] = v
    res.writeHead(response.status, outHeaders)
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain' })
    res.end(String(e?.stack || e))
  }
})

srv.listen(0, '127.0.0.1', async () => {
  port = srv.address().port
  env = await memoryEnv({ BASE: `127.0.0.1:${port}`, PATH_MODE: '1', SIGNIN: '0' })
  process.stdout.write(`READY ${port}\n`)
})
