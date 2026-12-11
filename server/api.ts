import { conceptImages, findRelevantSources, findSources, findStory } from './sources.ts'
import { acceptRetry, dedupeItems, dropRepeatsByMeaning, openingOf } from './variety.ts'
import { buildSourceQuery } from '../src/engine/sourceq.ts'
import { citePaper } from './agents/citation.ts'
import { readPage, ReadError } from './agents/webreader.ts'
import { customPost, CustomError, checkBase, baseHost } from './custom.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import { ipLimited, keyCapHit, record, whoHash } from './limits.ts'
import { parseUsage, recordTokens, tokensToday, estimateTokens, overLimit, tokenView, prefsOf, effTier, conceptTier, enoughAfterWordCheck, DEFAULT_LIMIT, LIMIT_MSG, type Tier } from './tokens.ts'
import { research } from './agents/curriculum.ts'
import { logCall, recentCalls } from './calllog.ts'
import { SHARE_MAX, putShared, removeShared, listShared, getShared, guestCfg, setGuestCfg } from './share.ts'
import { webSearch, SEARCH_PROVIDERS, SearchError, type SearchProvider, type WebHit } from './agents/websearch.ts'
import { scoreCandidate, THRESHOLD } from '../src/engine/relevance.ts'
import { diagnoseWith, reexplainChecked, weakBlock, profileOf, keepBuildsOn } from './diagnose.ts'
import { bridgeWith, explainBackWith, BRIDGE_CAP, EXPLAINBACK_CAP } from './bridge.ts'
import { sealConcept, sealItem, saveKeys, gradeSealed, KeyGone } from './seal.ts'
import fs from 'node:fs'
import { saveSnapshot, loadSnapshot, snapshotMeta, DATA_MAX } from './datafile.ts'
import path from 'node:path'
import type { IncomingMessage, IncomingHttpHeaders, ServerResponse } from 'node:http'
import { OUTLINE_SYSTEM, CONCEPT_SYSTEM, CHECK_SYSTEM, REEXPLAIN_SYSTEM, PROMPT_VERSION, GLOSS_SYSTEM, SOURCEQ_SYSTEM, PROJECTS_SYSTEM, EXTEND_SYSTEM, STORY_SYSTEM, COMPARE_SYSTEM, TRANSFER_SYSTEM, TRACE_SYSTEM, COMBINE_SYSTEM } from './prompts.ts'

// Dev-time API. The model key lives only here (server side), read fresh on every
// request from .env.local, so pasting a key in the app needs no restart.

const root = process.cwd()
const envFile = path.join(root, '.env.local')
// Dev: the Vite plugin swaps in Vite's loadEnv (setDevEnv), so this file never imports vite and the production server can omit it.
let devEnv: (root: string) => Record<string, string> = () => Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string'))
export const setDevEnv = (f: (root: string) => Record<string, string>) => { devEnv = f }

// Hosted mode: the model keys come from the caller's own request headers, held for that request only (AsyncLocalStorage), never stored or logged.
interface Req { guest?: boolean; hosted: boolean; env: Record<string, string>; secrets: string[]; limit: number; saver: boolean; kind?: string; call?: { seen: boolean; cap: number; kind: string; provider: string; tin?: number; tout?: number } }
const als = new AsyncLocalStorage<Req>()
const inHosted = () => als.getStore()?.hosted === true
const KEY_RE = /^[A-Za-z0-9_\-.]{15,300}$/
const MODEL_RE = /^[A-Za-z0-9_\-.:/,]{3,300}$/
const HOSTED_MODEL_RE = /^[A-Za-z0-9_\-.:/]{3,300}$/ // hosted: one model name per header, no comma lists
const CALL_BUDGET_MS = 120_000 // total time one provider call chain may spend across all models and retries
const MAX_MODELS = 6
export function hostedEnv(h: IncomingHttpHeaders): Req {
  const prefs = prefsOf(h)
  const one = (v: string | string[] | undefined) => String(Array.isArray(v) ? v[0] : v ?? '').trim()
  const env: Record<string, string> = {}
  const g = one(h['x-learnos-gemini']).split(',').map((k) => k.trim()).filter((k) => KEY_RE.test(k)).slice(0, 5)
  if (g[0]) { env.GEMINI_API_KEY = g[0]; env.GEMINI_API_KEYS = g.slice(1).join(',') }
  const or = one(h['x-learnos-openrouter'])
  const orm = one(h['x-learnos-openrouter-model'])
  if (KEY_RE.test(or) && HOSTED_MODEL_RE.test(orm)) { env.OPENROUTER_API_KEY = or; env.OPENROUTER_MODEL = orm; const s = one(h['x-learnos-openrouter-strong-model']); if (HOSTED_MODEL_RE.test(s)) env.OPENROUTER_STRONG_MODEL = s }
  const nv = one(h['x-learnos-nvidia'])
  const nvm = one(h['x-learnos-nvidia-model'])
  if (KEY_RE.test(nv)) { env.NVIDIA_API_KEY = nv; if (HOSTED_MODEL_RE.test(nvm)) env.NVIDIA_MODEL = nvm; const s = one(h['x-learnos-nvidia-strong-model']); if (HOSTED_MODEL_RE.test(s)) env.NVIDIA_STRONG_MODEL = s }
  // Any OpenAI-compatible provider: the base URL is checked again, hard, at call time (server/custom.ts).
  const ck = one(h['x-learnos-custom-key'])
  const cb = one(h['x-learnos-custom-base'])
  const cm = one(h['x-learnos-custom-model'])
  if (KEY_RE.test(ck) && HOSTED_MODEL_RE.test(cm) && cb && cb.length <= 200) { env.CUSTOM_API_KEY = ck; env.CUSTOM_BASE_URL = cb; env.CUSTOM_MODEL = cm; const s = one(h['x-learnos-custom-strong-model']); if (HOSTED_MODEL_RE.test(s)) env.CUSTOM_STRONG_MODEL = s }
  // Optional live web search with the learner's own Tavily, Brave or Exa key (fixed endpoints in server/agents/websearch.ts).
  const sp = one(h['x-learnos-search-provider']).toLowerCase()
  const sk = one(h['x-learnos-search-key'])
  if (SEARCH_PROVIDERS.includes(sp as SearchProvider) && KEY_RE.test(sk)) { env.SEARCH_PROVIDER = sp; env.SEARCH_API_KEY = sk }
  return { hosted: true, ...prefs, env, secrets: [env.GEMINI_API_KEY, ...g.slice(1), env.OPENROUTER_API_KEY, env.NVIDIA_API_KEY, env.CUSTOM_API_KEY, env.SEARCH_API_KEY].filter(Boolean) }
}
// Every console line goes through here so a key a provider echoes back in an error cannot reach the logs.
const log = (s: string) => console.log((als.getStore()?.secrets ?? []).reduce((t, k) => t.split(k).join('[key]'), s))

const getEnv = () => {
  const st = als.getStore()
  if (st?.hosted) return st.env // server-side .env keys are ignored when hosted
  const env: Record<string, string> = { ...devEnv(root) }
  try {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z_]+)=(.*)$/)
      if (m) env[m[1]] = m[2].trim()
    }
  } catch {
    /* no file yet */
  }
  return env
}

class HttpError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

// Several Gemini keys (free or paid): the main one first, then extras from GEMINI_API_KEYS. A key that runs out of quota hands over to the next.
const geminiKeys = (env: Record<string, string>) => [env.GEMINI_API_KEY, ...(env.GEMINI_API_KEYS ?? '').split(',')].map((k) => (k ?? '').trim()).filter(Boolean)
const mask = (k: string) => '…' + k.slice(-4)

