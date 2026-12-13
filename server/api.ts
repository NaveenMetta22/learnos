import { conceptImages, findRelevantSources, findSources, findStory } from './sources.ts'
import { acceptRetry, dedupeItems, dropRepeatsByMeaning, openingOf } from './variety.ts'
import { buildSourceQuery } from '../src/engine/sourceq.ts'
import { findConcept, finderDeps, finderOff, localSources, wikiSources, mergeSources, writerLines } from './grounding.ts'
import { findForConcept } from './find/finder.ts'
import { tierOf, tierOfUrl } from './find/tiers.ts'
import { finishSources, type Claim } from './citeseal.ts'
import { runMatch } from './matchroute.ts'
import type { Source } from './find/types.ts'
import { citePaper } from './agents/citation.ts'
import { readPage, ReadError } from './agents/webreader.ts'
import { customPost, CustomError, checkBase, baseHost } from './custom.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import { ipLimited, keyCapHit, record, whoHash } from './limits.ts'
import { recordUsage, checkCostCap, costToday, COST_MSG } from './tokens.ts'
import { tierPolicy, keyHashOf, observe, isQuota429 } from './tier.ts'
import { tierHandler } from './tierapi.ts'
import { SCHEMAS, geminiSchemaFields, openrouterFormat, schemasOn, schemaRefused, refuseSchema, schemaComplaint, CAPS, type SchemaKey } from './schemas.ts'
import { repairLesson, needsRepair, stripDefects } from './repair.ts'
import { parseUsage, recordTokens, tokensToday, estimateTokens, overLimit, tokenView, prefsOf, effTier, conceptTier, lessonCall, enoughAfterWordCheck, DEFAULT_LIMIT, LIMIT_MSG, type Tier } from './tokens.ts'
import { research } from './agents/curriculum.ts'
import { finishOutline, fillFromResearch, fallbackQuery } from './outline.ts'
import { cleanSyllabus, syllabusBlock, earliestExamDate, type Syllabus as WireSyllabus } from './syllabus.ts'
import { answersBlock, cleanAnswers, cleanAssumed, BEST } from './ask.ts'
import { NO_SOURCE_ASK_ID, noSourceAsk, weakSources } from './nosource.ts'
import { modelAsks, mergeAsks, regionAsk, fieldAsk, notationAsk, defConflictAsk, capCodeAsks, syllabusConflict, droppedSyllabus, mapSyllabus } from './triggers.ts'
import { splitTopics } from '../src/engine/topics.ts'
import { logCall, recentCalls } from './calllog.ts'
import { SHARE_MAX, putShared, removeShared, listShared, getShared, guestCfg, setGuestCfg } from './share.ts'
import { webSearch, SEARCH_PROVIDERS, SearchError, type SearchProvider, type WebHit } from './agents/websearch.ts'
import { scoreCandidate, THRESHOLD } from '../src/engine/relevance.ts'
import { diagnoseWith, reexplainChecked, weakBlock, profileOf, keepBuildsOn, cleanLearned, cleanPrevious, previousBlock, keepWas, learnedBlock, learnedSeed, keepLinks, keepLinked, cleanReteach, usedOf, methodChecked } from './diagnose.ts'
import { validMethod } from '../src/engine/methods.ts'
import { bridgeWith, explainBackWith, BRIDGE_CAP, EXPLAINBACK_CAP } from './bridge.ts'
import { undefinedTerms } from '../src/engine/grounded.ts'
import { sealConcept, sealItem, saveKeys, gradeSealed, KeyGone, type SealCtx } from './seal.ts'
import { screenRungs } from '../src/engine/vocab.ts'
import fs from 'node:fs'
import { ModelCache, discover, rank, clampOut, cmpVersion, supportsJsonSchema, type Health, type ModelInfo } from './models.ts'
import { saveSnapshot, patchSnapshot, loadSnapshot, snapshotMeta, eraseSnapshot, DATA_MAX, PATCH_MAX } from './datafile.ts'
import path from 'node:path'
import type { IncomingMessage, IncomingHttpHeaders, ServerResponse } from 'node:http'
import { OUTLINE_SYSTEM, SYLLABUS_SYSTEM, conceptSystem, MORE_QUESTIONS_SYSTEM, CHECK_SYSTEM, REEXPLAIN_SYSTEM, PROMPT_VERSION, REPAIR_SYSTEM, GLOSS_SYSTEM, SOURCEQ_SYSTEM, MATCH_JUDGE_SYSTEM, PROJECTS_SYSTEM, EXTEND_SYSTEM, STORY_SYSTEM, COMPARE_SYSTEM, TRANSFER_SYSTEM, COMBINE_SYSTEM } from './prompts.ts'

// Dev-time API. The model key lives only here (server side), read fresh on every
// request from .env.local, so pasting a key in the app needs no restart.

const root = process.cwd()
const envFile = path.join(root, '.env.local')
// Dev: the Vite plugin swaps in Vite's loadEnv (setDevEnv), so this file never imports vite and the production server can omit it.
let devEnv: (root: string) => Record<string, string> = () => Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string'))
export const setDevEnv = (f: (root: string) => Record<string, string>) => { devEnv = f }

// Hosted mode: the model keys come from the caller's own request headers, held for that request only (AsyncLocalStorage), never stored or logged.
interface Req { guest?: boolean; hosted: boolean; env: Record<string, string>; secrets: string[]; limit: number; saver: boolean; bestLessons?: boolean; costCap?: number; route?: { writer?: string; worker?: string }; kind?: string; call?: { seen: boolean; cap: number; kind: string; provider: string; tin?: number; tout?: number; finish?: string; schema?: SchemaKey; strongOk?: boolean; model?: string } }
const als = new AsyncLocalStorage<Req>()
const inHosted = () => als.getStore()?.hosted === true
const KEY_RE = /^[A-Za-z0-9_\-.]{15,300}$/
const MODEL_RE = /^[A-Za-z0-9_\-.:/,]{3,300}$/
const HOSTED_MODEL_RE = /^[A-Za-z0-9_\-.:/]{3,300}$/ // hosted: one model name per header, no comma lists
const CALL_BUDGET_MS = 120_000 // total time one provider call chain may spend across all models and retries
const MAX_MODELS = 6
// Writer / worker provider setting. Writer: the provider that writes lessons, outlines and repairs (e.g. a paid key). Worker: the provider for the cheap calls
// (check, judge, sameq, bridge, explainback). Header x-learnos-writer-provider / x-learnos-worker-provider, or LEARNOS_WRITER_PROVIDER / LEARNOS_WORKER_PROVIDER in .env.local.
// Unset, or a provider with no key: today's behaviour (the first configured provider, or LLM_PROVIDER).
export const ROUTE_PROVIDERS = ['gemini', 'openrouter', 'nvidia', 'custom']
export function routeEnv(h: IncomingHttpHeaders): Record<string, string> {
  const one = (v: string | string[] | undefined) => String(Array.isArray(v) ? v[0] : v ?? '').trim().toLowerCase()
  const w = one(h['x-learnos-writer-provider']), k = one(h['x-learnos-worker-provider'])
  return { ...(ROUTE_PROVIDERS.includes(w) ? { LEARNOS_WRITER_PROVIDER: w } : {}), ...(ROUTE_PROVIDERS.includes(k) ? { LEARNOS_WORKER_PROVIDER: k } : {}) }
}
export function hostedEnv(h: IncomingHttpHeaders): Req {
  const prefs = prefsOf(h)
  const one = (v: string | string[] | undefined) => String(Array.isArray(v) ? v[0] : v ?? '').trim()
  const env: Record<string, string> = {}
  const g = one(h['x-learnos-gemini']).split(',').map((k) => k.trim()).filter((k) => KEY_RE.test(k)).slice(0, 5)
  if (g[0]) { env.GEMINI_API_KEY = g[0]; env.GEMINI_API_KEYS = g.slice(1).join(','); const s = one(h['x-learnos-gemini-strong-model']); if (HOSTED_MODEL_RE.test(s)) env.GEMINI_STRONG_MODEL = s }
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
  Object.assign(env, routeEnv(h))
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
  if (st?.route?.writer) env.LEARNOS_WRITER_PROVIDER = st.route.writer
  if (st?.route?.worker) env.LEARNOS_WORKER_PROVIDER = st.route.worker
  return env
}

