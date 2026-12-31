// Tailwind reads every file under src/, so each save sends the whole stylesheet (shell.css) to every open
// page again, also when it came out the same, and a page keeps every copy until it is reloaded.
//
// The sheet's module ends by noting which one it is, a hash of all that Vite made. A page about to load
// it again for an update names the one it has in the address (src/main.ts), and gets an empty module when
// the sheet, made as always, is still that one. Nothing is kept here about pages: one that names none, or
// any other, gets the whole sheet.
import { createHash } from 'node:crypto'

const SHEET = '/shell/shell.css'
const ASKED = /^(\/shell\/shell\.css\?t=\d+)&have=([\w-]+)$/
const mark = hash => `\nglobalThis.__protoSheet = "${hash}"\n`

export function sameSheet() {
  return {
    name: 'proto-same-sheet', apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const [, url, have] = req.url.match(ASKED) ?? []
        if (!url) return next()
        // For Vite, and all else that answers, the address it always was.
        req.url = url
        // One that can't be made goes on to Vite, which says why.
        const made = await server.environments.client.transformRequest(SHEET).catch(() => null)
        if (!made?.code.endsWith(mark(have))) return next()
        res.setHeader('content-type', 'text/javascript')
        res.setHeader('cache-control', 'no-cache')
        res.end('export {}')
      })
    },
    // After Vite's own, so the hash is of the module as the page gets it.
    transform: {
      order: 'post',
      handler(code, id) {
        if (!id.replaceAll('\\', '/').endsWith(SHEET) || !code.includes('__vite__updateStyle(')) return
        return { code: code + mark(createHash('sha256').update(code).digest('base64url')), map: null }
      },
    },
  }
}