const searchCfg = (env: Record<string, string>): { provider: SearchProvider; key: string } | null => (SEARCH_PROVIDERS.includes(env.SEARCH_PROVIDER as SearchProvider) && KEY_RE.test(env.SEARCH_API_KEY ?? '') ? { provider: env.SEARCH_PROVIDER as SearchProvider, key: env.SEARCH_API_KEY } : null)
// Never throws and never waits long: a failed or slow search just means no web results.
const searchSafe = (env: Record<string, string>, q: string): Promise<WebHit[]> => {
  const c = searchCfg(env)
  const t0 = Date.now(), hosted = inHosted()
  const note = (n: number, ok: boolean, code = '') => { if (!hosted) logCall({ type: 'search', provider: c?.provider, charsIn: q.length, charsOut: n, ms: Date.now() - t0, ok, code }) }
  return c ? Promise.race([webSearch(c.provider, c.key, q).then((h) => { note(h.length, true); return h }).catch((e) => { note(0, false, e?.code); return [] as WebHit[] }), new Promise<WebHit[]>((r) => setTimeout(() => r([]), 8000))]) : Promise.resolve([])
}
// Verdicts by URL for 24h (bounded): the same result page is judged once, not on every lesson. Failed judgements ('unchecked') are not kept.
const gateCache = new Map<string, { at: number; v: { quality: Quality; reason: string } }>()
export const resetGateCache = () => gateCache.clear()
async function cachedGate(h: WebHit, judge: (system: string, user: string) => Promise<any>) {
  const hit = gateCache.get(h.url)
  if (hit && Date.now() - hit.at < 86_400_000) return hit.v
  const v = await qualityGate({ host: new URL(h.url).hostname, title: h.title, text: h.snippet }, judge)
  if (v.quality !== 'unchecked') { if (gateCache.size >= 2000) gateCache.delete(gateCache.keys().next().value!); gateCache.set(h.url, { at: Date.now(), v }) }
  return v
}
// Web results for a lesson: only those that score >= the relevance threshold AND pass the source quality gate, at most 3.
// saver: hits from hosts that are not trusted by structure are dropped instead of being judged by the model.
export async function keepWebHits(hits: WebHit[], concept: { title: string; term?: string; oneLine?: string }, course: { courseTitle?: string; subject?: string; field?: string; level?: string }, judge: (system: string, user: string) => Promise<any>, saver = false): Promise<WebHit[]> {
  const rel = hits.filter((h) => scoreCandidate(concept, course, { title: h.title, extract: h.snippet, type: 'wikipedia' }).score >= THRESHOLD && (!saver || isTrustedUrl(h.url))).slice(0, 3)
  if (saver) return rel
  const gates = await Promise.all(rel.map((h) => cachedGate(h, judge)))
  return rel.filter((_, i) => gates[i].quality === 'reference' || gates[i].quality === 'ok')
}

const customOn = (env: Record<string, string>) => !!(env.CUSTOM_API_KEY && env.CUSTOM_BASE_URL && env.CUSTOM_MODEL)
// Models to try for a tier: the strong one first (when set and the tier is strong), then the fast list as a fallback.
export const pickModels = (fast: string | undefined, strong: string | undefined, tier: Tier): string[] => {
  const list = (s?: string) => (s ?? '').split(',').map((m) => m.trim()).filter(Boolean)
  return [...new Set(tier === 'strong' ? [...list(strong), ...list(fast)] : list(fast))].slice(0, MAX_MODELS)
}
// Configured OpenAI-format providers in the order they are tried: the chosen one first, then the rest.
export const backupOrder = (env: Record<string, string>, first: string): string[] => {
  const all: string[] = []
  if (env.OPENROUTER_API_KEY && env.OPENROUTER_MODEL) all.push('openrouter')
  if (env.NVIDIA_API_KEY) all.push('nvidia')
  if (customOn(env)) all.push('custom')
  return all.sort((a, b) => Number(b === first) - Number(a === first))
}

export function provider(env: Record<string, string>) {
  const g = !!env.GEMINI_API_KEY
  const o = !!(env.OPENROUTER_API_KEY && env.OPENROUTER_MODEL)
  const n = !!env.NVIDIA_API_KEY
  const c = customOn(env)
  if (env.LLM_PROVIDER === 'openrouter' && o) return 'openrouter'
  if (env.LLM_PROVIDER === 'nvidia' && n) return 'nvidia'
  if (env.LLM_PROVIDER === 'custom' && c) return 'custom'
  if (env.LLM_PROVIDER === 'gemini' && g) return 'gemini'
  return g ? 'gemini' : o ? 'openrouter' : n ? 'nvidia' : c ? 'custom' : ''
}

function parseJson(text: string): any {
  let t = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const a = t.indexOf('{')
  const b = t.lastIndexOf('}')
  if (a >= 0 && b > a) t = t.slice(a, b + 1)
  return JSON.parse(t)
}

// ---- Gemini: several models, tried in order. A busy model (503/429) is skipped for a while. ----
const cooldown = new Map<string, number>()
let modelCache: { at: number; names: string[] } | null = null

async function geminiAvailable(env: Record<string, string>): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.at < 10 * 60 * 1000) return modelCache.names
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': env.GEMINI_API_KEY },
      signal: AbortSignal.timeout(15000),
    })
    if (!r.ok) return []
    const j: any = await r.json()
    const names: string[] = (j.models ?? [])
      .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m: any) => String(m.name).replace(/^models\//, ''))
    modelCache = { at: Date.now(), names }
    return names
  } catch {
    return []
  }
}

function geminiChain(env: Record<string, string>, tier: Tier, available: string[]): string[] {
  const custom = (env.GEMINI_MODELS || env.GEMINI_MODEL || '').split(',').map((x) => x.trim()).filter(Boolean)
  // Measured on the free tier: flash-lite answers in <1s, flash ~4s+, 3.x flash 8-18s, pro is often rate-limited.
  const pref =
    tier === 'strong'
      ? ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-pro-latest']
      : ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-pro-latest']
  const ok = (n: string) => !available.length || available.includes(n)
  const extra = available.filter((n) => /^gemini-[\d.]+-flash(-lite)?$/.test(n)).sort().reverse().slice(0, 2)
  return [...new Set([...custom, ...pref.filter(ok), ...extra])]
}

// Output ceilings (not a bill: only what the model writes is counted). SMALL is for one-verdict calls (grade, judge, gloss).
export const TOKENS: Record<Tier, number> = { fast: 4096, strong: 8192 }
export const SMALL_TOKENS = 1536
// Advanced and Ultra lessons with a numerical (rungs 3 and up) carry a longer practical block: a higher output ceiling for those requests only. Saver mode keeps it lower.
export const EXTENDED_TOKENS = 12288
export const EXTENDED_TOKENS_SAVER = 10240
export const extendedLesson = (depth: unknown, rungs: number[], saver: boolean, asked: number) => asked === 0 && (depth === 'advanced' || depth === 'ultra') && rungs.some((r) => (saver ? r >= 5 : r >= 3))
const capOf = (tier: Tier) => als.getStore()?.call?.cap ?? TOKENS[tier]
// Count what a provider reply says it used (never the text). Also remembers which provider answered, for the estimate when a reply carries no numbers.
function track(provider: string, j: unknown) {
  const st = als.getStore()
  if (st?.call) st.call.provider = provider
  const u = parseUsage(j)
  if (!u) return
  if (st?.call) { st.call.seen = true; st.call.tin = u.tin; st.call.tout = u.tout }
  recordTokens(whoNow(), provider, st?.call?.kind ?? st?.kind ?? 'other', u.tin, u.tout)
}
const whoNow = () => { const st = als.getStore(); return st?.guest ? 'guest' : st?.hosted ? whoHash(st.secrets.filter((k) => k !== st.env.SEARCH_API_KEY).join('|')) : 'local' }
function tokenGate() { if (overLimit(whoNow(), als.getStore()?.limit ?? DEFAULT_LIMIT)) throw new HttpError(429, 'TOKEN_LIMIT', LIMIT_MSG) }
const thinkUnsupported = new Set<string>()

async function geminiOnce(key: string, model: string, system: string, user: string, tier: Tier, quick = true): Promise<string> {
  // Flash models: turn off extended "thinking" for speed (the content is checked by code anyway). Pro keeps it.
  const noThink = quick && /flash/.test(model) && !/pro/.test(model) && !thinkUnsupported.has(model)
  const gen: Record<string, unknown> = { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: capOf(tier) }
  if (noThink) gen.thinkingConfig = { thinkingBudget: 0 }
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: gen,
    }),
    signal: AbortSignal.timeout(90000),
  })
  if (!r.ok) {
    const body = (await r.text()).slice(0, 300)
    if (noThink && r.status === 400) {
      thinkUnsupported.add(model)
      return geminiOnce(key, model, system, user, tier, false)
    }
    const retryable = [429, 500, 502, 503, 504, 404].includes(r.status)
    throw new HttpError(retryable ? 503 : 502, retryable ? 'RETRY' : 'LLM_ERROR', `${model} ${r.status}: ${body}`)
  }
  const j: any = await r.json()
  track('gemini', j)
  const t = j?.candidates?.[0]?.content?.parts?.map((x: any) => x.text).join('') ?? ''
  if (!t) throw new HttpError(503, 'RETRY', `${model} returned nothing (blocked or empty).`)
  return t
}

// Pasted or uploaded text is data. Remove the fence words repeatedly so they cannot be rebuilt from what is left.
// Web text is data: it goes to the model only inside a fenced block.
export const glossUser = (b: any) => JSON.stringify({ level: clip(b.level, 60), concept: clip(b.concept, 200), title: clip(b.title, 300) }) + '\n<<<PAGE\n' + fence(clip(b.abstract, 1200), 'PAGE') + '\nPAGE>>>'

