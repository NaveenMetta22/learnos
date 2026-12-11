import { describe, expect, it } from 'vitest'
import { dueAt, first, next, replay, retrievability } from './fsrs.ts'
import { masteryProb } from './mastery.ts'
import { confidenceGap, gaming, hintsOffered, interleave } from './habits.ts'
import { dueConcepts, reviewsOf } from './review.ts'
import type { Course, Evidence } from '../types.ts'

const DAY = 24 * 3600 * 1000
const ev = (o: Partial<Evidence>): Evidence => ({ itemId: Math.random().toString(), conceptId: 'c', rung: 0, kind: 'core', correct: true, hintsUsed: 0, session: 's', at: 0, ...o })

describe('fsrs', () => {
  it('first good review gives a stability of several days', () => {
    const m = first(3, 0)
    expect(m.s).toBeGreaterThan(2)
    expect(retrievability(m, m.s * DAY)).toBeCloseTo(0.9, 1)
  })
  it('intervals grow after successes and shrink after a lapse', () => {
    let m = first(3, 0)
    const s1 = m.s
    m = next(m, 3, m.s * DAY)
    const s2 = m.s
    expect(s2).toBeGreaterThan(s1)
    const lapsed = next(m, 1, m.at + s2 * DAY)
    expect(lapsed.s).toBeLessThan(s2)
  })
  it('replay is order independent and empty gives null', () => {
    expect(replay([])).toBeNull()
    const a = replay([{ at: 0, grade: 3 }, { at: 5 * DAY, grade: 3 }])!
    const b = replay([{ at: 5 * DAY, grade: 3 }, { at: 0, grade: 3 }])!
    expect(a.s).toBeCloseTo(b.s)
    expect(dueAt(a)).toBeGreaterThan(a.at)
  })
})

describe('review scheduling', () => {
  const course = { id: 'x', concepts: [{ id: 'c', title: 'C', oneLine: '', prereqs: [] }] } as unknown as Course
  it('a concept practised long ago is due, a fresh one is not', () => {
    const old = [ev({ at: 0 }), ev({ at: 100 })]
    expect(dueConcepts([course], old, 400 * DAY)).toHaveLength(1)
    expect(dueConcepts([course], [ev({ at: 399 * DAY })], 400 * DAY)).toHaveLength(0)
  })
  it('grades the day by results and help', () => {
    expect(reviewsOf([ev({ correct: false }), ev({ correct: false })])[0].grade).toBe(1)
    expect(reviewsOf([ev({}), ev({})])[0].grade).toBe(4)
  })
})

describe('mastery', () => {
  it('rises with right answers and falls with wrong ones', () => {
    const good = [ev({ at: 1 }), ev({ at: 2 }), ev({ at: 3 })]
    const bad = [ev({ at: 1, correct: false }), ev({ at: 2, correct: false }), ev({ at: 3, correct: false })]
    expect(masteryProb(good, 'c')).toBeGreaterThan(0.5)
    expect(masteryProb(bad, 'c')).toBeLessThan(0.3)
    expect(masteryProb([], 'c')).toBeCloseTo(0.2)
  })
})

describe('habits', () => {
  it('flags rushed wrong answers and hint spam, not honest effort', () => {
    const rushed = Array.from({ length: 5 }, (_, i) => ev({ at: i, correct: false, ms: 900 }))
    expect(gaming(rushed)).toBe(true)
    const honest = Array.from({ length: 5 }, (_, i) => ev({ at: i, correct: false, ms: 30000 }))
    expect(gaming(honest)).toBe(false)
  })
  it('confidence gap is positive when sure but wrong', () => {
    const e = Array.from({ length: 4 }, () => ev({ confidence: 3, correct: false }))
    expect(confidenceGap(e)).toBeGreaterThan(0.5)
    expect(confidenceGap([ev({ confidence: 3 })])).toBeNull()
  })
  it('interleave avoids back-to-back repeats when it can', () => {
    const out = interleave([{ conceptId: 'a' }, { conceptId: 'a' }, { conceptId: 'b' }, { conceptId: 'b' }])
    expect(out.every((x, i) => i === 0 || x.conceptId !== out[i - 1].conceptId)).toBe(true)
  })
  it('offers fewer hints as work gets steadier', () => {
    expect(hintsOffered([], 'c')).toBe(3)
    expect(hintsOffered(Array.from({ length: 5 }, (_, i) => ev({ at: i })), 'c')).toBe(1)
  })
})
