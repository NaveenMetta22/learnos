import fs from 'node:fs'
import path from 'node:path'
import { dataDir } from './datafile.ts'
import { keyHash } from './models.ts'

// What kind of key is this (free or paid)? Never stored by key: only by provider + the first 16 hex chars of SHA-256(key). No raw key is ever written or returned.
// Sources, in order of trust: OpenRouter reports it itself (GET /api/v1/key, is_free_tier); Gemini and custom providers expose nothing, so the learner says it (a switch);
// NVIDIA's build.nvidia.com keys are trial keys. "observed" is only an inference from today's 429s, and always shown as one.
// Docs: https://openrouter.ai/docs/api-reference/limits , https://ai.google.dev/gemini-api/docs/billing , https://ai.google.dev/gemini-api/docs/rate-limits
export type TierSource = 'reported' | 'user' | 'observed' | 'trial' | 'unknown'
export interface TierPolicy { paid: boolean | null; source: TierSource; strongModelAllowed: boolean; concurrency: number; extendedOutput: boolean }
export interface OrInfo { at: number; isFree: boolean | null; limit: number | null; usage: number | null; ok: boolean }
export interface DayStats { day: string; calls: number; q429: number; refused: string[] }
interface Rec { provider: string; billing?: boolean; or?: OrInfo; stats?: DayStats }
export const TTL = 24 * 3600_000
export const OBSERVE_AT = 3 // quota 429s in one day before we say the errors look like free-tier limits
export const keyHashOf = (_provider: string, key: string) => keyHash(key) // models.ts's hash; the provider is a separate part of every record key
const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10)
const file = () => path.join(dataDir(), 'learnos-tier.json')

let mem: Record<string, Rec> | null = null
const load = (): Record<string, Rec> => {
  if (mem) return mem
  try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); mem = j && typeof j === 'object' && !Array.isArray(j) ? j : {} } catch { mem = {} }
  return mem!
}
const save = () => {
  try { fs.mkdirSync(dataDir(), { recursive: true }); const f = file(); fs.writeFileSync(f, JSON.stringify(mem ?? {}), { mode: 0o600 }); fs.chmodSync(f, 0o600) } catch { /* a read-only folder only loses persistence */ }
}
export const resetTier = () => { mem = null } // tests (re-reads the file)
const rec = (provider: string, id: string): Rec => { const m = load(); const k = provider + ':' + id; if (!m[k]) { if (Object.keys(m).length > 500) for (const x of Object.keys(m).slice(0, 100)) delete m[x]; m[k] = { provider } } return m[k] }
const peek = (provider: string, id: string): Rec | undefined => load()[provider + ':' + id]

export function setBilling(provider: string, id: string, on: boolean) { rec(provider, id).billing = !!on; save() }

// Observed per key per day: calls, quota 429s, the models that refused. Numbers and model names only.
export function observe(provider: string, id: string, o: { model?: string; status?: number; quota?: boolean }, now = Date.now()) {
  const r = rec(provider, id)
  if (!r.stats || r.stats.day !== today(now)) r.stats = { day: today(now), calls: 0, q429: 0, refused: [] }
  r.stats.calls++
  if (o.status === 429 && o.quota !== false) { r.stats.q429++; const m = String(o.model ?? '').slice(0, 80); if (m && !r.stats.refused.includes(m) && r.stats.refused.length < 20) r.stats.refused.push(m) }
  save()
}
// Does a 429 body speak of quota (not a plain rate burst)?
export const isQuota429 = (text: string) => /RESOURCE_EXHAUSTED|quota/i.test(text)
export const statsToday = (provider: string, id: string, now = Date.now()): DayStats => { const s = peek(provider, id)?.stats; return s && s.day === today(now) ? s : { day: today(now), calls: 0, q429: 0, refused: [] } }

export interface TierView { provider: string; paid: boolean | null; source: TierSource; label: string; inference?: string; billing?: boolean; limits?: string; or?: { limit: number | null; usage: number | null }; today: { calls: number; q429: number; refused: string[] } }
export const SOURCE_LABEL: Record<TierSource, string> = { reported: 'reported by OpenRouter', user: 'you said', observed: 'observed (an inference)', trial: 'trial', unknown: 'not known' }
export const OR_LIMITS = '20/min; 50/day, or 1000/day if you\'ve bought 10+ credits'

export function tierOf(provider: string, id: string, now = Date.now()): TierView {
  const r = peek(provider, id), st = statsToday(provider, id, now)
  const base = { provider, today: { calls: st.calls, q429: st.q429, refused: st.refused } }
  if (provider === 'nvidia') return { ...base, paid: false, source: 'trial', label: 'Trial key (limits not published)' }
  if (provider === 'openrouter') {
    const o = r?.or
    if (o?.ok && o.isFree !== null) return { ...base, paid: !o.isFree, source: 'reported', label: o.isFree ? 'Free tier (never bought credits)' : 'Paid (credits bought)', limits: OR_LIMITS, or: { limit: o.limit, usage: o.usage } }
    return { ...base, paid: null, source: 'unknown', label: 'Not known yet', limits: OR_LIMITS }
  }
  const billing = r?.billing
  if (billing === true && st.q429 >= OBSERVE_AT) return { ...base, paid: false, source: 'observed', label: 'Looks like free-tier limits', inference: `Inference only: ${st.q429} quota errors today although you said billing is on. Check the project in Google AI Studio.`, billing }
  if (billing === true) return { ...base, paid: true, source: 'user', label: 'Paid (billing on)', billing }
  if (billing === false) return { ...base, paid: false, source: 'user', label: 'Free (billing off)', billing }
  return { ...base, paid: provider === 'gemini' ? false : null, source: 'unknown', label: provider === 'gemini' ? 'Treated as free' : 'Not known', billing: false }
}

// What the call layer may do with this key. Paid: strong model, 4 at once, longer output. Free or unknown: no strong model unless the learner picked one, 2 at once, normal output.
export function tierPolicy(provider: string, keyHash: string, now = Date.now()): TierPolicy {
  const t = tierOf(provider, keyHash, now), paid = t.paid === true
  return { paid: t.paid, source: t.source, strongModelAllowed: paid, concurrency: paid ? 4 : 2, extendedOutput: paid }
}

export type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<any> }>
// OpenRouter reports the account itself. One try, 8 s; a failure is remembered for an hour so it cannot storm.
export async function refreshOpenRouter(key: string, o: { force?: boolean; fetchImpl?: FetchLike; now?: number } = {}): Promise<OrInfo | undefined> {
  const now = o.now ?? Date.now(), id = keyHashOf('openrouter', key), r = peek('openrouter', id)
  if (!o.force && r?.or && now - r.or.at < (r.or.ok ? TTL : 3600_000)) return r.or
  const f = o.fetchImpl ?? ((u, i) => fetch(u, i as RequestInit) as any)
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000)
  let info: OrInfo
  try {
    const res = await f('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${key}` }, signal: ac.signal })
    const d = res.ok ? (await res.json())?.data : null
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    info = d && typeof d === 'object' ? { at: now, ok: true, isFree: typeof d.is_free_tier === 'boolean' ? d.is_free_tier : null, limit: n(d.limit), usage: n(d.usage) } : { at: now, ok: false, isFree: null, limit: null, usage: null }
  } catch { info = { at: now, ok: false, isFree: null, limit: null, usage: null } } finally { clearTimeout(t) }
  rec('openrouter', id).or = info; save()
  return info
}
