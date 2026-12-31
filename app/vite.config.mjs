import { readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import tailwind from '@tailwindcss/vite'
import { prototypeServer } from './server.mjs'
import { resumeHmr } from './resume.mjs'
import { reactSource, vueSource } from './source.mjs'
import { inlineShellIcons, phosphorIcons } from './icons.mjs'
import { registryData } from './registry-data.mjs'
import { shellBundle } from './shell-bundle.mjs'
import { preload } from './preload.mjs'
import { sameSheet } from './same-sheet.mjs'
import { projectCode } from './project-code.mjs'

const session = JSON.parse(readFileSync(new URL('./session.json', import.meta.url), 'utf8'))
const appDir = fileURLToPath(new URL('.', import.meta.url))
const real = p => { try { return realpathSync(p) } catch { return p } }
const canon = p => { const s = real(p).replace(/[\\/]+$/, ''); return process.platform === 'win32' ? s.toLowerCase() : s }
// Where the project's code can be: its monorepo's root when the project is one package of it, since a
// component there imports from its neighbours (packages/ui). Never the home folder or one above it:
// this server would then hand out every file in it.
const workspace = searchForWorkspaceRoot(session.project, session.project)
const homeCanon = canon(homedir()), wsCanon = canon(workspace)
const projectRoot = `${homeCanon}${sep}`.startsWith(`${wsCanon}${sep}`) ? session.project : workspace
// Only the session's own framework plugin is installed; a non-literal import keeps the
// bundler from looking for the other one. Vue stamps where each element is written through its
// template compiler; React through its JSX runtime (reactSource).
const plugins = { react: '@vitejs/plugin-react', vue: '@vitejs/plugin-vue' }
const options = { vue: { template: { compilerOptions: { nodeTransforms: [vueSource] } } } }
const framework = (await import(plugins[session.stack])).default(options[session.stack])

// A share (`vite build --mode share`, run by share/build.mjs) builds the same app with its
// modules cut down to the variants being shared; the scope and the share's facts come in a JSON
// file, and the dev server's own plugins stay out.
async function shareMode() {
  const { sharePlugins, loadSharp } = await import('./share/plugin.mjs')
  const file = process.env.PROTO_SHARE_SCOPE, outDir = process.env.PROTO_SHARE_OUT
  if (!file || !outDir) throw new Error('a share build needs PROTO_SHARE_SCOPE and PROTO_SHARE_OUT')
  const { scope, info } = JSON.parse(readFileSync(file, 'utf8'))
  return sharePlugins({ scope, info, session, sharp: loadSharp(), appDir, projectRoot, outDir, report: join(dirname(file), 'report.json') })
}

// The dev server's own plugins.
function pageServer() {
  const resume = resumeHmr(appDir)
  return [phosphorIcons(appDir), inlineShellIcons(appDir), shellBundle(appDir, resume.api.renew), registryData(appDir), sameSheet(), prototypeServer(session), resume, reactSource(), preload(resume.api)]
}

export default defineConfig(async ({ mode }) => ({
  // In a share the share plugins come before Tailwind's, which must see shell.css with its
  // sources narrowed to what is shared.
  plugins: mode === 'share' ? [projectCode({ root: projectRoot, appDir }), framework, ...await shareMode(), tailwind()] : [projectCode({ root: projectRoot, appDir }), framework, tailwind(), ...pageServer()],
  // An inline config stops Vite from loading the project's own PostCSS config from above.
  css: { postcss: {} },
  // A project file's own aliases (`@/lib/cn`) come from the tsconfig nearest to it. A project with its
  // packages installed has a React (or Vue) of its own, and a second one breaks every hook.
  resolve: { alias: { '@project': session.project }, tsconfigPaths: true, dedupe: ['react', 'react-dom', 'vue'] },
  // The shell's sheet runs on React in every stack; bundled up front, a Vue app doesn't reload
  // the first time it opens.
  optimizeDeps: { include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', '@base-ui/react/dialog', '@base-ui/react/drawer', '@base-ui/react/menu', '@base-ui/react/tooltip', 'modern-screenshot', 'qrcode-generator'] },
  server: {
    host: '127.0.0.1',
    port: session.port,
    strictPort: true,
    // Reached through `tailscale serve` as <machine>.<tailnet>.ts.net.
    allowedHosts: ['.ts.net'],
    // Only the page itself calls this server. Vite's default CORS answers a preflight from any
    // localhost page, which would let another dev server on this Mac send JSON to /__proto.
    cors: false,
    // Vite checks a file's real path, so a project reached through a link (macOS /tmp is
    // /private/tmp) is allowed by both names.
    fs: {
      allow: [...new Set([session.project, real(session.project), projectRoot, real(projectRoot), join(homedir(), '.prototypes', '_cache')])],
      // Keep Vite's default exclusions, wakeup credentials, local rules and the briefs that quote them off static routes.
      deny: ['.env', '.env.*', '.npmrc', 'id_{rsa,dsa,ecdsa,ed25519}', '*.{crt,pem,key,p12,pfx,jks}', '**/.git/**', '**/.proto/inbox/**', '**/.proto/rules/**', '**/.proto/decisions/**', '**/.proto/*.json'],
    },
    // The server's own log and pid live in .proto/; changes there are not edits.
    watch: { ignored: ['**/.proto/**'] },
  },
}))
