// Zero-reveal guard: the playground must never start on (or near) the numbers printed in the question the learner is answering.
export const stemNumbers = (stems: string[]): number[] => stems.flatMap((s) => (s.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+/gi) ?? []).map(Number)).filter(Number.isFinite)

const near = (a: number, b: number) => a === b || Math.abs(a - b) <= 0.01 * Math.max(Math.abs(a), Math.abs(b))

export function safeStart(values: Record<string, number>, stems: string[], drawVars: () => Record<string, number>): Record<string, number> | null {
  const nums = stemNumbers(stems)
  const clash = (v: Record<string, number>) => Object.values(v).some((x) => nums.some((n) => near(x, n)))
  let v = values
  for (let i = 0; i < 10 && clash(v); i++) v = drawVars()
  return clash(v) ? null : v
}

// True while the playground and plot must stay hidden for the current question (until it is answered).
export const lockedUntil = (drillAnswered: boolean): boolean => !drillAnswered

// True while any input equals (within 1%) a number printed in an open question: the output must stay masked so it cannot give that answer away.
export const matchesStem = (values: Record<string, number>, stems: string[]): boolean => {
  const nums = stemNumbers(stems)
  return Object.values(values).some((x) => nums.some((n) => near(x, n)))
}
export const MASK_TEXT = 'Answer the question below first'
