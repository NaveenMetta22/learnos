// Keeping a lesson's sources and cites when lessons for later levels are merged in, and the one question asked when few parts could be matched.
import type { Ask, ConceptPack, PartCite, Source } from '../types.ts'
import { groundShare, lowGrounding, splitParts } from './cites.ts'

// Source ids are per lesson call (S1..). A later call's sources are added under new ids (same source = same key keeps its old id) and its cites follow, for the rungs that were kept.
export function mergeGrounding(old: ConceptPack, fresh: ConceptPack, rungs: number[]): Pick<ConceptPack, 'sources' | 'cites'> {
  const sources: Source[] = [...(old.sources ?? [])]
  const map = new Map<string, string>()
  for (const s of fresh.sources ?? []) {
    const same = sources.find((o) => o.key === s.key)
    if (same) { map.set(s.id, same.id); continue }
    const id = `S${sources.reduce((n, o) => Math.max(n, Number(o.id.slice(1)) || 0), 0) + 1}`
    sources.push({ ...s, id })
    map.set(s.id, id)
  }
  const have = new Set((old.cites ?? []).map((c) => c.part))
  const wanted = new Set(rungs.map((n) => `r${n}.`))
  const add: PartCite[] = (fresh.cites ?? []).filter((c) => !have.has(c.part) && [...wanted].some((w) => c.part.startsWith(w))).map((c) => ({ ...c, ids: c.ids.map((i) => map.get(i)).filter((i): i is string => !!i) })).filter((c) => c.ids.length)
  return { ...(sources.length ? { sources } : {}), cites: [...(old.cites ?? []), ...add] }
}

// Counts for the pack: teaching parts and how many have a cite.
export function groundedOf(pack: Pick<ConceptPack, 'rungs' | 'cites'>): { parts: number; cited: number } {
  const parts = pack.rungs.flatMap((r) => splitParts(r)).filter((x) => x.kind !== 'f').map((x) => x.part)
  const ok = new Set((pack.cites ?? []).filter((c) => c.ids.length > 0 && c.score >= 0.25).map((c) => c.part))
  return { parts: parts.length, cited: parts.filter((p) => ok.has(p)).length }
}

export const BOOK_ASK_ID = 'book'
// Non-blocking, raised in code (never by the model) when few parts could be matched and no book was found.
export function bookAsk(conceptId: string): Ask {
  return { id: BOOK_ASK_ID, ask: 'Do you have a course book or handout?', why: 'Few parts of this lesson could be matched to an open source. Name your book (or a chapter) and the next lessons will lean on it.', freeText: true, step: 'lesson', source: 'code', blocking: false, conceptId }
}
export function wantsBookAsk(pack: ConceptPack): boolean {
  if (!pack.grounded || !pack.matchedAt) return false // only lessons written with the finder, and only after matching has run
  const parts = pack.rungs.flatMap((r) => splitParts(r)).filter((x) => x.kind !== 'f').map((x) => ({ part: x.part }))
  if (!parts.length) return false
  return lowGrounding({ parts, cites: pack.cites ?? [], sources: pack.sources ?? [] }) && groundShare({ parts, cites: pack.cites ?? [] }) < 0.5
}
