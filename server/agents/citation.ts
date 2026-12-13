// Citation agent. Checks a paper against Crossref (the DOI registry), reads its place in the citation graph from OpenAlex,
// and writes a BibTeX entry. No language model is involved, so nothing here can be invented.

export interface CiteResult {
  verified: boolean // the DOI exists and its title matches the paper shown
  reason: string
  title: string
  authors: string[]
  year: number | null
  venue: string
  type: string
  citedBy: number
  references: number
  citing: { title: string; year: number | null; url: string }[] // a few recent works that cite it
  bibtex: string
  retracted: boolean // Crossref lists a retraction notice for this DOI; no BibTeX is given then
}

import { safeFetch } from './webreader.ts'

import { UA } from '../find/cache.ts'
async function getJson(url: string): Promise<any> {
  const r = await safeFetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(9000) })
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`)
  return r.json()
}

export const normDoi = (v: string): string | null => {
  const m = String(v).trim().match(/10\.\d{4,9}\/[^\s"<>]+/i)
  return m ? m[0].replace(/[.,;)]+$/, '').toLowerCase() : null
}

const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').split(/\s+/).filter((w) => w.length > 2))
// Share of the shorter title's words that appear in the other: tolerant of subtitles and punctuation.
export function titleMatch(a: string, b: string): number {
  const A = words(a), B = words(b)
  if (A.size < 2 || B.size < 2) return 0 // a one-word title can match too much
  let hit = 0
  for (const w of A) if (B.has(w)) hit++
  return hit / Math.max(A.size, B.size)
}

const bibKey = (authors: string[], year: number | null, title: string) => {
  const last = (authors[0] ?? 'anon').split(/\s+/).pop()!.replace(/[^A-Za-z]/g, '').toLowerCase() || 'anon'
  const first = title.toLowerCase().replace(/[^a-z ]+/g, ' ').split(/\s+/).find((w) => w.length > 3) ?? 'paper'
  return `${last}${year ?? ''}${first}`
}
const esc = (s: string) => s.replace(/[{}\\]/g, '').replace(/&/g, '\\&').replace(/%/g, '\\%')

export function toBibtex(r: { title: string; authors: string[]; year: number | null; venue: string; doi: string; type: string }): string {
  const kind = /book/.test(r.type) ? 'book' : /proceedings/.test(r.type) ? 'inproceedings' : 'article'
  const venueField = kind === 'inproceedings' ? 'booktitle' : kind === 'book' ? 'publisher' : 'journal'
  const lines = [`@${kind}{${bibKey(r.authors, r.year, r.title)},`, `  title = {${esc(r.title)}},`]
  if (r.authors.length) lines.push(`  author = {${r.authors.map(esc).join(' and ')}},`)
  if (r.venue) lines.push(`  ${venueField} = {${esc(r.venue)}},`)
  if (r.year) lines.push(`  year = {${r.year}},`)
  lines.push(`  doi = {${esc(r.doi)}},`, `  url = {https://doi.org/${encodeURI(r.doi).replace(/[{}%]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}}`, '}')
  return lines.join('\n')
}

export async function citePaper(doiIn: string, shownTitle: string): Promise<CiteResult> {
  const doi = normDoi(doiIn)
  if (!doi) throw new Error('That is not a DOI.')
  const cr = (await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`).catch((e: Error) => {
    if (/ 404$/.test(e.message)) return null
    throw new Error('Crossref could not be checked right now. Try again in a minute.')
  }))?.message
  if (!cr) {
    return { verified: false, reason: 'Crossref has no record of this DOI.', title: shownTitle, authors: [], year: null, venue: '', type: '', citedBy: 0, references: 0, citing: [], bibtex: '', retracted: false }
  }
  const title = String((cr.title ?? [])[0] ?? '')
  const authors = ((cr.author ?? []) as any[]).map((a) => [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean).slice(0, 12)
  const year: number | null = cr.issued?.['date-parts']?.[0]?.[0] ?? cr.published?.['date-parts']?.[0]?.[0] ?? null
  const venue = String((cr['container-title'] ?? [])[0] ?? '')
  const verified = titleMatch(title, shownTitle) >= 0.6 // no title to compare means not verified
  // the one extra Crossref call, only on this click; not verified live. A failure counts as not retracted (the check is best effort).
  const retracted = ((await getJson(`https://api.crossref.org/works?filter=updates:${encodeURIComponent(doi)},update-type:retraction&rows=0`).catch(() => null))?.message?.['total-results'] ?? 0) > 0
  // citation graph from OpenAlex (best effort)
  let citing: CiteResult['citing'] = []
  try {
    const w = await getJson(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}?select=id`)
    const id = String(w.id ?? '').split('/').pop()
    if (id) {
      const c = await getJson(`https://api.openalex.org/works?filter=cites:${id}&sort=publication_date:desc&per-page=3&select=title,publication_year,doi,id`)
      citing = ((c.results ?? []) as any[]).map((x) => ({ title: String(x.title ?? 'Untitled').slice(0, 160), year: typeof x.publication_year === 'number' ? x.publication_year : null, url: String(x.doi ?? x.id) }))
    }
  } catch {
    /* the graph is optional */
  }
  return {
    verified,
    reason: retracted ? 'Crossref lists a retraction notice for this paper.' : verified ? 'The DOI exists in Crossref and the title matches.' : `The DOI exists, but its title ("${title.slice(0, 80)}") does not match the paper shown. Check before citing.`,
    title: title || shownTitle,
    authors,
    year,
    venue,
    type: String(cr.type ?? ''),
    citedBy: Number(cr['is-referenced-by-count'] ?? 0),
    references: Number(cr['references-count'] ?? 0),
    citing,
    bibtex: retracted ? '' : toBibtex({ title: title || shownTitle, authors, year, venue, doi, type: String(cr.type ?? '') }),
    retracted,
  }
}
