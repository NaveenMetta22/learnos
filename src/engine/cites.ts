// Source markers in lesson text and the checks that keep them honest. Pure, client-safe.
// The writer may cite a source as [S1] or [S1,S3]. A marker only counts if the source exists and its extract shares the part's key words.
import type { Rung } from '../types.ts'
import { stemTokens, sameStem } from './relevance.ts'
import { splitParts as splitBold } from './richparts.ts'

export interface CiteMark { ids: string[]; start: number; end: number }
const MARK = /\[(S\d{1,3}(?:\s*,\s*S\d{1,3})*)\]/g

export function parseCites(text: string): CiteMark[] {
  const out: CiteMark[] = []
  for (const m of text.matchAll(MARK)) out.push({ ids: m[1].split(/\s*,\s*/), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length })
  return out
}
// Drops ids that are not in the pack (e.g. [S99]); keeps order, removes repeats.
export function validIds(ids: string[], known: (string | { id: string })[]): string[] {
  const set = new Set(known.map((k) => (typeof k === 'string' ? k : k.id)))
  return [...new Set(ids)].filter((i) => set.has(i))
}
export const stripCites = (text: string): string => text.replace(/[ \t]*\[S\d{1,3}(?:\s*,\s*S\d{1,3})*\]/g, '').replace(/[ \t]+([.,;:!?])/g, '$1')
export const citedIds = (text: string): string[] => [...new Set(parseCites(text).flatMap((c) => c.ids))]

export interface RungPart { part: string; kind: 'e' | 'w' | 'k' | 'f' | 'x'; text: string }
// Parts of one rung with ids like r2.e3 (explanation part 3), r2.w0 (worked), r2.k1 (formula), r2.f0 (figure), r2.x (example).
export function splitParts(rung: Rung): RungPart[] {
  const r = `r${rung.rung}`
  const out: RungPart[] = []
  splitBold(rung.explanation ?? '').forEach((t, i) => out.push({ part: `${r}.e${i}`, kind: 'e', text: t }))
  ;(rung.worked ?? []).forEach((w, i) => out.push({ part: `${r}.w${i}`, kind: 'w', text: [w.problem, ...(w.steps ?? []).map((s) => `${s.do} ${s.why}`), w.answer].join(' ') }))
  const p = rung.practical
  if (p) {
    out.push({ part: `${r}.k0`, kind: 'k', text: `${p.formula} ${p.why ?? ''}` })
    if (p.derivation?.length) out.push({ part: `${r}.k1`, kind: 'k', text: p.derivation.join(' ') })
  }
  const figs = rung.figures?.length ? rung.figures : rung.figure ? [rung.figure] : []
  figs.forEach((f, i) => out.push({ part: `${r}.f${i}`, kind: 'f', text: `${f.title ?? ''} ${f.caption ?? ''}` }))
  if (rung.example) out.push({ part: `${r}.x`, kind: 'x', text: rung.example })
  return out.filter((x) => x.text.trim())
}

// Most frequent content stems of a text (markers removed), at most `max`, so long parts do not drown the overlap test.
export function keyStems(text: string, max = 24): string[] {
  const freq = new Map<string, number>()
  for (const w of stemTokens(stripCites(text))) if (w.length >= 3 && !/^\d+$/.test(w)) freq.set(w, (freq.get(w) ?? 0) + 1)
  return [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, max).map(([w]) => w)
}
export const SUPPORT_MIN = 0.25
export function overlap(part: string, extract: string): number {
  const ks = keyStems(part)
  if (!ks.length || !extract.trim()) return 0
  const ex = stemTokens(extract)
  return ks.filter((k) => ex.some((e) => sameStem(e, k))).length / ks.length
}
export const supports = (part: string, extract: string): boolean => overlap(part, extract) >= SUPPORT_MIN

export interface PackLike { parts: { part: string }[]; cites: { part: string; ids: string[]; score: number }[]; sources: { kind: string }[] }
const teaching = (p: string) => !/\.f\d+$/.test(p)
export function groundShare(pack: Pick<PackLike, 'parts' | 'cites'>): number {
  const t = pack.parts.filter((x) => teaching(x.part))
  if (!t.length) return 0
  const ok = new Set(pack.cites.filter((c) => c.ids.length > 0 && c.score >= SUPPORT_MIN).map((c) => c.part))
  return t.filter((x) => ok.has(x.part)).length / t.length
}
export const lowGrounding = (pack: PackLike): boolean =>
  groundShare(pack) < 0.5 && !pack.sources.some((s) => s.kind === 'textbook' || s.kind === 'oa-book')