// Source quality: institutional and Wikimedia hosts are trusted by their structure; everything else gets one cheap model judgement.
const TRUSTED = /(^|\.)(edu|gov|int|mil)$|\.(ac|edu|gov)\.[a-z]{2}$|(^|\.)(wikipedia|wikimedia|wikibooks|wikisource|wikiversity|wiktionary|wikidata|wikinews|wikivoyage|wikiquote)\.org$/
export const isTrustedUrl = (u: string) => { try { return TRUSTED.test(new URL(u).hostname.toLowerCase()) } catch { return false } }
export type Quality = 'reference' | 'ok' | 'junk' | 'unchecked'
export async function qualityGate(p: { host: string; title: string; text: string }, judge: (system: string, user: string) => Promise<any>): Promise<{ quality: Quality; reason: string }> {
  if (TRUSTED.test(p.host.toLowerCase())) return { quality: 'reference', reason: 'An institutional or encyclopedia site.' }
  try {
    const r = await judge(SOURCEQ_SYSTEM, JSON.stringify({ host: p.host, title: clip(p.title, 200) }) + '\n<<<PAGE\n' + fence(p.text.slice(0, 800), 'PAGE') + '\nPAGE>>>')
    if (r?.quality !== 'reference' && r?.quality !== 'ok' && r?.quality !== 'junk') return { quality: 'unchecked', reason: '' }
    const reason = typeof r.reason === 'string' ? r.reason.replace(/(https?:\/\/|www\.)\S*/gi, '').replace(/\s+/g, ' ').trim().slice(0, 120) : ''
    return { quality: r.quality, reason }
  } catch {
    return { quality: 'unchecked', reason: '' }
  }
}

export function fence(text: string, tag: string): string {
  // Invisible characters, Unicode tag characters (an ASCII look-alike) and full-width forms are undone first, so a marker cannot be spelled in a way a person or model still reads as one.
  let t = text
    .replace(/[\u200b-\u200f\u2060-\u2064\u202a-\u202e\u2066-\u2069\ufeff\u00ad\u180e]/g, '')
    .replace(/[\u{E0020}-\u{E007E}]/gu, (c) => String.fromCharCode(c.codePointAt(0)! - 0xe0000))
    .replace(/[\u{E0000}-\u{E007F}]/gu, '')
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  const re = new RegExp(`${tag}\\s*>>>|<<<\\s*${tag}`, 'gi')
  while (re.test(t)) t = t.replace(re, '')
  return t
}

let lastModel = ''

async function rawCallInner(env: Record<string, string>, system: string, user: string, tier: Tier): Promise<string> {
  dailyCap(env) // also the token limit
  const deadline = Date.now() + CALL_BUDGET_MS
  const p = provider(env)
  if (!p) throw new HttpError(503, 'NO_KEY', 'No model key set yet.')
  if (p === 'gemini') {
    const chain = geminiChain(env, tier, await geminiAvailable(env))
    const now = Date.now()
    const live = chain.filter((m) => (cooldown.get(m) ?? 0) <= now)
    const order = live.length ? [...live, ...chain.filter((m) => !live.includes(m))] : chain
    const backup = backupOrder(env, 'gemini').length > 0
    if (backup && !live.length) return backupCall(env, system, user, 'gemini', tier, deadline) // every Gemini model is cooling down: do not hit them again
    let lastErr: any = null
    for (const model of order.slice(0, MAX_MODELS)) {
      if (Date.now() > deadline && lastErr) break
      const t0 = Date.now()
      try {
        let t = ''
        const keys = geminiKeys(env)
        for (let ki = 0; ki < keys.length; ki++) {
          try {
            t = await geminiOnce(keys[ki], model, system, user, tier)
            break
          } catch (e: any) {
            if (ki < keys.length - 1 && e instanceof HttpError && e.code === 'RETRY' && / 429:/.test(e.message)) continue // this key is out of quota: try the next one
            throw e
          }
        }
        lastModel = model
        log(`[llm] ${model} ok ${Date.now() - t0}ms tier=${tier}`)
        return t
      } catch (e: any) {
        log(`[llm] ${model} FAIL ${Date.now() - t0}ms ${String(e.message).slice(0, 120).replace(/\s+/g, ' ')}`)
        lastErr = e
        if (!(e instanceof HttpError) || e.code !== 'RETRY') { if (backup) break; throw e } // a bad key or timeout also tries the backup
        if (!inHosted()) cooldown.set(model, Date.now() + (/ 404:/.test(e.message) ? 3600_000 : 45_000))
      }
    }
    if (backup) {
      log('[llm] gemini exhausted, falling back')
      return backupCall(env, system, user, 'gemini', tier, deadline) // the last error is the honest one to show
    }
    const quota = / 429:/.test(String(lastErr?.message))
    throw new HttpError(
      503,
      quota ? 'QUOTA' : 'BUSY',
      quota
        ? 'Your Gemini free quota is used up for now. The per-minute limit resets in about a minute and the daily one tomorrow. To keep going now, turn on billing for the key, or add an OpenRouter or NVIDIA key in Settings.'
        : 'All Gemini models are busy right now (Google is at capacity). Try again in a minute.',
    )
  }
  return backupCall(env, system, user, p, tier, deadline)
}

// Usage counters: sizes only, never the text. Real token counts live in server/tokens.ts.
const usage = { day: '', calls: 0, inChars: 0, outChars: 0 }
async function rawCall(env: Record<string, string>, system: string, user: string, tier: Tier, o: { kind?: string; cap?: number } = {}): Promise<string> {
  system = 'Write all learner-facing text in English only, whatever language the learner typed. This app supports English only.\n\n' + system
  const t0 = Date.now()
  const st = als.getStore()
  const call: NonNullable<Req['call']> = { seen: false, cap: o.cap ?? TOKENS[tier], kind: o.kind ?? st?.kind ?? 'other', provider: provider(env) || 'unknown' }
  const note = (ok: boolean, out: string, code = '') => { if (!st?.hosted) logCall({ type: call.kind, provider: call.provider, model: ok ? lastModel : '', tokensIn: call.tin ?? estimateTokens(system.length + user.length), tokensOut: call.tout ?? estimateTokens(out.length), estimated: !call.seen, charsIn: system.length + user.length, charsOut: out.length, ms: Date.now() - t0, ok, code }) } // sizes only, for the learner's "What was sent" list
  let out: string
  try { out = await (st ? als.run({ ...st, call }, () => rawCallInner(env, system, user, tier)) : rawCallInner(env, system, user, tier)) } catch (e: any) { note(false, '', e?.code); throw e }
  note(true, out)
  if (!call.seen) recordTokens(whoNow(), call.provider, call.kind, estimateTokens(system.length + user.length), estimateTokens(out.length), true) // the reply carried no counts: characters / 4, marked as an estimate
  const day = new Date().toISOString().slice(0, 10)
  if (usage.day !== day) Object.assign(usage, { day, calls: 0, inChars: 0, outChars: 0 })
  usage.calls++
  usage.inChars += system.length + user.length
  usage.outChars += out.length
  log(`[usage] tier=${tier} model=${lastModel} ms=${Date.now() - t0} in=${system.length + user.length} out=${out.length}`)
  return out
}

// OpenRouter and NVIDIA both speak the OpenAI chat format, so one caller serves both.
async function compatCall(url: string, label: string, key: string, model: string, system: string, user: string, tier: Tier, extra: object = {}): Promise<string> {
  const call = (json: boolean) => fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], ...(json ? { response_format: { type: 'json_object' } } : {}), temperature: 0.4, max_tokens: capOf(tier), ...extra }),
    signal: AbortSignal.timeout(120000),
  })
  let r = await call(true)
  if (r.status === 400) r = await call(false) // some models reject JSON mode; askJson still parses the text
  if (r.status === 429) throw new HttpError(429, 'RATE', `${label} is rate-limited. Wait a moment and try again.`)
  if (!r.ok) throw new HttpError(502, 'LLM_ERROR', `${label} ${r.status}: ${(await r.text()).slice(0, 300)}`)
  const j: any = await r.json()
  track(label, j)
  const text = j?.choices?.[0]?.message?.content
  if (j?.error || typeof text !== 'string' || !text) throw new HttpError(502, 'LLM_ERROR', `${label} returned no answer.`)
  lastModel = `${label}:${model}`
  return text
}

// OPENROUTER_MODEL may list several models (comma separated): they are tried in order until one answers.
async function openrouterCall(env: Record<string, string>, system: string, user: string, tier: Tier, deadline = Date.now() + CALL_BUDGET_MS): Promise<string> {
  const models = pickModels(env.OPENROUTER_MODEL, env.OPENROUTER_STRONG_MODEL, tier)
  if (!models.length || !env.OPENROUTER_API_KEY) throw new HttpError(503, 'NO_MODEL', 'Set an OpenRouter model name first.')
  let last: unknown
  for (const m of models) {
    if (last && Date.now() > deadline) break
    try { return await compatCall('https://openrouter.ai/api/v1/chat/completions', 'openrouter', env.OPENROUTER_API_KEY, m, system, user, tier) } catch (e) { last = e }
  }
  throw last
}

