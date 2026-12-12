// Finds candidate course pages (module handbook, syllabus, learning outcomes) for the learner to confirm. Never auto-confirmed.
// The search function is the learner's own search key (injected). Pages are read through the existing safe reader (robots + SSRF), injected too.
import { firstSentence, tidy } from './licence.ts'
import type { Source } from './types.ts'
import { stemTokens, sameStem } from '../../src/engine/relevance.ts'

export interface CourseInput { institution?: string; code?: string; title?: string; topic?: string }
export interface Hit { title: string; url: string; snippet: string }
export interface ReadPage { url: string; title: string; text: string }
export interface CourseDeps {
  search: (query: string) => Promise<Hit[]>
  read: (url: string) => Promise<ReadPage>
  now?: () => number
  maxPages?: number
}
export interface CoursePageCandidate { source: Source; confirmed: false; query: string; why: string }

export function courseQueries(i: CourseInput): string[] {
  const subject = (i.title ?? i.topic ?? '').trim()
  const out: string[] = []
  if (i.institution && i.code) out.push(`${i.institution} ${i.code} module handbook`)
  else if (i.institution && subject) out.push(`${i.institution} ${subject} module handbook`)
  if (subject) out.push(`${subject} syllabus learning outcomes`)
  return out.map((q) => q.replace(/\s+/g, ' ').trim().slice(0, 160))
}

const OUTCOME = /\b(learning outcomes?|objectives?|syllabus|module (?:handbook|description)|course description|topics covered)\b/i
export async function findCoursePages(input: CourseInput, deps: CourseDeps): Promise<CoursePageCandidate[]> {
  const day = new Date((deps.now ?? Date.now)()).toISOString().slice(0, 10)
  const want = stemTokens([input.code, input.title ?? input.topic].filter(Boolean).join(' '))
  const out: CoursePageCandidate[] = []
  const seen = new Set<string>()
  let reads = 0
  for (const query of courseQueries(input)) {
    let hits: Hit[] = []
    try { hits = await deps.search(query) } catch { continue }
    for (const h of hits) {
      if (reads >= (deps.maxPages ?? 3)) return out
      let u: URL
      try { u = new URL(h.url) } catch { continue }
      if (u.protocol !== 'https:' || seen.has(u.host + u.pathname)) continue
      seen.add(u.host + u.pathname)
      reads++
      let page: ReadPage
      try { page = await deps.read(h.url) } catch { continue }
      const words = stemTokens(page.title + ' ' + page.text.slice(0, 4000))
      const hit = want.filter((w) => words.some((x) => sameStem(x, w))).length
      if (!want.length || hit / want.length < 0.5 || !OUTCOME.test(page.text)) continue // a page that does not look like this course is not offered
      const sentences = page.text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/)
      const line = sentences.find((s) => /\b(learning outcomes?|objectives?)\b/i.test(s)) ?? sentences.find((s) => OUTCOME.test(s)) ?? sentences[0] ?? ''
      out.push({
        confirmed: false, query, why: `Mentions ${hit} of ${want.length} words of the course name`,
        source: { id: '', key: `web:${u.host}${u.pathname}`, provider: 'web', kind: 'course-page', title: tidy(page.title || h.title, 200), authors: [], url: page.url || h.url, licence: { code: 'unknown' }, extract: tidy(firstSentence(line), 300), score: 0, fetched: day },
      })
    }
  }
  return out
}
