import fs from 'node:fs'
import path from 'node:path'
import { dataDir } from './datafile.ts'
import { priceOf } from './models.ts'

// Token accounting: real counts from the provider's reply (Gemini usageMetadata, OpenAI-format usage), else a characters/4 estimate marked as such.
// Per day, per provider and per call type. In memory for everyone; the local learner's totals are also kept in a small file next to the snapshot so they
// survive a restart. Hosted mode persists nothing: totals are keyed by a salted hash that rotates every UTC day. Only numbers are stored, never text.
export const DEFAULT_LIMIT = 300_000
export const LIMIT_MSG = "Today's token limit is reached. Raise it in Settings or continue tomorrow."
export interface Tally { calls: number; tin: number; tout: number; est: number } // est = calls whose counts are an estimate
export interface Day { day: string; byProvider: Record<string, Tally>; byType: Record<string, Tally>; cached?: number; costUsd?: number; unpriced?: number } // cached = input tokens served from the provider's cache; costUsd = priced calls only; unpriced = tokens of models with no known price
export interface TokenView extends Day { limit: number; saver: boolean; total: number; costCap?: number }
const today = () => new Date().toISOString().slice(0, 10)
const blank = (): Day => ({ day: today(), byProvider: {}, byType: {} })
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0)
export const estimateTokens = (chars: number) => Math.ceil(Math.max(0, chars) / 4)

// What a provider said it used, or null when the reply carries no usable numbers.
export function parseUsage(j: any): { tin: number; tout: number } | null {
  const g = j?.usageMetadata
  if (g && typeof g === 'object' && (typeof g.promptTokenCount === 'number' || typeof g.candidatesTokenCount === 'number')) return { tin: num(g.promptTokenCount), tout: num(g.candidatesTokenCount) + num(g.thoughtsTokenCount) } // thinking tokens are billed as output
  const o = j?.usage
  if (o && typeof o === 'object' && (typeof o.prompt_tokens === 'number' || typeof o.completion_tokens === 'number')) return { tin: num(o.prompt_tokens), tout: num(o.completion_tokens) }
  return null
}

// Input tokens the provider served from its cache: Gemini usageMetadata.cachedContentTokenCount, OpenAI-format usage.prompt_tokens_details.cached_tokens.
export function parseCached(j: any): number {
  return num(j?.usageMetadata?.cachedContentTokenCount) || num(j?.usage?.prompt_tokens_details?.cached_tokens)
}

const mem = new Map<string, Day>()
const file = () => path.join(dataDir(), 'learnos-usage.json')
const LOCAL = 'local'
const mine = (who: string): Day => {
  let d = mem.get(who)
  if (!d && who === LOCAL) { try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); if (j && j.day === today() && j.byProvider && j.byType) d = j } catch { /* none yet */ } }
  if (!d || d.day !== today()) { if (mem.size > 50_000) mem.clear(); d = blank() }
  mem.set(who, d)
  return d
}
const add = (m: Record<string, Tally>, k: string, tin: number, tout: number, est: boolean) => {
  const t = m[k] ?? (m[k] = { calls: 0, tin: 0, tout: 0, est: 0 })
  t.calls++; t.tin += tin; t.tout += tout; if (est) t.est++
}
export function recordTokens(who: string, provider: string, type: string, tin: number, tout: number, estimated = false) {
  const d = mine(who)
  add(d.byProvider, provider, tin, tout, estimated)
  add(d.byType, type, tin, tout, estimated)
  if (who === LOCAL) { try { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(d)) } catch { /* a read-only folder only loses persistence */ } }
}
// P3 calls this with the raw reply JSON (or its usage object wrapped as {usage}) after a call: records tokens, cached tokens and the cost at the model's known price.
// Cached tokens are charged at the full input price (an upper bound), so the cap errs on the safe side. Returns the cost added (USD), 0 when the model has no known price.
export function recordUsage(who: string, provider: string, type: string, model: string, raw: any): number {
  const u = parseUsage(raw)
  if (!u) return 0
  recordTokens(who, provider, type, u.tin, u.tout)
  const d = mine(who), pr = priceOf(model)
  d.cached = (d.cached ?? 0) + parseCached(raw)
  let cost = 0
  if (pr) { cost = (u.tin * pr.in + u.tout * pr.out) / 1e6; d.costUsd = (d.costUsd ?? 0) + cost } else d.unpriced = (d.unpriced ?? 0) + u.tin + u.tout
  if (who === LOCAL) { try { fs.writeFileSync(file(), JSON.stringify(d)) } catch { /* see recordTokens */ } }
  return cost
}
export const costToday = (who: string) => mine(who).costUsd ?? 0
export const COST_MSG = "Today's spending cap is reached. Raise it in Settings or continue tomorrow."
// capUsd 0 or less = off. Throws an error the API layer maps to 429 COST_CAP.
export function checkCostCap(who: string, capUsd: number): void {
  if (capUsd > 0 && costToday(who) >= capUsd) throw Object.assign(new Error(COST_MSG), { status: 429, code: 'COST_CAP' })
}
export const tokensToday = (who: string) => Object.values(mine(who).byProvider).reduce((n, t) => n + t.tin + t.tout, 0)
// limit 0 = no limit
export const overLimit = (who: string, limit: number) => limit > 0 && tokensToday(who) >= limit
export const tokenView = (who: string, limit: number, saver: boolean, costCap = 0): TokenView => ({ ...mine(who), limit, saver, total: tokensToday(who), costCap })
export const resetTokens = () => mem.clear() // tests

