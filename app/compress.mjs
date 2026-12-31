// The dev server sends modules uncompressed, which is most of the wait on a phone over the tailnet. This
// compresses each finished text response (brotli where the browser takes it) and keeps the result by
// its ETag, so a module is only compressed once. Anything streamed or already encoded passes through.
// Vite also ends each module with its source map, which is most of its bytes and which only DevTools
// reads. It serves the same map at the module's address plus .map, so the module names that instead.
import { brotliCompress, constants, gzip } from 'node:zlib'

const TEXT = /^(text\/|application\/(javascript|json)|image\/svg)/
const MAP = '\n//# sourceMappingURL='
const MIN = 1024, KEEP = 96 * 1024 * 1024
// React and the shell's bundle: a little longer at it once, and a seventh less to send each time.
const BIG = 200 * 1024

/** A module's text with the map inlined at its end swapped for the map's address; anything else as it came. */
export function linkMap(body, url) {
  const at = typeof body === 'string' ? body.lastIndexOf(`${MAP}data:application/json;base64,`) : -1
  if (at < 0 || body.includes('\n', at + 1)) return body
  const [path, query] = url.split(/\?(.*)/s)
  return `${body.slice(0, at)}${MAP}${path}.map${query ? `?${query}` : ''}`
}

export function compression() {
  const kept = new Map()
  let size = 0
  const remember = (key, buf) => {
    kept.set(key, buf); size += buf.length
    for (const [k, b] of kept) { if (size <= KEEP) break; kept.delete(k); size -= b.length }
  }
  return (req, res, next) => {
    const accepts = String(req.headers['accept-encoding'] ?? '')
    const enc = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : ''
    if (req.method !== 'GET' || req.url?.startsWith('/__proto')) return next()
    const end = res.end, { url } = req
    res.end = function (body, ...rest) {
      res.end = end
      const type = String(res.getHeader('content-type') ?? '')
      if (type.startsWith('text/javascript') && !res.headersSent && !res.getHeader('content-length')) body = linkMap(body, url)
      if (!enc) return end.call(res, body, ...rest)
      const data = typeof body === 'string' ? Buffer.from(body) : body
      if (!Buffer.isBuffer(data) || data.length < MIN || res.headersSent || res.statusCode !== 200 || res.getHeader('content-encoding') || !TEXT.test(type)) return end.call(res, body, ...rest)
      const send = out => {
        res.setHeader('content-encoding', enc); res.setHeader('vary', 'accept-encoding'); res.setHeader('content-length', out.length)
        end.call(res, out)
      }
      const etag = res.getHeader('etag'), key = etag ? `${enc}:${etag}` : ''
      if (key && kept.has(key)) { send(kept.get(key)); return res }
      const done = (err, out) => {
        if (err) { end.call(res, data); return }
        if (key) remember(key, out)
        send(out)
      }
      if (enc === 'br') brotliCompress(data, { params: { [constants.BROTLI_PARAM_QUALITY]: data.length > BIG ? 9 : 4, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }, done)
      else gzip(data, { level: 6 }, done)
      return res
    }
    next()
  }
}
