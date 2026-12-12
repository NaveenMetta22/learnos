import type { ConceptPack, Course, Evidence, Item } from '../types.ts'
import { interleave } from './habits.ts'
import { isTestOut, rungPassed, started } from './depth.ts'
import { dueAt, next, replay, retrievability, type Grade, type Mem, type Review } from './fsrs.ts'

// Revisit schedule without streaks: a concept comes back after growing gaps (in days).
export const GAPS_DAYS = [1, 3, 7, 16, 35]
const DAY = 24 * 3600 * 1000

// One review per day of practice: how that day went decides the grade (again, hard, good, easy).
// The first day is the learning day: it starts the memory and can never grade above "good". A later day is graded only from items on steps
// the learner had already passed before that day (errors on a brand-new step are learning, not forgetting); with none, that day is not a review.
export function reviewsOf(ev: Evidence[]): Review[] {
  const startOf = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
  const byDay = new Map<number, Evidence[]>()
  for (const e of ev) { const k = startOf(e.at); byDay.set(k, [...(byDay.get(k) ?? []), e]) }
  const days = [...byDay.entries()].sort((x, y) => x[0] - y[0])
  const out: Review[] = []
  days.forEach(([start, all], i) => {
    const learning = i === 0
    const passed = new Map<string, boolean>()
    const d = learning || all.every((e) => e.conceptId.startsWith('f:')) ? all : all.filter((e) => {
      const k = `${e.conceptId}|${e.rung}`
      if (!passed.has(k)) passed.set(k, rungPassed(ev.filter((x) => x.at < start), e.conceptId, e.rung))
      return passed.get(k)!
    })
    if (d.length === 0) return
    const right = d.filter((e) => e.correct).length / d.length
    const help = d.reduce((n, e) => n + e.hintsUsed, 0) / d.length
    let grade: Grade = right < 0.5 ? 1 : right < 1 || help >= 2 ? 2 : help > 0.5 ? 3 : 4
    if (learning && grade > 3) grade = 3
    out.push({ at: Math.max(...d.map((e) => e.at)), grade })
  })
  return out
}

// Implicit credit: a right answer on a concept also exercises what it builds on. Direct prerequisites weigh 0.5, then 0.25, 0.125 (depth 3).
// Pure: ancestors of a concept with their weights (the strongest path wins).
export function ancestors(course: Pick<Course, 'concepts'>, conceptId: string, maxDepth = 3): Map<string, number> {
  const byId = new Map(course.concepts.map((k) => [k.id, k]))
  const out = new Map<string, number>()
  let layer = [conceptId]
  for (let depth = 1; depth <= maxDepth && layer.length; depth++) {
    const w = Math.pow(0.5, depth), nextLayer: string[] = []
    for (const id of layer) for (const p of byId.get(id)?.prereqs ?? []) if (p !== conceptId && byId.has(p) && !out.has(p)) { out.set(p, w); nextLayer.push(p) }
    layer = nextLayer
  }
  return out
}
export interface Credit { conceptId: string; at: number; weight: number }
// Derived from the evidence log (nothing extra is stored): one credit per prerequisite per day, the largest weight of that day. A credit only ever moves a schedule.
export function creditsFrom(course: Pick<Course, 'concepts'>, evidence: Evidence[]): Credit[] {
  const best = new Map<string, Credit>()
  for (const e of evidence) {
    if (!e.correct || e.hintsUsed >= 3) continue
    for (const [id, weight] of ancestors(course, e.conceptId)) {
      const k = `${id}|${new Date(e.at).toDateString()}`
      const old = best.get(k)
      if (!old || weight > old.weight || (weight === old.weight && e.at > old.at)) best.set(k, { conceptId: id, at: e.at, weight })
    }
  }
  return [...best.values()]
}
// A credit is a partial "good" review: stability moves part of the way toward what a real good review would give. Never lowers it, never creates a memory.
export function applyCredits(mem: Mem, credits: Credit[]): Mem {
  let m = mem
  for (const c of [...credits].sort((a, b) => a.at - b.at)) {
    if (c.at <= m.at) continue
    const full = next(m, 3, c.at)
    m = { s: Math.max(m.s, m.s + c.weight * (full.s - m.s)), d: m.d, at: c.at }
  }
  return m
}

// Exam mode: while an exam date is ahead, no interval may be longer than a fraction of the days left, so everything comes round before the date.
export const EXAM_FRACTION = 0.4
export const examAtOf = (c: Pick<Course, 'examDate'>): number | null => {
  const t = c.examDate ? new Date(`${c.examDate}T23:59:59`).getTime() : NaN
  return Number.isFinite(t) ? t : null
}
export function examDays(c: Pick<Course, 'examDate'>, now = Date.now()): number | null {
  const t = examAtOf(c)
  return t === null || t < now ? null : Math.max(0, Math.ceil((t - now) / DAY))
}
export function examDue(mem: Mem, examAt: number | null, now: number): number {
  const due = dueAt(mem)
  if (examAt === null || examAt <= now) return due
  return Math.min(due, mem.at + Math.max(1, (examAt - mem.at) / DAY * EXAM_FRACTION) * DAY)
}

export interface Due {
  courseId: string
  conceptId: string
  title: string
  overdueDays: number
  r?: number // recall probability now (FSRS retrievability); the due list is sorted by it, lowest first
}

// Most likely forgotten first: lowest recall probability, then the longest overdue.
const byForgetting = (a: Due, b: Due) => (a.r ?? 1) - (b.r ?? 1) || b.overdueDays - a.overdueDays

