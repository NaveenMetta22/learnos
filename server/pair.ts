import crypto from 'node:crypto'
import os from 'node:os'
import type { IncomingMessage, ServerResponse } from 'node:http'

// Tablet mode: the app is served to other devices on the home network. Anyone on the Wi-Fi could otherwise open it, so every
// request from outside this computer needs a pairing cookie, earned once with a 6-digit code shown only in the laptop's terminal.
export const COOKIE = 'learnos_pair' // owner
export const GUEST_COOKIE = 'learnos_guest' // guest (separate token set)
export type Role = 'owner' | 'guest'
const MAX_TRIES = 5
const LOCK_MS = 10 * 60_000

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

export interface Pairing { code: string; guestCode: string | null; handle: (req: IncomingMessage, res: ServerResponse) => boolean; tokens: Set<string>; guestTokens: Set<string> }

// handle() returns true when the request may continue to the app (this computer, or a paired device); otherwise it has already answered.
// On true it sets req.learnosRole: 'owner' (this computer, or the owner's own device) or 'guest' (someone given the guest code). Guests is null when switched off.
const rnd = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
export function createPairing(o: { code?: string; guestCode?: string | null; now?: () => number } = {}): Pairing {
  const code = o.code ?? rnd()
  const guestCode = o.guestCode === null ? null : o.guestCode ?? (() => { let g = rnd(); while (g === code) g = rnd(); return g })()
  const now = o.now ?? Date.now
  const tokens = new Set<string>()
  const guestTokens = new Set<string>()
  let fails = 0, lockedUntil = 0
  const html = (res: ServerResponse, status: number, msg = '') => { res.statusCode = status; res.setHeader('content-type', 'text/html; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.end(page(msg)) }
  // Counts wrong tries; false while locked.
  const attempt = (given: string): Role | 'bad' | 'locked' => {
    if (now() < lockedUntil) return 'locked'
    if (/^\d{6}$/.test(given)) {
      if (eq(given, code)) { fails = 0; return 'owner' }
      if (guestCode && eq(given, guestCode)) { fails = 0; return 'guest' }
    }
    if (++fails >= MAX_TRIES) { lockedUntil = now() + LOCK_MS; fails = 0; return 'locked' }
    return 'bad'
  }
  const grant = (res: ServerResponse, role: Role) => {
    const t = crypto.randomBytes(32).toString('base64url')
    ;(role === 'owner' ? tokens : guestTokens).add(t)
    res.statusCode = 303
    const c = `${role === 'owner' ? COOKIE : GUEST_COOKIE}=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`
    res.setHeader('set-cookie', role === 'owner' ? [c] : [c, 'learnos_role=guest; SameSite=Strict; Path=/; Max-Age=2592000']) // the second one is readable by the page, so a guest's browser keeps its own keys and data
    res.setHeader('location', '/')
    res.setHeader('cache-control', 'no-store')
    res.end()
  }
  const verdict = (res: ServerResponse, r: 'bad' | 'locked') => html(res, r === 'locked' ? 429 : 401, r === 'locked' ? 'Too many wrong codes. Try again in 10 minutes, or restart learnos for a new code.' : 'That code is not right.')
  function handle(req: IncomingMessage, res: ServerResponse): boolean {
    const role = (r: Role) => { ;(req as { learnosRole?: Role }).learnosRole = r; return true }
    if (isLoopback(req.socket.remoteAddress)) return role('owner')
    const t = cookieOf(req, COOKIE)
    if (t && tokens.has(t)) return role('owner')
    const g = cookieOf(req, GUEST_COOKIE)
    if (g && guestTokens.has(g)) return role('guest')
    const url = new URL(req.url ?? '/', 'http://x')
    if (req.method === 'GET' && url.pathname === '/' && url.searchParams.has('pair')) { // the printed link: exchange the code for a cookie, then drop it from the address bar
      const r = attempt(url.searchParams.get('pair') ?? '')
      if (r === 'owner' || r === 'guest') grant(res, r); else verdict(res, r)
      return false
    }
    if (req.method === 'POST' && url.pathname === '/pair') {
      let body = ''
      req.on('data', (c) => { body += c; if (body.length > 200) req.destroy() })
      req.on('end', () => { const r = attempt(new URLSearchParams(body).get('code') ?? ''); if (r === 'owner' || r === 'guest') grant(res, r); else verdict(res, r) })
      return false
    }
    html(res, 401)
    return false
  }
  return { code, guestCode, handle, tokens, guestTokens }
}
