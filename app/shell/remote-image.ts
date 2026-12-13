// Images from other sites in the page's own screenshots (modern-screenshot's fetchFn). The screenshot
// library reads every image again with fetch; one from a site that sends no CORS header fails, and only
// after its whole download, so a page of many such images held a screenshot for half a minute or more.
// These are read by the prototype server instead (POST /__proto/image), once per image per page.
// Same-origin and data: images go the library's own way. An image the server can't read either is
// drawn blank, at once, rather than tried again the slow way.

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
const asked = new Map<string, Promise<string>>()

export function remoteImage(url: string): Promise<string | false> {
  let u: URL
  try { u = new URL(url, location.href) } catch { return Promise.resolve(false) }
  if (u.origin === location.origin || (u.protocol !== 'https:' && u.protocol !== 'http:')) return Promise.resolve(false)
  let p = asked.get(u.href)
  if (!p) {
    p = fetch('/__proto/image', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: u.href }) })
      .then(r => (r.ok ? r.json() : null))
      .then((j: { dataUrl?: string } | null) => (typeof j?.dataUrl === 'string' ? j.dataUrl : BLANK), () => BLANK)
    asked.set(u.href, p)
  }
  return p
}

/**
 * Starts loading the images under `root` that wait to be scrolled to (loading="lazy"), and returns a
 * function that puts their attribute back. `wanted` limits it to the images a picture will show. The screenshot library waits for every image under the
 * node it draws to load, up to 30 s: a lazy image off screen never starts, so a page with a long
 * wall of covers held every screenshot for those 30 s ("Capturing…" that seemed to never end).
 */
export function wakeLazy(root: Element | null, wanted: (i: HTMLImageElement) => boolean = () => true): () => void {
  if (!root) return () => {}
  const woken = [...root.querySelectorAll<HTMLImageElement>('img[loading="lazy"]')].filter(i => !i.complete && wanted(i))
  for (const i of woken) i.loading = 'eager'
  return () => { for (const i of woken) i.loading = 'lazy' }
}
