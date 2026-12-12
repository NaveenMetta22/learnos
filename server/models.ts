import { createHash } from 'node:crypto'

// Model auto-discovery from each provider's own listing. Pure parsers + rank + health + a small cache.
// Keys are never stored: the cache id is provider + the first 16 hex chars of SHA-256(key).
// Hosted mode: use the cache in memory only and never call toJSON to disk. Local mode: the caller may save toJSON() to a file.
export type Provider = 'openrouter' | 'nvidia' | 'gemini'
export interface ModelInfo { id: string; provider: Provider; free: boolean; context: number | null; maxOut: number | null; created: number | null; jsonOk: boolean | null; sizeB: number | null; family?: string; params?: string[]; price?: Price }
// USD per 1M tokens.
export interface Price { in: number; out: number }
export type Outcome = 'ok' | 'json_fail' | '429' | 'timeout' | '404'
export type Role = 'writer' | 'worker'
export type FetchJson = (url: string, headers: Record<string, string>) => Promise<unknown>

const MAX_MODELS = 500
const ID_RE = /^[\w./:@+-]{1,120}$/
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u001f\u007f-\u009f]/
const EXCLUDE: Record<Provider, RegExp> = {
  openrouter: /embed|rerank|guard|moderation|tts|whisper/i,
  nvidia: /embed|rerank|guard|safety|pii|reward|ocr|parse|tts|asr|clip|detect|vision-only|retriev/i,
  gemini: /tts|image|live|embedding|transcribe|robotics|audio|banana|omni/i,
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const pos = (v: unknown): number | null => { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null }
const cleanId = (v: unknown): string | null => (typeof v === 'string' && !CTRL.test(v) && ID_RE.test(v) ? v : null)

export function sizeFromName(id: string): number | null {
  const mx = /(?<![a-z0-9.])(\d+)x(\d+(?:\.\d+)?)b(?![a-z0-9])/i.exec(id)
  if (mx) return Number(mx[1]) * Number(mx[2])
  const m = /(?<![a-z0-9.])(\d+(?:\.\d+)?)b(?![a-z0-9])/i.exec(id)
  return m ? Number(m[1]) : null
}
const tierOf = (id: string): number => (/gemma/i.test(id) ? -1 : /lite/i.test(id) ? 1 : /flash/i.test(id) ? 2 : /pro/i.test(id) ? 3 : 0)

// Numeric, segment-wise: 3.10 > 3.8.
export function cmpVersion(a: string, b: string): number {
  const seg = (s: string) => (/\d+(?:\.\d+)*/.exec(s)?.[0] ?? '').split('.').filter(Boolean).map(Number)
  const x = seg(a), y = seg(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? -1) - (y[i] ?? -1); if (d) return d }
  return 0
}

// OpenRouter lists pricing per token in USD (as strings); we keep USD per 1M tokens. Missing or negative (variable pricing) means no price.
function openrouterPrice(pr: Record<string, unknown>): { price?: Price } {
  const i = Number(pr.prompt), o = Number(pr.completion)
  return pr.prompt !== undefined && pr.completion !== undefined && Number.isFinite(i) && Number.isFinite(o) && i >= 0 && o >= 0 ? { price: { in: i * 1e6, out: o * 1e6 } } : {}
}

export function parseOpenRouter(json: unknown): ModelInfo[] {
  const out: ModelInfo[] = []
  for (const raw of list(rec(json).data)) {
    if (out.length >= MAX_MODELS) break
    const m = rec(raw), id = cleanId(m.id)
    if (!id || EXCLUDE.openrouter.test(id)) continue
    const arch = rec(m.architecture), pr = rec(m.pricing)
    const inM = list(arch.input_modalities), outM = list(arch.output_modalities)
    if ((inM.length && !inM.includes('text')) || (outM.length && !outM.includes('text'))) continue
    const sp = Array.isArray(m.supported_parameters) ? m.supported_parameters : null
    out.push({
      id, provider: 'openrouter',
      free: id.endsWith(':free') || (pr.prompt !== undefined && pr.completion !== undefined && Number(pr.prompt) === 0 && Number(pr.completion) === 0),
      context: pos(m.context_length), maxOut: pos(rec(m.top_provider).max_completion_tokens), created: pos(m.created),
      jsonOk: sp ? sp.includes('structured_outputs') || sp.includes('response_format') : null,
      sizeB: sizeFromName(id),
      ...(sp ? { params: sp.filter((x): x is string => typeof x === 'string').slice(0, 60) } : {}),
      ...openrouterPrice(pr),
    })
  }
  return out
}

