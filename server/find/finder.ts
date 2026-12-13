// The finder: open sources for one concept (findForConcept) or one course (findForCourse).
// Providers run in parallel, 4 s each (limiter), 6 s overall: whatever finished is returned. Ranking uses relevance.ts and keeps its 0.75 threshold;
// a small prior then prefers books and course pages. A weak match is dropped, never shown.
import { THRESHOLD, scoreCandidate, type ConceptRef, type CourseCtx } from '../../src/engine/relevance.ts'
import * as A from './adapters.ts'
import { findCache, type FindCache } from './cache.ts'
import { allowNcFromEnv, gate, stripLinkOnly } from './licence.ts'
import { createLimiter, type Limiter, type Provider } from './limiter.ts'
import { tierOf } from './tiers.ts'
import type { Adapter, AdapterEnv, FetchJson, FetchText, FindKeys, Source } from './types.ts'

export interface FindDeps {
  fetchJson: FetchJson
  fetchText: FetchText
  keys?: FindKeys
  allowNc?: boolean // default: LEARNOS_ALLOW_NC !== '0'
  now?: () => number
  cache?: FindCache | null // null = no cache
  limiter?: Limiter
  adapters?: Partial<Record<Provider, Adapter>> // tests
  budgetMs?: number
}
export interface FindCtx { concept: ConceptRef; course: CourseCtx; saver?: boolean; confirmedKeys?: string[] }
export interface CourseInput { title: string; subject?: string; level?: string; institution?: string }

export const OVERALL_MS = 6000
export const PRIOR = { book: 0.05, coursePage: 0.05, confirmed: 0.08 }

const ADAPTERS: Record<Provider, Adapter> = {
  openalex: A.openalex, opentextbooks: A.openTextbooks, openstax: A.openstax, arxiv: A.arxiv, crossref: A.crossref, doaj: A.doaj,
  europepmc: A.europepmc, openlibrary: A.openlibrary, wikibooks: A.wikibooks, core: A.core, springer: A.springer, semanticscholar: A.semanticScholar,
}
const CONCEPT_PROVIDERS: Provider[] = ['openalex', 'openstax', 'wikibooks', 'arxiv', 'crossref', 'doaj', 'europepmc', 'openlibrary']
const KEYED: [Provider, keyof FindKeys][] = [['core', 'core'], ['springer', 'springer'], ['semanticscholar', 'semanticScholar']]

const limiterShared = createLimiter()

// ---- de-duplication by DOI, ISBN or URL
export const urlKey = (u: string): string => {
  try { const x = new URL(u); return x.host.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '') } catch { return u.toLowerCase() }
}
export const dedupeKeys = (s: Source): string[] => [s.doi && `doi:${s.doi.toLowerCase()}`, s.isbn && `isbn:${s.isbn}`, `url:${urlKey(s.url)}`].filter((x): x is string => !!x)
const KIND_RANK: Record<string, number> = { textbook: 5, 'oa-book': 4, 'course-page': 3, encyclopedia: 2, paper: 1, 'book-record': 0 }
export function dedupe(list: Source[]): Source[] {
  const out: Source[] = []
  const seen = new Map<string, number>()
  for (const s of list) {
    const hit = dedupeKeys(s).map((k) => seen.get(k)).find((i) => i !== undefined)
    if (hit === undefined) {
      out.push(s)
      dedupeKeys(s).forEach((k) => seen.set(k, out.length - 1))
      continue
    }
    const cur = out[hit]
    const better = (KIND_RANK[s.kind] ?? 0) > (KIND_RANK[cur.kind] ?? 0) || ((s.extract?.length ?? 0) > (cur.extract?.length ?? 0) && s.kind === cur.kind)
    const merged = better ? { ...s, doi: s.doi ?? cur.doi, isbn: s.isbn ?? cur.isbn, pdfUrl: s.pdfUrl ?? cur.pdfUrl } : { ...cur, doi: cur.doi ?? s.doi, isbn: cur.isbn ?? s.isbn, pdfUrl: cur.pdfUrl ?? s.pdfUrl, extract: cur.extract ?? s.extract }
    out[hit] = merged
    dedupeKeys(merged).forEach((k) => seen.set(k, hit))
  }
  return out
}

// ---- running one provider: cache, limiter, adapter
async function runProvider(p: Provider, query: string, d: FindDeps, env: AdapterEnv, kind: 'catalogue' | 'search', tag = ''): Promise<Source[]> {
  const cache = d.cache === null ? undefined : d.cache ?? findCache()
  const ck = `${p}${tag}|${p === 'openstax' ? '' : query.toLowerCase()}`
  const hit = cache?.get<Source[]>(ck)
  if (hit) return p === 'openstax' ? A.matchCatalogue(hit, query) : hit
  const limiter = d.limiter ?? limiterShared
  const adapter = d.adapters?.[p] ?? ADAPTERS[p]
  if (p === 'openstax' && !d.adapters?.openstax) {
    const all = await limiter.run(p, () => A.openstaxCatalogue(env))
    cache?.set(ck, all.map(stripLinkOnly), 'catalogue')
    return A.matchCatalogue(all, query)
  }
  const res = await limiter.run(p, () => adapter(query, env))
  cache?.set(ck, res.map(stripLinkOnly), kind)
  return res
}

const envOf = (d: FindDeps): AdapterEnv => ({ fetchJson: d.fetchJson, fetchText: d.fetchText, keys: d.keys, now: d.now })

