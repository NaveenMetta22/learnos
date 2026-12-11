// Review scheduling with the FSRS-4.5 memory model (open algorithm, default weights). A concept's memory has a stability S in days
// (how long until recall falls to 90%) and a difficulty D. Pure maths over the evidence log; it only schedules, it never unlocks anything.
const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755]
export type Grade = 1 | 2 | 3 | 4 // again, hard, good, easy
export interface Mem { s: number; d: number; at: number } // stability (days), difficulty 1..10, time of last review (ms)
const DAY = 24 * 3600 * 1000
const clampD = (d: number) => Math.min(10, Math.max(1, d))

export const retrievability = (m: Mem, now: number) => Math.pow(1 + (Math.max(0, now - m.at) / DAY) / (9 * m.s), -1)

export function first(g: Grade, at: number): Mem {
  return { s: Math.max(0.1, W[g - 1]), d: clampD(W[4] - W[5] * (g - 3)), at }
}

export function next(m: Mem, g: Grade, at: number): Mem {
  const r = retrievability(m, at)
  const d0 = W[4] - W[5] * (3 - 3) // difficulty of a "good" first review, the mean to revert to
  const d = clampD(W[7] * d0 + (1 - W[7]) * (m.d - W[6] * (g - 3)))
  if (g === 1) {
    const s = W[11] * Math.pow(m.d, -W[12]) * (Math.pow(m.s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r))
    return { s: Math.max(0.1, Math.min(s, m.s)), d, at }
  }
  const hard = g === 2 ? W[15] : 1
  const easy = g === 4 ? W[16] : 1
  const s = m.s * (1 + Math.exp(W[8]) * (11 - m.d) * Math.pow(m.s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy)
  return { s, d, at }
}

export interface Review { at: number; grade: Grade }
export function replay(reviews: Review[]): Mem | null {
  const rs = [...reviews].sort((a, b) => a.at - b.at)
  if (rs.length === 0) return null
  let m = first(rs[0].grade, rs[0].at)
  for (const r of rs.slice(1)) m = next(m, r.grade, r.at)
  return m
}

export const dueAt = (m: Mem) => m.at + m.s * DAY // when recall is predicted to reach 90%
