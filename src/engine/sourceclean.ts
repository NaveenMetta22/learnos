// Sources and cites as they cross the wire (server reply, saved lesson, /api/match input). Anything unknown is dropped, text is clipped, links must be https.
import type { LicenceCode, PartCite, Source, SourceKind } from '../types.ts'

const KINDS: SourceKind[] = ['textbook', 'oa-book', 'paper', 'course-page', 'encyclopedia', 'book-record']
const LICENCES: LicenceCode[] = ['CC0', 'PD', 'CC BY', 'CC BY-SA', 'CC BY-NC', 'CC BY-NC-SA', 'CC BY-ND', 'publisher', 'unknown']
const s = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '')
const https = (v: unknown, n = 500) => { const t = s(v, n); return /^https:\/\/[^\s]+$/i.test(t) ? t : '' }
export const PART_RE = /^r\d\.[ewkfx]\d*$/

export function cleanSource(v: unknown): Source | null {
  if (!v || typeof v !== 'object') return null
  const x = v as Record<string, any>
  const id = s(x.id, 8)
  const kind = KINDS.find((k) => k === x.kind)
  const title = s(x.title, 200)
  if (!/^S\d{1,3}$/.test(id) || !kind || !title) return null
  const provider = s(x.provider, 60)
  const local = provider === 'your files'
  const url = https(x.url)
  if (!url && !local) return null // only a learner's own file may have no link
  const code = LICENCES.find((c) => c === x.licence?.code) ?? 'unknown'
  const year = Number.isInteger(x.year) && x.year > 1000 && x.year < 3000 ? (x.year as number) : undefined
  const lurl = https(x.licence?.url, 300)
  const tier = Number.isInteger(x.tier) && x.tier >= 1 && x.tier <= 4 ? (x.tier as number) : undefined
  const badge = typeof x.badge === 'string' && x.badge.length <= 30 && !/[<>&]/.test(x.badge) ? s(x.badge, 30) : ''
  return {
    ...(tier ? { tier } : {}), ...(badge ? { badge } : {}),
    id, key: s(x.key, 200) || `${provider}:${id}`, provider, kind, title,
    authors: (Array.isArray(x.authors) ? x.authors : []).slice(0, 6).map((a: unknown) => s(a, 80)).filter(Boolean),
    ...(year ? { year } : {}), ...(s(x.publisher, 80) ? { publisher: s(x.publisher, 80) } : {}), url,
    ...(https(x.pdfUrl) ? { pdfUrl: https(x.pdfUrl) } : {}), ...(s(x.section, 80) ? { section: s(x.section, 80) } : {}),
    licence: { code, ...(lurl ? { url: lurl } : {}) },
    ...(s(x.extract, 600) ? { extract: s(x.extract, 600) } : {}),
    score: typeof x.score === 'number' && Number.isFinite(x.score) ? Math.min(1, Math.max(0, x.score)) : 0,
    fetched: /^\d{4}-\d{2}-\d{2}$/.test(String(x.fetched)) ? String(x.fetched) : '',
    ...(s(x.doi, 100) ? { doi: s(x.doi, 100) } : {}), ...(s(x.isbn, 30) ? { isbn: s(x.isbn, 30) } : {}),
  }
}
export const cleanSources = (v: unknown, max = 12): Source[] => (Array.isArray(v) ? v : []).slice(0, max).map(cleanSource).filter((x): x is Source => !!x)

// Cites that point at a part id and at sources that exist.
export function cleanCites(v: unknown, sources: Source[], max = 120): PartCite[] {
  const have = new Set(sources.map((x) => x.id))
  const out: PartCite[] = []
  for (const c of (Array.isArray(v) ? v : []).slice(0, max)) {
    if (!c || typeof c !== 'object' || !PART_RE.test(String((c as any).part))) continue
    const ids = [...new Set((Array.isArray((c as any).ids) ? (c as any).ids : []).filter((i: unknown): i is string => typeof i === 'string' && have.has(i)))] as string[]
    if (!ids.length) continue
    const score = Number((c as any).score)
    out.push({ part: (c as any).part, ids: ids.slice(0, 4), how: (c as any).how === 'matched' ? 'matched' : 'writer', ...(s((c as any).quote, 300) ? { quote: s((c as any).quote, 300) } : {}), score: Number.isFinite(score) ? Math.min(1, Math.max(0, Math.round(score * 100) / 100)) : 0 })
  }
  return out
}
