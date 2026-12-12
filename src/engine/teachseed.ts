import type { Figure } from '../types.ts'
import { addVersion, type Teach } from './teachlog.ts'

// Keeps the lesson's own explanation per rung as the first version, so a later re-teach never overwrites it. Idempotent (same text is not added twice).
export const seedLesson = (t: Teach, rungs: { rung: number; explanation: string; figures?: Figure[]; figure?: Figure | null }[], at: number): Teach =>
  rungs.reduce((a, r) => addVersion(a, { rung: r.rung, method: '', text: r.explanation, at, why: 'The original lesson', from: 'lesson', figures: r.figures, figure: r.figure }), t)
