// Performance budgets. Run after `npx vite build`:  node scripts/qa/budget.mjs [--pw <dir with playwright installed>] [--no-fcp]
// Checks: main JS chunk <= 300 KB gzip, CSS size, total dist size, server cold start to /healthz < 2 s, first contentful paint < 1.5 s.
// The server is bundled with rolldown into a temp folder (Node here cannot run .ts directly) and started on a free port with a temp data dir.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import net from 'node:net'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d }
const dist = path.join(root, 'dist')
const KB = (n) => (n / 1024).toFixed(1) + ' KB'
const results = []
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  [${detail}]`) }
if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('dist/ is missing: run `npx vite build` first'); process.exit(2) }

// 1. sizes
const files = []
const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else files.push(p) } }
walk(dist)
const gz = (p) => zlib.gzipSync(fs.readFileSync(p), { level: 9 }).length
const sized = files.map((p) => ({ f: path.relative(dist, p), raw: fs.statSync(p).size, ext: path.extname(p) }))
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
const mainRel = /<script[^>]+src="\/?(assets\/[^"]+\.js)"/.exec(html)?.[1]
const preloads = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/?(assets\/[^"]+)"/g)].map((m) => m[1])
const main = sized.find((s) => s.f === mainRel)
const mainGz = gz(path.join(dist, mainRel))
check('main JS chunk <= 300 KB gzip', mainGz <= 300 * 1024, `${mainRel}: ${KB(main.raw)} raw, ${KB(mainGz)} gzip`)
console.log('  initial modulepreloads:', preloads.length ? preloads.join(', ') : '(none)')
const js = sized.filter((s) => s.ext === '.js' || s.ext === '.mjs').map((s) => ({ ...s, gz: gz(path.join(dist, s.f)) })).sort((a, b) => b.gz - a.gz)
console.log('  biggest JS chunks (gzip):'); for (const s of js.slice(0, 6)) console.log(`    ${KB(s.gz).padStart(9)}  ${s.f}`)
const css = sized.filter((s) => s.ext === '.css').map((s) => ({ ...s, gz: gz(path.join(dist, s.f)) }))
const cssRaw = css.reduce((a, b) => a + b.raw, 0), cssGz = css.reduce((a, b) => a + b.gz, 0)
check('CSS total <= 100 KB raw / 20 KB gzip', cssRaw <= 100 * 1024 && cssGz <= 20 * 1024, css.map((c) => `${c.f} ${KB(c.raw)}/${KB(c.gz)}gz`).join('; '))
const total = sized.reduce((a, b) => a + b.raw, 0)
const noMap = sized.filter((s) => !s.f.endsWith('.map')).reduce((a, b) => a + b.raw, 0)
check('total dist <= 6 MB', noMap <= 6 * 1024 * 1024, `${(noMap / 1048576).toFixed(2)} MB over ${sized.length} files (fonts + pdf worker included)`)
const lazy = ['pdf-', 'pdf.worker', 'katex-', 'mhchem-'].map((k) => `${k}: ${sized.filter((s) => s.f.includes(k)).map((s) => `${s.f.replace('assets/', '')} ${KB(gz(path.join(dist, s.f)))}gz`).join(', ') || 'none'}`)
console.log('  separate (lazy) chunks:'); lazy.forEach((l) => console.log('    ' + l))
const mainTxt = fs.readFileSync(path.join(dist, mainRel), 'utf8')
console.log(`  main chunk contains: IndexedDB docstore "learnos-docs": ${/learnos-docs/.test(mainTxt)}, pdfjs call sites (import() of the lazy pdf chunk): ${/getDocument\(/.test(mainTxt) ? 'yes, the library itself is the separate pdf chunk' : 'no'}`)

// 2. server cold start
const free = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-budget-'))
const bundle = path.join(tmp, 'main.mjs')
const b = spawnSync('npx', ['rolldown', 'server/main.ts', '--platform', 'node', '--format', 'esm', '--external', 'express,compression', '-o', bundle], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' })
if (b.status !== 0 || !fs.existsSync(bundle)) { console.log('SKIP  server bundle failed:', (b.stderr || b.stdout || '').slice(0, 300)); process.exit(1) }
fs.symlinkSync(path.join(root, 'node_modules'), path.join(tmp, 'node_modules'), 'junction') // so the bundle finds express
const port = await free()
const t0 = performance.now()
const srv = spawn(process.execPath, [bundle], { cwd: root, env: { ...process.env, PORT: String(port), LEARNOS_DATA_DIR: path.join(tmp, 'data') }, stdio: 'ignore' })
let up = false, ms = 0
while (performance.now() - t0 < 10000) {
  try { const r = await fetch(`http://localhost:${port}/healthz`); if (r.ok) { up = true; ms = performance.now() - t0; break } } catch { /* not yet */ }
  await new Promise((r) => setTimeout(r, 10))
}
check('server cold start to /healthz < 2 s', up && ms < 2000, up ? `${ms.toFixed(0)} ms (node process spawn included)` : 'did not come up')

// 3. first contentful paint
if (up && !process.argv.includes('--no-fcp')) {
  let chromium
  try {
    const pw = arg('pw', process.env.PW_DIR)
    const m = pw ? await import(pathToFileURL(createRequire(path.join(pw, 'x.js')).resolve('playwright')).href) : await import('playwright')
    chromium = m.chromium ?? m.default?.chromium
  } catch { /* handled below */ }
  if (!chromium) console.log('SKIP  FCP: playwright not found (pass --pw <dir> or set PW_DIR)')
  else {
    const br = await chromium.launch(); const fcps = []
    for (let i = 0; i < 5; i++) {
      const ctx = await br.newContext({ viewport: { width: 1024, height: 768 } }) // fresh context each time: cold cache
      await ctx.addInitScript(() => { try { localStorage.setItem('learnos.age13', '1') } catch {} })
      const p = await ctx.newPage()
      await p.goto(`http://localhost:${port}/`, { waitUntil: 'load' })
      await p.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0, null, { timeout: 5000 }).catch(() => {})
      fcps.push(await p.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1))
      await ctx.close()
    }
    await br.close()
    fcps.sort((a, c) => a - c)
    const med = fcps[Math.floor(fcps.length / 2)]
    check('first contentful paint (localhost, median of 5) < 1.5 s', med > 0 && med < 1500, `median ${med.toFixed(0)} ms, runs ${fcps.map((x) => x.toFixed(0)).join('/')} ms`)
  }
}
srv.kill()
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* temp */ }
const bad = results.filter((r) => !r).length
console.log(`\n${results.length - bad}/${results.length} passed`)
process.exit(bad ? 1 : 0)