class HttpError extends Error {
  status: number
  code: string
  retryAfter?: number // seconds, from a provider's Retry-After header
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
  const rel = hits.filter((h) => tierOfUrl(h.url).use !== 'deny' && scoreCandidate(concept, course, { title: h.title, extract: h.snippet, type: 'wikipedia' }).score >= THRESHOLD && (!saver || isTrustedUrl(h.url))).slice(0, 3)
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

// The provider for one call: cheap kinds go to the worker provider, everything else to the writer. Neither set (or no key for it): provider(env).
export function providerFor(env: Record<string, string>, kind?: string): string {
  const want = (kind && CHEAP_KINDS.has(kind) ? env.LEARNOS_WORKER_PROVIDER : env.LEARNOS_WRITER_PROVIDER) ?? ''
  return ROUTE_PROVIDERS.includes(want) ? provider({ ...env, LLM_PROVIDER: want }) : provider(env)
}

function parseJson(text: string): any {
  let t = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const a = t.indexOf('{')
  const b = t.lastIndexOf('}')
  if (a >= 0 && b > a) t = t.slice(a, b + 1)
  return JSON.parse(t)
}

// ---- Gemini: several models, tried in order. A busy model (503/429) is skipped for a while. ----
// Model lists and per-model health, one entry per provider + key hash (never the key). Memory only, hosted or local: nothing is written to disk.
let mcache = new ModelCache()
export const resetModelCache = () => { mcache = new ModelCache() }
export const modelCacheJson = () => JSON.stringify(mcache.toJSON())
// Each attempt may use what is left of the call budget, but never more than 90s, so one slow free model cannot eat it all.
export const attemptMs = (deadline: number) => Math.max(1000, Math.min(deadline - Date.now(), 90_000))
const isAuto = (m?: string) => !m || !m.trim() || m.trim().toLowerCase() === 'auto'
let lastPick = { writer: [] as string[], worker: [] as string[] } // model names only, shown by /api/status in local mode

export async function geminiAvailable(env: Record<string, string>): Promise<string[]> {
  if (!env.GEMINI_API_KEY) return []
  return rank(await discover('gemini', env.GEMINI_API_KEY, { cache: mcache }), { needContext: 0, allowPaid: true }).map((m) => m.id)
}

// Last resort only when the model list could not be fetched and the learner named no model: the error below says so if it fails too.
export const GEMINI_LAST_RESORT = 'gemini-flash-latest'
export function geminiChain(env: Record<string, string>, tier: Tier, available: string[]): string[] {
  const top = tier === 'strong' ? (env.GEMINI_STRONG_MODEL || '').split(',').map((x) => x.trim()).filter(Boolean) : [] // the learner's lessons model goes first
  const custom = (env.GEMINI_MODELS || env.GEMINI_MODEL || '').split(',').map((x) => x.trim()).filter((x) => x && !isAuto(x))
  const newest = (re: RegExp, n: number) => available.filter((x) => re.test(x)).sort((a, b) => cmpVersion(b, a)).slice(0, n) // numeric: 3.10 above 3.8; gemini-4 and later match too
  // Names come from discovery only. Measured on the free tier: lite answers in <1s, flash ~4s+, 3.x flash 8-18s, pro is often rate-limited.
  const fam = (alias: string, re: RegExp) => (available.includes(alias) ? [alias] : newest(re, 1)) // the provider's own moving alias when it lists one, else the newest version
  const lite = fam('gemini-flash-lite-latest', /^gemini-\d[\d.]*-flash-lite(-preview[\w.-]*)?$/)
  const flash = fam('gemini-flash-latest', /^gemini-\d[\d.]*-flash(-preview[\w.-]*)?$/)
  const pro = fam('gemini-pro-latest', /^gemini-\d[\d.]*-pro(-preview[\w.-]*)?$/)
  const pref = tier === 'strong' ? [...flash, ...lite, ...pro] : [...lite, ...flash, ...pro]
  const extra = newest(/^gemini-\d[\d.]*-flash(-lite)?(-preview[\w.-]*)?$/, 2)
  const chain = [...new Set([...top, ...custom, ...pref, ...extra, ...newest(/^gemma-/, 1)])] // gemma last
  return chain.length ? chain : available.length ? [] : [GEMINI_LAST_RESORT]
}
const NO_LIST_MSG = 'Could not list the models for your Gemini key (offline, or the key is not valid), and the built-in fallback model did not answer. Check the key and your connection, or set GEMINI_MODEL in .env.local to a model name from Google AI Studio.'
// A fast Gemini model for the small lookups (research, key test): from discovery, never a hardcoded name unless nothing could be listed.
export const geminiFast = async (env: Record<string, string>): Promise<string> => geminiChain(env, 'fast', await geminiAvailable(env))[0] ?? GEMINI_LAST_RESORT

// Output ceilings (not a bill: only what the model writes is counted). SMALL is for one-verdict calls (grade, judge, gloss).
export const TOKENS: Record<Tier, number> = { fast: 8192, strong: 16384 }
export const SMALL_TOKENS = 1536
// Advanced and Ultra lessons with a numerical (rungs 3 and up) carry a longer practical block: a higher output ceiling for those requests only. Saver mode keeps it lower.
export const EXTENDED_TOKENS = 24576
export const EXTENDED_TOKENS_SAVER = 20480
export const extendedLesson = (depth: unknown, rungs: number[], saver: boolean, asked: number) => asked === 0 && (depth === 'advanced' || depth === 'ultra') && rungs.some((r) => (saver ? r >= 5 : r >= 3))
const capOf = (tier: Tier) => als.getStore()?.call?.cap ?? TOKENS[tier]
// Count what a provider reply says it used (never the text). Also remembers which provider answered, for the estimate when a reply carries no numbers.
function track(provider: string, j: unknown, model?: string) {
  const st = als.getStore()
  if (st?.call) st.call.provider = provider
  const u = parseUsage(j)
  if (!u) return
  if (st?.call) { st.call.seen = true; st.call.tin = u.tin; st.call.tout = u.tout }
  recordUsage(whoNow(), provider, st?.call?.kind ?? st?.kind ?? 'other', model ?? lastModel, j) // tokens, cached tokens (Gemini usageMetadata, OpenAI usage.prompt_tokens_details) and cost
}
// Tier policy (server/tier.ts): concurrency, whether the stronger model may be used, extended output.
export interface Policy { concurrency: number; strongModelAllowed: boolean; extendedOutput: boolean }
export function policyNow(kind?: string): Policy {
  const env = getEnv(), p = providerFor(env, kind)
  const key = p === 'gemini' ? env.GEMINI_API_KEY : p === 'openrouter' ? env.OPENROUTER_API_KEY : p === 'nvidia' ? env.NVIDIA_API_KEY : env.CUSTOM_API_KEY
  try {
    const t = tierPolicy(p || 'custom', keyHashOf(p || 'custom', key ?? ''))
    return { strongModelAllowed: t.strongModelAllowed, extendedOutput: t.extendedOutput, concurrency: Math.max(1, Math.min(16, Number(t.concurrency) || 2)) }
  } catch { return { concurrency: 2, strongModelAllowed: true, extendedOutput: true } }
}
// Spend cap (tokens.ts checkCostCap) is checked before every model call; COST_CAP becomes 429 {code:'COST_CAP'}.
export function costGate() {
  try { checkCostCap(whoNow(), als.getStore()?.costCap ?? 0) } catch (e: any) {
    if (e?.code === 'COST_CAP') throw new HttpError(429, 'COST_CAP', COST_MSG)
    throw e
  }
}
const whoNow = () => { const st = als.getStore(); return st?.guest ? 'guest' : st?.hosted ? whoHash(st.secrets.filter((k) => k !== st.env.SEARCH_API_KEY).join('|')) : 'local' }
function tokenGate() { if (overLimit(whoNow(), als.getStore()?.limit ?? DEFAULT_LIMIT)) throw new HttpError(429, 'TOKEN_LIMIT', LIMIT_MSG) }
// Why the provider stopped (Gemini finishReason, OpenAI finish_reason): rawCall logs it and tells askJson when the reply was cut off by the output cap.
function finished(reason: unknown) { const c = als.getStore()?.call; if (c && typeof reason === 'string') c.finish = reason.slice(0, 30) }
const isCut = (f?: string) => f === 'MAX_TOKENS' || f === 'length'
const thinkUnsupported = new Set<string>()

async function geminiOnce(key: string, model: string, system: string, user: string, tier: Tier, quick = true, deadline = Date.now() + CALL_BUDGET_MS, useSchema = true): Promise<string> {
  // Flash models: turn off extended "thinking" for speed (the content is checked by code anyway). Pro keeps it.
  const noThink = quick && /flash/.test(model) && !/pro/.test(model) && !thinkUnsupported.has(model)
  const info = mcache.getStale('gemini', key).find((m) => m.id === model)
  const gen: Record<string, unknown> = { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: info ? clampOut(info, capOf(tier)) : capOf(tier) }
  const sk = als.getStore()?.call?.schema
  const withSchema = !!sk && useSchema && schemasOn() && !schemaRefused(model)
  if (withSchema) Object.assign(gen, geminiSchemaFields(SCHEMAS[sk!])) // generationConfig.responseJsonSchema + responseMimeType application/json
  if (noThink) gen.thinkingConfig = { thinkingBudget: 0 }
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: gen,
    }),
    signal: AbortSignal.timeout(attemptMs(deadline)),
  })
  if (!r.ok) {
    const body = (await r.text()).slice(0, 300)
    if (withSchema && r.status === 400 && schemaComplaint(body)) { // the model refuses the schema: plain JSON mode from now on, this session
      refuseSchema(model)
      return geminiOnce(key, model, system, user, tier, quick, deadline, false)
    }
    if (noThink && r.status === 400) {
      thinkUnsupported.add(model)
      return geminiOnce(key, model, system, user, tier, false, deadline, useSchema)
    }
    if (r.status === 429) { try { observe('gemini', keyHashOf('gemini', key), { model, status: 429, quota: isQuota429(body) }) } catch { /* tier stats are best effort */ } }
    const retryable = [429, 500, 502, 503, 504, 404].includes(r.status)
    const err = new HttpError(retryable ? 503 : 502, retryable ? 'RETRY' : 'LLM_ERROR', `${model} ${r.status}: ${body}`)
    const ra = Number(r.headers?.get?.('retry-after')); if (r.status === 429 && ra > 0) err.retryAfter = ra
    throw err
  }
  const j: any = await r.json()
  track('gemini', j, model)
  finished(j?.candidates?.[0]?.finishReason)
  const t = j?.candidates?.[0]?.content?.parts?.map((x: any) => x.text).join('') ?? ''
  if (!t) throw new HttpError(503, 'RETRY', `${model} returned nothing (blocked or empty).`)
  return t
}

// Pasted or uploaded text is data. Remove the fence words repeatedly so they cannot be rebuilt from what is left.
// Web text is data: it goes to the model only inside a fenced block.
export const glossUser = (b: any) => JSON.stringify({ level: clip(b.level, 60), concept: clip(b.concept, 200), title: clip(b.title, 300) }) + '\n<<<PAGE\n' + fence(clip(b.abstract, 1200), 'PAGE') + '\nPAGE>>>'

