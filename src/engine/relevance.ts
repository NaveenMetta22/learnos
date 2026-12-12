// Deterministic relevance of a source (Wikipedia article or OpenAlex paper) to one concept. Pure: shared by server and client.
// score = title*0.40 + extract*0.25 + subject*0.30 + citation(<=0.03, papers) - foreign(0.25 or 0.10) - level(<=0.05), clamped to 0..1.
//   title   : concept term vs candidate title: exact 1, all words 0.85 (0.92 if the page is the core of a longer concept name), some words 0.6 * fraction (stemmed, stop words dropped)
//   extract : TF-weighted coverage of the concept's words (weight 2) and the one-line's words (weight 1) in the extract/abstract
//   subject : course subject/field words in title (1) or extract (0.6..1); none found: 0.4 (unknown), or 0 if the page declares another field
//   foreign : page says "In <field>," or "(<field>)" and that field shares no word with the subject or concept (0.25 if no subject word at all)
//   level   : small penalty for technical text on school stages, applied only when an easier candidate exists (rankRelevant)
// Disambiguation pages score 0. Only candidates >= THRESHOLD are shown or given to the lesson writer.
import { subjectWords } from './sourceq.ts'

export const THRESHOLD = 0.75
export interface ConceptRef { title: string; term?: string; oneLine?: string }
export interface CourseCtx { courseTitle?: string; subject?: string; field?: string; level?: string }
export interface Candidate { title: string; extract: string; type: 'wikipedia' | 'paper' | 'book'; year?: number | null; cited?: number }
export interface Relevance { score: number; reasons: string[] }

