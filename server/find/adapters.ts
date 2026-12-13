// One adapter per open provider. Each takes injected fetchJson/fetchText (no network of its own) and returns Source[] with a licence mapping.
// Response shapes follow each provider's documentation (checked 2026-12); fixtures in __fixtures__ are written by hand from them.
// Results are untrusted text: tags and control characters are stripped and lengths capped. Keys are only ever placed in the request, never in errors or logs.
import { UA } from './cache.ts'
import { gateExtract, mapLicence, tidy } from './licence.ts'
import type { Adapter, AdapterEnv, Source, SourceKind } from './types.ts'
import { stemTokens, sameStem } from '../../src/engine/relevance.ts'

const q = encodeURIComponent
const H = { 'user-agent': UA }
const day = (env: AdapterEnv) => new Date((env.now ?? Date.now)()).toISOString().slice(0, 10)
const arr = <T = any>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : [])
const str = (x: unknown, n = 300) => tidy(String(x ?? ''), n)
const yearOf = (x: unknown): number | undefined => {
  const n = Number(String(x ?? '').slice(0, 4))
  return Number.isInteger(n) && n > 1000 && n < 3000 ? n : undefined
}
const httpUrl = (u: unknown): string | undefined => {
  try { const x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : undefined } catch { return undefined }
}
const cleanDoi = (d: unknown): string | undefined => {
  const m = /10\.\d{4,9}\/\S+/.exec(String(d ?? ''))
  return m ? m[0].toLowerCase() : undefined
}

interface Base { provider: string; nativeId: string; kind: SourceKind; title: string; authors?: string[]; year?: number; publisher?: string; url?: string; pdfUrl?: string; section?: string; licence: unknown; extract?: string; doi?: unknown; isbn?: unknown }
function mk(env: AdapterEnv, b: Base): Source | null {
  const url = httpUrl(b.url)
  const title = str(b.title, 200)
  if (!url || !title) return null
  const licence = mapLicence(b.licence)
  const s: Source = {
    id: '', key: `${b.provider}:${b.nativeId}`, provider: b.provider, kind: b.kind, title,
    authors: (b.authors ?? []).map((a) => str(a, 80)).filter(Boolean).slice(0, 4),
    url, licence, score: 0, fetched: day(env),
  }
  if (b.year) s.year = b.year
  if (b.publisher) s.publisher = str(b.publisher, 100)
  const pdf = httpUrl(b.pdfUrl)
  if (pdf) s.pdfUrl = pdf
  if (b.section) s.section = str(b.section, 120)
  const ex = gateExtract(licence.code, b.extract)
  if (ex) s.extract = ex
  const doi = cleanDoi(b.doi)
  if (doi) s.doi = doi
  const isbn = String(b.isbn ?? '').replace(/[^0-9Xx]/g, '')
  if (isbn.length === 10 || isbn.length === 13) s.isbn = isbn.toUpperCase()
  return s
}
const some = (l: (Source | null)[]) => l.filter((x): x is Source => !!x)