// Source quality: institutional and Wikimedia hosts are trusted by their structure; everything else gets one cheap model judgement.
export const isTrustedUrl = (u: string) => tierOfUrl(u).tier <= 2
export type Quality = 'reference' | 'ok' | 'junk' | 'unchecked'
export async function qualityGate(p: { host: string; title: string; text: string }, judge: (system: string, user: string) => Promise<any>): Promise<{ quality: Quality; reason: string }> {
  if (isTrustedUrl('https://' + p.host)) return { quality: 'reference', reason: 'An institutional or encyclopedia site.' }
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
  const p = providerFor(env, als.getStore()?.call?.kind)
  if (!p) throw new HttpError(503, 'NO_KEY', 'No model key set yet.')
  if (p === 'gemini') {
    const avail = await geminiAvailable(env), discovered = avail.length > 0
    const chain = geminiChain(env, tier, avail)
    const H = mcache.health('gemini', env.GEMINI_API_KEY)
    const live = chain.filter((m) => H.healthy(m))
    const order0 = live.length ? [...live, ...chain.filter((m) => !live.includes(m))] : chain
    const order = als.getStore()?.call?.strongOk === false && order0.some((m) => !/pro/.test(m)) ? order0.filter((m) => !/pro/.test(m)) : order0 // a free key keeps to the flash models
    const backup = backupOrder(env, 'gemini').length > 0
    if (backup && !live.length) return backupCall(env, system, user, 'gemini', tier, deadline) // every Gemini model is cooling down: do not hit them again
    let lastErr: any = null
    for (const model of order.slice(0, MAX_MODELS)) {
      if (Date.now() > deadline && lastErr) break
      const t0 = Date.now()
      try {
        let t = '', usedKey = ''
        const keys = geminiKeys(env)
        for (let ki = 0; ki < keys.length; ki++) {
          try {
            usedKey = keys[ki]
            t = await geminiOnce(keys[ki], model, system, user, tier, true, deadline)
            break
          } catch (e: any) {
            if (ki < keys.length - 1 && e instanceof HttpError && e.code === 'RETRY' && / 429:/.test(e.message)) continue // this key is out of quota: try the next one
            throw e
          }
        }
        lastModel = model
        H.record(model, 'ok', Date.now() - t0)
        try { observe('gemini', keyHashOf('gemini', usedKey), { model, status: 200 }) } catch { /* tier stats are best effort */ }
        log(`[llm] ${model} ok ${Date.now() - t0}ms tier=${tier}`)
        return t
      } catch (e: any) {
        log(`[llm] ${model} FAIL ${Date.now() - t0}ms ${String(e.message).slice(0, 120).replace(/\s+/g, ' ')}`)
        lastErr = e
        const msg = String(e.message)
        if (e?.name === 'TimeoutError') H.record(model, 'timeout', Date.now() - t0)
        else if (e instanceof HttpError && e.code === 'RETRY') H.record(model, / 404:/.test(msg) ? '404' : '429', 0, / 429:/.test(msg) ? e.retryAfter : 45) // 5xx: a short 45s rest
        if (!(e instanceof HttpError) || e.code !== 'RETRY') { if (backup) break; throw e } // a bad key or timeout also tries the backup
      }
    }
    if (backup) {
      log('[llm] gemini exhausted, falling back')
      return backupCall(env, system, user, 'gemini', tier, deadline) // the last error is the honest one to show
    }
    const quota = / 429:/.test(String(lastErr?.message))
    if (!discovered && !quota) throw new HttpError(503, 'NO_MODEL', NO_LIST_MSG)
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
async function rawCall(env: Record<string, string>, system: string, user: string, tier: Tier, o: { kind?: string; cap?: number; sig?: { cut: boolean }; schema?: SchemaKey; strongOk?: boolean } = {}): Promise<string> {
  system = 'Write all learner-facing text in English only, whatever language the learner typed. This app supports English only.\n\n' + system
  const t0 = Date.now()
  const st = als.getStore()
  const call: NonNullable<Req['call']> = { seen: false, cap: o.cap ?? TOKENS[tier], kind: o.kind ?? st?.kind ?? 'other', provider: providerFor(env, o.kind ?? st?.kind) || 'unknown', schema: o.schema, strongOk: o.strongOk }
  const note = (ok: boolean, out: string, code = '') => { if (!st?.hosted) logCall({ type: call.kind, provider: call.provider, model: ok ? lastModel : '', tokensIn: call.tin ?? estimateTokens(system.length + user.length), tokensOut: call.tout ?? estimateTokens(out.length), estimated: !call.seen, charsIn: system.length + user.length, charsOut: out.length, ms: Date.now() - t0, ok, code }) } // sizes only, for the learner's "What was sent" list
  let out: string
  try { out = await (st ? als.run({ ...st, call }, () => rawCallInner(env, system, user, tier)) : rawCallInner(env, system, user, tier)) } catch (e: any) { note(false, '', e?.code); throw e }
  note(true, out)
  if (call.finish) log(`[llm] finish=${call.finish} cap=${call.cap} kind=${call.kind}`)
  if (o.sig) o.sig.cut = isCut(call.finish)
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
async function compatCall(url: string, label: string, key: string, model: string, system: string, user: string, tier: Tier, extra: object = {}, o: { deadline?: number; H?: Health; info?: ModelInfo } = {}): Promise<string> {
  const deadline = o.deadline ?? Date.now() + CALL_BUDGET_MS, t0 = Date.now()
  let cap = o.info ? clampOut(o.info, capOf(tier)) : capOf(tier)
  const sk = als.getStore()?.call?.schema
  const schemaOk = !!sk && label === 'openrouter' && schemasOn() && !schemaRefused(model) && supportsJsonSchema(o.info ?? model)
  type Mode = 'schema' | 'json' | 'plain'
  const call = async (mode: Mode) => {
    try {
      return await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], ...(mode === 'schema' ? { response_format: openrouterFormat(SCHEMAS[sk!]) } : mode === 'json' ? { response_format: { type: 'json_object' } } : {}), temperature: 0.4, max_tokens: cap, ...extra }),
        signal: AbortSignal.timeout(attemptMs(deadline)),
      })
    } catch (e: any) { if (e?.name === 'TimeoutError' || e?.name === 'AbortError') o.H?.record(model, 'timeout', Date.now() - t0); throw e }
  }
  const first: Mode = schemaOk ? 'schema' : 'json'
  let r = await call(first)
  if (r.status === 400) {
    // A token or context complaint is fixed with a smaller cap, not by dropping JSON mode. A schema complaint: plain JSON mode, remembered for this model. Other 400s: some models reject JSON mode; askJson still parses the text.
    const body = (await r.text()).slice(0, 400)
    if (/max_tokens|max_completion_tokens|context|too (long|many)|maximum/i.test(body) && !(first === 'schema' && schemaComplaint(body))) {
      cap = Math.max(512, Math.floor(cap / 2))
      log(`[llm] ${label} ${model} 400 on token limit, retrying once with cap=${cap}`)
      r = await call(first)
    } else if (first === 'schema') {
      refuseSchema(model)
      log(`[llm] ${label} ${model} 400 with a schema, retrying once with plain JSON mode`)
      r = await call('json')
      if (r.status === 400) r = await call('plain')
    } else r = await call('plain')
  }
  if (r.status === 429) {
    const ra = Number(r.headers?.get?.('retry-after'))
    o.H?.record(model, '429', 0, ra > 0 ? ra : undefined)
    try { observe(label, keyHashOf(label, key), { model, status: 429, quota: isQuota429(await r.clone().text().catch(() => '')) }) } catch { /* tier stats are best effort */ }
    const e = new HttpError(429, 'RATE', `${label} is rate-limited. Wait a moment and try again.`); if (ra > 0) e.retryAfter = ra
    throw e
  }
  if (r.status === 404) o.H?.record(model, '404')
  if (!r.ok) throw new HttpError(502, 'LLM_ERROR', `${label} ${r.status}: ${(await r.text()).slice(0, 300)}`)
  const j: any = await r.json()
  track(label, j, model)
  finished(j?.choices?.[0]?.finish_reason)
  const text = j?.choices?.[0]?.message?.content
  if (j?.error || typeof text !== 'string' || !text) throw new HttpError(502, 'LLM_ERROR', `${label} returned no answer.`)
  o.H?.record(model, 'ok', Date.now() - t0)
  try { observe(label, keyHashOf(label, key), { model, status: 200 }) } catch { /* tier stats are best effort */ }
  lastModel = `${label}:${model}`
  return text
}

// One chain for OpenRouter and NVIDIA. "auto" (or empty): rank the provider's free text models and let Health order them (writer for strong calls,
// worker for fast ones); a learner-set strong model leads the writer chain. Typed names work as before, minus any that are cooling down.
const COMPAT = {
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', key: 'OPENROUTER_API_KEY', model: 'OPENROUTER_MODEL', strong: 'OPENROUTER_STRONG_MODEL', extra: {}, dflt: undefined as string | undefined },
  nvidia: { url: 'https://integrate.api.nvidia.com/v1/chat/completions', key: 'NVIDIA_API_KEY', model: 'NVIDIA_MODEL', strong: 'NVIDIA_STRONG_MODEL', extra: { chat_template_kwargs: { enable_thinking: false } }, dflt: 'nvidia/nemotron-3-ultra-550b-a55b' }, // dflt: last resort only, when the model list cannot be fetched; thinking off: the reasoning stream would only slow lessons
}
async function compatRun(p: 'openrouter' | 'nvidia', env: Record<string, string>, system: string, user: string, tier: Tier, deadline: number): Promise<string> {
  const c = COMPAT[p], key = env[c.key] ?? ''
  if (!key) throw new HttpError(503, 'NO_MODEL', `Set an ${p === 'nvidia' ? 'NVIDIA' : 'OpenRouter'} key first.`)
  const H = mcache.health(p, key)
  let infos: ModelInfo[] = []
  let models: string[] = []
  let lastResort = false
  const typed = env[c.model]
  if (isAuto(typed)) {
    infos = rank(await discover(p, key, { cache: mcache }))
    const role = tier === 'strong' ? 'writer' : 'worker'
    const strong = (env[c.strong] ?? '').split(',').map((s) => s.trim()).find((s) => s && !isAuto(s))
    models = H.pick(infos, role, strong)
    if (!models.length) models = infos.slice(0, MAX_MODELS).map((m) => m.id) // all cooling down: try them anyway
    if (models.length) lastPick = { ...lastPick, [role]: models }
    else { models = pickModels(c.dflt, env[c.strong], tier).filter((m) => !isAuto(m)); lastResort = models.length > 0 } // discovery failed: the built-in model, with a clear error if it fails too
  } else {
    models = pickModels(typed, env[c.strong], tier)
    const live = models.filter((m) => H.healthy(m))
    if (live.length) models = live
  }
  if (!models.length) throw new HttpError(503, 'NO_MODEL', p === 'nvidia' ? 'Set an NVIDIA model name first.' : 'Set an OpenRouter model name first, or auto.')
  let last: unknown
  for (const m of models) {
    if (last && Date.now() > deadline) break
    try { return await compatCall(c.url, p, key, m, system, user, tier, c.extra, { deadline, H, info: infos.find((i) => i.id === m) }) } catch (e) { last = e }
  }
  if (lastResort && !(last instanceof HttpError && (last.code === 'RATE' || last.code === 'TOKEN_LIMIT' || last.code === 'COST_CAP'))) throw new HttpError(503, 'NO_MODEL', `Could not list the ${p === 'nvidia' ? 'NVIDIA' : 'OpenRouter'} models for your key, and the built-in fallback model did not answer. Check the key and your connection, or set ${c.model} in .env.local to a model name.`)
  throw last
}