const NVIDIA_DEFAULT = 'nvidia/nemotron-3-ultra-550b-a55b'
async function nvidiaCall(env: Record<string, string>, system: string, user: string, tier: Tier, deadline = Date.now() + CALL_BUDGET_MS): Promise<string> {
  // Thinking off: lessons and answers are checked by code, and the reasoning stream would only slow them.
  let last: unknown
  for (const m of pickModels(env.NVIDIA_MODEL || NVIDIA_DEFAULT, env.NVIDIA_STRONG_MODEL, tier)) {
    if (last && Date.now() > deadline) break
    try { return await compatCall('https://integrate.api.nvidia.com/v1/chat/completions', 'nvidia', env.NVIDIA_API_KEY, m, system, user, tier, { chat_template_kwargs: { enable_thinking: false } }) } catch (e) { last = e }
  }
  throw last
}

// Any OpenAI-compatible provider. No response_format (many reject it; askJson parses the text). Some newer models refuse a custom
// temperature or "max_tokens": on a 400 the request is repeated once without temperature and with max_completion_tokens.
export async function customCall(env: Record<string, string>, system: string, user: string, tier: Tier, deadline = Date.now() + CALL_BUDGET_MS): Promise<string> {
  let last: unknown
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }]
  for (const model of pickModels(env.CUSTOM_MODEL, env.CUSTOM_STRONG_MODEL, tier)) {
    if (last && Date.now() > deadline) break
    try {
      const post = (retry: boolean) => customPost(env.CUSTOM_BASE_URL, env.CUSTOM_API_KEY, retry ? { model, messages, max_completion_tokens: capOf(tier) } : { model, messages, temperature: 0.4, max_tokens: capOf(tier) }, inHosted())
      let r = await post(false)
      if (r.status === 400) r = await post(true)
      if (r.status === 429) throw new HttpError(429, 'RATE', 'Your provider is rate-limiting this key. Wait a moment and try again.')
      if (r.status < 200 || r.status >= 300) throw new HttpError(502, 'LLM_ERROR', `custom provider answered ${r.status}`) // never the provider's body
      let text: unknown
      try { const j = JSON.parse(r.body); track('custom', j); text = j?.choices?.[0]?.message?.content } catch { /* falls through */ }
      if (typeof text !== 'string' || !text) throw new HttpError(502, 'LLM_ERROR', 'custom provider returned no answer.')
      lastModel = `custom:${model}`
      return text
    } catch (e) {
      last = e instanceof CustomError ? new HttpError(e.code === 'BAD_BASE' ? 400 : 502, e.code === 'BAD_BASE' ? 'BAD_BASE' : 'LLM_ERROR', e.message) : e
      if (last instanceof HttpError && last.code === 'BAD_BASE') break
    }
  }
  throw last
}

// Every configured OpenAI-format provider, the chosen one first, each tried until one answers.
async function backupCall(env: Record<string, string>, system: string, user: string, first: string, tier: Tier, deadline = Date.now() + CALL_BUDGET_MS): Promise<string> {
  const run = { openrouter: openrouterCall, nvidia: nvidiaCall, custom: customCall } as Record<string, typeof customCall>
  let last: unknown = new HttpError(503, 'NO_KEY', 'No backup model set.')
  for (const name of backupOrder(env, first)) {
    if (Date.now() > deadline && last instanceof HttpError && last.code !== 'NO_KEY') break
    try { return await run[name](env, system, user, tier, deadline) } catch (e) { last = e; log(`[llm] ${name} FAIL ${String((e as Error).message).slice(0, 120)}`) }
  }
  throw last
}

// At most 2 model calls at once, and one polite retry on a rate limit.
// A daily ceiling on model calls so a runaway loop or a stray script cannot burn a paid key. LEARNOS_DAILY_CAP overrides it.
let capDay = ''
let capCount = 0
function dailyCap(env: Record<string, string>) {
  tokenGate()
  const st = als.getStore()
  if (st?.hosted) { // hosted: a per-key cap (LEARNOS_USER_CAP), not a shared one
    if (keyCapHit(st.secrets.filter((k) => k !== st.env.SEARCH_API_KEY).join('|'))) throw new HttpError(429, 'DAILY_CAP', 'You reached your daily limit of model calls for your key. It resets tomorrow.')
    return
  }
  const day = new Date().toISOString().slice(0, 10)
  if (day !== capDay) { capDay = day; capCount = 0 }
  if (++capCount > (Number(env.LEARNOS_DAILY_CAP) || 600)) throw new HttpError(429, 'DAILY_CAP', 'The daily limit of model calls was reached. It resets tomorrow.')
}

let active = 0
const waiters: Array<() => void> = []
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((r) => waiters.push(r))
  active++
  try {
    try {
      return await fn()
    } catch (e: any) {
      if (e instanceof HttpError && e.code === 'RATE') {
        await new Promise((r) => setTimeout(r, 4000))
        return await fn()
      }
      throw e
    }
  } finally {
    active--
    waiters.shift()?.()
  }
}

// Ask for JSON; if it does not parse, retry once with a stricter reminder. In saver mode a strong request runs on the normal model unless keepStrong;
// the output ceiling still follows the size of the request, not the cheaper model.
async function askJson(system: string, user: string, tier: Tier = 'fast', o: { kind?: string; cap?: number; keepStrong?: boolean } = {}): Promise<any> {
  const env = getEnv()
  const use = effTier(als.getStore()?.saver ?? true, tier, o.keepStrong)
  const opts = { kind: o.kind, cap: o.cap ?? TOKENS[tier] }
  const first = await limited(() => rawCall(env, system, user, use, opts))
  try {
    return parseJson(first)
  } catch {
    const second = await limited(() => rawCall(env, system, user + '\n\nYour previous reply was not valid JSON. Reply with ONLY the JSON object.', use, opts))
    try {
      return parseJson(second)
    } catch {
      throw new HttpError(502, 'BAD_JSON', 'Model did not return valid JSON twice.')
    }
  }
}
const small = { cap: SMALL_TOKENS }

// Body size caps in bytes: 200 KB everywhere, 1 MB for outline (pasted material).
export const bodyCap = (name: string) => (name === 'outline' ? 1_000_000 : name === 'data' ? DATA_MAX + 1024 : name === 'share' ? SHARE_MAX + 1024 : 200_000)
export const overCap = (received: number, cap: number) => received > cap
// Object.hasOwn so 'constructor' or '__proto__' are not endpoints.
export const findHandler = (name: string) => (Object.hasOwn(handlers, name) ? handlers[name] : undefined)
// Errors a client may see on 5xx: our own fixed messages, never provider text (codes RETRY / LLM_ERROR carry it) or stacks.
export const clientError = (e: any): { status: number; body: { error: string; code: string } } => {
  const http = e instanceof HttpError
  const status = http ? e.status : 500
  const code = http ? e.code : 'SERVER'
  if (status < 500 || (http && code !== 'RETRY' && code !== 'LLM_ERROR')) return { status, body: { error: e?.message ?? String(e), code } }
  log(`[error] ${code} ${status}: ${String(e?.stack ?? e?.message ?? e).slice(0, 500).replace(/\s+/g, ' ')}`)
  return { status, body: { error: 'Something went wrong on the server. Try again in a moment.', code } }
}

function readBody(req: IncomingMessage, cap: number): Promise<any> {
  return new Promise((resolve, reject) => {
    let s = ''
    let size = 0
    let dead = false
    const fail = (e: HttpError) => { if (!dead) { dead = true; req.pause(); reject(e) } }
    if (overCap(Number(req.headers['content-length'] ?? 0), cap)) return fail(new HttpError(413, 'TOO_BIG', 'Body too large'))
    req.on('data', (c: Buffer) => {
      if (dead) return
      size += c.length
      if (overCap(size, cap)) return fail(new HttpError(413, 'TOO_BIG', 'Body too large'))
      s += c
    })
    req.on('end', () => {
      if (dead) return
      try {
        resolve(s ? JSON.parse(s) : {})
      } catch {
        reject(new HttpError(400, 'BAD_BODY', 'Bad JSON body'))
      }
    })
  })
}

const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n)
// intent passes through as sent; only `place` is forced to a short string
const withPlace = (i: any) => (i && typeof i === 'object' && i.place != null ? { ...i, place: clip(i.place, 80) } : i)

const storyCache = new Map<string, { at: number; v: unknown }>()

