// Real sources for "Go deeper". Everything here comes from open public APIs, never from the language model,
// so a title, author, year or citation count can never be invented. Only the topic words are sent out:
// no account, no learner data. Results are cached for an hour to be polite to the free services.

export interface Topic {
  title: string
  extract: string
  url: string
  thumb?: string
  note: string // licence line shown under the card
  relevance?: Relevance // set when a context was given
}
export interface Paper {
  title: string
  authors: string[]
  year: number | null
  cited: number
  venue: string
  abstract: string
  url: string // DOI or the OpenAlex page
  open: boolean // free to read
  group: 'foundational' | 'recent' | 'relevant'
  relevance?: Relevance
}
export interface Sources {
  topics: Topic[]
  papers: Paper[]
  problems: string[] // which service failed, so the screen can say so honestly
}
export type Depth = 'basic' | 'medium' | 'advanced' | 'ultra'

import { safeFetch } from './agents/webreader.ts'
import { rankRelevant, type ConceptRef, type CourseCtx, type Relevance } from '../src/engine/relevance.ts'

export interface SourceContext { concept: ConceptRef; course: CourseCtx }

import { UA } from './find/cache.ts' // one fixed client name for every outside request (Wikimedia needs a contact URL in it: see the TODO in grounding.ts)
const cache = new Map<string, { at: number; v: Sources }>()
const HOUR = 3_600_000

async function getJson(url: string): Promise<any> {
  const r = await safeFetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(9000) })
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`)
  return r.json()
}

const tidy = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t
}

async function wikipedia(query: string, how: number): Promise<Topic[]> {
  // full-text search copes with a long concept title; the title search only matches names that start the same way
  const q = query.replace(/^(basics of|introduction to|fundamentals of|principles of)\s+/i, '')
  let pages: { title: string }[] = (await getJson(`https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(q)}&limit=${how}`)).pages ?? []
  if (pages.length === 0) pages = (await getJson(`https://en.wikipedia.org/w/rest.php/v1/search/title?q=${encodeURIComponent(q.split(/\s+/).slice(-3).join(' '))}&limit=${how}`)).pages ?? []
  const out: Topic[] = []
  for (const p of pages) {
    try {
      const s = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(p.title.replace(/ /g, '_'))}`)
      if (s.type === 'disambiguation' || !s.extract) continue
      out.push({
        title: String(s.title),
        extract: tidy(String(s.extract), 1100),
        url: String(s.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title)}`),
        thumb: typeof s.thumbnail?.source === 'string' ? s.thumbnail.source : undefined,
        note: 'From Wikipedia, free to share under CC BY-SA.',
      })
    } catch {
      /* skip one page */
    }
  }
  return out
}

// OpenAlex stores abstracts as {word: [positions]}; put the words back in order.
function abstractOf(inv: Record<string, number[]> | null | undefined): string {
  if (!inv) return ''
  const words: string[] = []
  for (const [w, pos] of Object.entries(inv)) for (const p of pos) words[p] = w
  return words.filter(Boolean).join(' ').replace(/([.!?])BR\b/g, '$1 ').replace(/\bBR\b/g, ' ').replace(/<\/?[a-z][^>]*>/gi, ' ')
}

import { firstSentence } from './find/licence.ts'
export { firstSentence }

async function openalexQuery(query: string, sort: string, extra: string, group: Paper['group'], n: number, byTitle: boolean): Promise<Paper[]> {
  const select = 'id,title,authorships,publication_year,cited_by_count,abstract_inverted_index,doi,primary_location,open_access'
  const clean = query.replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim()
  const where = byTitle ? `title.search:${clean},` : ''
  const url =
    `https://api.openalex.org/works?${byTitle ? '' : `search=${encodeURIComponent(clean)}&`}` +
    `filter=${encodeURIComponent(where + 'has_abstract:true,is_retracted:false,type:article' + extra).replace(/%2C/g, ',').replace(/%3A/g, ':')}&sort=${sort}&per-page=${n}&select=${select}`
  const j = await getJson(url)
  return ((j.results ?? []) as any[]).map((w) => ({
    title: tidy(String(w.title ?? 'Untitled'), 200),
    authors: ((w.authorships ?? []) as any[]).slice(0, 4).map((a) => String(a.author?.display_name ?? '')).filter(Boolean),
    year: typeof w.publication_year === 'number' ? w.publication_year : null,
    cited: Number(w.cited_by_count ?? 0),
    venue: String(w.primary_location?.source?.display_name ?? ''),
    abstract: firstSentence(abstractOf(w.abstract_inverted_index)),
    url: String(w.doi ?? w.id),
    open: !!w.open_access?.is_oa,
    group,
  }))
}

