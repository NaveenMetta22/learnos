import { SAMEQ_SYSTEM } from './prompts.ts'
// "More questions" must not repeat the same pattern. The model is told a new angle, and code drops any question too close to one already asked.
const STOP = new Set('the and that this with what which when from your you are for how why does did into than then they them have has was were not can its our one two out per each'.split(' '))
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w))
const stem = (w: string) => w.slice(0, 5)

export const openingOf = (q: string) => words(q).slice(0, 3).map(stem).join(' ')

// Two questions are "the same pattern" when they share most key words, or start with the same first three key words.
export function tooClose(a: string, b: string): boolean {
  const A = new Set(words(a).map(stem)), B = new Set(words(b).map(stem))
  if (!A.size || !B.size) return false
  if (openingOf(a) && openingOf(a) === openingOf(b)) return true
  let both = 0
  for (const w of A) if (B.has(w)) both++
  return both / Math.min(A.size, B.size) >= 0.6
}

export function dedupeItems<T extends { prompt?: unknown }>(items: T[], asked: string[]): { kept: T[]; dropped: string[] } {
  const seen = [...asked], kept: T[] = [], dropped: string[] = []
  for (const it of items) {
    const p = String(it?.prompt ?? '')
    if (p && seen.some((s) => tooClose(p, s))) dropped.push(p)
    else { kept.push(it); seen.push(p) }
  }
  return { kept, dropped }
}

// Second layer: ask a model whether new questions repeat an old one in MEANING. Any failure keeps the items as they are; every item judged a repeat is dropped.
export async function dropRepeatsByMeaning<T extends { prompt?: unknown }>(items: T[], asked: string[], judge: (system: string, user: string) => Promise<any>): Promise<T[]> {
  if (!items.length) return items
  try {
    const r = await judge(SAMEQ_SYSTEM, JSON.stringify({ asked, candidates: items.map((i) => String(i?.prompt ?? '')) }))
    if (!Array.isArray(r?.repeats)) return items
    const bad = new Set(r.repeats.filter((n: unknown) => Number.isInteger(n)))
    return items.filter((_, i) => !bad.has(i)) // may be empty: only called when earlier prompts exist, and a known repeat must not come back
  } catch { return items }
}

// The 'more questions' retry replaces the first answer only if it covers every requested rung with at least as many items.
export const acceptRetry = (raw: any[], again: any[]): boolean =>
  raw.every((r) => { const a = again.find((x) => x?.rung === r.rung); return !!a && (a.items?.length ?? 0) >= (r.items?.length ?? 0) })