// Runs the tasks in parallel; resolves at `ms` with whatever finished so far.
async function collect(tasks: Promise<Source[]>[], ms: number): Promise<Source[]> {
  const got: Source[] = []
  const all = tasks.map((t) => t.then((r) => { got.push(...r) }, () => undefined))
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([Promise.all(all), new Promise((r) => { timer = setTimeout(r, ms) })])
  if (timer) clearTimeout(timer)
  return got.slice()
}

function rank(list: Source[], concept: ConceptRef, ctx: CourseCtx, confirmed: string[], now: Date): Source[] {
  const scored: Source[] = []
  for (const s of list) {
    const type = s.kind === 'paper' ? 'paper' : s.kind === 'encyclopedia' ? 'wikipedia' : 'book'
    const base = scoreCandidate(concept, ctx, { title: s.title, extract: s.extract ?? '', type, year: s.year ?? null }).score
    if (base < THRESHOLD) continue
    const prior = confirmed.includes(s.key) ? PRIOR.confirmed : s.kind === 'textbook' || s.kind === 'oa-book' ? PRIOR.book : s.kind === 'course-page' ? PRIOR.coursePage : 0
    scored.push({ ...s, score: Math.min(1, Math.round((base + prior) * 100) / 100), fetched: s.fetched || now.toISOString().slice(0, 10) })
  }
  return scored.sort((a, b) => b.score - a.score || (KIND_RANK[b.kind] ?? 0) - (KIND_RANK[a.kind] ?? 0))
}
const number = (list: Source[]): Source[] => list.map((s, i) => ({ ...s, id: `S${i + 1}` }))
// Applies sources.json after the licence gate: deny drops, link keeps title and url only, the rest gets tier and badge.
export function tiered(list: Source[]): Source[] {
  return list.flatMap((s) => {
    const t = tierOf(s)
    if (t.use === 'deny') return []
    const { extract: _drop, ...rest } = s
    return [{ ...(t.use === 'link' ? rest : s), tier: t.tier, badge: t.label }]
  })
}
const allow = (d: FindDeps) => d.allowNc ?? allowNcFromEnv()

export async function findForConcept(query: string, ctx: FindCtx, d: FindDeps): Promise<Source[]> {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!q) return []
  const env = envOf(d)
  const ps = [...CONCEPT_PROVIDERS, ...KEYED.filter(([, k]) => d.keys?.[k]).map(([p]) => p)]
  const raw = await collect(ps.map((p) => runProvider(p, q, d, env, 'search')), d.budgetMs ?? OVERALL_MS)
  const ranked = rank(gate(dedupe(raw), allow(d)), ctx.concept, ctx.course, ctx.confirmedKeys ?? [], new Date((d.now ?? Date.now)())) // ranked on the extract, then tiers strip link-only text
  return number(tiered(ranked).slice(0, ctx.saver ? 3 : 5).map(stripLinkOnly))
}

// One or two open books for a whole course: OpenStax match, Open Textbook Library (one call), OpenAlex books.
export async function findForCourse(course: CourseInput, d: FindDeps): Promise<Source[]> {
  const q = [course.title, course.subject].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 160)
  if (!q) return []
  const env = envOf(d)
  const tasks = [
    runProvider('openstax', course.title, d, env, 'catalogue'),
    runProvider('opentextbooks', course.title, d, env, 'catalogue'),
    runProvider('openalex', q, { ...d, adapters: { ...d.adapters, openalex: d.adapters?.openalex ?? A.openalexBooks } }, env, 'search', ':books').then((l) => l.filter((s) => s.kind === 'oa-book')),
  ]
  const raw = await collect(tasks, d.budgetMs ?? OVERALL_MS)
  const books = gate(dedupe(raw), allow(d)).filter((s) => s.kind === 'textbook' || s.kind === 'oa-book')
  const ranked = rank(books, { title: course.title, term: course.subject }, { courseTitle: course.title, subject: course.subject, level: course.level }, [], new Date((d.now ?? Date.now)()))
  return number(tiered(ranked).slice(0, 2).map(stripLinkOnly))
}

// ---- the lines given to the lesson writer: "[S1] (textbook, CC BY, OpenStax) Title — extract", about 1,800 characters in all.
const KIND_LABEL: Record<string, string> = { textbook: 'textbook', 'oa-book': 'open book', paper: 'paper', 'course-page': 'course page', encyclopedia: 'encyclopedia', 'book-record': 'book record' }
// Source text is data: any marker-like text or control characters in it are removed so it can never act as a citation or instruction.
export const plain = (t: string): string => t.replace(/\[\s*S\d+(?:\s*,\s*S\d+)*\s*\]/gi, ' ').replace(/[\[\]]+/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()
export function formatForWriter(sources: Source[], max = 1800): string {
  if (!sources.length) return ''
  const per = Math.floor(max / sources.length)
  return sources.map((s) => {
    const head = `[${s.id}] (${KIND_LABEL[s.kind] ?? s.kind}, ${s.licence.code}, ${plain(s.publisher ?? s.provider)}) ${plain(s.title)}`
    const room = per - head.length - 3
    const ex = s.extract && room > 20 ? plain(s.extract) : ''
    const cut = ex.length > room ? ex.slice(0, room - 1).replace(/\s+\S*$/, '') + '…' : ex
    return cut ? `${head} — ${cut}` : head
  }).join('\n').slice(0, max)
}