// askJson calls this when a model's reply was not valid JSON twice: two such misses rest that model for a day.
function noteJsonFail(env: Record<string, string>) {
  const [p, ...rest] = lastModel.split(':'), id = rest.join(':')
  if ((p === 'openrouter' || p === 'nvidia') && env[COMPAT[p].key] && id) mcache.health(p, env[COMPAT[p].key]).record(id, 'json_fail')
  else if (!rest.length && env.GEMINI_API_KEY && lastModel) mcache.health('gemini', env.GEMINI_API_KEY).record(lastModel, 'json_fail')
}

// OPENROUTER_MODEL may list several models (comma separated): they are tried in order until one answers.
export const openrouterCall = (env: Record<string, string>, system: string, user: string, tier: Tier, deadline = Date.now() + CALL_BUDGET_MS) => compatRun('openrouter', env, system, user, tier, deadline)
export const nvidiaCall = (env: Record<string, string>, system: string, user: string, tier: Tier, deadline = Date.now() + CALL_BUDGET_MS) => compatRun('nvidia', env, system, user, tier, deadline)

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
      try { const j = JSON.parse(r.body); track('custom', j, model); finished(j?.choices?.[0]?.finish_reason); text = j?.choices?.[0]?.message?.content } catch { /* falls through */ }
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
  costGate()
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
  if (active >= policyNow().concurrency) await new Promise<void>((r) => waiters.push(r))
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
const CHEAP_KINDS = new Set(['check', 'judge', 'sameq', 'bridge', 'explainback'])
async function askJson(system: string, user: string, tier: Tier = 'fast', o: { kind?: string; cap?: number; keepStrong?: boolean; schema?: SchemaKey } = {}): Promise<any> {
  const env = getEnv()
  const pol = policyNow(o.kind)
  // Outline, lessons and repair may use the stronger model (when the key's tier allows it); check, judge, same-question and bridge calls always use the cheapest.
  const use: Tier = !pol.strongModelAllowed || (o.kind && CHEAP_KINDS.has(o.kind)) ? 'fast' : effTier(als.getStore()?.saver ?? true, tier, o.keepStrong)
  const base = o.cap ?? TOKENS[tier]
  const sig = { cut: false }
  const run = (u: string, cap: number) => limited(() => rawCall(env, system, u, use, { kind: o.kind, cap, sig, schema: o.schema, strongOk: pol.strongModelAllowed }))
  const first = await run(user, base)
  if (!sig.cut) try { return parseJson(first) } catch { /* retry below */ }
  // A reply cut off by the output cap is retried once with a higher cap (x1.5, at most 32768); a provider that refuses it gets the default cap once.
  const wasCut = sig.cut
  const raised = wasCut ? Math.min(32768, Math.round(base * 1.5)) : base
  const again = user + '\n\nYour previous reply was not valid JSON. Reply with ONLY the JSON object.'
  let second: string
  try { second = await run(again, raised) } catch (e) {
    if (!(raised > base && e instanceof HttpError && e.code === 'LLM_ERROR' && /\b400\b/.test(e.message))) throw e
    second = await run(again, base)
  }
  if (sig.cut) throw new HttpError(502, 'TRUNCATED', 'The lesson was cut off. Try Rebuild this lesson, or pick a model with a longer reply limit.')
  try { return parseJson(second) } catch { noteJsonFail(env); throw new HttpError(502, 'BAD_JSON', 'Model did not return valid JSON twice.') }
}
const small = { cap: SMALL_TOKENS }

// The outline reply must have the shape the client reads. Returns a plain-words problem, or '' when fine (a clarifying question, ok:false, needs no concepts).
const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x)
export function outlineProblem(out: unknown): string {
  if (!isObj(out)) return 'not an object'
  if (out.ok === false) return typeof out.clarify === 'string' || out.clarify == null ? '' : 'clarify is not text'
  if (!Array.isArray(out.concepts)) return 'concepts is not a list'
  if (out.title !== undefined && typeof out.title !== 'string') return 'title is not text'
  if (out.intent !== undefined && out.intent !== null && !isObj(out.intent)) return 'intent is not an object'
  const good = out.concepts.filter((c: unknown) => isObj(c) && typeof c.title === 'string' && c.title.trim())
  if (!good.length) return out.concepts.length ? 'no concept has a title' : 'concepts is empty'
  return ''
}
// Only well-formed concepts, at most CAPS.concepts, each with text fields as text and prereqs as a short list of text.
function cleanConcepts(list: any[]): any[] {
  return list.filter((c) => isObj(c) && typeof c.title === 'string' && c.title.trim()).slice(0, CAPS.concepts).map((c) => ({ ...c, id: typeof c.id === 'string' ? c.id : c.id != null ? String(c.id) : c.id, ...(c.prereqs !== undefined ? { prereqs: Array.isArray(c.prereqs) ? c.prereqs.filter((x: unknown) => typeof x === 'string').slice(0, CAPS.prereqs) : [] } : {}) }))
}
// One retry with a reminder; then a clear 502. Never a 200 with garbage.
async function askOutline(system: string, user: string, tier: Tier, o: { keepStrong?: boolean; schema?: SchemaKey; round?: number }): Promise<any> {
  const { round, ...ask } = o
  const late = (round ?? 0) >= 1
  let out = await askJson(system, user, tier, ask)
  if (!late && isObj(out) && Array.isArray(out.questions) && out.questions.length && !(Array.isArray(out.concepts) && out.concepts.length)) return out // the model asks instead of planning: the handler turns it into a question panel (round 0 only)
  let why = outlineProblem(out)
  if (why) {
    log(`[outline] bad shape (${why}), retrying once`)
    out = await askJson(system, user + `\n\nYour previous reply was not a usable plan (${why}). Reply with ONLY the JSON object: "title" as text and "concepts" as a non-empty list of {id, title, oneLine, term, prereqs}.` + (late ? ' Do not ask questions; for anything unsure choose sensibly and list it in "assumed".' : ''), tier, ask)
    why = outlineProblem(out)
  }
  if (why) throw new HttpError(502, 'BAD_SHAPE', why === 'concepts is empty' ? 'The model returned an empty plan twice. Try again, or pick a different model.' : 'The model returned a plan in the wrong shape twice. Try again, or pick a different model.')
  return out
}

// Body size caps in bytes: 200 KB everywhere, 1 MB for outline (pasted material).
export const bodyCap = (name: string) => (name === 'outline' ? 1_000_000 : name === 'data' ? DATA_MAX + 1024 : name === 'datapatch' ? PATCH_MAX + 1024 : name === 'share' ? SHARE_MAX + 1024 : 200_000)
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

// Terms each rung's questions used before the lesson explained them (same "taught so far" text seal.ts uses). Call BEFORE sealConcept, which drops those items.
export function undefinedByRung(raw: any, taught?: string, seed = '', ctx: SealCtx = {}): Map<number, string[]> {
  const m = new Map<number, string[]>()
  const vocab = screenRungs((raw?.rungs ?? []).filter((r: any) => r && typeof r === 'object'), { title: raw?.title, ...ctx.concept }, { later: ctx.later, earlierTerms: ctx.earlierTerms, seed, taught }) // the same teach-before-ask check seal.ts applies
  let earlier = taught ?? seed
  for (const r of raw?.rungs ?? []) {
    if (!r || !Array.isArray(r.items)) continue
    if (taught === undefined) earlier += ` ${typeof r.explanation === 'string' ? r.explanation : ''} ${Array.isArray(r.terms) ? r.terms.map((t: any) => `${t?.term ?? ''} ${t?.plain ?? ''}`).join(' ') : ''}`
    m.set(r.rung, [...new Set<string>([...r.items.flatMap((i: any) => undefinedTerms(i, earlier)), ...(vocab.get(r)?.bad ?? [])])].slice(0, 12))
  }
  return m
}
// One retry, only for sealed rungs flagged needsRetry. Other rungs and their keys stay as they are; retried rungs get fresh keys from sealing.
export async function retryThin(out: any, bad: Map<number, string[]>, ask: (rungs: number[], note: string) => Promise<any>, seal: (x: any) => any = sealConcept): Promise<void> {
  const flagged = (out?.rungs ?? []).filter((r: any) => r?.needsRetry)
  if (!flagged.length) return
  const nums = flagged.map((r: any) => r.rung)
  const terms = [...new Set(nums.flatMap((n: number) => bad.get(n) ?? []))]
  const notes = [...new Set(flagged.flatMap((r: any) => (Array.isArray(r.retryNotes) ? r.retryNotes : [])))] as string[]
  const teach = terms.length || !notes.length ? `Your previous questions used terms the lesson had not explained: ${terms.join(', ') || 'some terms'}. Expand the explanation to teach every one of these terms first (story order: everyday thing, its limit, the fixing idea, then the name), keeping everything already taught and adding more; never shorten or delete teaching and never drop questions to fix this. Questions are drawn from what was taught, so only if a term truly cannot be taught here, rewrite that one question using words already explained.` : 'Keep all the teaching already written and rewrite the questions to fix this.'
  const again = await ask(nums, `${notes.join(' ')} ${teach}`.trim()).catch(() => null)
  const sealed = Array.isArray(again?.rungs) ? seal({ ...again, rungs: again.rungs.filter((x: any) => nums.includes(x?.rung)) }) : null
  for (const r of flagged) {
    const n = sealed?.rungs?.find((x: any) => x.rung === r.rung)
    const best = n && (n.items?.length ?? 0) > (r.items?.length ?? 0) ? n : r
    delete best.needsRetry
    delete best.retryNotes
    if ((best.items?.length ?? 0) < 2) best.thin = true // the UI says: few questions, use Rebuild this lesson
    out.rungs[out.rungs.indexOf(r)] = best
  }
}

