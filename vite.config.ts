import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { apiPlugin } from './server/plugin.ts'

// At build: version sw.js's cache from a hash of the emitted files and list the assets to precache (index.html's own, plus the rest while they are small).
function swPrecache(): Plugin {
  let out = 'dist'
  return {
    name: 'learnos-sw-precache',
    apply: 'build',
    configResolved(c) { out = path.resolve(c.root, c.build.outDir) },
    closeBundle() {
      const sw = path.join(out, 'sw.js')
      if (!fs.existsSync(sw)) return
      const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
      const assets = fs.existsSync(path.join(out, 'assets')) ? walk(path.join(out, 'assets')).sort() : []
      const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8')
      const own = new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]))
      const url = (f: string) => '/' + path.relative(out, f).split(path.sep).join('/')
      const total = assets.reduce((n, f) => n + fs.statSync(f).size, 0)
      const list = [...new Set([...own, ...(total <= 3_000_000 ? assets.map(url) : [])])]
      const h = crypto.createHash('sha256').update(html)
      for (const f of assets) h.update(url(f)).update(fs.readFileSync(f))
      const src = fs.readFileSync(sw, 'utf8')
      const next = src.replace("'learnos-shell-dev'", `'learnos-shell-${h.digest('hex').slice(0, 10)}'`).replace('const PRECACHE = [] // __PRECACHE__', `const PRECACHE = ${JSON.stringify(list)}`)
      if (next === src) throw new Error('sw.js markers not found')
      fs.writeFileSync(sw, next)
    },
  }
}

const version = (JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version?: string }).version ?? 'unknown'

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), apiPlugin(), swPrecache()],
  server: { port: 5173, strictPort: true, host: '127.0.0.1', fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.learnos-keys*', '**/CONDOM-REPORT.md', '**/server/**', '**/data/**', '**/.learnos-*'] } }, // the sealed-answer file and server code must never be served as static files
  test: { setupFiles: ['./src/test-setup.ts'], env: { LEARNOS_FIND: 'off', LEARNOS_KEEP_ORDER: '1', LEARNOS_KEYS_FILE: path.join(os.tmpdir(), 'learnos-test-keys.json') } },
})