// A title match keeps "most cited" on topic (a plain search sorted by citations drifts to famous but unrelated papers).
// If no title matches, fall back to the most relevant full-text results.
async function openalex(query: string, sort: string, extra: string, group: Paper['group'], n: number, floor = 0): Promise<Paper[]> {
  const en = ',language:en' + extra
  if (floor > 0) {
    const strong = await openalexQuery(query, sort, `${en},cited_by_count:>${floor}`, group, n, true)
    if (strong.length > 0) return strong
  }
  const byTitle = await openalexQuery(query, sort, en, group, n, true)
  return byTitle.length > 0 ? byTitle : openalexQuery(query, 'relevance_score:desc', en, group, n, false)
}

// With a context, only candidates scoring >= THRESHOLD are returned, best first, each carrying its score and reason.
export async function findSources(query: string, depth: Depth, context?: SourceContext): Promise<Sources> {
  const v = await findRaw(query, depth)
  if (!context) return v
  const { concept, course } = context
  return { ...v, topics: rankRelevant(v.topics, (t) => `${t.extract}`, 'wikipedia', concept, course), papers: rankRelevant(v.papers, (p) => `${p.title}. ${p.abstract}`, 'paper', concept, course) }
}
export const findRelevantSources = (query: string, depth: Depth, context: SourceContext): Promise<Sources> => findSources(query, depth, context)

