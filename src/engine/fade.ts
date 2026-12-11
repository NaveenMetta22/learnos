import type { Evidence } from '../types.ts'
import { rungMastered } from './depth.ts'

// How much of a worked example to show: the more the learner has shown on this step, the less we hand over.
// It only reads evidence; nothing here records any, so fading can never inflate mastery.
export type Fade = 'full' | 'partial' | 'alone'
export function fadeStage(evidence: Evidence[], conceptId: string, rung: number): Fade {
  if (rungMastered(evidence, conceptId, rung)) return 'alone'
  const n = new Set(evidence.filter((e) => e.conceptId === conceptId && e.rung === rung && e.correct && e.hintsUsed <= 1).map((e) => e.itemId)).size
  return n >= 3 ? 'alone' : n >= 1 ? 'partial' : 'full'
}
