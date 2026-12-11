// Installs dependencies when any package listed in package.json is missing from node_modules
// (first run, or after an update added a library). Runs before `npm run dev`, `npm start` and `npm run tablet`.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
export const missing = names.filter((n) => !fs.existsSync(path.join(root, 'node_modules', ...n.split('/'), 'package.json')))

export function ensureDeps() {
  if (!missing.length) return
  console.log(`Installing missing libraries (${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ', …' : ''}). This takes a minute…`)
  // npm sets npm_execpath when this runs through an npm script; otherwise fall back to the npm command (npm.cmd on Windows).
  const viaNpm = process.env.npm_execpath && /npm-cli\.js$/.test(process.env.npm_execpath)
  const r = viaNpm
    ? spawnSync(process.execPath, [process.env.npm_execpath, 'install', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit' })
    : spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
  if (r.status !== 0) { console.error('Install failed. Check your internet connection, then run: npm install'); process.exit(1) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) ensureDeps()
