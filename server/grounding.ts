// Real open sources for a lesson: the network side. The finder (server/find) is pure; this file gives it fetchers that go through the SSRF guard
// (safeFetch: https only, public addresses only), a timeout, the fixed client name (no personal data) and the on-disk cache under <data>/cache/find.
// That folder is never part of the saved snapshot, its backups or sync (datafile.ts writes named files only), and it holds queries and public metadata only.
import { safeFetch } from './agents/webreader.ts'
import { UA, findCache } from './find/cache.ts'
import { findForConcept, formatForWriter, type FindDeps } from './find/finder.ts'
import { TIMEOUT_MS } from './find/limiter.ts'
import type { FetchJson, FetchText, FindKeys, Source } from './find/types.ts'
import type { ConceptRef, CourseCtx } from '../src/engine/relevance.ts'

export const WRITER_CHARS = 1800
export const LOCAL_CHARS = 700
export const EXTRACT_CHARS = 600

// TODO(release): Wikimedia and several other services require a contact URL in the User-Agent. UA in server/find/cache.ts still has OWNER in the repo URL.
const get = async (url: string, accept: string, init?: { headers?: Record<string, string> }): Promise<Response> => {
  const u = url.replace(/^http:\/\//i, 'https://') // safeFetch is https only; every provider used here serves https
  const r = await safeFetch(u, { headers: { accept, ...(init?.headers ?? {}), 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS + 1000) })
  if (!r.ok) throw Object.assign(new Error(`${new URL(u).host} ${r.status}`), { status: r.status }) // the status feeds the rate-limit breaker; never the URL (it may carry a key)
  return r
}
export const fetchJson: FetchJson = async (url, init) => (await get(url, 'application/json', init)).json()
export const fetchText: FetchText = async (url, init) => (await get(url, 'application/xml, text/xml, text/html, text/plain', init)).text()

// The learner's own optional provider keys (from .env.local, or the request headers when hosted). None is required.
export function keysFrom(env: Record<string, string | undefined>): FindKeys {
  const k: FindKeys = {}
  if (env.OPENALEX_API_KEY) k.openalex = env.OPENALEX_API_KEY
  if (env.CORE_API_KEY) k.core = env.CORE_API_KEY
  if (env.SPRINGER_API_KEY) k.springer = env.SPRINGER_API_KEY
  if (env.SEMANTIC_SCHOLAR_API_KEY) k.semanticScholar = env.SEMANTIC_SCHOLAR_API_KEY
  return k
}

// Tests replace the finder's dependencies (fetchers, adapters, cache); null restores the real ones.
let override: Partial<FindDeps> | null = null
export const setFinderOverride = (o: Partial<FindDeps> | null) => { override = o }
// LEARNOS_FIND=off turns the finder off (the test setup does; a test that wants it sets an override).
export const finderOff = () => process.env.LEARNOS_FIND === 'off' && !override
export const finderDeps = (env: Record<string, string | undefined> = {}, budgetMs?: number): FindDeps => ({ fetchJson, fetchText, keys: keysFrom(env), cache: findCache(), ...(budgetMs ? { budgetMs } : {}), ...(override ?? {}) })

export async function findConcept(query: string, ctx: { concept: ConceptRef; course: CourseCtx }, o: { saver: boolean; env?: Record<string, string | undefined>; budgetMs?: number }): Promise<Source[]> {
  if (finderOff()) return []
  try { return await findForConcept(query, { concept: ctx.concept, course: ctx.course, saver: o.saver }, finderDeps(o.env, o.budgetMs ?? 6000)) } catch { return [] }
}

// ---- what the writer is given
const day = () => new Date().toISOString().slice(0, 10)
const tidy = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t }

// Excerpts from the learner's own files (client field `localExtracts`): at most 2, each at most 700 characters, never sent to any outside service.
export function localSources(v: unknown): Source[] {
  if (!Array.isArray(v)) return []
  const out: Source[] = []
  for (const x of v) {
    if (out.length >= 2) break
    if (!x || typeof x !== 'object') continue
    const e = x as { file?: unknown; page?: unknown; text?: unknown }
    const text = tidy(String(e.text ?? ''), LOCAL_CHARS)
    const file = tidy(String(e.file ?? ''), 120)
    if (text.length < 20 || !file) continue
    const page = Number.isFinite(Number(e.page)) && Number(e.page) > 0 ? Math.floor(Number(e.page)) : undefined
    out.push({ id: '', key: `local:${file}${page ? '#' + page : ''}`, provider: 'your files', kind: 'textbook', title: file, authors: [], publisher: 'your files', url: '', ...(page ? { section: `page ${page}` } : {}), licence: { code: 'unknown' }, extract: text.slice(0, EXTRACT_CHARS), score: 1, fetched: day() })
  }
  return out
}

// The Wikipedia pages the lesson was already reframed from, as sources (so they can be cited too).
export function wikiSources(topics: { title: string; extract: string; url: string; relevance?: { score: number } }[]): Source[] {
  return topics.filter((t) => t.extract && /^https:\/\//.test(t.url)).map((t) => ({ id: '', key: `wikipedia:${t.title}`, provider: 'wikipedia', kind: 'encyclopedia' as const, title: t.title, authors: [], publisher: 'Wikipedia', url: t.url, licence: { code: 'CC BY-SA' as const, url: 'https://creativecommons.org/licenses/by-sa/4.0/' }, extract: tidy(t.extract, EXTRACT_CHARS), score: t.relevance?.score ?? 0.8, fetched: day() }))
}

// Your files first, then the best of everything else; saver mode keeps 3 in all. Ids S1.. are given here, once.
export function mergeSources(o: { local: Source[]; finder: Source[]; wiki: Source[]; saver: boolean }): Source[] {
  const cap = o.saver ? 3 : 6
  const seen = new Set<string>()
  const rest = [...o.finder, ...o.wiki].filter((s) => { const k = s.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '').toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true }).sort((a, b) => b.score - a.score)
  return [...o.local, ...rest].slice(0, cap).map((s, i) => ({ ...s, id: `S${i + 1}` }))
}
export const writerLines = (sources: Source[]): string => formatForWriter(sources, WRITER_CHARS)
