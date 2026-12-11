import fs from 'node:fs'
import path from 'node:path'
import { dataDir } from './datafile.ts'

// Token accounting: real counts from the provider's reply (Gemini usageMetadata, OpenAI-format usage), else a characters/4 estimate marked as such.
// Per day, per provider and per call type. In memory for everyone; the local learner's totals are also kept in a small file next to the snapshot so they
// survive a restart. Hosted mode persists nothing: totals are keyed by a salted hash that rotates every UTC day. Only numbers are stored, never text.
export const DEFAULT_LIMIT = 300_000
export const LIMIT_MSG = "Today's token limit is reached. Raise it in Settings or continue tomorrow."
export interface Tally { calls: number; tin: number; tout: number; est: number } // est = calls whose counts are an estimate
export interface Day { day: string; byProvider: Record<string, Tally>; byType: Record<string, Tally> }
export interface TokenView extends Day { limit: number; saver: boolean; total: number }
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
export const tokensToday = (who: string) => Object.values(mine(who).byProvider).reduce((n, t) => n + t.tin + t.tout, 0)
// limit 0 = no limit
export const overLimit = (who: string, limit: number) => limit > 0 && tokensToday(who) >= limit
export const tokenView = (who: string, limit: number, saver: boolean): TokenView => ({ ...mine(who), limit, saver, total: tokensToday(who) })
export const resetTokens = () => mem.clear() // tests

// The learner's two settings travel as headers (local and hosted alike): "x-learnos-token-limit" (0 = none) and "x-learnos-saver" ('0' = off).
export function prefsOf(h: Record<string, string | string[] | undefined>): { limit: number; saver: boolean } {
  const one = (v: string | string[] | undefined) => String(Array.isArray(v) ? v[0] : v ?? '').trim()
  const raw = one(h['x-learnos-token-limit'])
  const n = Number(raw)
  return { limit: raw !== '' && Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 1_000_000_000) : DEFAULT_LIMIT, saver: one(h['x-learnos-saver']) !== '0' }
}

// Saver mode routing. Strong model only for the first lesson of a deep rung (>= 5) and for diagnosis; everything else uses the normal model.
export type Tier = 'fast' | 'strong'
export const effTier = (saver: boolean, want: Tier, keepStrong = false): Tier => (saver && want === 'strong' && !keepStrong ? 'fast' : want)
export const conceptTier = (saver: boolean, rungs: number[], asked: number): Tier => {
  const want: Tier = rungs.includes(0) ? 'fast' : 'strong'
  return effTier(saver, want, asked === 0 && rungs.some((r) => r >= 5))
}
// Skip the AI meaning judge when the word check already left enough questions in every rung (saver mode only).
export const enoughAfterWordCheck = (rungs: { items?: unknown[] }[], want = 3) => rungs.length > 0 && rungs.every((r) => (r.items?.length ?? 0) >= Math.max(2, want - 1))
