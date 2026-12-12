import type { Evidence } from '../types.ts'
import { masteryProb } from './mastery.ts'

// The 3-strike breaker: three first-try misses among the last four answers on the step being worked means the shaky part is probably
// underneath. Then the weakest prerequisite (lowest knowledge estimate) is offered first. With no prerequisite it never fires.
// Nothing here resets any counter: the step's own answers stay exactly as they are.
export function breakerTarget(all: Evidence[], conceptId: string, rung: number, prereqs: string[]): string | null {
  if (prereqs.length === 0) return null
  const last = all.filter((e) => e.conceptId === conceptId && e.rung === rung).sort((a, b) => a.at - b.at).slice(-4)
  if (last.filter((e) => !e.correct).length < 3) return null
  let best = prereqs[0], low = masteryProb(all, best)
  for (const id of prereqs.slice(1)) {
    const p = masteryProb(all, id)
    if (p < low) { best = id; low = p }
  }
  return best
}