const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n)
// The client's "what the learner read" brief is untrusted data: only known fields, control characters removed, everything clipped, total <= 4000 chars.
// `text` (also what term grounding compares against) is the clipped JSON; answer-like fields are never read from it.
export function cleanTaught(t: any): { text: string; block: string } | null {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return null
  const s = (v: unknown, n: number) => clip(typeof v === 'string' ? v : '', n).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()
  const list = (v: unknown, n: number, m: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => s(x, m)).filter(Boolean) : [])
  const o = {
    explanation: '',
    terms: (Array.isArray(t.terms) ? t.terms.slice(0, 12) : []).map((x: any) => ({ term: s(x?.term, 60), plain: s(x?.plain, 200) })).filter((x: { term: string }) => x.term),
    figures: (Array.isArray(t.figures) ? t.figures.slice(0, 6) : []).map((x: any) => ({ title: s(x?.title, 60) })).filter((x: { title: string }) => x.title),
    formulas: list(t.formulas, 4, 200),
    misconceptions: list(t.misconceptions, 8, 200),
    itemTypes: list(t.itemTypes, 4, 20),
  }
  const rest = JSON.stringify(o).length
  o.explanation = s(t.explanation, Math.max(0, Math.min(3000, 3900 - rest)))
  if (!o.explanation && !o.terms.length) return null
  const text = JSON.stringify(o).slice(0, 4000)
  return { text, block: '\n<<<TAUGHT\n' + fence(text, 'TAUGHT') + '\nTAUGHT>>>' }
}
// intent passes through as sent; only `place` is forced to a short string
const withPlace = (i: any) => (i && typeof i === 'object' && i.place != null ? { ...i, place: clip(i.place, 80) } : i)

// The concept call's user text, ordered stable -> volatile (system prompt is byte-stable and goes first, in the system slot):
// course part + LEARNED, then this concept + SOURCES/WEB, then alreadyAsked, variation, TAUGHT, weak and any retry note.
export function conceptUser(p: { course: object; learned: string; concept: object; sources: string; asked: object; variation?: object; taught: string; weak: string; retry?: string }): string {
  // Course title, intent and concept text were written by a model (or typed): they go in as fenced data. Our own controls (rungsRequested, itemCount...) stay plain.
  const { concept, motive, previousConcept, ...ctl } = p.concept as Record<string, unknown>
  const text = (tag: string, v: unknown) => `<<<${tag}\n${fence(JSON.stringify(v), tag)}\n${tag}>>>`
  return text('COURSE', p.course) + p.learned + '\n' + text('CONCEPT', { concept, ...(motive ? { motive } : {}), ...(previousConcept ? { previousConcept } : {}) }) + '\n' + JSON.stringify(ctl) + p.sources + '\n' + JSON.stringify({ ...p.asked, ...(p.variation ? { variation: p.variation } : {}), ...(p.retry ? { retryNote: p.retry } : {}) }) + p.taught + p.weak
}

const storyCache = new Map<string, { at: number; v: unknown }>()