// The learner's two settings travel as headers (local and hosted alike): "x-learnos-token-limit" (0 = none) and "x-learnos-saver" ('0' = off).
// A third header, "x-learnos-best-lessons" ('0' = off, default on), makes the strong model write every first lesson, outline and re-explanation.
// Header "x-learnos-cost-cap": daily spending cap in USD, 0 or missing = off.
const costCapOf = (raw: string) => { const n = Number(raw); return raw !== '' && Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000) : 0 }
export function prefsOf(h: Record<string, string | string[] | undefined>): { limit: number; saver: boolean; bestLessons: boolean; costCap: number } {
  const one = (v: string | string[] | undefined) => String(Array.isArray(v) ? v[0] : v ?? '').trim()
  const raw = one(h['x-learnos-token-limit'])
  const n = Number(raw)
  return { limit: raw !== '' && Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 1_000_000_000) : DEFAULT_LIMIT, saver: one(h['x-learnos-saver']) !== '0', bestLessons: one(h['x-learnos-best-lessons']) !== '0', costCap: costCapOf(one(h['x-learnos-cost-cap'])) }
}

// Routing. bestLessons on: the first write of any rung (R0 too) is strong and never demoted by saver; more questions are worker calls (fast).
// bestLessons off (the old rule): saver mode runs strong only for the first lesson of a deep rung (>= 5) and for diagnosis; R0 is always fast.
export type Tier = 'fast' | 'strong'
export const effTier = (saver: boolean, want: Tier, keepStrong = false): Tier => (saver && want === 'strong' && !keepStrong ? 'fast' : want)
export const conceptTier = (saver: boolean, rungs: number[], asked: number, bestLessons = false): Tier => {
  if (bestLessons) return asked === 0 ? 'strong' : 'fast'
  const want: Tier = rungs.includes(0) ? 'fast' : 'strong'
  return effTier(saver, want, asked === 0 && rungs.some((r) => r >= 5))
}
// Outline and re-explanation: strong and never demoted when bestLessons is on, else the old fast call.
export const lessonCall = (bestLessons: boolean): { tier: Tier; keepStrong: boolean } => (bestLessons ? { tier: 'strong', keepStrong: true } : { tier: 'fast', keepStrong: false })
// Skip the AI meaning judge when the word check already left enough questions in every rung (saver mode only).
export const enoughAfterWordCheck = (rungs: { items?: unknown[] }[], want = 3) => rungs.length > 0 && rungs.every((r) => (r.items?.length ?? 0) >= Math.max(2, want - 1))