async function findRaw(query: string, depth: Depth): Promise<Sources> {
  const key = `${depth}|${query.toLowerCase()}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < HOUR) return hit.v

  const problems: string[] = []
  const year = new Date().getFullYear()
  const run = async <T>(name: string, f: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await f()
    } catch {
      problems.push(name)
      return []
    }
  }
  const papersWanted = depth === 'advanced' || depth === 'ultra'

  const [topics, a, b] = await Promise.all([
    run('Wikipedia', () => wikipedia(query, depth === 'basic' ? 3 : 4)),
    // Advanced: the most relevant papers. Ultra: the classics and the latest work, side by side.
    papersWanted ? run('OpenAlex', () => openalex(query, 'relevance_score:desc', '', 'relevant', 3)) : Promise.resolve([] as Paper[]),
    depth === 'ultra'
      ? Promise.all([
          run('OpenAlex', () => openalex(query, 'cited_by_count:desc', '', 'foundational', 3, 30)),
          run('OpenAlex', () => openalex(query, 'relevance_score:desc', `,from_publication_date:${year - 4}-01-01`, 'recent', 3)),
        ]).then(([c, r]) => [...c, ...r])
      : Promise.resolve([] as Paper[]),
  ])

  const seen = new Set<string>()
  const papers = [...a, ...b].filter((p) => (seen.has(p.url) ? false : (seen.add(p.url), true)))
  const v: Sources = { topics, papers, problems: [...new Set(problems)] }
  if (problems.length === 0) {
    if (cache.size >= 200) cache.delete(cache.keys().next().value!)
    cache.set(key, { at: Date.now(), v })
  }
  return v
}

// ---- "from past to present": history from the Wikipedia article, current work from recent papers ----
export interface Milestone { year: string; text: string }
export interface Story {
  title: string
  url: string
  note: string
  milestones: Milestone[]
  thread: string
  historyText: string // real text shown when the model is unavailable
  now: Paper[] // what researchers are publishing lately
  problems: string[]
}

const HISTORY_HEAD = /history|origin|development|discover|background|early|etymology|timeline|evolution/i

async function wikiPlain(term: string): Promise<{ title: string; url: string; text: string } | null> {
  // the title search is prefix-based, so drop trailing words until it finds something; the page title must share a word with the concept
  // (otherwise 'Friction ...' could return 'Function (engineering)')
  const stem = (w: string) => w.toLowerCase().slice(0, 5)
  const want = new Set(content(term).map(stem))
  const words = term.split(/\s+/).filter(Boolean)
  let title: string | undefined
  for (let n = words.length; n >= 1 && !title; n--) {
    const found = await getJson(`https://en.wikipedia.org/w/rest.php/v1/search/title?q=${encodeURIComponent(words.slice(0, n).join(' '))}&limit=5`)
    title = (found.pages ?? []).map((p: { title: string }) => p.title).find((t: string) => content(t).some((w) => want.has(stem(w))))
  }
  if (!title) return null
  const j = await getJson(
    `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&formatversion=2&titles=${encodeURIComponent(title)}`,
  )
  const text: string = j.query?.pages?.[0]?.extract ?? ''
  if (!text) return null
  return { title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`, text }
}

// Keep the history-like sections; if the article has none, fall back to its opening.
export function historyOf(text: string, max = 4200): string {
  const parts = text.split(/\n==+ *([^=\n]+?) *==+\n/)
  let out = ''
  for (let i = 1; i < parts.length; i += 2) if (HISTORY_HEAD.test(parts[i])) out += `${parts[i]}\n${parts[i + 1] ?? ''}\n`
  const body = out.trim() || parts[0]
  return body.replace(/\n{2,}/g, '\n').slice(0, max)
}

const YEAR = /^(c\.\s*|around\s+)?\d{3,4}(\s*(BC|BCE|AD|CE))?s?$|^(the\s+)?\d{1,2}(st|nd|rd|th)[ -]century(\s*(BC|BCE|AD|CE))?$/i
const content = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').split(/\s+/).filter((w) => w.length > 3)

// A milestone survives only if (1) its year is a real year or century, (2) that year appears in the source as a whole token,
// and (3) at least two content words of its sentence appear within 300 characters of that year in the source.
export function verifyMilestones(ms: unknown, source: string): Milestone[] {
  if (!Array.isArray(ms)) return []
  const out: Milestone[] = []
  const low = source.toLowerCase()
  for (const m of ms as any[]) {
    const year = String(m?.year ?? '').trim().slice(0, 30)
    const text = String(m?.text ?? '').trim().slice(0, 220)
    if (!year || !text || !YEAR.test(year)) continue
    const esc = year.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, 'gu')
    const words = content(text)
    let ok = false
    for (const hit of low.matchAll(re)) {
      const near = new Set(content(low.slice(Math.max(0, hit.index! - 300), hit.index! + 300)))
      if (words.filter((w) => near.has(w)).length >= 2) { ok = true; break }
    }
    if (ok) out.push({ year, text })
  }
  return out
}

// The connecting sentence is kept only if most of its content words come from the source.
export function threadOk(thread: string, source: string): boolean {
  const w = content(thread)
  if (w.length === 0) return false
  const src = new Set(content(source))
  return w.filter((x) => src.has(x)).length / w.length >= 0.6
}

export async function findStory(term: string, depth: Depth, summarise: (history: string) => Promise<{ milestones?: unknown; thread?: unknown }>): Promise<Story> {
  const problems: string[] = []
  const page = await wikiPlain(term).catch(() => (problems.push('Wikipedia'), null))
  const year = new Date().getFullYear()
  const now: Paper[] =
    depth === 'advanced' || depth === 'ultra'
      ? await openalex(term, 'relevance_score:desc', `,from_publication_date:${year - 2}-01-01`, 'recent', 3).catch(() => (problems.push('OpenAlex'), [] as Paper[]))
      : []
  if (!page) return { title: term, url: '', note: '', milestones: [], thread: '', historyText: '', now, problems }
  const history = historyOf(page.text)
  let milestones: Milestone[] = []
  let thread = ''
  try {
    const r = await summarise(history)
    const cap = depth === 'basic' ? 3 : depth === 'medium' ? 5 : 7
    milestones = verifyMilestones(r.milestones, history).slice(0, cap)
    const t = String(r.thread ?? '').slice(0, 260)
    thread = milestones.length && threadOk(t, history) ? t : ''
  } catch {
    problems.push('the explainer model')
  }
  return {
    title: page.title,
    url: page.url,
    note: 'History from Wikipedia, free to share under CC BY-SA. Each year is matched against the article text.',
    milestones,
    thread,
    historyText: milestones.length ? '' : history.slice(0, 900),
    now,
    problems,
  }
}

// ---- Images from Wikimedia Commons, with their licence. Only the lead image of an article that already passed the relevance filter. ----
export interface CommonsImage { thumbUrl: string; pageUrl: string; title: string; author: string; licence: string; licenceUrl: string }
const OPEN_LICENCES = /^(?:CC0(?:[ -]1\.0)?|Public domain|PD(?:[ -].*)?|CC[ -]BY(?:[ -]SA)?(?:[ -]\d\.\d)?(?:[ -][a-z]{2,3})?)$/i
const stripHtml = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

// Turns one imageinfo record into a credit line, or null when the licence is not open or the URL is not Wikimedia's.
export function imageFromInfo(page: any): CommonsImage | null {
  const info = page?.imageinfo?.[0]
  const md = info?.extmetadata ?? {}
  const licence = stripHtml(String(md.LicenseShortName?.value ?? md.License?.value ?? ''))
  if (!licence || !OPEN_LICENCES.test(licence) || /\b(?:NC|ND)\b/i.test(licence)) return null
  const thumb = String(info?.thumburl ?? '')
  let host = ''
  try { const u = new URL(thumb); host = u.protocol === 'https:' ? u.hostname : '' } catch { /* bad url */ }
  if (host !== 'upload.wikimedia.org') return null
  if (Number(info?.thumbwidth) > 640) return null
  const lu = String(md.LicenseUrl?.value ?? '')
  const author = stripHtml(String(md.Artist?.value ?? '')).slice(0, 80) || 'Unknown author'
  return {
    thumbUrl: thumb,
    pageUrl: String(info?.descriptionurl ?? '').startsWith('https://commons.wikimedia.org/') ? String(info.descriptionurl) : `https://commons.wikimedia.org/wiki/${encodeURIComponent(String(page?.title ?? '').replace(/ /g, '_'))}`,
    title: String(page?.title ?? '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').slice(0, 140),
    author,
    licence,
    licenceUrl: lu.startsWith('https://') ? lu : '',
  }
}

