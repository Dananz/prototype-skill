// The product's own components in a prototype (app/project-code.mjs), in a real page: a component from
// a project with an alias, Tailwind classes and packages that aren't installed renders and opens with
// the project's look, the page around it keeps its own, and a share carries the same.
import { mkdirSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const SELECT = `'use client'
import { Select as Base } from '@base-ui/react/select'
import { sizes } from '@/lib/sizes'
export function Select({ label, options }: { label: string; options: string[] }) {
  return <Base.Root defaultValue={options[0]}>
    <Base.Trigger aria-label={label} data-real className={\`h-11 rounded-control bg-storefront \${sizes.field}\`}><Base.Value /></Base.Trigger>
    <Base.Portal><Base.Positioner><Base.Popup data-real-popup className="bg-paper p-8">{options.map(o => <Base.Item key={o} value={o}><Base.ItemText>{o}</Base.ItemText></Base.Item>)}</Base.Popup></Base.Positioner></Base.Portal>
  </Base.Root>
}
`
const LOOK = `(async () => {
  const g = e => getComputedStyle(e), wait = ms => new Promise(r => setTimeout(r, ms))
  let e
  for (let i = 0; i < 150; i++) { e = document.querySelector('[data-real]'); if (e && e.offsetWidth === 213) break; await wait(100) }
  if (!e) return JSON.stringify({ missing: document.body.innerText.slice(0, 300) })
  const chrome = document.querySelector('#app button:not([data-mount] *)')
  for (const type of ['pointerdown', 'mousedown', 'click']) e.dispatchEvent(new (type === 'pointerdown' ? PointerEvent : MouseEvent)(type, { bubbles: true, button: 0, pointerType: 'mouse' }))
  let p
  for (let i = 0; i < 40 && !(p = document.querySelector('[data-real-popup]')); i++) await wait(100)
  const copy = document.querySelector('[data-copied]')
  const probe = document.createElement('div')
  probe.className = 'p-8'
  document.querySelector('#app').append(probe)
  const spacing = [g(probe).paddingTop, g(e.closest('main.app')).paddingTop]
  probe.remove()
  return JSON.stringify({ spacing, trigger: [e.offsetWidth, g(e).backgroundColor, g(e).borderRadius, g(e).textTransform], popup: p && [g(p).paddingTop, g(p).backgroundColor, g(p).fontFamily], copy: copy && copy.offsetWidth, chrome: chrome && g(chrome).textTransform, body: [g(document.body).backgroundColor, g(document.body).fontFamily.includes('Google Sans')] })
})()`

export async function projectCodeChecks({ proto, app, project, local, fail, openPage }) {
  const assert = (ok, why) => { if (!ok) fail(`project code: ${why}`) }
  const put = (f, text) => { const to = join(project, f); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, text); return to }
  const themeFile = join(app, 'src', 'theme.css'), theme = readFileSync(themeFile, 'utf8'), template = readFileSync(new URL('../app/src/theme.css', import.meta.url), 'utf8')
  put('storefront/package.json', '{"name":"storefront","dependencies":{"react":"^18.0.0","@base-ui/react":"^1.0.0"}}')
  put('storefront/tsconfig.json', '{ "compilerOptions": { /* a comment */ "baseUrl": ".", "paths": { "@/*": ["./src/*"], }, }, "include": ["src"] }')
  put('storefront/src/lib/sizes.ts', 'export const sizes = { field: \'w-[213px]\' }\n')
  const select = put('storefront/src/ui/Select.tsx', SELECT)
  const nav = put('storefront/src/ui/SideNav.tsx', 'import Link from \'next/link\'\nexport function SideNav() { return <Link href="/">Home</Link> }\n')
  put('storefront/src/index.css', '@import "tailwindcss";\n@theme { --color-storefront: #0f5e52; --color-paper: #f6f4ee; --radius-control: 10px; --spacing-8: 7px; }\nbody { background: #221100; font-family: Georgia, serif; }\nbutton { text-transform: uppercase; }\n@layer utilities { .flex { display: flex } .hidden { display: none } }\n')

  const loads = f => fetch(`${local}__proto/loads?file=${encodeURIComponent(f)}`).then(r => r.json())
  const yes = await loads(select)
  assert(yes.ok && yes.files.length === 2, `a component with an alias and no installed packages loads: ${JSON.stringify(yes)}`)
  const no = await loads(nav)
  assert(!no.ok && no.problems[0].why.includes('Next.js'), `a Next.js one says why it can't: ${JSON.stringify(no)}`)
  assert((await fetch(`${local}__proto/loads?file=${encodeURIComponent(join(app, 'session.json'))}`)).status === 400, 'only the project\'s own source files can be asked about')
  assert((await fetch(`${local}__proto/loads?file=${encodeURIComponent(`${project}/storefront/../.prototypes/_project/server.mjs`)}`)).status === 400, 'path traversal into appDir is rejected')
  mkdirSync(join(project, 'storefront/src/dir.ts'), { recursive: true })
  assert((await fetch(`${local}__proto/loads?file=${encodeURIComponent(join(project, 'storefront/src/dir.ts'))}`)).status === 400, 'a directory ending in .ts is rejected')
  const escapeLink = join(project, 'storefront/src/escape.mjs')
  symlinkSync(join(app, 'server.mjs'), escapeLink)
  assert((await fetch(`${local}__proto/loads?file=${encodeURIComponent(escapeLink)}`)).status === 400, 'a symlink escaping into appDir is rejected')

  writeFileSync(themeFile, template)
  const said = proto(['system', 'theme', '--sources', 'storefront/src/index.css'])
  assert(said.includes('className="app"'), `the theme names the class for a design's root: ${said}`)
  assert(proto(['system', 'add', 'Select', '--file', 'storefront/src/ui/Select.tsx', '--use', 'one choice']).includes('@project/storefront/src/ui/Select'), 'add tests it and prints the import')
  put('.prototypes/_design/copies/SideNav.tsx', 'export function SideNav() { return <nav data-copied className="w-[137px]">Home</nav> }\n')
  const copied = proto(['system', 'add', 'SideNav', '--file', 'storefront/src/ui/SideNav.tsx', '--copied'])
  assert(copied.includes('@project/.prototypes/_design/copies/SideNav'), `a copy is imported from its own place: ${copied}`)
  proto(['add', 'realparts', '--title', 'Real parts', '--variants', 'A:Orders'])
  // A planned component from another unshared prototype imports cleanly in a share, keeps its Tailwind
  // classes, and invalidates the share cache even when reverted to an older mtime.
  const plannedDir = join(app, 'src', 'protos', 'plannedsrc')
  mkdirSync(plannedDir, { recursive: true })
  const plannedFile = join(plannedDir, 'Badge.tsx')
  writeFileSync(plannedFile, 'export function Badge() { return <span data-planned className="w-[151px]">Planned</span> }\n')
  writeFileSync(join(app, 'src', 'protos', 'realparts', 'A.tsx'), `import { Select } from '@project/storefront/src/ui/Select'
import { SideNav } from '@project/.prototypes/_design/copies/SideNav'
import { Badge } from '@project/.prototypes/_project/src/protos/plannedsrc/Badge'
export default function A() { return <main className="app min-h-full p-8"><Select label="Status" options={['Open', 'Closed']} /><SideNav /><Badge /></main> }
`)
  proto(['done', 'realparts/A'])

  const check = (where, got, chrome) => {
    const o = JSON.parse(got)
    assert(o.trigger?.join() === '213,rgb(15, 94, 82),10px,uppercase', `${where}: the real component has its look: ${got}`)
    assert(o.popup?.[0] === '7px' && o.popup[1] === 'rgb(246, 244, 238)' && o.popup[2].startsWith('Georgia'), `${where}: its popup, outside the design, has the look too: ${got}`)
    assert(o.spacing.join() === '32px,7px', `${where}: p-8 keeps the page scale outside the design: ${got}`)
    assert(o.copy === 137, `${where}: a copy in the git-ignored folder has its classes: ${got}`)
    assert(o.body[1] && o.body[0] === 'rgba(0, 0, 0, 0)' && (!chrome || o.chrome === 'none'), `${where}: the page around it keeps its own look: ${got}`)
  }
  const page = await openPage(`${local}realparts/A`)
  try {
    // A compiled product stylesheet can repeat Tailwind's base utilities. The responsive
    // classes still need to show the desktop controls and hide the phone toolbar.
    assert(await page.run(`document.querySelector('[data-bar] [data-act="open:more"]')?.offsetWidth > 0 &&
      !document.querySelector('[data-pill-menu]')?.offsetWidth`), 'the imported theme replaced desktop controls with the phone toolbar')
    check('dev', await page.run(LOOK), true)
  } finally { page.close() }

  const picked = proto(['shoot', 'realparts/A', '--size', '900x600', '--click', '[data-real]', '--click', '[role=option]:nth-of-type(2)'])
  assert(!picked.includes('nothing matches'), `an option in a popup on <body> can be clicked: ${picked}`)

  const file = join(project, 'realparts.html')
  proto(['share', 'file', 'realparts/1', '--out', file, '--yes'])
  assert(readFileSync(file, 'utf8').includes('151px'), 'a planned component from another prototype brings its Tailwind classes into a share')
  const shared = await openPage(pathToFileURL(file).href)
  try { check('share', await shared.run(LOOK), false) } finally { shared.close() }
  // The next share is of the component as it is now, not of the build kept from before (even with an older mtime).
  put('storefront/src/lib/sizes.ts', 'export const sizes = { field: \'w-[213px] rotate-[3deg]\' }\n')
  const older = new Date(Date.now() - 60_000)
  utimesSync(join(project, 'storefront/src/lib/sizes.ts'), older, older)
  proto(['share', 'file', 'realparts/1', '--out', file, '--yes'])
  assert(readFileSync(file, 'utf8').includes('rotate-[3deg]'), 'a share follows a change in the project\'s component even with an older mtime')
  writeFileSync(plannedFile, 'export function Badge() { return <span data-planned className="w-[159px]">Updated</span> }\n')
  utimesSync(plannedFile, older, older)
  proto(['share', 'file', 'realparts/1', '--out', file, '--yes'])
  assert(readFileSync(file, 'utf8').includes('159px'), 'a share invalidates cache when a planned component changes')

  writeFileSync(themeFile, theme)
  proto(['archive', 'realparts'])
  console.log('OK: the project\'s own components, in the page and in a share')
}
