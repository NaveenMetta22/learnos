import type { Evidence, Stage } from '../types'
import { suggestNext } from './suggestNext'
import { conceptComplete, stepsOf } from './complete.ts'

// Deterministic depth rules. A model never decides who gets deeper material.

export interface DepthConfig {
  minCorrect: number // correct answers on distinct unseen items
  minLowHint: number // of those, how many used <=1 hint
  maxHintForCredit: number // a correct answer using this many hints or more earns no credit
  minSessions: number // distinct sessions the evidence must span
  sessionGapMs: number // minimum gap between first and last evidence
}

export const DEFAULT_CONFIG: DepthConfig = {
  minCorrect: 3,
  minLowHint: 2,
  maxHintForCredit: 3,
  minSessions: 2,
  sessionGapMs: 20 * 3600 * 1000,
}

// Demo mode lets a developer see unlocks without waiting a day.
export const DEMO_CONFIG: DepthConfig = { ...DEFAULT_CONFIG, minSessions: 1, sessionGapMs: 0 }

// Age/stage is only a ceiling hint for what is offered automatically.
export const CEILING: Record<Stage, number> = {
  primary: 2,
  middle: 3,
  high: 4,
  undergrad: 5,
  postgrad: 6,
  professional: 6,
}

export function rungMastered(all: Evidence[], conceptId: string, rung: number, cfg: DepthConfig = DEFAULT_CONFIG): boolean {
  const ev = all.filter((e) => e.conceptId === conceptId && e.rung === rung && e.correct && e.hintsUsed < cfg.maxHintForCredit)
  // distinct items only, keep the best attempt per item
  const byItem = new Map<string, Evidence>()
  for (const e of ev) {
    const p = byItem.get(e.itemId)
    if (!p || e.hintsUsed < p.hintsUsed) byItem.set(e.itemId, e)
  }
  const items = [...byItem.values()]
  if (items.length < cfg.minCorrect) return false
  if (items.filter((e) => e.hintsUsed <= 1).length < cfg.minLowHint) return false
  if (!items.some((e) => e.kind === 'transfer')) return false
  if (!items.some((e) => e.kind === 'why')) return false
  const sessions = new Set(items.map((e) => e.session))
  if (sessions.size < cfg.minSessions) return false
  const times = items.map((e) => e.at)
  if (Math.max(...times) - Math.min(...times) < cfg.sessionGapMs) return false
  return true
}

// "Passed" opens the next step of the SAME lesson right away (Notice, then Name, then Explain...). Mastery still needs spaced evidence.
export function rungPassed(all: Evidence[], conceptId: string, rung: number, cfg: DepthConfig = DEFAULT_CONFIG): boolean {
  if (rungMastered(all, conceptId, rung, cfg)) return true
  // wrong answers stay in the count; a right one counts only with few hints and only once per item
  const seen = new Set<string>()
  const mine = all.filter((e) => e.conceptId === conceptId && e.rung === rung).sort((a, b) => a.at - b.at)
    .filter((e) => !e.correct || (e.hintsUsed < cfg.maxHintForCredit && !seen.has(e.itemId) && !!seen.add(e.itemId)))
  // 75% of the last answers is not enough alone: also 3 distinct right answers (few hints), one of them a transfer or a why
  const right = mine.filter((e) => e.correct)
  return suggestNext(mine) === 'next' && right.length >= 3 && right.some((e) => e.kind === 'transfer' || e.kind === 'why')
}

export type RungState = 'mastered' | 'learning' | 'offered' | 'wonder' | 'hidden'

export interface StateInput {
  evidence: Evidence[]
  conceptId: string
  rung: number
  stage: Stage
  available: number[] // rungs that exist for this concept
  protection: boolean
  dismissed?: number[] // rungs the learner said "not now" to
  cfg?: DepthConfig
  ceiling?: number // the learner's chosen depth; falls back to the stage ceiling
}

