// Matches lesson parts to fetched sources. A citation counts only when the source's extract shares the part's key words (cites.supports).
// Order: (1) the writer's own [S#] markers are kept only if supported, otherwise demoted; (2) uncited parts are scored against the extracts;
// (3) still uncovered: one extra finder query per rung from the uncovered terms (3 network rounds per lesson at most);
// (4) an optional judge must return a quote that is a verbatim (normalised) substring of the extract, else its answer is rejected.
// Source text is data. Markers are read only from the lesson's own text, never from an extract.
import { SUPPORT_MIN, keyStems, overlap, parseCites, stripCites, validIds } from '../../src/engine/cites.ts'
import { sameStem, stemTokens } from '../../src/engine/relevance.ts'
import { normWords } from './copyext.ts'
import { dedupe, dedupeKeys } from './finder.ts'
import type { PartCite, Source } from './types.ts'

export interface MatchPart { part: string; text: string }
export type Judge = (part: MatchPart, candidates: Source[]) => Promise<{ id: string; quote: string } | null>
export interface MatchDeps {
  findMore?: (query: string) => Promise<Source[]> // one network round per call
  judge?: Judge
  maxRounds?: number // default 3 per lesson
  minShared?: number // matched (not writer) cites need this many shared key stems, default 3
}
export interface MatchResult { cites: PartCite[]; sources: Source[]; rounds: number }

const round2 = (n: number) => Math.round(n * 100) / 100
export const shared = (part: string, extract: string): number => {
  const ex = stemTokens(extract)
  return keyStems(part).filter((k) => ex.some((e) => sameStem(e, k))).length
}
// Verbatim after normalisation (case, punctuation, spacing), and at least 3 words.
export function quoteInExtract(quote: string, extract: string): boolean {
  const q = normWords(quote)
  if (q.length < 3) return false
  return ` ${normWords(extract).join(' ')} `.includes(` ${q.join(' ')} `)
}

function bestFor(part: MatchPart, pool: Source[], minShared: number): { s: Source; ov: number }[] {
  const text = stripCites(part.text)
  return pool
    .filter((s) => s.extract)
    .map((s) => ({ s, ov: overlap(text, s.extract!) }))
    .filter((x) => x.ov >= SUPPORT_MIN && shared(text, x.s.extract!) >= minShared)
    .sort((a, b) => b.ov - a.ov)
}

// Up to 6 plain words from the part texts, chosen by key stem frequency.
export function uncoveredQuery(texts: string[]): string {
  const joined = stripCites(texts.join(' '))
  const stems = keyStems(joined, 6)
  const words = joined.toLowerCase().match(/[a-z]{4,}/g) ?? []
  return stems.map((st) => words.find((w) => sameStem(stemTokens(w)[0] ?? '', st))).filter((w): w is string => !!w).join(' ')
}

export async function matchParts(parts: MatchPart[], sources: Source[], deps: MatchDeps = {}): Promise<MatchResult> {
  const minShared = deps.minShared ?? 3
  const maxRounds = deps.maxRounds ?? 3
  let pool = sources.slice()
  const byPart = new Map<string, PartCite>()
  const writerBad = new Set<string>()

  // (1) writer cites
  for (const p of parts) {
    const ids = validIds(parseCites(p.text).flatMap((c) => c.ids), pool)
    const text = stripCites(p.text)
    const ok = ids.map((id) => pool.find((s) => s.id === id)!).filter((s) => s.extract && overlap(text, s.extract) >= SUPPORT_MIN)
    if (ok.length) byPart.set(p.part, { part: p.part, ids: ok.map((s) => s.id), how: 'writer', score: round2(Math.max(...ok.map((s) => overlap(text, s.extract!)))) })
    else if (parseCites(p.text).length) writerBad.add(p.part)
  }

  // (2)+(4) score the rest against the extracts, optionally confirmed by the judge
  const matchRest = async (list: MatchPart[]) => {
    for (const p of list) {
      if (byPart.has(p.part)) continue
      const cand = bestFor(p, pool, minShared).slice(0, 3)
      if (!cand.length) continue
      if (!deps.judge) { byPart.set(p.part, { part: p.part, ids: [cand[0].s.id], how: 'matched', score: round2(cand[0].ov) }); continue }
      let v: Awaited<ReturnType<Judge>> = null
      try { v = await deps.judge(p, cand.map((c) => c.s)) } catch { v = null }
      const hit = v && cand.find((c) => c.s.id === v!.id)
      if (hit && v && quoteInExtract(v.quote, hit.s.extract!)) byPart.set(p.part, { part: p.part, ids: [hit.s.id], how: 'matched', quote: v.quote.trim().slice(0, 300), score: round2(hit.ov) })
    }
  }
  await matchRest(parts)

  // (3) one extra query per rung from the uncovered terms
  let rounds = 0
  if (deps.findMore) {
    const rungs = [...new Set(parts.map((p) => p.part.split('.')[0]))]
    for (const r of rungs) {
      if (rounds >= maxRounds) break
      const left = parts.filter((p) => p.part.split('.')[0] === r && !byPart.has(p.part) && !/\.f\d+$/.test(p.part))
      if (!left.length) continue
      const query = uncoveredQuery(left.map((p) => p.text))
      if (!query) continue
      rounds++
      let more: Source[] = []
      try { more = await deps.findMore(query) } catch { more = [] }
      const have = new Set(pool.flatMap(dedupeKeys))
      const fresh = dedupe(more).filter((s) => !dedupeKeys(s).some((k) => have.has(k)))
      let n = pool.length
      const added = fresh.map((s) => ({ ...s, id: `S${++n}` }))
      pool = [...pool, ...added]
      await matchRest(left)
    }
  }

  const cites = parts.map((p) => byPart.get(p.part)).filter((c): c is PartCite => !!c)
  return { cites, sources: pool, rounds }
}
