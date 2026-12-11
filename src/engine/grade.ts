import type { Item } from '../types.ts'

// Deterministic grading for mcq and number items. Free text is graded by the server.

export function gradeMcq(item: Item, chosen: number): boolean {
  return typeof item.correctIndex === 'number' && chosen === item.correctIndex
}

export function parseNumber(s: string): number | null {
  const m = s.replace(/,/g, '').match(/-?\d+(\.\d+)?(e-?\d+)?/i)
  return m ? Number(m[0]) : null
}

export function gradeNumber(item: Item, typed: string): boolean {
  const want = item.answerNumber
  const got = parseNumber(typed)
  if (want == null || got == null) return false
  if (want === 0) return Math.abs(got) < 1e-9
  return Math.abs(got - want) / Math.abs(want) <= 0.01
}