// ---- OpenAlex (data CC0, 5 req/s). abstract_inverted_index is rebuilt into text.
export const rebuildAbstract = (inv: unknown): string => {
  if (!inv || typeof inv !== 'object') return ''
  const words: string[] = []
  for (const [w, pos] of Object.entries(inv as Record<string, unknown>)) for (const p of arr<number>(pos)) if (Number.isInteger(p) && p >= 0 && p < 5000) words[p] = w
  return words.filter((w) => w !== undefined).join(' ')
}
async function openalexQuery(query: string, env: AdapterEnv, books: boolean): Promise<Source[]> {
  const key = env.keys?.openalex ? `&api_key=${q(env.keys.openalex)}` : ''
  const filter = books ? 'is_oa:true,is_retracted:false,type:book' : 'is_oa:true,is_retracted:false'
  const j = await env.fetchJson(`https://api.openalex.org/works?search=${q(query)}&filter=${filter}&per-page=${env.limit ?? 5}${key}`, { headers: H })
  return some(arr(j?.results).map((w) => {
    const loc = w.best_oa_location ?? {}
    return mk(env, {
      provider: 'openalex', nativeId: String(w.id ?? '').replace(/^.*\//, ''), kind: w.type === 'book' ? 'oa-book' : 'paper',
      title: w.display_name ?? w.title, authors: arr(w.authorships).map((a) => a?.author?.display_name),
      year: yearOf(w.publication_year), publisher: w.primary_location?.source?.host_organization_name,
      url: loc.landing_page_url ?? w.doi, pdfUrl: loc.pdf_url, licence: loc.license,
      extract: rebuildAbstract(w.abstract_inverted_index), doi: w.doi,
    })
  }))
}
export const openalex: Adapter = (query, env) => openalexQuery(query, env, false)
export const openalexBooks: Adapter = (query, env) => openalexQuery(query, env, true)

// ---- Open Textbook Library. Param is q. robots Crawl-delay 120: the finder calls this at most once per course and caches 7 days.
export const openTextbooks: Adapter = async (query, env) => {
  const j = await env.fetchJson(`https://open.umn.edu/opentextbooks/textbooks.json?q=${q(query)}`, { headers: H })
  return some(arr(j?.data ?? j).slice(0, env.limit ?? 5).map((b) => mk(env, {
    provider: 'opentextbooks', nativeId: String(b.id ?? ''), kind: 'textbook', title: b.title,
    authors: arr(b.contributors ?? b.authors).map((a) => (typeof a === 'string' ? a : a?.name ?? [a?.first_name, a?.last_name].filter(Boolean).join(' '))),
    year: yearOf(b.copyright_year ?? b.publish_date), publisher: typeof b.publisher === 'string' ? b.publisher : b.publisher?.name,
    url: b.url ?? (b.id ? `https://open.umn.edu/opentextbooks/textbooks/${b.id}` : undefined),
    licence: typeof b.license === 'string' ? b.license : b.license?.name ?? b.license?.url, extract: b.description,
  })))
}

// ---- OpenStax catalogue. The API's search parameter does not work: fetch the list (cached a week by the finder) and match locally.
// Catalogue only: link to the book page, text attribution (no logos).
export async function openstaxCatalogue(env: AdapterEnv): Promise<Source[]> {
  const j = await env.fetchJson('https://openstax.org/apps/cms/api/v2/pages/?type=books.Book&fields=title,license_name,license_url,description,book_state,publish_date&limit=100', { headers: H })
  return some(arr(j?.items).filter((b) => !b.book_state || b.book_state === 'live').map((b) => mk(env, {
    provider: 'openstax', nativeId: String(b.id ?? b.meta?.slug ?? ''), kind: 'textbook', title: b.title, authors: [], publisher: 'OpenStax',
    year: yearOf(b.publish_date), url: b.meta?.html_url ?? (b.meta?.slug ? `https://openstax.org/details/books/${b.meta.slug}` : undefined),
    licence: b.license_url ?? b.license_name, extract: b.description,
  })))
}
// Local match: every query word must appear (stemmed) in the title or description.
export function matchCatalogue(list: Source[], query: string): Source[] {
  const w = stemTokens(query)
  if (!w.length) return []
  return list.filter((s) => {
    const t = stemTokens(s.title)
    const d = stemTokens(s.extract ?? '')
    return w.every((x) => [...t, ...d].some((y) => sameStem(x, y)))
  })
}
export const openstax: Adapter = async (query, env) => matchCatalogue(await openstaxCatalogue(env), query).slice(0, env.limit ?? 5)

// ---- arXiv (Atom). Metadata is CC0; link to abstract pages only, never store or serve PDFs. One request at a time, >=3 s apart (limiter).
const xmlText = (s: string) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&')
const tag = (x: string, t: string) => { const m = new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(x); return m ? xmlText(m[1]) : '' }
export function parseAtom(xml: string): { id: string; title: string; summary: string; published: string; authors: string[] }[] {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => ({
    id: tag(m[1], 'id'), title: tag(m[1], 'title'), summary: tag(m[1], 'summary'), published: tag(m[1], 'published'),
    authors: [...m[1].matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>/g)].map((a) => xmlText(a[1])),
  }))
}
export const arxiv: Adapter = async (query, env) => {
  const xml = await env.fetchText(`http://export.arxiv.org/api/query?search_query=all:${q(query)}&start=0&max_results=${env.limit ?? 5}`, { headers: H })
  return some(parseAtom(xml).map((e) => {
    const id = e.id.replace(/^https?:\/\/arxiv\.org\/abs\//, '').replace(/v\d+$/, '')
    if (!/^[\w.\-/]+$/.test(id)) return null
    return mk(env, { provider: 'arxiv', nativeId: id, kind: 'paper', title: e.title, authors: e.authors, year: yearOf(e.published), url: `https://arxiv.org/abs/${id}`, licence: '', extract: e.summary, doi: `10.48550/arxiv.${id}` })
  }))
}

// ---- Crossref (public pool, 1 req/s for queries, no mailto).
export const crossref: Adapter = async (query, env) => {
  const j = await env.fetchJson(`https://api.crossref.org/works?query=${q(query)}&rows=${env.limit ?? 5}&select=DOI,title,author,issued,license,URL,publisher,abstract,type`, { headers: H })
  return some(arr(j?.message?.items).map((w) => {
    const lic = arr(w.license).find((l) => mapLicence(l?.URL).code !== 'unknown') ?? arr(w.license)[0]
    return mk(env, {
      provider: 'crossref', nativeId: String(w.DOI ?? ''), kind: /book|monograph/.test(String(w.type)) ? 'book-record' : 'paper',
      title: arr(w.title)[0], authors: arr(w.author).map((a) => [a?.given, a?.family].filter(Boolean).join(' ')),
      year: yearOf(arr(arr(w.issued?.['date-parts'])[0])[0]), publisher: w.publisher, url: w.URL ?? (w.DOI ? `https://doi.org/${w.DOI}` : undefined),
      licence: lic?.URL, extract: w.abstract, doi: w.DOI,
    })
  }))
}

// ---- DOAJ (2 req/s, CC0 metadata). Licence is the journal's.
export const doaj: Adapter = async (query, env) => {
  const j = await env.fetchJson(`https://doaj.org/api/search/articles/${q(query)}?pageSize=${env.limit ?? 5}`, { headers: H })
  return some(arr(j?.results).map((r) => {
    const b = r.bibjson ?? {}
    const full = arr(b.link).find((l) => l?.type === 'fulltext') ?? arr(b.link)[0]
    return mk(env, {
      provider: 'doaj', nativeId: String(r.id ?? ''), kind: 'paper', title: b.title, authors: arr(b.author).map((a) => a?.name),
      year: yearOf(b.year), publisher: b.journal?.publisher, url: full?.url ?? (r.id ? `https://doaj.org/article/${r.id}` : undefined),
      licence: arr(b.journal?.license)[0]?.type, extract: b.abstract, doi: arr(b.identifier).find((i) => i?.type === 'doi')?.id,
    })
  }))
}

// ---- Europe PMC. Per-article licence; brief quotes only.
export const europepmc: Adapter = async (query, env) => {
  const j = await env.fetchJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${q(query + ' OPEN_ACCESS:y')}&format=json&resultType=core&pageSize=${env.limit ?? 5}`, { headers: H })
  return some(arr(j?.resultList?.result).map((r) => mk(env, {
    provider: 'europepmc', nativeId: `${r.source}/${r.id}`, kind: 'paper', title: r.title, authors: String(r.authorString ?? '').replace(/\.$/, '').split(/,\s*/),
    year: yearOf(r.pubYear), publisher: r.journalInfo?.journal?.title, url: r.source && r.id ? `https://europepmc.org/article/${r.source}/${r.id}` : undefined,
    licence: r.license, extract: r.abstractText, doi: r.doi,
  })))
}