const handlers: Record<string, (b: any) => Promise<any>> = {
  async outline(b) {
    const material = clip(b.material, 12000).trim()
    const query = clip(b.query, 300).trim()
    if (!query) throw new HttpError(400, 'EMPTY_QUERY', 'Type what you want to learn.')
    const depth = ['basic', 'medium', 'advanced', 'ultra'].includes(b.depth) ? b.depth : 'auto'
    // With no syllabus pasted, look up what such a course really contains. Optional: any failure leaves the plan exactly as before.
    const env = getEnv()
    const wantResearch = !material && provider(env) === 'gemini' && env.RESEARCH !== 'off'
    if (wantResearch) { if (inHosted()) dailyCap(env); else tokenGate() } // the research lookup is a model call too
    const found = wantResearch ? await research(geminiKeys(env), 'gemini-flash-lite-latest', query, fetch, (j) => track('gemini', j)).catch(() => null) : null
    // No Gemini research (other provider, or it found nothing): try the learner's own search key.
    const web = !material && !found && searchCfg(env) ? await searchSafe(env, `${query} course syllabus curriculum topics`) : []
    const out = await askJson(OUTLINE_SYSTEM, JSON.stringify({ learnerTyped: query, chosenDepth: depth }) + (material ? '\n<<<MATERIAL\n' + fence(material, 'MATERIAL') + '\nMATERIAL>>>' : '') + (found ? '\n<<<RESEARCH\n' + fence(found.modules, 'RESEARCH') + '\nRESEARCH>>>' : '') + (web.length ? '\n<<<WEB\n' + fence(web.slice(0, 6).map((h) => `${h.title}: ${h.snippet}`).join('\n\n'), 'WEB') + '\nWEB>>>' : ''), 'fast')
    if (!out || typeof out !== 'object') return out
    return found ? { ...out, basis: found.basis, chip: found.chip } : web.length ? { ...out, basis: web.slice(0, 6).map((h) => ({ title: h.title, url: h.url })) } : out
  },
  async concept(b) {
    const rungs: number[] = Array.isArray(b.rungs) ? b.rungs.map(Number).filter((n: number) => n >= 0 && n <= 7) : [0, 1]
    const saver = als.getStore()?.saver ?? true
    const asked: string[] = Array.isArray(b.alreadyAsked) ? b.alreadyAsked.slice(-60).map((x: unknown) => clip(x, 200)) : []
    const profile = profileOf(b, saver)
    const payload = {
      intent: withPlace(b.intent),
      course: clip(b.title, 200),
      concept: b.concept,
      earlierConcepts: (b.earlier ?? []).slice(0, 8),
      rungsRequested: rungs,
      ...(extendedLesson(b.depth, rungs, saver, asked.length) ? { extended: true } : {}),
      alreadyAsked: saver ? asked.slice(-25).map((x) => clip(x, 120)) : asked, // the full list still feeds the word check below
      ...(b.itemCount != null && Number.isFinite(Number(b.itemCount)) ? { itemCount: Math.min(6, Math.max(2, Math.round(Number(b.itemCount)))) } : {}),
    }
    // Ground the lesson in real pages: look up what encyclopedias say about this concept (no model call, cached) and let the author reframe it.
    // keep the closest page, and a second only if its name sits inside the concept's own words
    const subj = [clip(b.title, 200), clip(b.intent?.subject, 80), clip(b.intent?.field, 80)]
    const q = clip(b.concept?.term || b.concept?.title, 120) && buildSourceQuery(clip(b.concept?.term || b.concept?.title, 120), ...subj)
    const ctx = { concept: { title: clip(b.concept?.title, 120), term: clip(b.concept?.term, 120), oneLine: clip(b.concept?.oneLine, 300) }, course: { courseTitle: clip(b.title, 200), subject: clip(b.intent?.subject, 80), field: clip(b.intent?.field, 80), level: clip(b.intent?.level, 60) } }
    const foundP = q ? Promise.race([findRelevantSources(q, 'basic', ctx).then((s) => s.topics.slice(0, 2).map((t) => (saver ? { ...t, extract: t.extract.slice(0, 700) } : t))).catch(() => []), new Promise<never[]>((r) => setTimeout(() => r([]), 6000))]) : Promise.resolve([] as any[])
    const wenv = getEnv()
    const wq = !asked.length && searchCfg(wenv) && q ? [clip(b.concept?.term || b.concept?.title, 120), clip(b.intent?.subject, 80) || clip(b.title, 120), clip(b.intent?.level, 60)].filter(Boolean).join(' ') : '' // More/Review (asked non-empty): no web search
    const fetched = new Date().toISOString().slice(0, 10)
    const webP = wq ? searchSafe(wenv, wq).then((h) => keepWebHits(h, ctx.concept, ctx.course, (sys, user) => askJson(sys, user, 'fast', { kind: 'judge', ...small }), saver)).catch(() => [] as WebHit[]) : Promise.resolve([] as WebHit[])
    const [found, web] = await Promise.all([foundP, webP])
    const grounded = found.length ? '\n<<<SOURCES\n' + fence(found.map((t) => `${t.title}: ${t.extract}`).join('\n\n'), 'SOURCES') + '\nSOURCES>>>' : ''
    // Live web search (the learner's own search key only; Gemini grounding is not wired into lessons): relevance + quality filtered, links stay server-side.
    const webBlock = web.length ? '\n<<<WEB\n' + fence(web.map((h) => `${h.title}: ${saver ? h.snippet.slice(0, 350) : h.snippet}`).join('\n\n'), 'WEB') + '\nWEB>>>' : ''
    // The gentle first rung is what the learner is waiting for: use the fastest model. Deeper rungs are background work.
    // Saver mode: the strong model only for the first lesson of a deep rung (>= 5); the output ceiling still follows the size of the request.
    const tier = conceptTier(saver, rungs, asked.length)
    const cap = extendedLesson(b.depth, rungs, saver, asked.length) ? (saver ? EXTENDED_TOKENS_SAVER : EXTENDED_TOKENS) : TOKENS[rungs.includes(0) ? 'fast' : 'strong']
    // "More questions": ask for a new angle, then drop (code, not hope) any question too close to one already asked; one retry if too few are left.
    const ask = (extra: object) => askJson(CONCEPT_SYSTEM, JSON.stringify({ ...payload, ...(asked.length ? { variation: { instruction: 'List to yourself the kinds of task already used in alreadyAsked, then write items of kinds NOT yet used; you choose the kinds.', avoidOpenings: [...new Set(asked.map(openingOf))].slice(-12), ...extra } } : {}) }) + grounded + webBlock + weakBlock(b.weak, fence, profile, saver), tier, { cap, keepStrong: true })
    let raw = await ask({})
    if (Array.isArray(raw?.rungs)) {
      const prune = (r: any) => { for (const x of r.rungs ?? []) if (Array.isArray(x?.items)) { const d = dedupeItems(x.items, asked); x.items = d.kept.length || asked.length ? d.kept : x.items.slice(0, 1); x.__dropped = d.dropped } } // the first lesson never has an empty rung; More/Review may (the client sees added===0)
      prune(raw)
      // Meaning layer: one judge call for every rung's candidates; only on More/Review (asked non-empty), where an empty rung is fine.
      const meaning = async (r: any) => {
        if (!asked.length) return
        if (saver && enoughAfterWordCheck(r.rungs, payload.itemCount ?? 3)) return // saver: the word check left enough, skip the judge call
        const all = r.rungs.flatMap((x: any) => (Array.isArray(x?.items) ? x.items : []))
        const keep = new Set(await dropRepeatsByMeaning(all, asked, (sys, user) => askJson(sys, user, 'fast', { kind: 'judge', ...small })))
        for (const x of r.rungs) if (Array.isArray(x?.items)) { x.items = x.items.filter((i: any) => keep.has(i)) }
      }
      await meaning(raw)
      if (asked.length && raw.rungs.some((x: any) => (x.items?.length ?? 0) < 2)) {
        const rejected = raw.rungs.flatMap((x: any) => x.__dropped ?? [])
        const again = await ask({ rejected, note: 'These were too close to questions already asked. Use a clearly different structure, not just different numbers.' }).catch(() => null)
        if (Array.isArray(again?.rungs)) { prune(again); await meaning(again); if (acceptRetry(raw.rungs, again.rungs)) raw = again }
      }
      for (const x of raw.rungs) delete x.__dropped
    }
    const builds = keepBuildsOn(raw?.buildsOn, profile.known) // only titles that were really sent
    const out = sealConcept(raw)
    if (out && typeof out === 'object') out.buildsOn = builds
    const meta = { promptVersion: PROMPT_VERSION, model: lastModel }
    return out && typeof out === 'object' ? { ...out, ...meta, ...(found.length ? { grounding: found.map((t) => ({ title: t.title, url: t.url })) } : {}), ...(web.length ? { web: web.map((h) => ({ title: h.title, url: h.url, fetched })) } : {}) } : out
  },
  async grade(b) {
    try {
      return await gradeSealed(clip(b.keyId, 60), b.choice, b.answer, (q, ref, ans) => handlers.check({ question: q, referenceAnswer: ref, learnerAnswer: ans }))
    } catch (e) {
      if (e instanceof KeyGone) throw new HttpError(410, 'KEY_GONE', e.message)
      throw e
    }
  },
  async sources(b) {
    const q = clip(b.query, 160).trim()
    if (!q) throw new HttpError(400, 'EMPTY_QUERY', 'Nothing to look up.')
    const depth = ['basic', 'medium', 'advanced', 'ultra'].includes(b.depth) ? b.depth : 'basic'
    return findSources(q, depth)
  },
  async images(b) {
    const q = clip(b.query, 160).trim()
    if (!q) return { images: [] }
    const c = b.course ?? {}
    const images = await conceptImages(q, { concept: { title: clip(b.concept?.title, 160), term: b.concept?.term ? clip(b.concept.term, 160) : undefined }, course: { courseTitle: clip(c.courseTitle, 160), subject: clip(c.subject, 120), field: c.field ? clip(c.field, 120) : undefined, level: c.level ? clip(c.level, 80) : undefined } })
    return { images }
  },
  async gloss(b) {
    return askJson(GLOSS_SYSTEM, glossUser(b), 'fast', small)
  },
  async ideas(b) {
    const list = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n).map((x: any) => ({ id: clip(x?.id, 80), title: clip(x?.title, 120) })) : [])
    const payload = {
      stage: clip(b.stage, 20),
      level: clip(b.level, 60),
      region: clip(b.region, 60),
      ...(clip(b.place, 80) ? { place: clip(b.place, 80) } : {}),
      course: clip(b.course, 200),
      known: list(b.known, 20),
      stillLearning: list(b.learning, 10),
      existing: Array.isArray(b.existing) ? b.existing.slice(0, 30).map((x: unknown) => clip(x, 120)) : [],
    }
    if (payload.known.length === 0) throw new HttpError(400, 'NOTHING_KNOWN', 'Understand at least one concept first.')
    return askJson(PROJECTS_SYSTEM, JSON.stringify(payload), 'strong')
  },
  async extend(b) {
    const payload = {
      stage: clip(b.stage, 20),
      level: clip(b.level, 60),
      region: clip(b.region, 60),
      ...(clip(b.place, 80) ? { place: clip(b.place, 80) } : {}),
      depth: ['basic', 'medium', 'advanced', 'ultra'].includes(b.depth) ? b.depth : 'advanced',
      course: clip(b.course, 200),
      existing: Array.isArray(b.existing) ? b.existing.slice(0, 60).map((x: any) => ({ id: clip(x?.id, 80), title: clip(x?.title, 120) })) : [],
    }
    return askJson(EXTEND_SYSTEM, JSON.stringify(payload), 'fast')
  },
  async compare(b) {
    const outline = clip(b.outline, 8000).trim()
    if (outline.length < 20) throw new HttpError(400, 'EMPTY', 'Paste the other course outline or syllabus first.')
    const payload = {
      stage: clip(b.stage, 20), level: clip(b.level, 60), course: clip(b.course, 200),
      existing: Array.isArray(b.existing) ? b.existing.slice(0, 120).map((x: any) => ({ id: clip(x?.id, 80), title: clip(x?.title, 120) })) : [],
    }
    const safe = fence(outline, 'OUTLINE')
    return askJson(COMPARE_SYSTEM, JSON.stringify(payload) + '\n<<<OUTLINE\n' + safe + '\nOUTLINE>>>', 'strong')
  },
  async transfer(b) {
    const concepts = Array.isArray(b.concepts) ? b.concepts.slice(0, 4).map((x: any) => ({ title: clip(x?.title, 120), oneLine: clip(x?.oneLine, 200) })).filter((x: any) => x.title) : []
    if (concepts.length === 0) throw new HttpError(400, 'EMPTY', 'Pick at least one concept you have learned.')
    const payload = { intent: { stage: clip(b.stage, 20), level: clip(b.level, 60), region: clip(b.region, 60), ...(clip(b.place, 80) ? { place: clip(b.place, 80) } : {}) }, concepts, previous: Array.isArray(b.previous) ? b.previous.slice(-5).map((x: unknown) => clip(x, 160)) : [] }
    const r = await askJson(TRANSFER_SYSTEM, JSON.stringify(payload), 'strong')
    const keyPoints = Array.isArray(r?.keyPoints) ? r.keyPoints.slice(0, 4).map((k: unknown) => clip(k, 200)).filter(Boolean) : []
    // the answer key stays here; the learner sees a good answer's key points only after answering well (or missing twice)
    const sealed: any = sealItem({ kind: 'transfer', type: 'text', prompt: `${clip(r?.scenario, 700)} ${clip(r?.task, 400)}`, referenceAnswer: keyPoints.join('; '), hints: Array.isArray(r?.hints) ? r.hints.slice(0, 2) : [], afterwards: `A good answer includes: ${keyPoints.join('; ')}.` })
    if (!sealed) throw new HttpError(502, 'BAD_SHAPE', 'The challenge came back incomplete. Try again.')
    saveKeys()
    return { scenario: clip(r?.scenario, 700), task: clip(r?.task, 400), hints: sealed.hints, keyId: sealed.keyId }
  },
  async combine(b) {
    const fields = Array.isArray(b.fields) ? b.fields.slice(0, 8).map((f: any) => ({ field: clip(f?.field, 60), concepts: Array.isArray(f?.concepts) ? f.concepts.slice(0, 8).map((x: unknown) => clip(x, 80)) : [] })).filter((f: any) => f.field && f.concepts.length) : []
    if (fields.length < 2) throw new HttpError(400, 'EMPTY', 'Learn something in at least two fields first.')
    return askJson(COMBINE_SYSTEM, JSON.stringify({ level: clip(b.level, 60), region: clip(b.region, 60), ...(clip(b.place, 80) ? { place: clip(b.place, 80) } : {}), fields }), 'strong')
  },
  async trace(b) {
    const thing = clip(b.thing, 80).trim()
    if (!thing) throw new HttpError(400, 'EMPTY', 'Name an everyday thing to trace.')
    const r = await askJson(TRACE_SYSTEM, JSON.stringify({ thing, level: clip(b.level, 60), region: clip(b.region, 60), ...(clip(b.place, 80) ? { place: clip(b.place, 80) } : {}) }), 'strong')
    if (r && Array.isArray(r.checks)) r.checks = r.checks.slice(0, 3).map(sealItem).filter(Boolean) // answers stay on the server
    saveKeys() // keys must survive a restart, or the checks would show as expired
    return r
  },
  async story(b) {
    const term = clip(b.term, 120).trim()
    if (!term) throw new HttpError(400, 'EMPTY_QUERY', 'Nothing to look up.')
    const depth = ['basic', 'medium', 'advanced', 'ultra'].includes(b.depth) ? b.depth : 'basic'
    const key = `${depth}|${term.toLowerCase()}|${clip(b.level, 60)}`
    const hit = storyCache.get(key)
    if (hit && Date.now() - hit.at < 3_600_000) return hit.v
    const s = await findStory(term, depth, (history) => askJson(STORY_SYSTEM, JSON.stringify({ concept: term, level: clip(b.level, 60), maxMilestones: depth === 'basic' ? 3 : depth === 'medium' ? 5 : 7, text: history }), 'fast'))
    if (s.problems.length === 0) {
      if (storyCache.size >= 200) storyCache.delete(storyCache.keys().next().value!)
      storyCache.set(key, { at: Date.now(), v: s })
    }
    return s
  },
  async cite(b) {
    try {
      return await citePaper(clip(b.doi, 200), clip(b.title, 300))
    } catch (e: any) {
      throw new HttpError(400, 'BAD_DOI', e.message)
    }
  },
  async read(b) {
    try {
      const p = await readPage(clip(b.url, 500))
      const g = await qualityGate(p, (sys, user) => askJson(sys, user, 'fast', { kind: 'judge', ...small }))
      const hide = g.quality === 'junk' && b.force !== true // shown only after the learner's explicit click
      return { url: p.url, host: p.host, title: p.title, excerpt: hide ? '' : p.text.slice(0, 600), text: hide ? '' : p.text.slice(0, 1200), note: p.note, quality: g.quality, reason: g.reason, blocked: hide, forced: g.quality === 'junk' && !hide }
    } catch (e: any) {
      if (e instanceof ReadError) throw new HttpError(400, e.code, e.message)
      throw new HttpError(502, 'READ_FAILED', 'Could not read that page.')
    }
  },
  async check(b) {
    const payload = {
      question: clip(b.question, 800),
      referenceAnswer: clip(b.referenceAnswer, 800),
      learnerAnswer: clip(b.learnerAnswer, 800),
    }
    return askJson(CHECK_SYSTEM, JSON.stringify(payload), 'fast', small)
  },
  async diagnose(b) {
    return diagnoseWith(b, (sys, user) => askJson(sys, user, 'strong', { keepStrong: true }), fence, withPlace, als.getStore()?.saver ?? true)
  },
  // One short call about the learner's first guess (the client tries the stored misconceptions first and skips this in saver mode). Leak-checked against the rung's open items.
  async bridge(b) {
    return bridgeWith(b, (sys, user) => askJson(sys, user, 'fast', { kind: 'bridge', cap: BRIDGE_CAP }), fence, withPlace)
  },
  // "Explain it to a friend": rubric check plus a reworded version of the learner's own text. Learner-initiated, so allowed in saver mode; the token limit still applies.
  async explainback(b) {
    return explainBackWith(b, (sys, user) => askJson(sys, user, 'fast', { kind: 'explainback', cap: EXPLAINBACK_CAP }), fence, withPlace)
  },
  async reexplain(b) {
    const payload = {
      intent: withPlace(b.intent),
      concept: clip(b.concept, 200),
      explanationThatFailed: clip(b.failed, 1200),
      styleThatFailed: clip(b.failedStyle, 40),
      learnerSaid: clip(b.learnerSaid, 400),
      alreadyShown: Array.isArray(b.alreadyShown) ? b.alreadyShown.slice(-6).map((x: unknown) => clip(x, 200)) : [],
      ...(Array.isArray(b.wrongAttempts) && b.wrongAttempts.length ? { wrongAttempts: b.wrongAttempts.slice(-6).map((w: any) => ({ prompt: clip(w?.prompt, 240), learnerAnswer: clip(w?.learnerAnswer, 200) })) } : {}),
      ...(clip(b.lastDiagnosis, 300) ? { lastDiagnosis: clip(b.lastDiagnosis, 300) } : {}),
    }
    const pf = profileOf(b, als.getStore()?.saver ?? true)
    const learner = Object.keys(pf).length ? `\n<<<LEARNER\n${fence(JSON.stringify(pf), 'LEARNER')}\nLEARNER>>>` : ''
    return reexplainChecked(b, (note) => askJson(REEXPLAIN_SYSTEM, JSON.stringify(payload) + learner + (note ? '\n' + note : '')))
  },
}