export function rungState(i: StateInput): RungState {
  const cfg = i.cfg ?? DEFAULT_CONFIG
  if (rungMastered(i.evidence, i.conceptId, i.rung, cfg)) return 'mastered'
  const lowest = Math.min(...i.available)
  if (i.rung === lowest) return 'learning'
  const prev = Math.max(...i.available.filter((r) => r < i.rung))
  if (!rungPassed(i.evidence, i.conceptId, prev, cfg)) return 'hidden'
  if (i.rung > (i.ceiling ?? CEILING[i.stage])) return 'wonder' // beyond the stage ceiling: only a closed teaser
  if (i.protection) return 'hidden'
  if (i.dismissed?.includes(i.rung)) return 'hidden'
  return 'offered'
}

// Highest mastered rung (or -1).
export function topMastered(all: Evidence[], conceptId: string, rungs: number[], cfg: DepthConfig = DEFAULT_CONFIG): number {
  let top = -1
  for (const r of [...rungs].sort((a, b) => a - b)) if (rungMastered(all, conceptId, r, cfg)) top = r
  return top
}

// Protection mode: two wrong in a row on the latest attempts, or last attempt used all hints and failed.
export function inProtection(all: Evidence[], conceptId: string): boolean {
  const last = all.filter((e) => e.conceptId === conceptId && !e.itemId.startsWith('f:')).sort((a, b) => a.at - b.at).slice(-2)
  return last.length === 2 && last.every((e) => !e.correct)
}

// The "slow down" banner: only while in protection, and gone once the latest answer is right or the concept is finished.
export function showSlowDown(all: Evidence[], conceptId: string, phase: string): boolean {
  if (phase === 'done' || !inProtection(all, conceptId)) return false
  const last = all.filter((e) => e.conceptId === conceptId).sort((a, b) => a.at - b.at).slice(-1)[0]
  return !last?.correct
}

// "Cleared" opens the next concept without the one-day wait. It is stricter than a few lucky answers: 3 distinct correct items on the first
// rung, at least 2 of them with at most one hint, and a transfer or a why among them. Mastery (with the spacing check) still comes later.
export function conceptCleared(all: Evidence[], conceptId: string, cfg: DepthConfig = DEFAULT_CONFIG): boolean {
  if (topMastered(all, conceptId, [0, 1, 2, 3, 4, 5, 6, 7], cfg) >= 0) return true
  const best = new Map<string, Evidence>()
  for (const e of all) {
    if (e.conceptId !== conceptId || e.rung !== 0 || !e.correct || e.hintsUsed >= cfg.maxHintForCredit) continue
    const p = best.get(e.itemId)
    if (!p || e.hintsUsed < p.hintsUsed) best.set(e.itemId, e)
  }
  const items = [...best.values()]
  return items.length >= 3 && items.filter((e) => e.hintsUsed <= 1).length >= 2 && items.some((e) => e.kind === 'transfer' || e.kind === 'why')
}

// Why a concept is locked: the prerequisites not yet cleared. A concept the learner has already started is never locked again.
type Gate = { concepts: { id: string; prereqs: string[] }[]; depth?: unknown; intent?: unknown }
const done = (all: Evidence[], course: Gate, id: string, cfg: DepthConfig) => conceptComplete(all, id, stepsOf(course, id), cfg) // every step of the course depth passed, not just the first

export function unmetPrereqs(all: Evidence[], course: Gate, conceptId: string, cfg: DepthConfig = DEFAULT_CONFIG): string[] {
  const c = course.concepts.find((k) => k.id === conceptId)
  if (!c || all.some((e) => e.conceptId === conceptId)) return []
  const at = course.concepts.findIndex((k) => k.id === conceptId)
  // only strictly earlier concepts can block: a missing, self or later prerequisite (a cycle) must never lock someone out for good
  const earlier = new Set(course.concepts.slice(0, at).map((k) => k.id))
  return c.prereqs.filter((p) => earlier.has(p) && !done(all, course, p, cfg))
}

// Whether the contents may reveal a topic: it is the first, already started, or its prerequisites are cleared
// (with none listed, the previous topic must be cleared).
export function topicReached(all: Evidence[], course: Gate, conceptId: string, cfg: DepthConfig = DEFAULT_CONFIG): boolean {
  const at = course.concepts.findIndex((k) => k.id === conceptId)
  if (at <= 0 || all.some((e) => e.conceptId === conceptId)) return true
  return course.concepts[at].prereqs.length ? unmetPrereqs(all, course, conceptId, cfg).length === 0 : done(all, course, course.concepts[at - 1].id, cfg)
}