// ---- Open Library: metadata only, 1 req/s.
export const openlibrary: Adapter = async (query, env) => {
  const j = await env.fetchJson(`https://openlibrary.org/search.json?q=${q(query)}&limit=${env.limit ?? 5}&fields=key,title,author_name,first_publish_year,isbn,publisher`, { headers: H })
  return some(arr(j?.docs).map((d) => mk(env, {
    provider: 'openlibrary', nativeId: String(d.key ?? ''), kind: 'book-record', title: d.title, authors: arr(d.author_name), year: yearOf(d.first_publish_year),
    publisher: arr(d.publisher)[0], url: d.key ? `https://openlibrary.org${d.key}` : undefined, licence: '', isbn: arr(d.isbn)[0],
  })))
}

// ---- Wikibooks (CC BY-SA).
export const wikibooks: Adapter = async (query, env) => {
  const j = await env.fetchJson(`https://en.wikibooks.org/w/api.php?action=query&list=search&srsearch=${q(query)}&srlimit=${env.limit ?? 5}&format=json`, { headers: H })
  return some(arr(j?.query?.search).map((r) => {
    const title = String(r.title ?? '')
    return mk(env, {
      provider: 'wikibooks', nativeId: String(r.pageid ?? title), kind: 'oa-book', title: title.split('/')[0], section: title.includes('/') ? title.split('/').slice(1).join(' / ') : undefined,
      publisher: 'Wikibooks', url: `https://en.wikibooks.org/wiki/${q(title.replace(/ /g, '_')).replace(/%2F/g, '/')}`, licence: 'CC BY-SA', extract: r.snippet,
    })
  }))
}