const STOP = new Set('a an the of to in on for and or with from about into is are was be as at by its it this that these those how what why when introduction intro basics basic fundamentals fundamental principles principle overview understanding learn learning class grade course level s'.split(' '))
const stem = (w: string): string => {
  let s = w
  if (s.length > 4 && s.endsWith('ies')) s = s.slice(0, -3) + 'y'
  else if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3)
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2)
  else if (s.length > 5 && s.endsWith('er')) s = s.slice(0, -2)
  else if (s.length > 4 && /(ss|x|ch|sh)es$/.test(s)) s = s.slice(0, -2)
  else if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1)
  return s.length > 3 && s.endsWith('e') ? s.slice(0, -1) : s
}
const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a))) || (a.slice(0, 6) === b.slice(0, 6) && a.length >= 6 && b.length >= 6)
const toks = (t: string): string[] => (t.toLowerCase().replace(/['’]s\b/g, '').match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)).map(stem)
// Shared with cites.ts (grounding checks): the same word stemming and fuzzy equality.
export const stemTokens = toks
export const sameStem = same
const uniq = (a: string[]) => [...new Set(a)]
const count = (words: string[], k: string) => words.reduce((n, w) => n + (same(w, k) ? 1 : 0), 0)

const FOREIGN_LEAD = /^(?:in|within)\s+(?:the\s+)?(?:field of\s+)?([a-z][a-z\- ]{2,40}?)\s*[,:]/i
const DISAMBIG = /\b(?:may|can|might|could)\s+(?:also\s+)?refer\s+to\b|\(disambiguation\)/i
const SCHOOL = /\b(class|grade|std|standard|year|primary|secondary|school|elementary|middle|junior|beginner)\b|^\s*\d{1,2}\s*$/i
const clamp = (n: number) => Math.max(0, Math.min(1, n))

// 0..1: how heavy the wording is (long words); papers count as heavier.
export const technicality = (c: Candidate): number => {
  const w = c.extract.toLowerCase().match(/[a-z]+/g) ?? []
  const avg = w.length ? w.reduce((n, x) => n + x.length, 0) / w.length : 0
  return clamp((avg - 5) / 1.5 + (c.type === 'paper' ? 0.3 : 0))
}

export function scoreCandidate(concept: ConceptRef, ctx: CourseCtx, c: Candidate, opts: { easierExists?: boolean } = {}): Relevance {
  if (DISAMBIG.test(c.title) || DISAMBIG.test(c.extract.slice(0, 120))) return { score: 0, reasons: ['Disambiguation page, not one topic'] }
  const reasons: string[] = []
  const cStems = uniq([...toks(concept.title), ...toks(concept.term ?? '')])
  const tTitle = toks(c.title.replace(/\([^)]*\)/g, ' '))
  const tFull = toks(c.title)
  const ex = toks(c.extract)

  // (a) title
  const cores = [concept.title, concept.term].filter((x): x is string => !!x).map(toks).filter((a) => a.length)
  const exact = cores.some((k) => tTitle.length > 0 && k.every((w) => tTitle.some((t) => same(t, w))) && tTitle.every((t) => k.some((w) => same(t, w))))
  const hitW = cStems.filter((w) => tFull.some((t) => same(t, w))).length
  const inside = tTitle.length >= 2 && tTitle.every((t) => cStems.some((w) => same(t, w))) // the page is the core of a longer concept name
  const title = cStems.length === 0 ? 0 : exact ? 1 : inside ? 0.92 : hitW === cStems.length ? 0.85 : 0.6 * (hitW / cStems.length)
  if (exact) reasons.push('Title is this idea')
  else if (title >= 0.85) reasons.push('Title has all its words')
  else if (title > 0) reasons.push('Title shares some words')

  // (b) extract coverage, TF weighted (2 mentions saturate a word); concept words carry 75%, the one-line's words 25%
  const lineStems = uniq(toks(concept.oneLine ?? '')).filter((w) => !cStems.some((k) => same(k, w)))
  const cov = (ks: string[]) => (ks.length ? ks.reduce((n, k) => n + Math.min(1, Math.log(1 + count(ex, k)) / Math.log(3)), 0) / ks.length : 0)
  const extract = lineStems.length ? 0.75 * cov(cStems) + 0.25 * cov(lineStems) : cov(cStems)
  if (extract >= 0.5) reasons.push('Text covers the concept')

  // (c) subject
  const raw = subjectWords(ctx.courseTitle, ctx.subject, ctx.field)
  const sub = uniq(raw.flatMap(toks))
  const inTitle = sub.filter((w) => tFull.some((t) => same(t, w)))
  const hits = sub.filter((w) => ex.some((t) => same(t, w)) || inTitle.includes(w))
  const phrases = [FOREIGN_LEAD.exec(c.extract.slice(0, 120))?.[1], /\(([^)]+)\)\s*$/.exec(c.title)?.[1]].filter((x): x is string => !!x)
  const known = [...sub, ...cStems]
  const foreign = phrases.find((p) => toks(p).length > 0 && !toks(p).some((w) => known.some((k) => same(k, w))))
  const subject = hits.length === 0 ? (foreign ? 0 : 0.4) : inTitle.length ? 1 : 0.6 + 0.4 * Math.min(1, hits.length / 2)
  if (hits.length) reasons.push(`About ${raw.find((r) => toks(r).some((t) => same(t, hits[0]))) ?? hits[0]}`)
  else if (sub.length) reasons.push('Subject not mentioned')
  let penalty = 0
  if (foreign) { penalty += hits.length ? 0.1 : 0.25; reasons.push(`Looks like another field (${foreign.toLowerCase()})`) }

  // (d) level fit, small
  if (opts.easierExists && SCHOOL.test(ctx.level ?? '')) penalty += 0.05 * technicality(c)
  // (e) papers: citations break ties only
  const cite = c.type === 'paper' ? 0.03 * clamp(Math.log10(1 + (c.cited ?? 0)) / 3) : 0
  if (cite >= 0.02) reasons.push(`Cited ${c.cited} times`)

  const score = clamp(0.4 * title + 0.25 * extract + 0.3 * subject + cite - penalty)
  return { score: Math.round(score * 100) / 100, reasons }
}

// One short phrase for the UI.
export const why = (r: Relevance): string => r.reasons.slice(0, 2).join(', ')

// Score a list (one type), keep >= THRESHOLD, best first. "Easier exists": some other candidate is clearly plainer.
export function rankRelevant<T extends { title: string; year?: number | null; cited?: number }>(
  items: T[], text: (t: T) => string, type: Candidate['type'], concept: ConceptRef, ctx: CourseCtx,
): (T & { relevance: Relevance })[] {
  const cands = items.map((t) => ({ title: t.title, extract: text(t), type, year: t.year, cited: t.cited }))
  const tech = cands.map(technicality)
  return items
    .map((t, i) => ({ ...t, relevance: scoreCandidate(concept, ctx, cands[i], { easierExists: tech.some((x) => x < tech[i] - 0.15) }) }))
    .filter((t) => t.relevance.score >= THRESHOLD)
    .sort((a, b) => b.relevance.score - a.relevance.score)
}
