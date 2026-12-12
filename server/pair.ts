import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import type { IncomingMessage, ServerResponse } from 'node:http'

// Tablet mode: the app is served to other devices on the home network. Anyone on the Wi-Fi could otherwise open it, so every
// request from outside this computer needs a pairing cookie, earned once with a 6-digit code shown only in the laptop's terminal.
export const COOKIE = 'learnos_pair' // owner
export const GUEST_COOKIE = 'learnos_guest' // guest (separate token set)
export type Role = 'owner' | 'guest'
const MAX_TRIES = 5 // wrong codes per client address
const LOCK_MS = 10 * 60_000
const TOKEN_MS = 30 * 24 * 3600_000 // a paired device stays paired for 30 days, also across restarts
const GLOBAL_TRIES = 30 // wrong codes from everyone together before all pairing attempts pause briefly
const GLOBAL_PAUSE_MS = 60_000

export const clientIp = (a: string | undefined) => (a ?? '').replace(/^::ffff:/, '')
export const isLoopback = (a: string | undefined) => !!a && (a === '::1' || /^(::ffff:)?127\./.test(a))
// 10.x, 172.16-31.x, 192.168.x (home and office networks). Link-local and public addresses are left out.
export const isPrivate4 = (a: string) => /^10\./.test(a) || /^192\.168\./.test(a) || /^172\.(1[6-9]|2\d|3[01])\./.test(a)
export function lanAddresses(ifaces: ReturnType<typeof os.networkInterfaces> = os.networkInterfaces()): string[] {
  const out: string[] = []
  for (const list of Object.values(ifaces)) for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal && isPrivate4(i.address) && !out.includes(i.address)) out.push(i.address)
  return out
}
export const lanOrigins = (ips: string[], port: number) => ips.map((ip) => `${ip}:${port}`)

const eq = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
const cookieOf = (req: IncomingMessage, name: string) => new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]+)`).exec(String(req.headers.cookie ?? ''))?.[1] ?? ''

const page = (msg: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pair this device</title><style>body{font:18px/1.5 system-ui,sans-serif;max-width:28rem;margin:12vh auto;padding:0 1rem;color:#111}input{font:inherit;padding:.5rem;width:9rem;letter-spacing:.2em}button{font:inherit;padding:.5rem 1rem}p.e{color:#a00}</style></head><body><h1>Pair this device</h1><p>Type the 6-digit code you were given. The owner's code is shown in the window where learnos was started.</p>${msg ? `<p class="e" role="alert">${msg}</p>` : ''}<form method="post" action="/pair"><label for="c">Code</label> <input id="c" name="code" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]{6}" autofocus required> <button type="submit">Pair</button></form></body></html>`

export interface Pairing { code: string; guestCode: string | null; handle: (req: IncomingMessage, res: ServerResponse) => boolean; paired: () => number }

// Paired devices are remembered as SHA-256 hashes of their token (never the token itself), each with its role, expiry and the address it was issued to.
// A token copied by someone else on the same Wi-Fi is refused from another address.
interface Rec { role: Role; exp: number; ip: string }
const sha = (t: string) => crypto.createHash('sha256').update(t).digest('hex')
function loadTokens(file: string | undefined, now: number): Map<string, Rec> {
  const m = new Map<string, Rec>()
  if (!file) return m
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (Array.isArray(j)) for (const r of j) if (r && /^[0-9a-f]{64}$/.test(r.h) && (r.role === 'owner' || r.role === 'guest') && typeof r.exp === 'number' && r.exp > now && typeof r.ip === 'string') m.set(r.h, { role: r.role, exp: r.exp, ip: r.ip })
  } catch { /* no file yet, or unreadable: devices pair again */ }
  return m
}
function saveTokens(file: string | undefined, m: Map<string, Rec>, now: number) {
  if (!file) return
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify([...m].filter(([, r]) => r.exp > now).map(([h, r]) => ({ h, ...r }))), { mode: 0o600 })
    fs.renameSync(tmp, file)
    try { fs.chmodSync(file, 0o600) } catch { /* not supported on this system */ }
  } catch { /* the device just has to pair again after a restart */ }
}