// One tiny call with that provider's own key. Counts against the daily cap. Provider text is never returned.
async function testKey(env: Record<string, string>, which: unknown) {
  const t0 = Date.now()
  try {
    if (which !== 'search') dailyCap(env)
    const sys = 'Reply with the single word ok.'
    if (which === 'gemini') { if (!geminiKeys(env).length) throw 0; await geminiOnce(geminiKeys(env)[0], 'gemini-flash-lite-latest', sys, 'ping', 'fast') }
    else if (which === 'openrouter') { if (!env.OPENROUTER_API_KEY) throw 0; await openrouterCall(env, sys, 'ping', 'fast') }
    else if (which === 'nvidia') { if (!env.NVIDIA_API_KEY) throw 0; await nvidiaCall(env, sys, 'ping', 'fast') }
    else if (which === 'custom') { if (!customOn(env)) throw 0; await customCall(env, sys, 'ping', 'fast') }
    else if (which === 'search') { const c = searchCfg(env); if (!c) throw 0; await webSearch(c.provider, c.key, 'test', { fresh: true }) }
    else throw 0
    return { ok: true, ms: Date.now() - t0 }
  } catch (e) {
    const cap = e instanceof HttpError && e.code === 'DAILY_CAP'
    if (e instanceof SearchError) return { ok: false, ms: Date.now() - t0, error: e.message } // our own fixed text, never the key
    const base = e instanceof HttpError && e.code === 'BAD_BASE' // our own fixed text, safe to show
    return { ok: false, ms: Date.now() - t0, error: cap ? 'The daily limit of model calls was reached.' : base ? e.message : 'The key did not work. Check it was copied in full, or that it has quota left.' }
  }
}