// ---- CORE (optional, key required, 5 per 10 s, abstracts only).
export const core: Adapter = async (query, env) => {
  if (!env.keys?.core) return []
  const j = await env.fetchJson(`https://api.core.ac.uk/v3/search/works/?q=${q(query)}&limit=${env.limit ?? 5}`, { headers: { ...H, authorization: `Bearer ${env.keys.core}` } })
  return some(arr(j?.results).map((r) => mk(env, {
    provider: 'core', nativeId: String(r.id ?? ''), kind: 'paper', title: r.title, authors: arr(r.authors).map((a) => a?.name), year: yearOf(r.yearPublished),
    url: r.id ? `https://core.ac.uk/works/${r.id}` : undefined, licence: '', extract: r.abstract, doi: r.doi,
  })))
}

// ---- Learner-key providers: run only when a key was passed in.
export const springer: Adapter = async (query, env) => {
  if (!env.keys?.springer) return []
  const j = await env.fetchJson(`https://api.springernature.com/openaccess/json?q=${q(query)}&p=${env.limit ?? 5}&api_key=${q(env.keys.springer)}`, { headers: H })
  return some(arr(j?.records).map((r) => mk(env, {
    provider: 'springer', nativeId: String(r.doi ?? r.identifier ?? ''), kind: 'paper', title: r.title, authors: arr(r.creators).map((c) => c?.creator),
    year: yearOf(r.publicationDate), publisher: r.publisher, url: arr(r.url).find((u) => u?.format === 'html')?.value ?? (r.doi ? `https://doi.org/${r.doi}` : undefined),
    licence: '', extract: r.abstract, doi: r.doi,
  })))
}
const s2Licence = (l: unknown): string => {
  const m = /^cc-?by(-?nc)?(-?sa|-?nd)?$/i.exec(String(l ?? '').trim())
  return m ? `CC BY${m[1] ? '-NC' : ''}${m[2] ? '-' + m[2].replace('-', '').toUpperCase() : ''}` : ''
}
export const semanticScholar: Adapter = async (query, env) => {
  if (!env.keys?.semanticScholar) return []
  const j = await env.fetchJson(`https://api.semanticscholar.org/graph/v1/paper/search?query=${q(query)}&limit=${env.limit ?? 5}&fields=title,abstract,year,authors,externalIds,openAccessPdf,url`, { headers: { ...H, 'x-api-key': env.keys.semanticScholar } })
  return some(arr(j?.data).map((r) => mk(env, {
    provider: 'semanticscholar', nativeId: String(r.paperId ?? ''), kind: 'paper', title: r.title, authors: arr(r.authors).map((a) => a?.name), year: yearOf(r.year),
    url: r.url, pdfUrl: r.openAccessPdf?.url, licence: s2Licence(r.openAccessPdf?.license), extract: r.abstract, doi: r.externalIds?.DOI,
  })))
}
