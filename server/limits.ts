import crypto from 'node:crypto'

// Hosted-mode limits and metrics. Everything is in memory. Salted hashes only: raw IPs and keys are never stored or logged.
// The salt rotates every UTC day, and the counters are cleared with it.
const today = () => new Date().toISOString().slice(0, 10)
let salt = { day: '', v: '' }
const ipHits = new Map<string, { n: number; t: number }>()
const keyCalls = new Map<string, number>()

function rotate() {
  if (salt.day !== today()) {
    salt = { day: today(), v: crypto.randomBytes(16).toString('hex') }
    ipHits.clear()
    keyCalls.clear()
  }
}
export const whoHash = (x: string) => hash(x)
const hash = (x: string) => { rotate(); return crypto.createHash('sha256').update(salt.v + x).digest('hex').slice(0, 16) }

// shortcut: fixed one-minute window per IP hash, not a sliding one; clears everything past 50k entries. Upgrade if abuse shows up.
export function ipLimited(ip: string, limit = Number(process.env.LEARNOS_IP_RATE) || 60, now = Date.now()): boolean {
  const h = hash(ip)
  if (ipHits.size > 50_000) ipHits.clear()
  const e = ipHits.get(h)
  if (!e || now - e.t >= 60_000) { ipHits.set(h, { n: 1, t: now }); return false }
  return ++e.n > limit
}

// True when this key has used up today's model calls. No key material means no count (the call fails with NO_KEY anyway).
export function keyCapHit(keyMaterial: string, cap = Number(process.env.LEARNOS_USER_CAP) || 300): boolean {
  if (!keyMaterial) return false
  const h = hash(keyMaterial)
  if (keyCalls.size > 50_000) keyCalls.clear()
  const n = (keyCalls.get(h) ?? 0) + 1
  keyCalls.set(h, n)
  return n > cap
}

// Per route: count, errors (status >= 400) and the median of the last 200 durations.
const routes = new Map<string, { count: number; errors: number; ms: number[] }>()
export function record(route: string, ms: number, status: number) {
  const r = routes.get(route) ?? { count: 0, errors: 0, ms: [] }
  r.count++
  if (status >= 400) r.errors++
  r.ms.push(ms)
  if (r.ms.length > 200) r.ms.shift()
  routes.set(route, r)
}
export const snapshot = () =>
  Object.fromEntries([...routes].map(([k, r]) => [k, { count: r.count, errors: r.errors, p50ms: [...r.ms].sort((a, b) => a - b)[Math.floor(r.ms.length / 2)] ?? 0 }]))
