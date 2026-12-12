import type { ConceptPack, Course, Evidence } from '../types.ts'
import { fieldOf } from '../types.ts'
import { inProtection, rungPassed } from './depth.ts'

// A compact index of what the learner truly completed in OTHER courses, so a new course can link to it instead of re-teaching.
// Pure: src/profile.ts reads the database. Results come only from rungs the learner passed.
export interface LearnedEntry { course: string; concept: string; depth: number; results: string[]; assumes: string[]; testedOut?: true }
export interface LearnedInput { courses: Course[]; evidence: Evidence[]; packs: Map<string, ConceptPack>; testedOut: Set<string> }
export interface LearnedTarget { query?: string; field?: string; currentCourseId?: string }
export const LEARNED_CAPS = { entries: 8, result: 120, json: 2000, terms: 3, assumes: 2 }

const clip = (s: string, n = LEARNED_CAPS.result) => s.replace(/\s+/g, ' ').trim().slice(0, n)
const words = (t: string) => new Set((t.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 3).map((w) => w.slice(0, 6)))

export function buildLearned(input: LearnedInput, target: LearnedTarget): LearnedEntry[] {
  const want = words(target.query ?? '')
  const field = (target.field ?? '').toLowerCase()
  const byConcept = new Map<string, Evidence[]>()
  for (const e of input.evidence) byConcept.set(e.conceptId, [...(byConcept.get(e.conceptId) ?? []), e])
  const found: { e: LearnedEntry; same: boolean; hit: number; last: number }[] = []
  for (const c of input.courses) {
    if (c.id === target.currentCourseId) continue
    for (const k of c.concepts) {
      const ev = byConcept.get(k.id) ?? []
      const tested = input.testedOut.has(k.id) && !ev.some((x) => x.rung > 0)
      const passed = [0, 1, 2, 3, 4, 5, 6, 7].filter((r) => rungPassed(ev, k.id, r))
      const ok = tested || [0, 1, 2].every((r) => passed.includes(r))
      if (!ok || (!tested && inProtection(ev, k.id))) continue // struggle marker: inProtection (last two answers wrong)
      const e: LearnedEntry = { course: clip(c.title, 80), concept: clip(k.title, 80), depth: tested ? 0 : Math.max(...passed), results: [], assumes: [] }
      if (tested) e.testedOut = true
      else {
        const rungs = (input.packs.get(k.id)?.rungs ?? []).filter((r) => passed.includes(r.rung))
        for (const r of rungs) if (r.practical?.latex) e.results.push(clip((r.practical.derivation?.length ? 'derived: ' : '') + r.practical.latex))
        e.results.push(...rungs.flatMap((r) => r.terms ?? []).slice(0, LEARNED_CAPS.terms).map((t) => clip(`${t.term}: ${t.plain}`)))
        e.assumes = rungs.flatMap((r) => r.practical?.assumptions ?? []).slice(0, LEARNED_CAPS.assumes).map((a) => clip(a))
      }
      const w = words(`${k.title} ${e.results.join(' ')}`)
      let hit = 0
      for (const x of w) if (want.has(x)) hit++
      found.push({ e, same: !!field && fieldOf(c).toLowerCase() === field, hit, last: ev.reduce((m, x) => Math.max(m, x.at), 0) })
    }
  }
  found.sort((a, b) => Number(b.same) - Number(a.same) || b.hit - a.hit || b.last - a.last)
  const seen = new Set<string>()
  const out: LearnedEntry[] = []
  for (const { e } of found) {
    const key = e.concept.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (out.length >= LEARNED_CAPS.entries) break
    out.push(e)
  }
  while (out.length && JSON.stringify(out).length > LEARNED_CAPS.json) { // trim the longest tail first: results, then entries
    const last = out[out.length - 1]
    if (last.results.length) last.results.pop(); else if (last.assumes.length) last.assumes.pop(); else out.pop()
  }
  return out
}
