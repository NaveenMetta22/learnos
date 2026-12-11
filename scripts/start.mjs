// `npm start`: check Node, build the app if dist/ is missing or older than src/, then run the local server. Plain JS on purpose: it must run on a Node too old for server/main.ts.
import { spawnSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const [maj, min] = process.versions.node.split('.').map(Number)
if (maj < 22 || (maj === 22 && min < 18)) {
  console.error(`learnos needs Node.js 22.18 or newer (you have ${process.versions.node}). Get Node 24 LTS at https://nodejs.org (the LTS button), then run this again.`)
  process.exit(1)
}
if (!process.features.typescript) {
  console.error('This Node.js build cannot run TypeScript files (some Linux package managers ship such a build). Install the official one from https://nodejs.org (or with nvm), then run this again.')
  process.exit(1)
}
;(await import('./deps.mjs')).ensureDeps() // installs any library an update added (otherwise the app shows an import error)

// newest modified time under the given paths, ignoring dot files
const newest = (p) => {
  let t = 0
  try {
    const st = fs.statSync(p)
    if (!st.isDirectory()) return st.mtimeMs
    for (const n of fs.readdirSync(p)) if (!n.startsWith('.')) t = Math.max(t, newest(path.join(p, n)))
  } catch { /* missing */ }
  return t
}
const built = newest(path.join(root, 'dist', 'index.html'))
const src = Math.max(...['src', 'public', 'index.html', 'package-lock.json', 'vite.config.ts', 'tsconfig.app.json'].map((n) => newest(path.join(root, n))))
if (!built || src > built) {
  console.log('Building the app (first start, or the code changed). This takes a minute...')
  const r = spawnSync(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: root, stdio: 'inherit' })
  if (r.status !== 0) { console.error('The build failed. See the messages above.'); process.exit(1) }
}
const child = spawn(process.execPath, [path.join(root, 'server', 'main.ts')], { cwd: root, stdio: 'inherit', env: { LEARNOS_OPEN: '1', ...process.env, ...(process.argv.includes('--tablet') ? { LEARNOS_TABLET: '1', HOST: '0.0.0.0', ...(process.argv.includes('--no-guests') ? { LEARNOS_NO_GUESTS: '1' } : {}) } : {}) } })
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s))
child.on('exit', (code) => process.exit(code ?? 0))
