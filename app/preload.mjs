// Names everything the page loads at its start in the page itself (modulepreload), so a browser far from
// this server asks for all of it at once. Without that it learns of each module from the one that imports
// it, eight round trips deep. Hints only: one that is missing or not used changes nothing on the page.
//
// The design the address names comes along (/pricing/B: src/protos/pricing/B.tsx and what it imports).
// Only what is compiled already: a design's first compile can bring packages and classes the page must
// hear of, and it hears nothing until it is connected. The browser would draw the copy it has after an
// edit too, so a design edited in the last seconds is left to load as it always did, and one that changes
// after its page was sent has that page load again (resume.mjs, which numbers the changes).
const STATIC = /(?:\bfrom|\bimport)\s*"(\/[^"\s]+)"/g
// What a cold server hasn't compiled by then is left out, and the browser finds it as before.
const WAIT_MS = 1000

export function preload({ now, quiet, sent }) {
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
      async handler(_, { originalUrl = '' }) {
        const env = server.environments.client, since = now(), page = new Set(), design = new Set()
        const compile = url => env.transformRequest(url.replace(/\?import(?:$|&)/, m => m.endsWith('&') ? '?' : '')).catch(() => null)
        const compiled = async url => (await env.moduleGraph.getModuleByUrl(url).catch(() => null))?.transformResult
        const add = async (url, to, get) => {
          if (page.has(url) || design.has(url)) return
          to.add(url)
          const result = await get(url)
          if (result) await Promise.all(importsOf(result).map(u => add(u, to, get)))
          else to.delete(url)
        }
        const all = async () => {
          await Promise.all(['/@vite/client', '/src/main.ts'].map(u => add(u, page, compile)))
          const [, slug, letter] = originalUrl.match(/^\/([a-z0-9][a-z0-9-]*)\/([A-Z]{1,2})(?:[/?#]|$)/) ?? []
          // The address the registry has for it is the one the page will ask for.
          const url = slug && (await compile('/src/registry.ts'))?.code.match(new RegExp(`\\bimport\\("(/src/protos/${slug}/${letter}\\.\\w+[^"]*)"\\)`))?.[1]
          if (url) await add(url, design, compiled)
        }
        let timer
        await Promise.race([all(), new Promise(done => { timer = setTimeout(done, WAIT_MS) })])
        clearTimeout(timer)
        const start = [...page], along = [...design]
        const files = new Set((await Promise.all(along.map(u => env.moduleGraph.getModuleByUrl(u)))).flatMap(m => m?.file ? [m.file] : []))
        const calm = quiet(files)
        return [
          ...(calm ? [...start, ...along] : start).map(href => ({ tag: 'link', attrs: { rel: 'modulepreload', href }, injectTo: 'head' })),
          { tag: 'script', children: `globalThis.__protoPage = ${sent(since, calm ? files : [])}`, injectTo: 'head' },
        ]
      },
    },
  }
}
