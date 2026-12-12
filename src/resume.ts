// Pure helpers for reopening at the exact place the learner left.
import type { CardState } from './types.ts'
import { resumeTarget, type Target } from './route.ts'

type Entry = { courseId: string; conceptId?: string; field?: string; view?: 'home' | 'book' | 'mixed'; tab?: string; settings?: boolean }
type Row = { courseId?: string; conceptId?: string; field?: string; view?: Entry['view']; tab?: string; settings?: boolean; at?: number } | undefined

// The saved position (kept in the database, so it travels to the other device) wins over the browser's own recent list.
export const pickResume = (row: Row, recent: Entry[]): Entry | undefined =>
  row && (row.field || row.courseId || row.view) ? { courseId: row.courseId ?? '', ...(row.conceptId ? { conceptId: row.conceptId } : {}), ...(row.field ? { field: row.field } : {}), ...(row.view ? { view: row.view } : {}), ...(row.tab ? { tab: row.tab } : {}), ...(row.settings ? { settings: true } : {}) } : recent[0]

// The newer of the database row and this browser's own copy (the browser copy is written synchronously on every view change).
export const newerRow = (a: Row, b: Row): Row => (a && b ? ((b.at ?? 0) > (a.at ?? 0) ? b : a) : a ?? b)

/** The question the learner is on: the first one in this batch with no answer recorded. Equal to items.length when all are answered. Derived from evidence so it cannot drift from what was really answered. */
export const currentQuestion = (items: { id: string }[], evidence: { itemId: string }[], batchStart = 0): number => {
  const done = new Set(evidence.map((e) => e.itemId))
  for (let i = Math.max(0, batchStart); i < items.length; i++) if (!done.has(items[i].id)) return i
  return items.length
}

// Questions still waiting for the learner. They live on the saved course, so they come back after a reload; a lesson card sees only its own.
export const pendingAsksOf = <A extends { step: string; conceptId?: string }>(course: { pendingAsks?: A[] } | undefined, conceptId?: string): A[] =>
  (course?.pendingAsks ?? []).filter((a) => (conceptId ? a.step === 'lesson' && a.conceptId === conceptId : a.step !== 'lesson'))

// A lesson card may only be drawn once its saved progress has been looked up (null = nothing saved yet). Drawing it earlier would let its own autosave overwrite the stored rung, guess and draft with an empty card.
export const cardLoaded = (initial: Record<string, CardState | null>, conceptId: string): boolean => Object.prototype.hasOwnProperty.call(initial, conceptId)

export async function prepareResume(e: Entry | undefined, courses: Parameters<typeof resumeTarget>[1], getProg: (id: string) => Promise<CardState | null>): Promise<{ view: Target; initial?: [string, CardState | null] } | null> {
  const view = resumeTarget(e, courses)
  if (!view) return null
  if (view.name === 'card') return { view, initial: [view.conceptId, await getProg(view.conceptId).catch(() => null)] }
  return { view }
}