const handlers: Record<string, (b: any) => Promise<any>> = {
  async outline(b) {
    const material = clip(b.material, 12000).trim()
    const query = clip(b.query, 300).trim()
    if (!query) throw new HttpError(400, 'EMPTY_QUERY', 'Type what you want to learn.')
    const depth = ['basic', 'medium', 'advanced', 'ultra'].includes(b.depth) ? b.depth : 'auto'
    // With no syllabus pasted, look up what such a course really contains. Optional: any failure leaves the plan exactly as before.
    const env = getEnv()
    const answers = cleanAnswers(b.answers)
    const round = Object.keys(answers).length ? 1 : 0
    // The learner's own course description (untrusted, client-sent): whitelisted here. When they chose their typed line over it (conflict answer), it is dropped.
    const sy0 = cleanSyllabus(b.syllabus)
    const sy = sy0 && !droppedSyllabus(answers, query) ? sy0 : null
    const conflict = syllabusConflict(query, sy, answers)
    if (conflict) return { ok: false, clarify: conflict.ask, options: [], intent: undefined, title: '', concepts: [], asks: [conflict] } // blocking: asked before any plan is made
    const wantResearch = !material && !sy && provider(env) === 'gemini' && env.RESEARCH !== 'off'
    if (wantResearch) { if (inHosted()) dailyCap(env); else tokenGate() } // the research lookup is a model call too
    const found = wantResearch ? await research(geminiKeys(env), await geminiFast(env), query, fetch, (j) => track('gemini', j)).catch(() => null) : null
    // No Gemini research (other provider, or it found nothing): try the learner's own search key.
    const web = !material && !sy && !found && searchCfg(env) ? await searchSafe(env, `${query} course syllabus curriculum topics`).then((h) => (h.length ? h : searchSafe(env, fallbackQuery(query)))) : []
    const learned = cleanLearned(b.learned)
    const previous = cleanPrevious(b.previous)
    // A pasted list is the learner's syllabus: split into topics (with their numbering) and context lines (course title, institution, level), sent apart.
    const parsed = material ? splitTopics(material, query) : null
    const lineCount = material.split('\n').filter((l) => l.trim()).length
    const list = parsed && parsed.topics.length >= 3 && (parsed.topics.length + parsed.context.length) / Math.max(1, lineCount) >= 0.6 ? parsed : null
    const shown = list ? list.items.map((i) => `${'  '.repeat(i.level - 1)}${i.number ? i.number + ' ' : ''}${i.title}`).join('\n') : material
    const about = list && list.context.length ? '\n<<<ABOUT\n' + fence(list.context.join('\n'), 'ABOUT') + '\nABOUT>>>' : ''
    const out = await askOutline(OUTLINE_SYSTEM, JSON.stringify({ learnerTyped: query, chosenDepth: depth }) + learnedBlock(learned, fence) + previousBlock(previous, fence) + (sy ? syllabusBlock(sy, fence) : '') + answersBlock(answers, fence) + (material ? '\n<<<MATERIAL\n' + fence(shown, 'MATERIAL') + '\nMATERIAL>>>' : '') + about + (found ? '\n<<<RESEARCH\n' + fence(found.modules, 'RESEARCH') + '\nRESEARCH>>>' : '') + (web.length ? '\n<<<WEB\n' + fence(web.slice(0, 6).map((h) => `${h.title}: ${h.snippet}`).join('\n\n'), 'WEB') + '\nWEB>>>' : ''), lessonCall(als.getStore()?.bestLessons ?? true).tier, { keepStrong: lessonCall(als.getStore()?.bestLessons ?? true).keepStrong, schema: 'outline', round })
    const asked = (blocking: boolean) => modelAsks(out.questions, answers, round, 'outline', blocking)
    if (!Array.isArray(out.concepts) || !out.concepts.length) {
      const asks = asked(true) // no plan came back, only questions: they block
      if (out.ok === false || asks.length) return { ...out, ok: false, clarify: typeof out.clarify === 'string' && out.clarify ? out.clarify : asks[0]?.ask ?? null, options: Array.isArray(out.options) ? out.options : [], concepts: [], ...(asks.length ? { asks } : {}) }
    }
    if (Array.isArray(out.concepts)) out.concepts = cleanConcepts(out.concepts)
    if (Array.isArray(out.concepts)) keepWas(out.concepts, previous)
    if (Array.isArray(out.concepts)) for (const c of out.concepts) if (c && typeof c === 'object') { const l = keepLinked(c.linked, learned); if (l) c.linked = l; else delete c.linked } // only entries really sent
    // Code, not hope: repair prerequisites, merge repeats, file the learner's topics inside their modules, keep research extras last.
    if (Array.isArray(out.concepts)) {
      const opts = { items: list?.items, depth: typeof depth === 'string' ? depth : undefined }
      let planned = finishOutline(out.concepts, opts)
      if (found && planned.length) {
        const intent = out.intent ?? {}
        const filled = await fillFromResearch(planned, found.modules, (text, existing) => askJson(COMPARE_SYSTEM, JSON.stringify({ stage: clip(intent.stage, 20), level: clip(intent.level, 60), course: clip(out.title, 200), existing }) + '\n<<<OUTLINE\n' + fence(text, 'OUTLINE') + '\nOUTLINE>>>', 'fast', { schema: 'compare' })).catch(() => ({ list: planned, called: false }))
        planned = filled.called ? finishOutline(filled.list, { ...opts, listed: list?.topics }) : planned
      }
      out.concepts = sy ? mapSyllabus(planned, sy) : planned.map((c) => { const { outcomes: _o, prep: _p, ...rest } = c as Record<string, unknown>; return rest as typeof c }) // with a description: every topic and outcome ends up in a concept
    }
    const extra = {
      ...(sy ? { syllabus: { ...sy, excerpt: '' } } : {}), // the excerpt (up to 12000 chars) is not echoed back
      ...(sy && earliestExamDate(sy.examDates) ? { examDate: earliestExamDate(sy.examDates) } : {}),
      ...(() => { const asks = mergeAsks([fieldAsk(query, out.intent, answers, !!material || !!sy0), regionAsk(out.intent, answers)].filter((x): x is NonNullable<typeof x> => !!x), asked(false)); if (out.intent && typeof out.intent === 'object') delete (out.intent as any).alsoFields; return asks.length ? { asks } : {} })(),
      ...(() => { const sent = new Set(Object.keys(answers).filter((k) => answers[k] === BEST)); const a = cleanAssumed(out.assumed, sent); return a.length ? { assumed: a } : {} })(),
    }
    delete out.questions; delete out.assumed
    if (Object.keys(extra).length) Object.assign(out, extra)
    return found ? { ...out, basis: found.basis, chip: found.chip } : web.length ? { ...out, basis: web.slice(0, 6).map((h) => ({ title: h.title, url: h.url })) } : out
  },
  async concept(b) {
    const rungs: number[] = Array.isArray(b.rungs) ? b.rungs.map(Number).filter((n: number) => n >= 0 && n <= 7) : [0, 1]
    const saver = als.getStore()?.saver ?? true
    const asked: string[] = Array.isArray(b.alreadyAsked) ? b.alreadyAsked.slice(-60).map((x: unknown) => clip(x, 200)) : []
    const profile = profileOf(b, saver)
    const learned = asked.length ? [] : cleanLearned(b.learned) // first lesson only, not More/Review
    const cm = b.concept && typeof b.concept === 'object' && !Array.isArray(b.concept) ? b.concept : {}
    const { motive: rawMotive, visual: rawVisual, ...cpt } = cm
    // Syllabus outcomes this concept covers (their words, clipped) and the learner's answers to earlier questions: both are data, fenced below.
    const outs: string[] = (Array.isArray(cpt.outcomes) ? cpt.outcomes : []).slice(0, 6).map((x: unknown) => clip(typeof x === 'string' ? x : '', 240).trim()).filter(Boolean)
    if (outs.length) cpt.outcomes = outs; else delete cpt.outcomes
    const answers = cleanAnswers(b.answers)
    const answersBlk = answersBlock(answers, fence)
    const motive = rawMotive && typeof rawMotive === 'object' && clip(rawMotive.limit, 200).trim() ? { from: clip(rawMotive.from, 120), limit: clip(rawMotive.limit, 200) } : undefined
    const visual = rawVisual === 'curve' || rawVisual === 'waveform' || rawVisual === 'schematic' ? (rawVisual as 'curve' | 'waveform' | 'schematic') : null // picks one figure-shape tail for the prompt
    const strList = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => clip(x, 60).trim()).filter(Boolean) : [])
    // Server-only: never sent to the model. Later concepts' titles/terms and terms earlier concepts taught feed the teach-before-ask check in seal.ts.
    const sealCtx: SealCtx = { later: strList(b.later, 40), earlierTerms: strList(b.earlierTerms, 40), concept: { title: clip(cm.title, 120), term: clip(cm.term, 120) }, motive }
    const prevTitle = Array.isArray(b.earlier) && b.earlier.length ? clip(b.earlier[b.earlier.length - 1], 120) : ''
    // Payload order is stable -> volatile so a provider's prompt cache can reuse the start: course part, then this concept, then what changes per call.
    const coursePart = { intent: withPlace(b.intent), course: clip(b.title, 200), earlierConcepts: (b.earlier ?? []).slice(0, 8) }
    const conceptPart = {
      concept: b.concept && typeof b.concept === 'object' && !Array.isArray(b.concept) ? cpt : b.concept,
      ...(motive && !asked.length ? { motive, ...(prevTitle ? { previousConcept: prevTitle } : {}) } : {}),
      rungsRequested: rungs,
      ...(extendedLesson(b.depth, rungs, saver, asked.length) && policyNow().extendedOutput ? { extended: true } : {}),
      ...(cleanReteach(b.reteach) ? { reteach: cleanReteach(b.reteach) } : {}),
      ...(b.itemCount != null && Number.isFinite(Number(b.itemCount)) ? { itemCount: Math.min(6, Math.max(2, Math.round(Number(b.itemCount)))) } : {}),
    }
    const askedPart = { alreadyAsked: saver ? asked.slice(-25).map((x) => clip(x, 120)) : asked } // the full list still feeds the word check below
    const payload = { ...coursePart, ...conceptPart, ...askedPart }
    // Ground the lesson in real pages: look up what encyclopedias say about this concept (no model call, cached) and let the author reframe it.
    // keep the closest page, and a second only if its name sits inside the concept's own words
    const subj = [clip(b.title, 200), clip(b.intent?.subject, 80), clip(b.intent?.field, 80)]
    const q = clip(b.concept?.term || b.concept?.title, 120) && buildSourceQuery(clip(b.concept?.term || b.concept?.title, 120), ...subj)
    const ctx = { concept: { title: clip(b.concept?.title, 120), term: clip(b.concept?.term, 120), oneLine: clip(b.concept?.oneLine, 300) }, course: { courseTitle: clip(b.title, 200), subject: clip(b.intent?.subject, 80), field: clip(b.intent?.field, 80), level: clip(b.intent?.level, 60) } }
    const tc = asked.length && !cleanReteach(b.reteach) ? cleanTaught(b.taught) : null // More questions only; a missing brief (old client) means today's behaviour
    const finderP = q && !tc ? findConcept(q, ctx, { saver, env: getEnv() }) : Promise.resolve([] as Source[])
    const foundP = q ? Promise.race([findRelevantSources(q, 'basic', ctx).then((s) => s.topics.slice(0, 2).map((t) => (saver ? { ...t, extract: t.extract.slice(0, 700) } : t))).catch(() => []), new Promise<never[]>((r) => setTimeout(() => r([]), 6000))]) : Promise.resolve([] as any[])
    const wenv = getEnv()
    const wq = !asked.length && searchCfg(wenv) && q ? [clip(b.concept?.term || b.concept?.title, 120), clip(b.intent?.subject, 80) || clip(b.title, 120), clip(b.intent?.level, 60)].filter(Boolean).join(' ') : '' // More/Review (asked non-empty): no web search
    const fetched = new Date().toISOString().slice(0, 10)
    const webP = wq ? searchSafe(wenv, wq).then((h) => keepWebHits(h, ctx.concept, ctx.course, (sys, user) => askJson(sys, user, 'fast', { kind: 'judge', ...small }), saver)).catch(() => [] as WebHit[]) : Promise.resolve([] as WebHit[])
    const [found, web, finderSrc] = await Promise.all([foundP, webP, finderP])
    // Real open sources (finder + Wikipedia + the learner's own file excerpts) get ids S1..; the writer cites them, the seal checks the cites.
    const sources: Source[] = tc ? [] : mergeSources({ local: localSources(b.localExtracts), finder: finderSrc, wiki: wikiSources(found), saver }).map((s) => { if (s.tier !== undefined && s.badge) return s; if (s.provider === 'your files') return { ...s, tier: 1, badge: 'your file' }; const t = tierOf(s); return { ...s, tier: s.tier ?? t.tier, badge: s.badge ?? t.label } })
    const grounded = sources.length ? '\n<<<SOURCES\n' + fence(writerLines(sources), 'SOURCES') + '\nSOURCES>>>' : ''
    const claims: Claim[] = []
    sealCtx.sources = sources
    sealCtx.claims = claims
    // Live web search (the learner's own search key only; Gemini grounding is not wired into lessons): relevance + quality filtered, links stay server-side.
    const webBlock = web.length ? '\n<<<WEB\n' + fence(web.map((h) => `${h.title}: ${saver ? h.snippet.slice(0, 350) : h.snippet}`).join('\n\n'), 'WEB') + '\nWEB>>>' : ''
    // The gentle first rung is what the learner is waiting for: use the fastest model. Deeper rungs are background work.
    // Saver mode: the strong model only for the first lesson of a deep rung (>= 5); the output ceiling still follows the size of the request.
    const tier = conceptTier(saver, rungs, asked.length, als.getStore()?.bestLessons ?? true)
    const cap = extendedLesson(b.depth, rungs, saver, asked.length) && policyNow().extendedOutput ? (saver ? EXTENDED_TOKENS_SAVER : EXTENDED_TOKENS) : TOKENS[rungs.includes(0) ? 'fast' : 'strong']
    // "More questions": ask for a new angle, then drop (code, not hope) any question too close to one already asked; one retry if too few are left.
    const wk = weakBlock(b.weak, fence, profile, saver)
    const nearCap = () => { try { const lim = als.getStore()?.limit ?? DEFAULT_LIMIT; const cc = als.getStore()?.costCap ?? 0; return (lim > 0 && tokensToday(whoNow()) >= lim * 0.9) || (cc > 0 && costToday(whoNow()) >= cc * 0.9) } catch { return false } }
    const reteach = !!cleanReteach(b.reteach)
    // Lean prompt: More questions with a TAUGHT brief get the questions-only prompt and no SOURCES (TAUGHT already carries the lesson); other calls get the fixed core plus only the tails they need.
    const system = tc ? MORE_QUESTIONS_SYSTEM : conceptSystem({ extended: !!(payload as any).extended, variation: asked.length > 0 || !!wk, reteach, visual })
    const srcBlock = tc ? '' : grounded
    const ask = (extra: object, over: { rungsRequested?: number[]; retryNote?: string } = {}) => {
      const { retryNote, ...conceptOver } = over
      const user = conceptUser({
        course: coursePart, learned: learnedBlock(learned, fence), concept: { ...conceptPart, ...conceptOver }, sources: srcBlock + webBlock + answersBlk,
        asked: askedPart, variation: asked.length ? { instruction: 'List to yourself the kinds of task already used in alreadyAsked, then write items of kinds NOT yet used; you choose the kinds.', avoidOpenings: [...new Set(asked.map(openingOf))].slice(-12), ...extra } : undefined,
        taught: tc?.block ?? '', weak: wk, retry: retryNote,
      })
      return askJson(system, user, tier, { cap, keepStrong: true, schema: tc ? 'more' : undefined })
    }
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
    const seed = learnedSeed(learned) // learned results count as taught for the term check
    const seal = (x: any) => sealConcept(x, tc?.text, seed, sealCtx)
    let rawFinal = raw
    let out = seal(raw)
    // Defects the seal found: one targeted repair call (add or replace only, never shorter teaching) before any whole-rung regeneration.
    if (out && typeof out === 'object' && needsRepair(out)) { // the seal's defects plus completeness gaps (derivation, assumptions, example, formula): one call
      const rep = await repairLesson(raw, out, { ask: (sys, user, o2) => askJson(sys, user, 'strong', { kind: 'repair', cap: o2.cap, keepStrong: true, schema: 'repair' }), seal, fence, system: REPAIR_SYSTEM, saver, nearCap: nearCap }).catch(() => null)
      if (rep?.ok) { rawFinal = rep.raw; out = rep.sealed }
    }
    if (out && typeof out === 'object') stripDefects(out)
    const bad = undefinedByRung(rawFinal, tc?.text, seed, sealCtx)
    if (out && typeof out === 'object') await retryThin(out, bad, (nums, note) => ask({}, { rungsRequested: nums, retryNote: note }), seal)
    if (out && typeof out === 'object' && sources.length && Array.isArray(out.rungs)) finishSources(out, sources, claims) // cites for the final lesson (after repair and retry)
    else if (out && typeof out === 'object' && !tc && Array.isArray(out.rungs)) { out.sources = []; out.cites = []; out.grounded = { parts: 0, cited: 0 } } // finder ran, nothing found: the client may still match later
    if (out && typeof out === 'object') { out.buildsOn = builds; const links = keepLinks(raw?.links, learned); if (links.length) out.links = links; else delete out.links }
    // A first lesson with no questions at all is not a lesson: a clear error, never a 200 (More/Review may add nothing; the client sees added===0).
    if (out && typeof out === 'object' && !asked.length && Array.isArray(out.rungs) && !out.rungs.some((x: any) => Array.isArray(x?.items) && x.items.length)) throw new HttpError(502, 'BAD_SHAPE', 'The lesson came back without any questions. Try Rebuild this lesson, or pick a different model.')
    if ((out === null || typeof out !== 'object' || Array.isArray(out)) && !asked.length) throw new HttpError(502, 'BAD_SHAPE', 'The lesson came back in the wrong shape. Try Rebuild this lesson, or pick a different model.')
    if (out && typeof out === 'object' && !asked.length && !Array.isArray(out.rungs)) throw new HttpError(502, 'BAD_SHAPE', 'The lesson came back in the wrong shape. Try Rebuild this lesson, or pick a different model.')
    if (out && typeof out === 'object') delete out.defs // only read below, never returned
    const meta = { promptVersion: PROMPT_VERSION, model: lastModel }
    if (out && typeof out === 'object' && !asked.length) { // questions never block a lesson: it is returned anyway, with what was assumed
      const qs = modelAsks(raw?.questions, answers, 0, 'lesson', false, clip(cm.id, 120) || undefined)
      const as = (Array.isArray(raw?.assumptions) ? raw.assumptions : []).slice(0, 5).map((x: unknown) => clip(typeof x === 'string' ? x : '', 200).trim()).filter(Boolean)
      delete out.questions
      // No open source found, or only weak ones (and nothing of the learner's own): a code-made, non-blocking ask for their own material.
      const cid = clip(cm.id, 120) || undefined
      const noSrc = (!sources.length || weakSources(sources)) && !tc && !qs.some((x) => x.id === NO_SOURCE_ASK_ID) ? noSourceAsk(cid, sources.length > 0) : null
      const code = capCodeAsks([noSrc, ...defConflictAsk(raw?.defs, sources, answers, cid), notationAsk(out.rungs, answers, cid)], answers) // order: nosource, definitions, notation; two at most
      const all = mergeAsks(code, qs)
      if (all.length) out.asks = all
      if (as.length) out.assumptions = as; else delete out.assumptions
    }
    return out && typeof out === 'object' ? { ...out, ...meta, ...(found.length ? { grounding: found.map((t) => ({ title: t.title, url: t.url })) } : {}), ...(web.length ? { web: web.map((h) => ({ title: h.title, url: h.url, fetched })) } : {}) } : out
  },
  // Course linking. Find: candidate pages only (the learner must tick them). Read: the learner's own description plus the ticked pages, read by the model when it has no topic list yet.
  async syllabusfind(b) {
    const env = getEnv()
    const [inst, code, name, level] = [clip(b.institution, 120), clip(b.code, 60), clip(b.name, 120), clip(b.level, 60)].map((x) => x.trim())
    if (!searchCfg(env) || !(name || code)) return { searched: false, candidates: [] }
    const hits = await searchSafe(env, [inst, code, name, level, 'module handbook syllabus learning outcomes'].filter(Boolean).join(' '))
    const seen = new Set<string>()
    const candidates = hits.filter((h) => { try { const u = new URL(h.url); if (u.protocol !== 'https:' || seen.has(u.href)) return false; seen.add(u.href); return true } catch { return false } }).slice(0, 6)
      .map((h) => ({ title: clip(h.title, 160), url: clip(h.url, 500), host: new URL(h.url).hostname, snippet: clip(h.snippet, 240) }))
    return { searched: true, candidates }
  },
  async syllabusread(b) {
    const own = cleanSyllabus(b.syllabus)
    const urls: string[] = [...new Set<string>((Array.isArray(b.urls) ? b.urls : []).filter((u: unknown): u is string => typeof u === 'string' && /^https:\/\//i.test(u)).map((u: string) => u.slice(0, 500)))].slice(0, 3) // only pages the learner ticked
    const pages: { url: string; host: string; text: string }[] = []
    for (const u of urls) { try { const p = await readPage(u); if (p.text.trim()) pages.push({ url: p.url, host: p.host, text: p.text.slice(0, 6000) }) } catch { /* a page that cannot be read is skipped */ } }
    const base: WireSyllabus = own ?? { institution: '', code: '', name: '', topics: [], subtopics: [], outcomes: [], examFormat: '', examDates: [], excerpt: '' }
    let merged: WireSyllabus = { ...base, excerpt: [base.excerpt, ...pages.map((p) => `[${p.host}]\n${p.text}`)].filter(Boolean).join('\n\n').slice(0, 12000) }
    let read = false
    let level = ''
    if (!merged.topics.length && !merged.outcomes.length && merged.excerpt.trim()) { // no list yet: read the text once, only what it says
      try {
        const r = await askJson(SYLLABUS_SYSTEM, '<<<SYLLABUS\n' + fence(merged.excerpt, 'SYLLABUS') + '\nSYLLABUS>>>', 'fast', { cap: 4000 })
        const tops: { title?: unknown; parent?: unknown }[] = Array.isArray(r?.topics) ? r.topics.slice(0, 200) : []
        const raw = {
          ...merged,
          institution: merged.institution || r?.institution, code: merged.code || r?.code, name: merged.name || r?.name,
          topics: tops.filter((x) => typeof x?.parent !== 'number').map((x) => x?.title),
          subtopics: tops.filter((x) => typeof x?.parent === 'number').map((x) => x?.title),
          outcomes: Array.isArray(r?.outcomes) ? r.outcomes.map((o: any) => ({ id: typeof o?.id === 'string' ? o.id : '', text: o?.text })) : [],
          examFormat: merged.examFormat || r?.assessment?.format, examDates: merged.examDates.length ? merged.examDates : [r?.assessment?.date],
        }
        const c = cleanSyllabus(raw)
        if (c && (c.topics.length || c.outcomes.length)) { merged = { ...c, ...(merged.link ? { link: merged.link } : {}), excerpt: merged.excerpt }; read = true; level = typeof r?.level === 'string' ? r.level : '' }
      } catch { /* the plan then uses the pasted text as notes */ }
    }
    const out = cleanSyllabus(merged)
    if (!out) throw new HttpError(400, 'EMPTY_SYLLABUS', 'Add the course name, a topic list or the handbook text first.')
    return { syllabus: out, pages: pages.map((p) => ({ url: p.url, host: p.host })), read, level: clip(level, 60) }
  },
  async grade(b) {
    try {
      return await gradeSealed(clip(b.keyId, 60), b.choice, b.answer, (q, ref, ans) => handlers.check({ question: q, referenceAnswer: ref, learnerAnswer: ans }))
    } catch (e) {
      if (e instanceof KeyGone) throw new HttpError(410, 'KEY_GONE', e.message)
      throw e
    }
  },
  // After the lesson shows: tie each teaching part to a real source (see matchroute.ts). Same access rules as the lesson itself.
  async match(b) {
    const saver = als.getStore()?.saver ?? true
    const env = getEnv()
    const cm = b.concept && typeof b.concept === 'object' ? b.concept : {}
    const ctx = { concept: { title: clip(cm.title, 120), term: clip(cm.term, 120), oneLine: clip(cm.oneLine, 300) }, course: { courseTitle: clip(b.title, 200), subject: clip(b.intent?.subject, 80), field: clip(b.intent?.field, 80), level: clip(b.intent?.level, 60) } }
    const useJudge = !saver && !!providerFor(env, 'judge')
    return runMatch({
      parts: b.parts, sources: b.sources, cites: b.cites, fence, system: MATCH_JUDGE_SYSTEM, maxRounds: saver ? 1 : 3,
      findMore: (query) => finderOff() ? Promise.resolve([] as Source[]) : findForConcept(query, { concept: ctx.concept, course: ctx.course, saver }, finderDeps(env, 4000)),
      ...(useJudge ? { ask: (sys: string, user: string) => askJson(sys, user, 'fast', { kind: 'judge', cap: 1200 }) } : {}),
    })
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
    return askJson(COMPARE_SYSTEM, JSON.stringify(payload) + '\n<<<OUTLINE\n' + safe + '\nOUTLINE>>>', 'strong', { schema: 'compare' })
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
  async story(b) {
    const term = clip(b.term, 120).trim()
    if (!term) throw new HttpError(400, 'EMPTY_QUERY', 'Nothing to look up.')
    const depth = ['basic', 'medium', 'advanced', 'ultra'].includes(b.depth) ? b.depth : 'basic'
    const key = `${depth}|${term.toLowerCase()}|${clip(b.level, 60)}`
    const hit = storyCache.get(key)
    if (hit && Date.now() - hit.at < 3_600_000) return hit.v
    const s = await findStory(term, depth, (history) => askJson(STORY_SYSTEM, JSON.stringify({ concept: term, level: clip(b.level, 60), maxMilestones: depth === 'basic' ? 3 : depth === 'medium' ? 5 : 7 }) + '\n<<<TEXT\n' + fence(String(history ?? ''), 'TEXT') + '\nTEXT>>>', 'fast'))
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
      if (tierOfUrl(clip(b.url, 500)).use === 'deny') throw new HttpError(400, 'DENIED', 'That site is not used as a source.')
      const p = await readPage(clip(b.url, 500))
      if (tierOfUrl(p.url).use === 'deny') throw new HttpError(400, 'DENIED', 'That site is not used as a source.') // after redirects
      const g = await qualityGate(p, (sys, user) => askJson(sys, user, 'fast', { kind: 'judge', ...small }))
      const hide = g.quality === 'junk' && b.force !== true // shown only after the learner's explicit click
      return { url: p.url, host: p.host, title: p.title, excerpt: hide ? '' : p.text.slice(0, 600), text: hide ? '' : p.text.slice(0, 1200), note: p.note, quality: g.quality, reason: g.reason, blocked: hide, forced: g.quality === 'junk' && !hide }
    } catch (e: any) {
      if (e instanceof HttpError) throw e
      if (e instanceof ReadError) throw new HttpError(400, e.code, e.message)
      throw new HttpError(502, 'READ_FAILED', 'Could not read that page.')
    }
  },
  async check(b) {
    const payload = {
      question: clip(b.question, 800),
      referenceAnswer: clip(b.referenceAnswer, 800),
    }
    return askJson(CHECK_SYSTEM, JSON.stringify(payload) + '\n<<<ANSWER\n' + fence(clip(b.learnerAnswer, 800), 'ANSWER') + '\nANSWER>>>', 'fast', { kind: 'check', ...small, schema: 'check' })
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
    const payload = { intent: withPlace(b.intent), concept: clip(b.concept, 200), styleThatFailed: clip(b.failedStyle, 40) }
    // What the learner wrote and what failed them is untrusted text: one fenced LEARNER block.
    const said = {
      learnerSaid: clip(b.learnerSaid, 400),
      explanationThatFailed: clip(b.failed, 1200),
      alreadyShown: Array.isArray(b.alreadyShown) ? b.alreadyShown.slice(-6).map((x: unknown) => clip(x, 200)) : [],
      ...(Array.isArray(b.wrongAttempts) && b.wrongAttempts.length ? { wrongAttempts: b.wrongAttempts.slice(-6).map((w: any) => ({ prompt: clip(w?.prompt, 240), learnerAnswer: clip(w?.learnerAnswer, 200) })) } : {}),
      ...(clip(b.lastDiagnosis, 300) ? { lastDiagnosis: clip(b.lastDiagnosis, 300) } : {}),
    }
    const pf = profileOf(b, als.getStore()?.saver ?? true)
    const learner = `\n<<<LEARNER\n${fence(JSON.stringify({ ...said, ...(Object.keys(pf).length ? { profile: pf } : {}) }), 'LEARNER')}\nLEARNER>>>`
    const used = usedOf(b.usedMethods)
    const full = { ...payload, usedMethods: used, beliefs: (Array.isArray(b.beliefs) ? b.beliefs : []).slice(0, 3).map((x: unknown) => clip(x, 140)).filter(Boolean) }
    const { r, repeated } = await methodChecked(used, (mnote) => reexplainChecked(b, (note) => askJson(REEXPLAIN_SYSTEM, JSON.stringify(full) + learner + (note ? '\n' + note : '') + (mnote ? '\n' + mnote : ''), lessonCall(als.getStore()?.bestLessons ?? true).tier, { keepStrong: lessonCall(als.getStore()?.bestLessons ?? true).keepStrong })), (x) => validMethod(x?.method))
    const method = validMethod(r?.method)
    return { ...r, method, ...(repeated ? { methodRepeated: true } : {}) }
  },
}

// One tiny call with that provider's own key. Counts against the daily cap. Provider text is never returned.
async function testKey(env: Record<string, string>, which: unknown) {
  const t0 = Date.now()
  try {
    if (which !== 'search') dailyCap(env)
    const sys = 'Reply with the single word ok.'
    if (which === 'gemini') { if (!geminiKeys(env).length) throw 0; await geminiOnce(geminiKeys(env)[0], await geminiFast(env), sys, 'ping', 'fast') }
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
    record(Object.hasOwn(handlers, name) || ['status', 'keys', 'config', 'keytest', 'tier'].includes(name) ? name : 'other', Date.now() - t0, status)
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
  if (!ctx.hosted && !guest) { const r = routeEnv(req.headers); if (r.LEARNOS_WRITER_PROVIDER || r.LEARNOS_WORKER_PROVIDER) st.route = { writer: r.LEARNOS_WRITER_PROVIDER, worker: r.LEARNOS_WORKER_PROVIDER } } // the owner's own setting; a guest never picks which of the owner's keys is used
  return als.run(st, async () => {
    try {
      // Only the allowed page may call the API: blocks other websites (CSRF) and DNS rebinding.
      const host = String(req.headers.host ?? '')
      const origin = req.headers.origin
      if (!ctx.allowed.includes(host)) return send(403, { error: 'forbidden host', code: 'FORBIDDEN' })
      if (req.method === 'POST' && !origin) return send(403, { error: 'origin required', code: 'FORBIDDEN' }) // browsers always send it on POST; a bare script on this machine must not be able to rewrite keys
      if (origin && !ctx.allowed.includes(String(origin).replace(/^https?:\/\//, ''))) return send(403, { error: 'forbidden origin', code: 'FORBIDDEN' })
      if (req.method === 'POST' && !String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(415, { error: 'JSON only', code: 'BAD_TYPE' })
      if (guest && ['keys', 'config', 'keytest', 'tier', 'calls', 'data', 'datapatch', 'dataerase', 'share', 'guestcfg'].includes(name)) return send(403, { error: 'owner only', code: 'FORBIDDEN' }) // a guest never reaches the owner's keys, settings, call list or saved progress
      if (ctx.hosted) {
        if (name === 'keys' || name === 'config' || name === 'tier' || name === 'data' || name === 'datapatch' || name === 'dataerase' || name === 'calls' || name === 'share' || name === 'shared' || name === 'guestcfg') return send(404, { error: 'unknown endpoint' }) // keys live in the learner's browser, never on this server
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
          model: p === 'gemini' ? env.GEMINI_MODEL || 'auto' : p === 'openrouter' ? env.OPENROUTER_MODEL || null : p === 'nvidia' ? env.NVIDIA_MODEL || 'auto' : p === 'custom' ? env.CUSTOM_MODEL : null,
          models: p === 'gemini' ? geminiChain(env, 'fast', mcache.getStale('gemini', env.GEMINI_API_KEY ?? '').map((m) => m.id)) : p === 'openrouter' ? env.OPENROUTER_MODEL.split(',') : p === 'nvidia' ? (env.NVIDIA_MODEL ? [env.NVIDIA_MODEL] : lastPick.worker) : p === 'custom' ? [env.CUSTOM_MODEL] : [],
          ...(ctx.hosted || guest ? { model: null, models: [], lastModel: '' } : { lastModel, picked: lastPick }), // hosted: no model names (lastModel is shared across users)
          promptVersion: PROMPT_VERSION,
          route: { writer: providerFor(env, 'concept') || null, worker: providerFor(env, 'check') || null }, // provider names only
          ...(ctx.hosted || guest ? {} : { usage }),
          ...(ctx.role ? { role: ctx.role } : {}), // hosted: the aggregate belongs to every user
          tokens: tokenView(whoNow(), st.limit, st.saver, st.costCap), // this learner's own totals (hosted: a salted hash of their keys, cleared daily)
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
      if (name === 'dataerase') { if (body?.confirm !== 'erase') return send(400, { error: 'confirm required', code: 'BAD_REQUEST' }); return send(200, eraseSnapshot()) } // local owner only (guest 403, hosted 404 above)
      if (name === 'datapatch') { try { return send(200, patchSnapshot(body)) } catch (e: any) { throw e?.status ? new HttpError(e.status, e.code, e.message) : e } }
      if (name === 'data') { try { return send(200, saveSnapshot(body, { base: typeof req.headers['x-learnos-base'] === 'string' ? req.headers['x-learnos-base'] : undefined })) } catch (e: any) { throw e?.status ? new HttpError(e.status, e.code, e.message) : e } }
      if (name === 'keytest') return send(200, await testKey(getEnv(), body.provider))
      if (name === 'tier') return send(200, await tierHandler(getEnv(), body)) // owner only (listed with keys below); never carries a key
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
            fs.writeFileSync(envFile, setVar(have.length === 0 ? setVar(read(), 'GEMINI_API_KEY', key) : setVar(read(), 'GEMINI_API_KEYS', [...have.slice(1), key].join(',')), 'GEMINI_STRONG_MODEL', strong() ?? env.GEMINI_STRONG_MODEL ?? null))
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
            fs.writeFileSync(envFile, setVar(setVar(setVar(read(), 'GEMINI_API_KEY', keys[0] ?? null), 'GEMINI_API_KEYS', keys.slice(1).join(',') || null), 'GEMINI_STRONG_MODEL', keys.length ? env.GEMINI_STRONG_MODEL ?? null : null))
          }
        }
        const now = getEnv()
        return send(200, { gemini: geminiKeys(now).map(mask), geminiStrong: now.GEMINI_STRONG_MODEL ?? '', openrouter: now.OPENROUTER_API_KEY ? { key: mask(now.OPENROUTER_API_KEY), model: now.OPENROUTER_MODEL ?? '', strong: now.OPENROUTER_STRONG_MODEL ?? '' } : null, nvidia: now.NVIDIA_API_KEY ? { key: mask(now.NVIDIA_API_KEY), model: now.NVIDIA_MODEL || 'auto', strong: now.NVIDIA_STRONG_MODEL ?? '' } : null, custom: customOn(now) ? { key: mask(now.CUSTOM_API_KEY), host: baseHost(now.CUSTOM_BASE_URL), model: now.CUSTOM_MODEL, strong: now.CUSTOM_STRONG_MODEL ?? '' } : null, search: searchCfg(now) ? { provider: now.SEARCH_PROVIDER, key: mask(now.SEARCH_API_KEY) } : null })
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