export function dueConcepts(courses: Course[], evidence: Evidence[], now = Date.now(), demo = false, max = 3): Due[] {
  const out: Due[] = []
  for (const c of courses) {
    const credits = creditsFrom(c, evidence)
    const examAt = examAtOf(c)
    for (const k of c.concepts) {
      const ev = evidence.filter((e) => e.conceptId === k.id)
      if (ev.length === 0) continue
      if (!ev.some((e) => e.correct && e.hintsUsed < 3)) continue
      const base = replay(reviewsOf(ev))
      if (!base) continue
      const mem = applyCredits(base, credits.filter((x) => x.conceptId === k.id))
      const due = demo ? mem.at : examDue(mem, examAt, now)
      if (now >= due) out.push({ courseId: c.id, conceptId: k.id, title: k.title, overdueDays: Math.max(0, Math.floor((now - due) / DAY)), r: retrievability(mem, now) })
    }
  }
  return out.sort(byForgetting).slice(0, max)
}

// One queue item: a concept to revisit, or the formula card of one rung (id f:conceptId:rung, scheduled from its own evidence).
export interface QItem extends Due { formula?: { id: string; rung: number } }
// The due list without the formula card now open (only formula items match; concept items have no formula id and always stay).
export const withoutOpen = (due: QItem[], open: QItem | null) => due.filter((d) => !(open?.formula && d.formula?.id === open.formula.id))
export const formulaId = (conceptId: string, rung: number) => `f:${conceptId}:${rung}`

// Everything due across courses, most overdue first, then mixed so the same course is not side by side when avoidable.
export function dueQueue(courses: Course[], evidence: Evidence[], packs: ConceptPack[], now = Date.now(), demo = false): QItem[] {
  const out: QItem[] = dueConcepts(courses, evidence, now, demo, 999)
  for (const pk of packs) {
    const c = courses.find((x) => x.id === pk.id.split('.')[0])
    if (!c) continue
    const examAt = examAtOf(c)
    for (const r of pk.rungs) {
      if (!r.practical?.formula) continue
      if (!evidence.some((e) => e.conceptId === pk.id && e.rung === r.rung && e.correct && e.hintsUsed < 3)) continue
      const id = formulaId(pk.id, r.rung)
      const base = replay(reviewsOf(evidence.filter((e) => e.conceptId === id)))
      const due = !base ? now : demo ? base.at : examDue(base, examAt, now)
      if (now >= due) out.push({ courseId: c.id, conceptId: pk.id, title: `${pk.title}: formula`, overdueDays: Math.max(0, Math.floor((now - due) / DAY)), r: base ? retrievability(base, now) : 0.9, formula: { id, rung: r.rung } })
    }
  }
  out.sort(byForgetting)
  return interleave(out.map((x) => ({ x, conceptId: x.courseId }))).map((m) => m.x)
}

export function agoText(t: number, now = Date.now()): string {
  const d = Math.floor((now - t) / DAY)
  if (d <= 0) return 'today'
  if (d === 1) return 'yesterday'
  if (d < 14) return `${d} days ago`
  if (d < 60) return `${Math.floor(d / 7)} weeks ago`
  return `${Math.floor(d / 30)} months ago`
}

// Mixed review: one fresh question from a step already passed, from each of up to `max` due concepts, in due order (most likely forgotten
// first). Each item belongs to a different concept, so no two neighbours share one. Each answer is evidence on its own concept, so each
// concept still gets its own FSRS review. A concept with no unseen question on a passed step is left out.
export interface MixedItem { courseId: string; conceptId: string; title: string; rung: number; item: Item }
export function mixedReview(due: Due[], packs: ConceptPack[], evidence: Evidence[], max = 5): MixedItem[] {
  const out: MixedItem[] = []
  const used = new Set<string>()
  for (const d of due) {
    if (out.length >= max) break
    if (used.has(d.conceptId)) continue
    const pk = packs.find((x) => x.id === d.conceptId)
    if (!pk) continue
    const seen = new Set(evidence.filter((e) => e.conceptId === d.conceptId).map((e) => e.itemId))
    const mine = evidence.filter((e) => e.conceptId === d.conceptId)
    let pick: MixedItem | null = null
    for (const r of [...pk.rungs].sort((a, b) => b.rung - a.rung)) { // latest passed step first: the hardest thing they have shown
      if (!rungPassed(mine, d.conceptId, r.rung)) continue
      const item = (r.items ?? []).find((it) => !seen.has(it.id))
      if (item) { pick = { courseId: d.courseId, conceptId: d.conceptId, title: d.title, rung: r.rung, item }; break }
    }
    if (pick) { used.add(d.conceptId); out.push(pick) }
  }
  return out
}

// Mixed review for one stage: the stage's concepts the learner has really started (a test-out or placement answer alone does not count),
// whether or not they are due yet, most likely forgotten first. The questions are then picked by the same mixedReview as the whole-course round.
export function stageMixDue(course: Course, conceptIds: string[], evidence: Evidence[], now = Date.now()): Due[] {
  const ids = new Set(conceptIds)
  const real = evidence.filter((e) => ids.has(e.conceptId) && !isTestOut(evidence, e))
  return dueConcepts([course], real, now, true, 999).filter((d) => ids.has(d.conceptId) && started(evidence, d.conceptId))
}
export const stageHasStarted = (conceptIds: string[], evidence: Evidence[]) => conceptIds.some((id) => started(evidence, id) && evidence.some((e) => e.conceptId === id && e.correct && e.hintsUsed < 3 && !isTestOut(evidence, e)))
