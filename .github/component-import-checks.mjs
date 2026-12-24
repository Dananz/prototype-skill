// The product's own components from projects with their packages installed, where a second React (or
// Vue) would break every hook: React 19 and 18, a pnpm workspace's shared package, Next.js and Vue. Each
// one's real Select must render with the project's look and open. Installs from the registry, so it is
// run by hand: node .github/component-import-checks.mjs [name…]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connectChrome } from '../scripts/chrome.mjs'

const skill = dirname(dirname(fileURLToPath(import.meta.url))), root = mkdtempSync(join(tmpdir(), 'proto-imports-'))
const env = { ...process.env, PROTO_NO_GC: '1', PROTO_NO_UPDATE: '1', PROTO_SHARE_POLL_MS: '0' }
const run = (cwd, bin, ...args) => new Promise(ok => {
  const c = spawn(bin, args, { cwd, env, shell: process.platform === 'win32' && bin === 'pnpm' })
  let out = ''
  for (const s of [c.stdout, c.stderr]) s.on('data', d => { out += d })
  c.on('close', code => ok({ code, out }))
})

const CSS = '@import "tailwindcss";\n@theme { --color-brand: #0f5e52; --color-paper: #f6f4ee; --radius-control: 10px; }\nbody { background: #221100; }\nbutton { text-transform: uppercase; }\n'
const TS = '{ "compilerOptions": { "jsx": "react-jsx", "module": "ESNext", "moduleResolution": "Bundler", "baseUrl": ".", "paths": { "@/*": ["./src/*"] } }, "include": ["src"] }'
const CN = 'import { clsx } from "clsx"\nexport const cn = (...a: string[]) => clsx(a)\n'
const TRIGGER = 'h-11 w-[213px] rounded-control bg-brand text-white'
const select = cn => `'use client'
import { useState } from 'react'
import { Select as Base } from '@base-ui/react/select'
import { cn } from '${cn}'
export function Select({ label, options }: { label: string; options: string[] }) {
  const [value, set] = useState(options[0])
  return <Base.Root value={value} onValueChange={v => set(v as string)}><Base.Trigger aria-label={label} data-real className={cn('${TRIGGER}')}><Base.Value /></Base.Trigger><Base.Portal><Base.Positioner><Base.Popup data-popup className="bg-paper p-[7px]">{options.map(o => <Base.Item key={o} value={o}><Base.ItemText>{o}</Base.ItemText></Base.Item>)}</Base.Popup></Base.Positioner></Base.Portal></Base.Root>
}
`
const VUE = `<script setup lang="ts">
import { ref } from 'vue'
import { SelectRoot, SelectTrigger, SelectValue, SelectPortal, SelectContent, SelectViewport, SelectItem, SelectItemText } from 'reka-ui'
import { cn } from '@/lib/cn'
const props = defineProps<{ label: string; options: string[] }>()
const v = ref(props.options[0])
</script>
<template><SelectRoot v-model="v"><SelectTrigger :aria-label="label" data-real :class="cn('${TRIGGER}')"><SelectValue /></SelectTrigger><SelectPortal><SelectContent data-popup class="bg-paper p-[7px]"><SelectViewport><SelectItem v-for="o in options" :key="o" :value="o"><SelectItemText>{{ o }}</SelectItemText></SelectItem></SelectViewport></SelectContent></SelectPortal></SelectRoot></template>
`
const pkg = (name, dependencies, more = {}) => JSON.stringify({ name, private: true, type: 'module', dependencies, ...more })
const react = v => ({ react: v, 'react-dom': v, '@base-ui/react': '^1.9.0', clsx: '^2.1.1' })
const one = (name, deps, css = 'src/index.css') => ({ file: 'src/ui/Select.tsx', files: { 'package.json': pkg(name, deps), 'tsconfig.json': TS, 'src/lib/cn.ts': CN, [css]: CSS, 'src/ui/Select.tsx': select('@/lib/cn') } })
const CASES = {
  react19: one('kestrel', react('^19.2.0')),
  react18: one('kestrel', react('^18.3.1')),
  next: one('kestrel', { ...react('^19.2.0'), next: '^16.0.0' }, 'src/app/globals.css'),
  workspace: { file: 'packages/ui/src/Select.tsx', app: 'apps/web', files: {
    'package.json': pkg('mono', {}), 'pnpm-workspace.yaml': 'packages:\n  - apps/*\n  - packages/*\n',
    'apps/web/package.json': pkg('web', { react: '^19.2.0', 'react-dom': '^19.2.0', '@kestrel/ui': 'workspace:*' }), 'apps/web/src/index.css': CSS,
    'packages/ui/package.json': pkg('@kestrel/ui', { '@base-ui/react': '^1.9.0', clsx: '^2.1.1' }, { peerDependencies: { react: '^19.2.0' } }), 'packages/ui/src/cn.ts': CN, 'packages/ui/src/Select.tsx': select('./cn'),
  } },
  vue: { file: 'src/ui/Select.vue', files: { 'package.json': pkg('kestrel', { vue: '^3.5.0', 'reka-ui': '^2.6.0', clsx: '^2.1.1' }), 'tsconfig.json': TS, 'src/lib/cn.ts': CN, 'src/index.css': CSS, 'src/ui/Select.vue': VUE } },
  uninstalled: { ...one('kestrel', react('^19.2.0')), skipInstall: true },
}
const LOOK = `(async () => {
  const g = getComputedStyle, wait = ms => new Promise(r => setTimeout(r, ms))
  let e, p
  for (let i = 0; i < 150 && (e = document.querySelector('[data-real]'))?.offsetWidth !== 213; i++) await wait(100)
  if (!e) return 'not rendered: ' + (document.querySelector('vite-error-overlay')?.shadowRoot?.querySelector('.message')?.textContent ?? document.querySelector('[data-mount]')?.innerText ?? '').trim().slice(0, 300)
  for (const T of [['pointerdown', PointerEvent], ['mousedown', MouseEvent], ['click', MouseEvent]]) e.dispatchEvent(new T[1](T[0], { bubbles: true, button: 0, pointerType: 'mouse' }))
  for (let i = 0; i < 30 && !(p = document.querySelector('[data-popup]')); i++) await wait(100)
  const chrome = document.querySelector('#app button:not([data-mount] *)')
  return [e.offsetWidth, g(e).backgroundColor, g(e).borderRadius, p ? g(p).backgroundColor + ' ' + g(p).paddingTop : 'closed', g(document.body).backgroundColor, chrome && g(chrome).textTransform].join(' | ')
})()`
const WANT = '213 | rgb(15, 94, 82) | 10px | rgb(246, 244, 238) 7px | rgba(0, 0, 0, 0) | none'

