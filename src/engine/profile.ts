import type { CardState, Course, Evidence } from '../types.ts'
import { fieldOf } from '../types.ts'
import { inProtection, topMastered } from './depth.ts'
import { masteryProb } from './mastery.ts'

// The learner profile used in teaching: what they understand, what they are still working on, what is hard, and the last mistakes found, across ALL courses.
// Pure: the caller (src/profile.ts) reads the database. Titles only; nothing here is sent as an instruction.
export type Standing = 'understood' | 'progress' | 'struggling' | 'new'
export interface Profile { known: string[]; struggling: string[]; patterns: string[] }
export interface Row { conceptId: string; title: string; course: string; field: string; standing: Standing; last: number }
export interface Current { conceptId: string; title: string; oneLine?: string; subject?: string; field?: string }
export const CAPS = { known: 20, struggling: 5, patterns: 5, title: 80, pattern: 160 }

const STOP = new Set('a an the of to in on for and or with from about into is are was be as at by its it this that these those how what why when introduction intro basics basic fundamentals principles overview understanding learn using use'.split(' '))
const stem = (w: string) => (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w).slice(0, 7)
const words = (t: string) => new Set((t.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 2 && !STOP.has(w)).map(stem))
const clip = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n)

// Every concept of every course with where the learner stands: understood = a rung mastered, struggling = started, still not understood, and either the last two answers were wrong or the knowledge estimate is low.
export function classify(courses: Course[], evidence: Evidence[]): Row[] {
  const by = new Map<string, Evidence[]>()
  for (const e of evidence) by.set(e.conceptId, [...(by.get(e.conceptId) ?? []), e])
  const rows: Row[] = []
  for (const c of courses) for (const k of c.concepts) {
    const ev = by.get(k.id) ?? []
    const last = ev.reduce((m, e) => Math.max(m, e.at), 0)
    const standing: Standing = !ev.length ? 'new' : topMastered(ev, k.id, [0, 1, 2, 3, 4, 5, 6, 7]) >= 0 ? 'understood' : ev.length >= 3 && (inProtection(ev, k.id) || masteryProb(ev, k.id) < 0.4) ? 'struggling' : 'progress'
    rows.push({ conceptId: k.id, title: k.title, course: c.title, field: fieldOf(c), standing, last })
  }
  return rows
}

// What to tell the model about this learner for ONE concept: at most 20 understood titles (same field first, then the most word overlap with the concept,
// then the most recent), at most 5 struggles chosen the same way, and the last few mistake patterns. Titles are clipped to 80 characters.
export function pickProfile(rows: Row[], states: { conceptId: string; state: Pick<CardState, 'diag'>; updatedAt: number }[], cur: Current): Profile {
  const want = words(`${cur.title} ${cur.oneLine ?? ''} ${cur.subject ?? ''}`)
  const field = (cur.field ?? '').toLowerCase()
  const rank = (r: Row) => {
    const w = words(r.title)
    let hit = 0
    for (const x of w) if (want.has(x)) hit++
    return { hit, same: !!field && r.field.toLowerCase() === field }
  }
  const pick = (standing: Standing, n: number) =>
    rows.filter((r) => r.standing === standing && r.conceptId !== cur.conceptId)
      .map((r) => ({ r, ...rank(r) }))
      .filter((x) => x.hit > 0 || x.same) // unrelated titles only cost tokens
      .sort((a, b) => Number(b.same) - Number(a.same) || b.hit - a.hit || b.r.last - a.r.last)
      .slice(0, n).map((x) => clip(x.r.title, CAPS.title))
  const patterns = states.filter((s) => s.state?.diag?.pattern).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, CAPS.patterns).map((s) => clip(s.state.diag!.pattern, CAPS.pattern))
  const uniq = (a: string[]) => [...new Set(a)]
  return { known: uniq(pick('understood', CAPS.known)), struggling: uniq(pick('struggling', CAPS.struggling)), patterns: uniq(patterns) }
}
