// Source tiers, badges and the deny list come from sources.json (first matching rule wins). Pure apart from loading the file.
import { readFileSync } from 'node:fs'
import type { Source } from './types.ts'

export type Use = 'quote' | 'link' | 'deny'
export interface Rule { match: { host?: string; provider?: string; doiPrefix?: string }; tier: number; label?: string; use: Use; note?: string }
export interface TierInfo { tier: number; label: string; use: Use }

const USES = ['quote', 'link', 'deny']
const UNKNOWN: TierInfo = { tier: 4, label: 'web claim', use: 'quote' }

function valid(r: any): r is Rule {
  const m = r?.match
  if (!m || typeof m !== 'object') return false
  const keys = ['host', 'provider', 'doiPrefix'].filter((k) => m[k] !== undefined)
  return keys.length === 1 && typeof m[keys[0]] === 'string' && !!m[keys[0]]
    && Number.isInteger(r.tier) && r.tier >= 1 && r.tier <= 4 && USES.includes(r.use) && (r.label === undefined || typeof r.label === 'string')
}

export function parseRules(raw: unknown): Rule[] {
  if (!Array.isArray(raw)) { console.warn('sources.json: not an array'); return [] }
  return raw.filter((r, i) => valid(r) || (console.warn(`sources.json: rule ${i} skipped`), false))
}

let cached: Rule[] | undefined
export function loadRules(): Rule[] {
  if (cached) return cached
  try { cached = parseRules(JSON.parse(readFileSync(new URL('./sources.json', import.meta.url), 'utf8'))) } catch (e) { console.warn('sources.json: unreadable', (e as Error).message); cached = [] }
  return cached
}

// Hand-written glob: "*.x" matches any subdomain of x; a plain name matches itself and its subdomains. No regex is built from config.
export function hostMatches(pattern: string, host: string): boolean {
  const p = pattern.toLowerCase(), h = host.toLowerCase().replace(/\.$/, '')
  if (p.endsWith('.*')) { const m = /^(.+)\.([a-z]{2})$/.exec(h); return !!m && hostMatches(p.slice(0, -2), m[1]) } // '*.gov.*' = gov under any two-letter country code
  if (p.startsWith('*.')) return h.endsWith(p.slice(1))
  return h === p || h.endsWith('.' + p)
}

const hostOf = (u: string): string => { try { return new URL(u).hostname } catch { return '' } }

function pick(rules: Rule[], s: { host: string; provider?: string; doi?: string }, kind?: string): TierInfo {
  for (const r of rules) {
    const { host, provider, doiPrefix } = r.match
    const hit = host !== undefined ? !!s.host && hostMatches(host, s.host) : provider !== undefined ? s.provider === provider : !!s.doi && s.doi.toLowerCase().startsWith(doiPrefix!.toLowerCase())
    if (hit) return { tier: r.tier, label: r.label ?? kind ?? UNKNOWN.label, use: r.use }
  }
  return UNKNOWN
}

export const tierOf = (s: Pick<Source, 'url' | 'provider' | 'kind' | 'doi'>, rules: Rule[] = loadRules()): TierInfo => pick(rules, { host: hostOf(s.url), provider: s.provider, doi: s.doi }, s.kind)
export const tierOfUrl = (url: string, rules: Rule[] = loadRules()): TierInfo => pick(rules, { host: hostOf(url) })