export function parseNvidia(json: unknown): ModelInfo[] {
  const out: ModelInfo[] = []
  for (const raw of list(rec(json).data)) {
    if (out.length >= MAX_MODELS) break
    const m = rec(raw), id = cleanId(m.id)
    if (!id || EXCLUDE.nvidia.test(id)) continue
    out.push({ id, provider: 'nvidia', free: true, context: pos(m.context_length), maxOut: null, created: pos(m.created), jsonOk: null, sizeB: sizeFromName(id) })
  }
  return out
}

export function parseGemini(json: unknown): ModelInfo[] {
  const out: ModelInfo[] = []
  for (const raw of list(rec(json).models)) {
    if (out.length >= MAX_MODELS) break
    const m = rec(raw), id = cleanId(typeof m.name === 'string' ? m.name.replace(/^models\//, '') : null)
    if (!id || EXCLUDE.gemini.test(id) || !list(m.supportedGenerationMethods).includes('generateContent')) continue
    const t = tierOf(id)
    out.push({ id, provider: 'gemini', free: true, context: pos(m.inputTokenLimit), maxOut: pos(m.outputTokenLimit), created: null, jsonOk: true, sizeB: sizeFromName(id), family: t < 0 ? 'gemma' : t === 3 ? 'pro' : t === 2 ? 'flash' : t === 1 ? 'lite' : undefined })
  }
  return out
}

// Clamp a wanted output cap to what the model allows.
export const clampOut = (m: ModelInfo, want: number): number => (m.maxOut ? Math.min(want, m.maxOut) : want)

export function rank(models: ModelInfo[], o: { needContext?: number; preferJson?: boolean; allowPaid?: boolean } = {}): ModelInfo[] {
  const need = o.needContext ?? 32000, pj = o.preferJson ?? true
  const jr = (m: ModelInfo) => (m.jsonOk === true ? 2 : m.jsonOk === null ? 1 : 0)
  return models
    .filter((m) => (o.allowPaid || m.free) && !EXCLUDE[m.provider].test(m.id) && (m.context === null || m.context >= need))
    .sort((a, b) =>
      (tierOf(b.id) === -1 ? 0 : 1) - (tierOf(a.id) === -1 ? 0 : 1) ||
      (pj ? jr(b) - jr(a) : 0) ||
      tierOf(b.id) - tierOf(a.id) ||
      (b.context ?? 0) - (a.context ?? 0) ||
      (b.created ?? 0) - (a.created ?? 0) ||
      (b.sizeB ?? 0) - (a.sizeB ?? 0) ||
      cmpVersion(b.id, a.id) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

interface HState { until: number; jsonFails: number; ms: number[] }
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR

// One Health per provider + key hash (the cache hands them out).
export class Health {
  private s = new Map<string, HState>()
  private now: () => number
  constructor(now: () => number = Date.now) { this.now = now }
  record(id: string, outcome: Outcome, ms = 0, retryAfterSec?: number): void {
    const st = this.s.get(id) ?? { until: 0, jsonFails: 0, ms: [] }
    const t = this.now()
    if (outcome === 'ok') { st.jsonFails = 0; st.ms = [...st.ms, ms].slice(-5) }
    else if (outcome === 'timeout') st.ms = [...st.ms, ms].slice(-5)
    else if (outcome === '429') st.until = Math.max(st.until, t + Math.min(Math.max(retryAfterSec ?? 60, 1), 600) * 1000)
    else if (outcome === '404') st.until = Math.max(st.until, t + HOUR)
    else if (++st.jsonFails >= 2) st.until = Math.max(st.until, t + DAY)
    this.s.set(id, st)
  }
  healthy(id: string): boolean { return (this.s.get(id)?.until ?? 0) <= this.now() }
  typicalMs(id: string): number | null {
    const a = [...(this.s.get(id)?.ms ?? [])].sort((x, y) => x - y)
    return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : null
  }
  // models must already be ranked. A learner-set strong model always leads the WRITER chain.
  pick(models: ModelInfo[], role: Role, strong?: string): string[] {
    let ok = models.filter((m) => this.healthy(m.id))
    if (role === 'worker') ok = ok.map((m, i) => ({ m, i })).sort((a, b) => (this.typicalMs(a.m.id) ?? Infinity) - (this.typicalMs(b.m.id) ?? Infinity) || a.i - b.i).map((x) => x.m)
    const ids = ok.map((m) => m.id)
    return [...new Set(role === 'writer' && strong ? [strong, ...ids] : ids)].slice(0, 6)
  }
  toJSON(): { v: 1; s: Record<string, HState> } { return { v: 1, s: Object.fromEntries(this.s) } }
  static fromJSON(j: unknown, now?: () => number): Health {
    const h = new Health(now)
    for (const [id, v] of Object.entries(rec(rec(j).s))) {
      const r = rec(v)
      if (cleanId(id)) h.s.set(id, { until: pos(r.until) ?? 0, jsonFails: pos(r.jsonFails) ?? 0, ms: list(r.ms).map(Number).filter(Number.isFinite).slice(-5) })
    }
    return h
  }
}

export const keyHash = (key: string): string => createHash('sha256').update(key).digest('hex').slice(0, 16)
const LIST_TTL = 6 * HOUR, MAX_ENTRIES = 50
interface Entry { models: ModelInfo[]; at: number; health: Health; hat: number }

export class ModelCache {
  private m = new Map<string, Entry>()
  private now: () => number
  constructor(now: () => number = Date.now) { this.now = now }
  static id(provider: Provider, key: string): string { return `${provider}:${keyHash(key)}` }
  private touch(id: string): Entry | undefined {
    const e = this.m.get(id)
    if (e) { this.m.delete(id); this.m.set(id, e) }
    return e
  }
  private ensure(id: string): Entry {
    let e = this.touch(id)
    if (!e) { e = { models: [], at: -1, health: new Health(this.now), hat: this.now() }; this.m.set(id, e); while (this.m.size > MAX_ENTRIES) this.m.delete(this.m.keys().next().value as string) }
    if (this.now() - e.hat > DAY) { e.health = new Health(this.now); e.hat = this.now() }
    return e
  }
  get(provider: Provider, key: string): ModelInfo[] | null { const e = this.touch(ModelCache.id(provider, key)); return e && e.at >= 0 && this.now() - e.at < LIST_TTL ? e.models : null }
  getStale(provider: Provider, key: string): ModelInfo[] { return this.touch(ModelCache.id(provider, key))?.models ?? [] }
  set(provider: Provider, key: string, models: ModelInfo[]): void { const e = this.ensure(ModelCache.id(provider, key)); e.models = models; e.at = this.now() }
  health(provider: Provider, key: string): Health { return this.ensure(ModelCache.id(provider, key)).health }
  size(): number { return this.m.size }
  toJSON(): unknown { return { v: 1, entries: [...this.m].map(([id, e]) => ({ id, at: e.at, hat: e.hat, models: e.models, health: e.health.toJSON() })) } }
  static fromJSON(j: unknown, now?: () => number): ModelCache {
    const c = new ModelCache(now)
    for (const raw of list(rec(j).entries).slice(-MAX_ENTRIES)) {
      const r = rec(raw)
      if (typeof r.id !== 'string' || !/^(openrouter|nvidia|gemini):[0-9a-f]{16}$/.test(r.id)) continue
      c.m.set(r.id, { models: list(r.models).slice(0, MAX_MODELS) as ModelInfo[], at: pos(r.at) ?? -1, hat: pos(r.hat) ?? c.now(), health: Health.fromJSON(r.health, now) })
    }
    return c
  }
}

const URLS: Record<Provider, string> = {
  openrouter: 'https://openrouter.ai/api/v1/models',
  nvidia: 'https://integrate.api.nvidia.com/v1/models',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
}
const PARSE: Record<Provider, (j: unknown) => ModelInfo[]> = { openrouter: parseOpenRouter, nvidia: parseNvidia, gemini: parseGemini }
const authHeaders = (p: Provider, key: string): Record<string, string> => (p === 'gemini' ? { 'x-goog-api-key': key } : p === 'nvidia' ? { Authorization: `Bearer ${key}` } : {})

export const defaultFetchJson: FetchJson = async (url, headers) => {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const t = await r.text()
  if (t.length > 2_000_000) throw new Error('too large')
  return JSON.parse(t)
}

// Fresh cache, else the provider listing, else the last cache (even stale), else []. Never throws; the key is only sent as a header.
export async function discover(provider: Provider, key: string, o: { fetchJson?: FetchJson; cache?: ModelCache } = {}): Promise<ModelInfo[]> {
  const cache = o.cache ?? new ModelCache()
  const fresh = cache.get(provider, key)
  if (fresh) return fresh
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const guard = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), 8000) })
    const json = await Promise.race([(o.fetchJson ?? defaultFetchJson)(URLS[provider], authHeaders(provider, key)), guard]).finally(() => clearTimeout(timer))
    const models = PARSE[provider](json)
    rememberModels(models)
    if (!models.length) throw new Error('empty')
    cache.set(provider, key, models)
    return models
  } catch {
    return cache.getStale(provider, key)
  }
}

