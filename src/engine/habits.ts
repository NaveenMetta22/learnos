import type { Evidence } from '../types.ts'

// Signals about HOW someone is working, never about how clever they are. Used to change the help given, not to score or block anyone.

// Clicking through hints or answering at random: the last answers were fast and wrong, or every one needed the strongest hint.
export function gaming(recent: Evidence[]): boolean {
  const last = [...recent].sort((a, b) => a.at - b.at).slice(-6)
  if (last.length < 4) return false
  const rushedWrong = last.filter((e) => !e.correct && (e.ms ?? Infinity) < 2500).length
  const hintSpam = last.filter((e) => e.hintsUsed >= 3).length
  return rushedWrong >= 3 || hintSpam >= 4
}

// How well felt confidence (1 unsure, 2 think so, 3 sure) matches results. Positive: overconfident. Negative: underconfident.
export function confidenceGap(all: Evidence[]): number | null {
  const rated = all.filter((e) => e.confidence)
  if (rated.length < 4) return null
  const conf = rated.reduce((n, e) => n + ((e.confidence! - 1) / 2), 0) / rated.length
  const acc = rated.filter((e) => e.correct).length / rated.length
  return Math.round((conf - acc) * 100) / 100
}

// Mixed practice: no two items from the same concept side by side when avoidable, keeping each concept's own order.
export function interleave<T extends { conceptId: string }>(items: T[]): T[] {
  const left = [...items]
  const out: T[] = []
  while (left.length) {
    const i = left.findIndex((x) => x.conceptId !== out[out.length - 1]?.conceptId)
    out.push(...left.splice(i < 0 ? 0 : i, 1))
  }
  return out
}

// Fewer hints offered as someone gets steadier: 3 at first, down to 1 once they have answered several in a row with little help.
export function hintsOffered(all: Evidence[], conceptId: string): number {
  const last = all.filter((e) => e.conceptId === conceptId).sort((a, b) => a.at - b.at).slice(-5)
  const steady = last.length >= 5 && last.every((e) => e.correct && e.hintsUsed <= 1)
  return steady ? 1 : last.length >= 3 && last.filter((e) => e.correct).length >= 3 ? 2 : 3
}
