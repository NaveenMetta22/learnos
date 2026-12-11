// "From your guess": the learner's short guess is first matched against the lesson's stored misconceptions by word overlap (no model call).
export const MAX_GUESS = 300
const STOP = new Set(['that', 'this', 'with', 'from', 'have', 'because', 'about', 'would', 'could', 'should', 'there', 'their', 'they', 'them', 'then', 'than', 'what', 'when', 'which', 'while', 'will', 'your', 'just', 'more', 'most', 'some', 'very', 'into', 'only', 'also', 'does', 'doesnt', 'dont', 'think', 'maybe', 'probably', 'always', 'never', 'is', 'are', 'the', 'and'])
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '')
export const wordsOf = (t: string): Set<string> => new Set((t.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)).map(stem).filter((w) => w.length >= 3))

export const cleanGuess = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, MAX_GUESS)

export interface Miscon { wrong: string; fix: string }
// The stored misconception whose wording the guess overlaps most, or null. Needs two shared words (one when the guess is a single idea word) and
// at least 40% of the shorter side, so a guess is not matched on one common word.
export function matchMisconception(guess: string, list: Miscon[]): { m: Miscon; score: number } | null {
  const g = wordsOf(guess)
  if (g.size === 0) return null
  let best: { m: Miscon; score: number } | null = null
  for (const m of list) {
    if (!m?.wrong || !m?.fix) continue
    const w = wordsOf(`${m.wrong}`)
    if (w.size === 0) continue
    let shared = 0
    for (const x of g) if (w.has(x)) shared++
    const need = g.size === 1 ? 1 : 2
    const score = shared / Math.min(g.size, w.size)
    if (shared >= need && score >= 0.4 && (!best || score > best.score)) best = { m, score }
  }
  return best
}

export const SAVER_LINE = 'Compare your guess with the explanation below: which parts match, and which are different?'
export function bridgeFromPack(guess: string, list: Miscon[]): { text: string; wrong: string } | null {
  const hit = matchMisconception(guess, list)
  return hit ? { text: `A common idea like yours: ${hit.m.wrong} ${hit.m.fix}`, wrong: hit.m.wrong } : null
}
