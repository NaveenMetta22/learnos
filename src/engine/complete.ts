import type { Evidence } from '../types.ts'
import { DEFAULT_CONFIG, rungPassed, type DepthConfig } from './depth.ts'
import { ceilingOf } from './levels.ts'

// A topic is complete only when EVERY step the learner's depth covers is passed (PASS_RATE, see suggestNext).
export function conceptComplete(all: Evidence[], conceptId: string, rungs: number[], cfg: DepthConfig = DEFAULT_CONFIG): boolean {
  // A passed test-out always counts: later answers never undo it.
  if (tested.has(conceptId)) return true
  return rungs.length > 0 && rungs.every((r) => rungPassed(all, conceptId, r, cfg))
}

// Concepts whose test-out was passed (persisted as db.meta `testout:<id>`, loaded by db.ts).
const tested = new Set<string>()
export const rememberTestedOut = (conceptId: string) => { tested.add(conceptId) }

// Concepts that were cleared once (persisted as db.meta `cleared:<id>`). Cleared never goes away: later misses cannot re-lock what it opened.
const clearedFlags = new Set<string>()
export const rememberCleared = (conceptId: string) => { clearedFlags.add(conceptId) }
export const forgetCleared = (conceptId: string) => { clearedFlags.delete(conceptId); tested.delete(conceptId) }
export const hasClearedFlag = (conceptId: string) => clearedFlags.has(conceptId) || tested.has(conceptId)

// The engine holds no rung list (steps are written lazily), so it is rungs 0..the course depth ceiling, as the app asks for them.
// A course without depth info counts as one step.
export function rungsFor(course: { depth?: unknown; intent?: unknown }): number[] {
  const top = course.intent ? ceilingOf(course as Parameters<typeof ceilingOf>[0]) : 2 // no intent: Notice, Name, Explain
  return Array.from({ length: top + 1 }, (_, i) => i)
}

// Steps a concept really has (theory-only ones skip Quantify and Formalise). Remembered when a lesson is read or saved (db.ts).
const written = new Map<string, number[]>()
export const rememberRungs = (conceptId: string, rungs: number[]) => { written.set(conceptId, rungs) }

// Rungs the writer has already been asked for, per concept (persisted as db.meta `tried:<id>`). A rung asked for once and not written
// (a theory-only topic has no formula steps) is never required again and never asked for again, until the lesson is rebuilt.
const tried = new Map<string, Set<number>>()
export const rememberTried = (conceptId: string, rungs: number[]) => { tried.set(conceptId, new Set([...(tried.get(conceptId) ?? []), ...rungs])) }
export const triedOf = (conceptId: string) => [...(tried.get(conceptId) ?? [])]
export const forgetTried = (conceptId: string) => { tried.delete(conceptId) }
export const wasTried = (conceptId: string, rung: number) => tried.get(conceptId)?.has(rung) ?? false

// Rungs being written right now: only these count as "still to come".
const writing = new Set<string>()
export const setWriting = (conceptId: string, rungs: number[], on: boolean) => { for (const r of rungs) on ? writing.add(`${conceptId}:${r}`) : writing.delete(`${conceptId}:${r}`) }

// The steps of one concept, in order: those written, plus those being written now. With no saved lesson yet, the course ceiling list.
export function stepsOf(course: { depth?: unknown; intent?: unknown }, conceptId: string): number[] {
  const base = rungsFor(course)
  const known = written.get(conceptId)
  if (!known?.length) return base
  return base.filter((r) => known.includes(r) || writing.has(`${conceptId}:${r}`))
}

// For the progress line: one entry per step, filled when passed.
export const progressOf = (all: Evidence[], conceptId: string, rungs: number[], cfg: DepthConfig = DEFAULT_CONFIG) =>
  rungs.map((r) => rungPassed(all, conceptId, r, cfg))