const imgCache = new Map<string, { at: number; v: CommonsImage[] }>()
export async function findImages(articleTitle: string, fetchJson: (u: string) => Promise<any> = getJson): Promise<CommonsImage[]> {
  const key = articleTitle.toLowerCase()
  const hit = imgCache.get(key)
  if (hit && Date.now() - hit.at < 24 * HOUR) return hit.v
  let out: CommonsImage[] = []
  try {
    const a = await fetchJson(`https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages&piprop=name&titles=${encodeURIComponent(articleTitle)}`)
    const name = Object.values<any>(a?.query?.pages ?? {})[0]?.pageimage
    if (typeof name === 'string' && name) {
      const c = await fetchJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=640&titles=${encodeURIComponent('File:' + name)}`)
      const img = imageFromInfo(Object.values<any>(c?.query?.pages ?? {})[0])
      if (img) out = [img]
    }
  } catch { /* no image is fine */ }
  imgCache.set(key, { at: Date.now(), v: out })
  return out
}
// The best article for this concept (same 0.75 filter as the source cards), then its image.
export async function conceptImages(query: string, context: SourceContext): Promise<CommonsImage[]> {
  const s = await findSources(query, 'basic', context)
  return s.topics[0] ? findImages(s.topics[0].title) : []
}
