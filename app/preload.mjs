// Names everything the page loads at its start in the page itself (modulepreload), so a browser far from
// this server asks for all of it at once. Without that it learns of each module from the one that imports
// it, eight round trips deep. Hints only: one that is missing or not used changes nothing on the page.
//
// A page hears of no change until it is connected, so it is numbered, and told then what changed since its
// modules were read (resume.mjs).
const STATIC = /(?:\bfrom|\bimport)\s*"(\/[^"\s]+)"/g
// What a cold server hasn't compiled by then is left out, and the browser finds it as before.
const WAIT_MS = 1000

export function preload({ now, sent }) {
  const imports = new WeakMap()
  const importsOf = result => {
    if (!imports.has(result)) imports.set(result, [...result.code.matchAll(STATIC)].map(m => m[1]))
    return imports.get(result)
  }
  let server
  return {
    name: 'proto-preload', apply: 'serve',
    configureServer(s) { server = s },
    transformIndexHtml: {
      order: 'post',
      async handler() {
        const env = server.environments.client, since = now(), page = new Set()
        const compile = url => env.transformRequest(url.replace(/\?import(?:$|&)/, m => m.endsWith('&') ? '?' : '')).catch(() => null)
        const add = async url => {
          if (page.has(url)) return
          page.add(url)
          const result = await compile(url)
          if (result) await Promise.all(importsOf(result).map(add))
          else page.delete(url)
        }
        let timer
        await Promise.race([Promise.all(['/@vite/client', '/src/main.ts'].map(add)), new Promise(done => { timer = setTimeout(done, WAIT_MS) })])
        clearTimeout(timer)
        return [
          ...[...page].map(href => ({ tag: 'link', attrs: { rel: 'modulepreload', href }, injectTo: 'head' })),
          { tag: 'script', children: `globalThis.__protoPage = ${sent(since)}`, injectTo: 'head' },
        ]
      },
    },
  }
}
