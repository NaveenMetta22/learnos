import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import path from 'node:path'
import express from 'express'
import compression from 'compression'
import { handleApi } from './api.ts'
import { snapshot } from './limits.ts'
import { dataDir } from './datafile.ts'
import { errorHandler, shellStatus } from './errors.ts'
import { createPairing, lanAddresses, lanOrigins } from './pair.ts'

// Production server: serves dist/ and mounts the same API handler the Vite dev plugin uses.
// Env: PORT (8787), HOST (0.0.0.0 to listen on all interfaces, else 127.0.0.1), HOSTED=1, LEARNOS_DATA_DIR (local snapshot folder, default ./data), LEARNOS_OPEN=1 (open the browser), ALLOWED_ORIGINS (comma list, required when hosted),
// LEARNOS_TABLET=1 (npm run tablet: listen on the home network for a tablet, pairing code required; also on whenever HOST=0.0.0.0 and not hosted),
// TRUST_PROXY (express "trust proxy" value, for example 1), HSTS=1 (only behind TLS), METRICS_TOKEN, LEARNOS_USER_CAP, LEARNOS_IP_RATE.
const hosted = process.env.HOSTED === '1'
const port = Number(process.env.PORT) || 8787
const tablet = !hosted && (process.env.LEARNOS_TABLET === '1' || process.env.HOST === '0.0.0.0')
const host = process.env.HOST === '0.0.0.0' || tablet ? '0.0.0.0' : '127.0.0.1'
const origins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')).filter(Boolean)
// Local use has ONE address, http://localhost:PORT: browser storage is per address, so 127.0.0.1 would show an empty app.
const lan = tablet ? lanAddresses() : []
const allowed = origins.length ? origins : hosted ? [] : [`127.0.0.1:${port}`, `localhost:${port}`, '127.0.0.1:5173', 'localhost:5173', ...lanOrigins(lan, port)]
const pairing = tablet ? createPairing({ tokenFile: path.join(dataDir(), 'pairing-tokens.json'), guestCode: process.env.LEARNOS_NO_GUESTS === '1' ? null : undefined }) : null
if (hosted && !allowed.length) { console.error('HOSTED=1 needs ALLOWED_ORIGINS (for example https://learn.example.com)'); process.exit(1) }
const dist = path.resolve(process.cwd(), 'dist')

const app = express()
app.disable('x-powered-by')
const tp = process.env.TRUST_PROXY
if (tp) app.set('trust proxy', /^\d+$/.test(tp) ? Number(tp) : tp === 'true' ? true : tp)

const csp = "default-src 'self'; connect-src 'self' https://www.googleapis.com https://accounts.google.com; script-src 'self' https://accounts.google.com/gsi/client; img-src 'self' data: https://upload.wikimedia.org; style-src 'self' 'unsafe-inline'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; worker-src 'self'; manifest-src 'self'"
app.use((_req, res, next) => {
  res.setHeader('Content-Security-Policy', csp)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', '')
  if (process.env.HSTS === '1') res.setHeader('Strict-Transport-Security', 'max-age=31536000')
  next()
})
app.use((req, res, next) => {
  if (hosted || req.headers.host !== `127.0.0.1:${port}`) return next()
  res.redirect(308, `http://localhost:${port}${req.originalUrl}`)
})
if (pairing) app.use((req, res, next) => { if (pairing.handle(req, res)) next() }) // other devices get the pairing page until they enter the code
app.use(compression())

// Log method, path (no query), status and time. No bodies, no IPs, no headers.
app.use((req, res, next) => {
  const t0 = Date.now()
  res.on('finish', () => console.log(`${req.method} ${req.originalUrl.split("?")[0]} ${res.statusCode} ${Date.now() - t0}ms`))
  next()
})

app.get('/healthz', (_req, res) => { res.type('text/plain').send('ok') })
app.get('/metrics', (req, res) => {
  const t = process.env.METRICS_TOKEN
  const got = String(req.headers['x-metrics-token'] ?? '')
  const same = !!t && got.length === t.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(t))
  if (!same) return void res.status(404).type('text/plain').send('Not found')
  res.json(snapshot())
})
app.use('/api', (req, res) => { void handleApi(req, res, { hosted, allowed, role: (req as { learnosRole?: 'owner' | 'guest' }).learnosRole, lan: !!pairing, guests: !!pairing?.guestCode }) })
app.use(express.static(dist, {
  index: false,
  maxAge: '1h',
  setHeaders: (res, file) => {
    const base = path.basename(file)
    if (base === 'index.html') res.setHeader('Cache-Control', 'no-cache')
    else if (base === 'sw.js') { res.setHeader('Cache-Control', 'no-cache'); res.setHeader('Content-Type', 'text/javascript; charset=utf-8') }
    else if (base === 'manifest.webmanifest') { res.setHeader('Content-Type', 'application/manifest+json'); res.setHeader('Cache-Control', 'no-cache') }
    else if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  },
}))
app.use((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return void res.status(405).type('text/plain').send('Not allowed')
  res.setHeader('Cache-Control', 'no-cache')
  const code = shellStatus(req.path)
  if (code === 404 && path.extname(req.path)) return void res.status(404).type('text/plain').send('Not found') // a missing file, not a page
  res.status(code).sendFile(path.join(dist, 'index.html'))
})
app.use(errorHandler)

const server = app.listen(port, host, () => {
  if (hosted) return void console.log(`learnos listening on ${host}:${port} (hosted)`)
  const home = `localhost:${port}`
  console.log(`\nlearnos is running. Open this link in your browser:\n\n    http://${home}\n\nAlways use this exact link: browsers keep your data per address.\nYour data:  ${dataDir()}\nYour keys:  ${path.join(process.cwd(), '.env.local')} and ${path.join(process.cwd(), '.learnos-keys.json')}\nStop with Ctrl+C.\n`)
  if (pairing) {
    if (!lan.length) console.log('Sharing is on, but no home-network address was found. Connect this computer to Wi-Fi or a cable and start again.\n')
    else {
      const links = (c: string) => lan.map((ip) => `    http://${ip}:${port}/?pair=${c}`).join('\n')
      console.log(`Share on your network (same Wi-Fi). Two codes are active, new at every start:\n\n  OWNER code ${pairing.code}  your own tablet: full use, shares your saved progress. Open on the tablet:\n${links(pairing.code)}\n`)
      console.log(pairing.guestCode ? `  GUEST code ${pairing.guestCode}  other people: they see what you chose to share and learn with their own data. Open on their device:\n${links(pairing.guestCode)}\n` : '  GUEST code: off (started with --no-guests).\n')
      console.log('WARNING: this link uses plain http. Use it only on a trusted network: anyone who can see this network\'s traffic could copy the session. A paired device stays paired for 30 days (also after a restart) and is tied to its network address.\n')
      console.log('Or open the address without the part after the ? and type a code. Use the owner code on one device at a time.\n')
    }
  }
  if (process.env.LEARNOS_OPEN === '1') { // best effort, no dependencies
    const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', `http://${home}`]] : process.platform === 'darwin' ? ['open', [`http://${home}`]] : ['xdg-open', [`http://${home}`]]
    spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
  }
})
server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${port} is already in use (is learnos already running?). Start on another port with PORT=8788 npm start, or on Windows: set PORT=8788 && npm start`)
  else console.error(e.message)
  process.exit(1)
})
let closing = false
const stop = () => {
  if (closing) return
  closing = true
  console.log('shutting down')
  server.close(() => process.exit(0))
  server.closeIdleConnections()
  setTimeout(() => process.exit(1), 10_000).unref()
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