async function look(url) {
  const cr = await connectChrome(null)
  try {
    const { targetId } = await cr.send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await cr.send('Target.attachToTarget', { targetId, flatten: true })
    await cr.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId)
    await cr.send('Page.navigate', { url }, sessionId)
    // The first load bundles the project's packages and reloads the page, which ends the evaluation.
    for (let i = 0; i < 6; i++) { const r = await cr.send('Runtime.evaluate', { expression: LOOK, returnByValue: true, awaitPromise: true }, sessionId).catch(() => null); if (r?.result?.value) return r.result.value; await new Promise(ok => setTimeout(ok, 500)) }
    return 'the page kept reloading'
  } finally { cr.close() }
}

async function check(name) {
  const { file, files, app = '', skipInstall = false } = CASES[name], dir = join(root, name), vue = file.endsWith('.vue')
  for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text) }
  if (!skipInstall) {
    const got = await run(dir, 'pnpm', 'install', ...(app ? [] : ['--ignore-workspace']), '--silent')
    if (got.code) return `could not install: ${got.out.slice(-300)}`
  }
  const proto = (...args) => run(dir, process.execPath, join(skill, 'scripts', 'proto.mjs'), ...args, '--project', dir, '--session', 'imports')
  try {
    const up = await proto('up', '--name', name), local = (up.out.match(/^local (\S+)/m) || up.out.match(/^url (\S+)/m) || [])[1]
    if (!local) return up.out
    const added = await proto('add', 'orders', '--variants', 'A:Orders'), said = await proto('system', 'add', 'Select', '--file', file, '--use', 'one choice'), line = said.out.match(/import .+ from '@project\/.+'/)?.[0]
    if (!line) return `${added.out}\n${said.out}`
    const use = `<Select label="Status" ${vue ? ':options="[\'Open\', \'Closed\']"' : 'options={["Open", "Closed"]}'} />`
    writeFileSync(join(dir, '.prototypes', '_project', 'src', 'protos', 'orders', vue ? 'A.vue' : 'A.tsx'), vue ? `<script setup lang="ts">\n${line}\n</script>\n<template><main>${use}</main></template>\n` : `${line}\nexport default function A() { return <main>${use}</main> }\n`)
    await proto('done', 'orders/A')
    const saw = await look(`${local}orders/A`)
    return saw === WANT ? null : saw
  } finally { await proto('rm', '--all') }
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CASES)
const results = await Promise.all(names.map(async n => [n, await check(n).catch(e => e.stack)]))
for (const [n, why] of results) console.log(why ? `FAILED: ${n}: ${why}` : `OK: ${n}: the real Select renders, opens and leaves the page alone`)
rmSync(root, { recursive: true, force: true })
process.exit(results.some(([, why]) => why) ? 1 : 0)
