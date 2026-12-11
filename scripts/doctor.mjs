// `npm run doctor`: plain checks of this install. Prints key names only, never values.
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.PORT) || 8787
const ok = (m) => console.log(`  OK    ${m}`)
const no = (m, fix) => console.log(`  FIX   ${m}${fix ? `  ->  ${fix}` : ''}`)
const info = (m) => console.log(`  info  ${m}`)

console.log('learnos doctor\n')
const [maj, min, pat] = process.versions.node.split('.').map(Number)
// the app needs 22.18+; the test tool (jsdom) wants ^22.22.2, ^24.15 or 26+, and older ones only print npm warnings
const devOk = (maj === 22 && (min > 22 || (min === 22 && pat >= 2))) || (maj === 24 && min >= 15) || maj >= 26
if (maj > 22 || (maj === 22 && min >= 18)) {
  ok(`Node ${process.versions.node}: the app runs`)
  if (!devOk) info('npm may warn (EBADENGINE) about test tools. Harmless for using the app. Node 24 LTS removes the warning.')
} else no(`Node ${process.versions.node} is too old (the app needs 22.18 or newer)`, 'install Node 24 LTS from https://nodejs.org')
if (!process.features.typescript) no('this Node build cannot run TypeScript files', 'install the official Node from https://nodejs.org')
if (fs.existsSync(path.join(root, 'node_modules', 'express'))) ok('dependencies installed')
else no('dependencies are not installed', 'run: npm install')
if (fs.existsSync(path.join(root, 'dist', 'index.html'))) ok('app is built (dist/)')
else info('app is not built yet; npm start builds it')

await new Promise((done) => {
  const s = net.createServer()
  s.once('error', () => { no(`port ${port} is busy (learnos may already be running)`, 'stop it, or use PORT=8788 npm start'); done() })
  s.listen(port, '127.0.0.1', () => s.close(() => { ok(`port ${port} is free`); done() }))
})

const env = {}
try {
  for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (m && m[2]) env[m[1]] = m[2]
  }
} catch { /* no key file yet */ }
const has = (k) => !!(env[k] || process.env[k])
const found = [['Gemini', 'GEMINI_API_KEY'], ['OpenRouter', 'OPENROUTER_API_KEY'], ['NVIDIA', 'NVIDIA_API_KEY'], ['Other provider', 'CUSTOM_API_KEY']].filter(([, k]) => has(k)).map(([n]) => n)
if (found.length) ok(`model keys set for: ${found.join(', ')}`)
else no('no model key yet', 'open the app and paste one in Settings (see docs/PROVIDERS.md)')
if (has('SEARCH_API_KEY')) ok('web search key is set'); else info('no web search key (optional)')

const dir = path.resolve(process.env.LEARNOS_DATA_DIR || path.join(root, 'data'))
try {
  const st = fs.statSync(path.join(dir, 'learnos-data.json'))
  ok(`data file found: ${path.join(dir, 'learnos-data.json')} (last saved ${st.mtime.toLocaleString()}, ${Math.round(st.size / 1024)} KB)`)
} catch { info(`no data file yet in ${dir} (it appears after you learn something)`) }