export interface ApiCtx {
  hosted: boolean
  allowed: string[] // host[:port] values the page may be served from; Host and Origin must match one
  role?: 'owner' | 'guest' // network sharing: who is asking (undefined = this computer)
  lan?: boolean // sharing on the network is on
  guests?: boolean // the guest code is on
}
export const DEV_ALLOWED = ['127.0.0.1:5173', 'localhost:5173']

// Framework-free: used by the Vite dev plugin and by server/main.ts. `req.url` is relative to the /api mount.
export function handleApi(req: IncomingMessage, res: ServerResponse, ctx: ApiCtx): Promise<void> {
  const t0 = Date.now()
  const name = (req.url ?? '').split('?')[0].replace(/^\//, '')
  const send = (status: number, body: unknown) => {
    record(Object.hasOwn(handlers, name) || ['status', 'keys', 'config', 'keytest'].includes(name) ? name : 'other', Date.now() - t0, status)
    res.statusCode = status
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(body))
  }
  const guest = ctx.role === 'guest' && !ctx.hosted
  // A guest brings their own key (sent like hosted mode, used for this request only); with none, and only if the owner allowed it, the owner's keys serve them under one shared daily cap.
  const gh = guest ? hostedEnv(req.headers) : null
  const gcfg = guest ? guestCfg() : null
  const st: Req = ctx.hosted ? hostedEnv(req.headers) : gh ? (Object.keys(gh.env).length === 0 && gcfg!.keys ? { hosted: false, guest: true, env: {}, secrets: [], ...prefsOf(req.headers), limit: gcfg!.cap } : gh) : { hosted: false, env: {}, secrets: [], ...prefsOf(req.headers) }
  st.kind = name
  return als.run(st, async () => {
    try {
      // Only the allowed page may call the API: blocks other websites (CSRF) and DNS rebinding.
      const host = String(req.headers.host ?? '')
      const origin = req.headers.origin
      if (!ctx.allowed.includes(host)) return send(403, { error: 'forbidden host', code: 'FORBIDDEN' })
      if (req.method === 'POST' && !origin) return send(403, { error: 'origin required', code: 'FORBIDDEN' }) // browsers always send it on POST; a bare script on this machine must not be able to rewrite keys
      if (origin && !ctx.allowed.includes(String(origin).replace(/^https?:\/\//, ''))) return send(403, { error: 'forbidden origin', code: 'FORBIDDEN' })
      if (req.method === 'POST' && !String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(415, { error: 'JSON only', code: 'BAD_TYPE' })
      if (guest && ['keys', 'config', 'keytest', 'calls', 'data', 'share', 'guestcfg'].includes(name)) return send(403, { error: 'owner only', code: 'FORBIDDEN' }) // a guest never reaches the owner's keys, settings, call list or saved progress
      if (ctx.hosted) {
        if (name === 'keys' || name === 'config' || name === 'data' || name === 'calls' || name === 'share' || name === 'shared' || name === 'guestcfg') return send(404, { error: 'unknown endpoint' }) // keys live in the learner's browser, never on this server
        const ip = (req as { ip?: string }).ip ?? req.socket.remoteAddress ?? ''
        if (ipLimited(ip)) return send(429, { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMIT' })
      }
      if (name === 'status') {
        const env = getEnv()
        const p = provider(env)
        return send(200, {
          fallback: p === 'gemini' && backupOrder(env, 'gemini').length > 0,
          configured: !!p,
          provider: p || null,
          model: p === 'gemini' ? env.GEMINI_MODEL || 'gemini-flash-latest' : p === 'openrouter' ? env.OPENROUTER_MODEL || null : p === 'nvidia' ? env.NVIDIA_MODEL || NVIDIA_DEFAULT : p === 'custom' ? env.CUSTOM_MODEL : null,
          models: p === 'gemini' ? geminiChain(env, 'fast', modelCache?.names ?? []) : p === 'openrouter' ? env.OPENROUTER_MODEL.split(',') : p === 'nvidia' ? [env.NVIDIA_MODEL || NVIDIA_DEFAULT] : p === 'custom' ? [env.CUSTOM_MODEL] : [],
          ...(ctx.hosted || guest ? { model: null, models: [], lastModel: '' } : { lastModel }), // hosted: no model names (lastModel is shared across users)
          promptVersion: PROMPT_VERSION,
          ...(ctx.hosted || guest ? {} : { usage }),
          ...(ctx.role ? { role: ctx.role } : {}), // hosted: the aggregate belongs to every user
          tokens: tokenView(whoNow(), st.limit, st.saver), // this learner's own totals (hosted: a salted hash of their keys, cleared daily)
        })
      }
      if (name === 'shared' && req.method === 'GET') { const id = new URL(req.url ?? '', 'http://x').searchParams.get('id'); if (!id) return send(200, listShared()); const p = getShared(id); return p ? send(200, p) : send(404, { error: 'not shared', code: 'NOT_FOUND' }) } // read-only copies the owner chose to show
      if (name === 'guestcfg' && req.method === 'GET') return send(200, { lan: !!ctx.lan, guests: !!ctx.guests, ...guestCfg(), used: tokensToday('guest') })
      if (name === 'calls' && req.method === 'GET') return send(200, { calls: recentCalls() }) // local mode only (hosted returned 404 above)
      if (name === 'data' && req.method === 'GET' && /[?&]meta\b/.test(req.url ?? '')) return send(200, snapshotMeta())
      if (name === 'data' && req.method === 'GET') { const d = loadSnapshot(); return send(200, d ? { exists: true, ...d } : { exists: false }) } // local mode only (hosted returned 404 above)
      if (req.method !== 'POST') return send(405, { error: 'POST only' })
      const body = await readBody(req, bodyCap(name))
      if (name === 'guestcfg') return send(200, setGuestCfg(body))
      if (name === 'share') { try { if (!ctx.lan) throw new HttpError(409, 'NOT_SHARING', 'Sharing on the network is off. Start with npm run tablet.'); if (body.remove) removeShared(String(body.id ?? '')); else putShared(String(body.id ?? ''), String(body.by ?? ''), body.pack); return send(200, { ok: true }) } catch (e: any) { throw e?.status && !(e instanceof HttpError) ? new HttpError(e.status, e.code, e.message) : e } }
      if (name === 'data') { try { return send(200, saveSnapshot(body)) } catch (e: any) { throw e?.status ? new HttpError(e.status, e.code, e.message) : e } }
      if (name === 'keytest') return send(200, await testKey(getEnv(), body.provider))
      if (name === 'keys') {
        const env = getEnv()
        const read = () => (fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '')
        const setVar = (txt: string, k: string, v: string | null) => {
          const lines = txt.split(/\r?\n/).filter((l) => l && !l.startsWith(k + '='))
          if (v) lines.push(`${k}=${v}`)
          return lines.join('\n') + '\n'
        }
        if (body.action === 'test') return send(200, await testKey(env, body.provider))
        const strong = () => {
          const m = clip(body.strongModel, 300).trim().replace(/\s*,\s*/g, ',')
          if (m && !MODEL_RE.test(m)) throw new HttpError(400, 'BAD_MODEL', 'The strong model name does not look right.')
          return m || null
        }
        if (body.action === 'add') {
          const key = clip(body.key, 300).trim()
          if (!/^[A-Za-z0-9_\-.]{15,}$/.test(key)) throw new HttpError(400, 'BAD_KEY', 'That does not look like an API key.')
          if (body.provider === 'openrouter') {
            const model = clip(body.model, 300).trim().replace(/\s*,\s*/g, ',')
            if (!/^[A-Za-z0-9_\-.:/,]{3,300}$/.test(model)) throw new HttpError(400, 'BAD_MODEL', 'Enter the OpenRouter model names, like vendor/model-name, separated by commas.')
            fs.writeFileSync(envFile, setVar(setVar(setVar(read(), 'OPENROUTER_API_KEY', key), 'OPENROUTER_MODEL', model), 'OPENROUTER_STRONG_MODEL', strong()))
          } else if (body.provider === 'nvidia') {
            const model = clip(body.model, 100).trim()
            if (model && !/^[A-Za-z0-9_\-.:/]{3,100}$/.test(model)) throw new HttpError(400, 'BAD_MODEL', 'Enter the NVIDIA model name, like nvidia/model-name.')
            fs.writeFileSync(envFile, setVar(setVar(setVar(read(), 'NVIDIA_API_KEY', key), 'NVIDIA_MODEL', model || null), 'NVIDIA_STRONG_MODEL', strong()))
          } else if (body.provider === 'search') {
            if (!SEARCH_PROVIDERS.includes(body.service)) throw new HttpError(400, 'BAD_SERVICE', 'Pick Tavily, Brave Search or Exa.')
            fs.writeFileSync(envFile, setVar(setVar(read(), 'SEARCH_PROVIDER', body.service), 'SEARCH_API_KEY', key))
          } else if (body.provider === 'custom') {
            const model = clip(body.model, 300).trim()
            if (!MODEL_RE.test(model) || model.includes(',')) throw new HttpError(400, 'BAD_MODEL', 'Enter the model name exactly as the provider lists it.')
            const base = clip(body.base, 200).trim()
            try { checkBase(base, false) } catch (e) { throw new HttpError(400, 'BAD_BASE', (e as Error).message) }
            fs.writeFileSync(envFile, setVar(setVar(setVar(setVar(read(), 'CUSTOM_API_KEY', key), 'CUSTOM_BASE_URL', base), 'CUSTOM_MODEL', model), 'CUSTOM_STRONG_MODEL', strong()))
          } else {
            const have = geminiKeys(env)
            if (have.includes(key)) throw new HttpError(409, 'DUPLICATE', 'That key is already added.')
            fs.writeFileSync(envFile, have.length === 0 ? setVar(read(), 'GEMINI_API_KEY', key) : setVar(read(), 'GEMINI_API_KEYS', [...have.slice(1), key].join(',')))
          }
        } else if (body.action === 'remove') {
          if (body.provider === 'openrouter') fs.writeFileSync(envFile, setVar(setVar(setVar(read(), 'OPENROUTER_API_KEY', null), 'OPENROUTER_MODEL', null), 'OPENROUTER_STRONG_MODEL', null))
          else if (body.provider === 'nvidia') fs.writeFileSync(envFile, setVar(setVar(setVar(read(), 'NVIDIA_API_KEY', null), 'NVIDIA_MODEL', null), 'NVIDIA_STRONG_MODEL', null))
          else if (body.provider === 'search') fs.writeFileSync(envFile, ['SEARCH_PROVIDER', 'SEARCH_API_KEY'].reduce((t, k) => setVar(t, k, null), read()))
          else if (body.provider === 'custom') fs.writeFileSync(envFile, ['CUSTOM_API_KEY', 'CUSTOM_BASE_URL', 'CUSTOM_MODEL', 'CUSTOM_STRONG_MODEL'].reduce((t, k) => setVar(t, k, null), read()))
          else {
            const keys = geminiKeys(env)
            const i = Number(body.index)
            if (!Number.isInteger(i) || i < 0 || i >= keys.length) throw new HttpError(400, 'BAD_INDEX', 'No such key.')
            keys.splice(i, 1)
            fs.writeFileSync(envFile, setVar(setVar(read(), 'GEMINI_API_KEY', keys[0] ?? null), 'GEMINI_API_KEYS', keys.slice(1).join(',') || null))
          }
        }
        const now = getEnv()
        return send(200, { gemini: geminiKeys(now).map(mask), openrouter: now.OPENROUTER_API_KEY ? { key: mask(now.OPENROUTER_API_KEY), model: now.OPENROUTER_MODEL ?? '', strong: now.OPENROUTER_STRONG_MODEL ?? '' } : null, nvidia: now.NVIDIA_API_KEY ? { key: mask(now.NVIDIA_API_KEY), model: now.NVIDIA_MODEL || NVIDIA_DEFAULT, strong: now.NVIDIA_STRONG_MODEL ?? '' } : null, custom: customOn(now) ? { key: mask(now.CUSTOM_API_KEY), host: baseHost(now.CUSTOM_BASE_URL), model: now.CUSTOM_MODEL, strong: now.CUSTOM_STRONG_MODEL ?? '' } : null, search: searchCfg(now) ? { provider: now.SEARCH_PROVIDER, key: mask(now.SEARCH_API_KEY) } : null })
      }
      if (name === 'config') {
        const cur0 = getEnv()
        if (provider(cur0) && (provider(cur0) !== 'openrouter' || cur0.OPENROUTER_MODEL)) throw new HttpError(409, 'ALREADY_SET', 'A key is already set. Edit .env.local to change it.')
        const key = clip(body.key, 300).trim()
        const prov = body.provider === 'openrouter' ? 'OPENROUTER_API_KEY' : 'GEMINI_API_KEY'
        if (!/^[A-Za-z0-9_\-.]{15,}$/.test(key)) throw new HttpError(400, 'BAD_KEY', 'That does not look like an API key.')
        let cur = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : ''
        cur = cur.split(/\r?\n/).filter((l) => l && !l.startsWith(prov + '=')).join('\n')
        let out = (cur ? cur + '\n' : '') + `${prov}=${key}\n`
        if (prov === 'OPENROUTER_API_KEY') {
          const model = clip(body.model, 100).trim()
          if (!/^[A-Za-z0-9_\-.:/]{3,100}$/.test(model)) throw new HttpError(400, 'BAD_MODEL', 'Enter the OpenRouter model name, like vendor/model-name.')
          out = out.split(/\r?\n/).filter((l) => l && !l.startsWith('OPENROUTER_MODEL=')).join('\n') + `\nOPENROUTER_MODEL=${model}\n`
        }
        fs.writeFileSync(envFile, out)
        return send(200, { ok: true })
      }
      const h = findHandler(name)
      if (!h) return send(404, { error: 'unknown endpoint' })
      return send(200, await h(body))
    } catch (e: any) {
      const r = clientError(e)
      send(r.status, r.body)
    }
  })
}
