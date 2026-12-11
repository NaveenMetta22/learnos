import type { Evidence } from '../types.ts'

// Bayesian knowledge tracing: the probability a learner knows a concept, updated answer by answer with allowances for lucky guesses
// and careless slips. Shown to the learner and used to choose what to practise; it never opens or closes a level (depth.ts does that).
const P_INIT = 0.2, P_LEARN = 0.15, P_SLIP = 0.1
const guessOf = (e: Evidence) => (e.kind === 'why' ? 0.1 : 0.25) // free-text and numeric answers are harder to guess than a four-way choice

export function masteryProb(all: Evidence[], conceptId: string): number {
  const ev = all.filter((e) => e.conceptId === conceptId).sort((a, b) => a.at - b.at)
  let p = P_INIT
  for (const e of ev) {
    const g = guessOf(e)
    const weight = e.hintsUsed >= 2 ? 0.5 : 1 // a hinted success says less about what is known
    const post = e.correct
      ? (p * (1 - P_SLIP)) / (p * (1 - P_SLIP) + (1 - p) * g)
      : (p * P_SLIP) / (p * P_SLIP + (1 - p) * (1 - g))
    const updated = p + (post - p) * weight
    p = updated + (1 - updated) * P_LEARN
  }
  return Math.min(0.99, Math.max(0.01, p))
}