// handle() returns true when the request may continue to the app (this computer, or a paired device); otherwise it has already answered.
// On true it sets req.learnosRole: 'owner' (this computer, or the owner's own device) or 'guest' (someone given the guest code). Guests is null when switched off.
const rnd = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
export function createPairing(o: { code?: string; guestCode?: string | null; now?: () => number; tokenFile?: string } = {}): Pairing {
  const code = o.code ?? rnd()
  const guestCode = o.guestCode === null ? null : o.guestCode ?? (() => { let g = rnd(); while (g === code) g = rnd(); return g })()
  const now = o.now ?? Date.now
  const known = loadTokens(o.tokenFile, now())
  const tries = new Map<string, { fails: number; lockedUntil: number }>() // wrong codes per client address
  let gFails = 0, gPausedUntil = 0
  const html = (res: ServerResponse, status: number, msg = '') => { res.statusCode = status; res.setHeader('content-type', 'text/html; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.end(page(msg)) }
  // Counts wrong tries per client address (5 in 10 minutes), plus a short pause for everyone when many addresses fail together; 'locked' while either holds.
  const attempt = (given: string, ip: string): Role | 'bad' | 'locked' => {
    const t = now()
    const e = tries.get(ip) ?? { fails: 0, lockedUntil: 0 }
    if (t < e.lockedUntil) return 'locked' // this address is locked out, even for the right code
    // A correct code always works while this address is not locked: the all-address pause cannot be used to shut the owner out.
    if (/^\d{6}$/.test(given)) {
      if (eq(given, code)) { tries.delete(ip); return 'owner' }
      if (guestCode && eq(given, guestCode)) { tries.delete(ip); return 'guest' }
    }
    if (t < gPausedUntil) return 'locked'
    if (tries.size > 1000) for (const [k, v] of tries) if (v.lockedUntil < t && v.fails === 0) tries.delete(k)
    if (++gFails >= GLOBAL_TRIES) { gPausedUntil = t + GLOBAL_PAUSE_MS; gFails = 0 }
    if (++e.fails >= MAX_TRIES) { e.lockedUntil = t + LOCK_MS; e.fails = 0; tries.set(ip, e); return 'locked' }
    tries.set(ip, e)
    return 'bad'
  }
  const grant = (res: ServerResponse, role: Role, ip: string) => {
    const t = crypto.randomBytes(32).toString('base64url')
    for (const [h, r] of known) if (r.exp <= now()) known.delete(h)
    known.set(sha(t), { role, exp: now() + TOKEN_MS, ip })
    saveTokens(o.tokenFile, known, now())
    res.statusCode = 303
    const c = `${role === 'owner' ? COOKIE : GUEST_COOKIE}=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`
    res.setHeader('set-cookie', role === 'owner' ? [c] : [c, 'learnos_role=guest; SameSite=Strict; Path=/; Max-Age=2592000']) // the second one is readable by the page, so a guest's browser keeps its own keys and data
    res.setHeader('location', '/')
    res.setHeader('cache-control', 'no-store')
    res.end()
  }
  const verdict = (res: ServerResponse, r: 'bad' | 'locked') => html(res, r === 'locked' ? 429 : 401, r === 'locked' ? 'Too many wrong codes. Try again in a few minutes, or restart learnos for a new code.' : 'That code is not right.')
  function handle(req: IncomingMessage, res: ServerResponse): boolean {
    const role = (r: Role) => { ;(req as { learnosRole?: Role }).learnosRole = r; return true }
    if (isLoopback(req.socket.remoteAddress)) return role('owner')
    const ip = clientIp(req.socket.remoteAddress)
    const mine = (tok: string, r: Role) => { const k = tok ? known.get(sha(tok)) : undefined; return !!k && k.role === r && k.exp > now() && k.ip === ip }
    if (mine(cookieOf(req, COOKIE), 'owner')) return role('owner')
    if (mine(cookieOf(req, GUEST_COOKIE), 'guest')) return role('guest')
    const url = new URL(req.url ?? '/', 'http://x')
    if (req.method === 'GET' && url.pathname === '/' && url.searchParams.has('pair')) { // the printed link: exchange the code for a cookie, then drop it from the address bar
      const r = attempt(url.searchParams.get('pair') ?? '', ip)
      if (r === 'owner' || r === 'guest') grant(res, r, ip); else verdict(res, r)
      return false
    }
    if (req.method === 'POST' && url.pathname === '/pair') {
      let body = ''
      req.on('data', (c) => { body += c; if (body.length > 200) req.destroy() })
      req.on('end', () => { const r = attempt(new URLSearchParams(body).get('code') ?? '', ip); if (r === 'owner' || r === 'guest') grant(res, r, ip); else verdict(res, r) })
      return false
    }
    html(res, 401)
    return false
  }
  return { code, guestCode, handle, paired: () => known.size }
}