// ---- Capabilities and prices, used by the call layer and the daily cost cap ----
// Gemini list prices in USD per 1M tokens: APPROXIMATE, from https://ai.google.dev/pricing (the AI Studio pricing page), standard tier, prompts up to 200k tokens.
// Only exact model ids we have seen published are listed; the "-latest" aliases move, so they are left out on purpose (no price: the cost cap then counts tokens only).
// Check the page before trusting these.
const GEMINI_PRICES: Record<string, Price> = {
  'gemini-2.5-flash-lite': { in: 0.1, out: 0.4 },
  'gemini-2.5-flash': { in: 0.3, out: 2.5 },
  'gemini-2.5-pro': { in: 1.25, out: 10 },
}
// Discovered models by id, filled by rememberModels (OpenRouter/NVIDIA/Gemini lists). Bounded.
const seen = new Map<string, ModelInfo>()
export function rememberModels(ms: ModelInfo[]): void {
  for (const m of ms) { if (seen.size >= 5000 && !seen.has(m.id)) seen.delete(seen.keys().next().value!); seen.set(m.id, m) }
}
const resolve = (m: ModelInfo | string): ModelInfo | undefined => (typeof m === 'string' ? seen.get(m) : m)
// Does the model advertise structured outputs? OpenRouter: only if supported_parameters lists it. Gemini: yes. Unknown: no.
export function supportsJsonSchema(model: ModelInfo | string): boolean {
  const m = resolve(model)
  if (m?.params) return m.params.includes('structured_outputs')
  if (m) return m.provider === 'gemini'
  return typeof model === 'string' && /^gemini-/i.test(model)
}
// USD per 1M input and output tokens, or undefined when unknown.
export function priceOf(model: ModelInfo | string): Price | undefined {
  const m = resolve(model)
  if (m?.price) return m.price
  const id = (typeof model === 'string' ? model : model.id).replace(/^models\//, '')
  return GEMINI_PRICES[id]
}
