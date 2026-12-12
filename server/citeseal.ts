// Source markers in a lesson the model wrote: read, checked and removed here, on the server.
// The writer may end a part with [S1] or [S1,S3]. A marker is kept as a "writer" cite only if the source exists and its extract shares the part's key words
// (src/engine/cites.ts supports()). Unknown ids are dropped. Markers never reach the client, and are gone before any leak or copy check runs.
// Also: a part that repeats 8 or more words in a row from a source extract is a COPIES_SOURCE defect (the repair step rewrites it in its own words).
import { parseCites, splitParts, stripCites, supports, overlap, validIds } from '../src/engine/cites.ts'
import { findCopied, normWords } from './find/copyext.ts'
import type { PartCite, Source } from './find/types.ts'
import type { Rung } from '../src/types.ts'

export interface Claim { rung: number; key: string; ids: string[] }
export type SourceDefect = { code: 'COPIES_SOURCE'; rung: number; idx?: number; reason: string; ref: string }

const HAS = /\[S\d{1,3}(?:\s*,\s*S\d{1,3})*\]/
const obj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const round2 = (n: number) => Math.round(n * 100) / 100
// A part is found again after other seal steps (a part added in front, a worked answer fixed) by its first words, not by its position.
const keyOf = (t: string) => normWords(stripCites(t)).slice(0, 12).join(' ')

// The rung as cites.splitParts reads it, made safe for raw model output. Figures are left out (they are never teaching text).
function asRung(r: any): Rung {
  const p = obj(r.practical) ? r.practical : null
  return {
    rung: typeof r.rung === 'number' ? r.rung : 0, label: '', predict: '', explanation: text(r.explanation), example: text(r.example), items: [],
    worked: (Array.isArray(r.worked) ? r.worked : []).filter(obj).map((w: any) => ({ problem: text(w.problem), steps: (Array.isArray(w.steps) ? w.steps : []).filter(obj).map((s: any) => ({ do: text(s.do), why: text(s.why) })), answer: text(w.answer), writeAs: '' })),
    ...(p ? { practical: { formula: text(p.formula) || text(p.latex), why: text(p.why), derivation: (Array.isArray(p.derivation) ? p.derivation : []).map(text), symbols: [], factors: [] } } : {}),
  } as unknown as Rung
}
const partsOf = (r: any) => splitParts(asRung(r))

function scrub(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return HAS.test(v) ? stripCites(v) : v
  if (depth > 12) return v
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = scrub(v[i], depth + 1); return v }
  if (obj(v)) { for (const k of Object.keys(v)) if (k !== 'cites' && k !== 'sources') v[k] = scrub(v[k], depth + 1); return v }
  return v
}

// Reads the writer's markers (ids that exist in `sources` only) and removes every marker from the lesson, in place.
export function takeMarkers(result: any, sources: Source[]): Claim[] {
  const claims: Claim[] = []
  for (const r of Array.isArray(result?.rungs) ? result.rungs : []) {
    if (!obj(r)) continue
    for (const p of partsOf(r)) {
      const ids = validIds(parseCites(p.text).flatMap((c) => c.ids), sources)
      if (ids.length) claims.push({ rung: typeof r.rung === 'number' ? r.rung : 0, key: keyOf(p.text), ids })
    }
  }
  scrub(result)
  return claims
}

// COPIES_SOURCE: 8 or more words in a row taken from an extract. Only explanation parts are looked at (the repair step rewrites those).
export function copyDefects(result: any, sources: Source[]): SourceDefect[] {
  const extracts = sources.map((s) => s.extract ?? '').filter(Boolean)
  if (!extracts.length) return []
  const out: SourceDefect[] = []
  for (const r of Array.isArray(result?.rungs) ? result.rungs : []) {
    if (!obj(r)) continue
    for (const p of partsOf(r)) {
      if (p.kind !== 'e') continue // the repair step can only rewrite explanation parts
      const hit = findCopied(p.text, extracts)[0]
      if (hit) out.push({ code: 'COPIES_SOURCE', rung: typeof r.rung === 'number' ? r.rung : 0, idx: Number(/\.e(\d+)$/.exec(p.part)?.[1]), reason: p.part, ref: hit.run.slice(0, 120) })
    }
  }
  return out
}

// Sets result.sources, result.cites (writer cites that are supported) and result.grounded on the lesson. Does nothing without sources.
export function finishSources(result: any, sources: Source[], claims: Claim[]): void {
  if (!result || !Array.isArray(result.rungs) || !sources.length) return
  const byId = new Map(sources.map((s) => [s.id, s]))
  const cites: PartCite[] = []
  let parts = 0
  for (const r of result.rungs) {
    if (!obj(r)) continue
    const no = typeof r.rung === 'number' ? r.rung : 0
    for (const p of partsOf(r)) {
      if (p.kind === 'f') continue
      parts++
      const k = keyOf(p.text)
      const ids = [...new Set(claims.filter((c) => c.rung === no && c.key === k).flatMap((c) => c.ids))]
      const ok = ids.map((id) => byId.get(id)).filter((s): s is Source => !!s && !!s.extract && supports(p.text, s.extract))
      if (ok.length) cites.push({ part: p.part, ids: ok.map((s) => s.id), how: 'writer', score: round2(Math.max(...ok.map((s) => overlap(p.text, s.extract!)))) })
    }
  }
  result.sources = sources
  result.cites = cites
  result.grounded = { parts, cited: cites.length }
}
