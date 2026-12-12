// POST /api/match: after a lesson is shown, tie each teaching part to a real source. Pure logic; api.ts supplies the model call and the finder.
// A tie is kept only when the extract shares the part's key words AND (with a judge) the judge's quote is a verbatim piece of that extract. No match is better than a false match.
import { PART_RE, cleanCites, cleanSources } from '../src/engine/sourceclean.ts'
import { SUPPORT_MIN, overlap, stripCites } from '../src/engine/cites.ts'
import { matchParts, shared, type Judge, type MatchPart } from './find/match.ts'
import type { PartCite, Source } from './find/types.ts'

export const MAX_PARTS = 80
export const MAX_PART_CHARS = 1500
const BATCH = 10
const MAX_JUDGE_CALLS = 4

export function cleanParts(v: unknown): MatchPart[] {
  const out: MatchPart[] = []
  const seen = new Set<string>()
  for (const x of (Array.isArray(v) ? v : []).slice(0, MAX_PARTS)) {
    const part = String((x as any)?.part ?? ''), text = stripCites(String((x as any)?.text ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, MAX_PART_CHARS)
    if (!PART_RE.test(part) || /\.f\d+$/.test(part) || !text || seen.has(part)) continue
    seen.add(part)
    out.push({ part, text })
  }
  return out
}

export interface MatchIn {
  parts: unknown
  sources: unknown
  cites?: unknown
  findMore?: (query: string) => Promise<Source[]> // the finder, one network round per call
  ask?: (system: string, user: string) => Promise<any> // the cheap judge model; absent = key words only
  fence: (t: string, tag: string) => string
  system: string
  maxRounds: number
}
export interface MatchOut { cites: PartCite[]; sources: Source[]; grounded: { parts: number; cited: number } }

export async function runMatch(i: MatchIn): Promise<MatchOut> {
  const parts = cleanParts(i.parts)
  const sources = cleanSources(i.sources)
  const prior = cleanCites(i.cites, sources).filter((c) => c.how === 'writer') // the writer's own supported cites stay as they are
  const kept = new Set(prior.map((c) => c.part))
  const todo = parts.filter((p) => !kept.has(p.part))

  // Judge: candidates are the sources that already pass the key-word test; a verdict is checked against the extract by matchParts.
  const cand = (p: MatchPart, pool: Source[]) => pool.filter((s) => s.extract && overlap(p.text, s.extract) >= SUPPORT_MIN && shared(p.text, s.extract) >= 3).sort((a, b) => overlap(p.text, b.extract!) - overlap(p.text, a.extract!)).slice(0, 3)
  let calls = 0
  const verdicts = new Map<string, { id: string; quote: string } | null>()
  const batch = async (items: { p: MatchPart; c: Source[] }[]) => {
    calls++
    const user = '<<<PARTS\n' + i.fence(JSON.stringify(items.map(({ p, c }) => ({ part: p.part, text: p.text.slice(0, 500), candidates: c.map((s) => ({ id: s.id, extract: s.extract })) }))), 'PARTS') + '\nPARTS>>>'
    const r = await i.ask!(i.system, user)
    const list: any[] = Array.isArray(r?.results) ? r.results : []
    for (const { p } of items) {
      const v = list.find((x) => x && x.part === p.part)
      verdicts.set(p.part, v && typeof v.id === 'string' && typeof v.quote === 'string' ? { id: v.id, quote: v.quote } : null)
    }
  }
  let judge: Judge | undefined
  if (i.ask && todo.length) {
    try {
      const first = todo.map((p) => ({ p, c: cand(p, sources) })).filter((x) => x.c.length)
      for (let k = 0; k < first.length && calls < MAX_JUDGE_CALLS - 1; k += BATCH) await batch(first.slice(k, k + BATCH))
      judge = async (part, cs) => {
        if (!verdicts.has(part.part) && calls < MAX_JUDGE_CALLS) { try { await batch([{ p: part, c: cs }]) } catch { verdicts.set(part.part, null) } }
        return verdicts.get(part.part) ?? null
      }
    } catch { judge = undefined } // the judge is optional: without it the key-word test alone decides
  }

  const res = await matchParts(todo, sources, { findMore: i.findMore, judge, maxRounds: i.maxRounds, minShared: 3 })
  const ids = new Set(res.sources.map((s) => s.id))
  const cites = [...prior, ...res.cites].filter((c) => c.ids.every((x) => ids.has(x)))
  const ok = new Set(cites.filter((c) => c.ids.length > 0 && c.score >= SUPPORT_MIN).map((c) => c.part))
  return { cites, sources: res.sources, grounded: { parts: parts.length, cited: parts.filter((p) => ok.has(p.part)).length } }
}
