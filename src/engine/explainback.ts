import { wordsOf } from './guess.ts'

// "Explain it to a friend": the learner's text is checked against four rubric parts. The model's answer is parsed defensively; the polished
// version is kept only if it adds no ideas of its own (checked in code by how many of its content words are new). No mastery credit.
export const MAX_WORDS = 120
export const PARTS = ['idea', 'mechanism', 'limit', 'example'] as const
export type Part = (typeof PARTS)[number]
export const PART_LABEL: Record<Part, string> = { idea: 'Names the idea', mechanism: 'Says how or why it works', limit: 'Gives a limit or condition', example: 'Gives an example' }
export interface ExplainBack { parts: Record<Part, { present: boolean; note: string }>; polished: string | null; comment: string }

export const countWords = (t: string) => (t.trim().match(/\S+/g) ?? []).length
export const clipWords = (t: string, n = MAX_WORDS) => { const w = t.trim().match(/\S+/g) ?? []; return w.length <= n ? t.trim() : w.slice(0, n).join(' ') }

const big = (t: string) => [...wordsOf(t)].filter((w) => w.length >= 5)
// True when polished only rewords: no more than 30% of its longer words are new, and it is not much longer.
export function keepsIdeas(original: string, polished: string): boolean {
  if (!polished.trim() || countWords(polished) > countWords(original) * 1.25 + 8) return false
  const have = new Set(big(original))
  const mine = big(polished)
  if (mine.length === 0) return true
  return mine.filter((w) => !have.has(w)).length / mine.length <= 0.3
}

const text = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '')
export function parseExplainBack(raw: any, original: string): ExplainBack {
  const parts = {} as ExplainBack['parts']
  for (const k of PARTS) {
    const x = raw?.parts?.[k]
    parts[k] = { present: x?.present === true, note: text(x?.note, 160) }
  }
  const pol = text(raw?.polished, 1200)
  return { parts, polished: pol && keepsIdeas(original, pol) ? pol : null, comment: text(raw?.comment, 240) }
}
export const missingParts = (r: ExplainBack): Part[] => PARTS.filter((k) => !r.parts[k].present)
