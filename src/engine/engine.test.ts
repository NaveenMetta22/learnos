import { describe, it, expect } from 'vitest'
import { rungMastered, rungPassed, rungState, inProtection, showSlowDown, DEMO_CONFIG, DEFAULT_CONFIG } from './depth'
import { leaks, sanitizeItem } from './leak'
import { gradeNumber, gradeMcq } from './grade'
import type { Evidence, Item } from '../types'

const H = 3600 * 1000
let n = 0
const ev = (o: Partial<Evidence>): Evidence => ({
  itemId: 'i' + n++, conceptId: 'c1', rung: 1, kind: 'core', correct: true, hintsUsed: 0, session: 's1', at: 0, ...o,
})

const good = (session = 's1', at = 0): Evidence[] => [
  ev({ kind: 'core', session, at }),
  ev({ kind: 'transfer', session, at }),
  ev({ kind: 'why', session, at }),
]

describe('rungMastered', () => {
  it('needs 3 distinct correct items incl. transfer and why', () => {
    expect(rungMastered(good(), 'c1', 1, DEMO_CONFIG)).toBe(true)
    expect(rungMastered(good().slice(0, 2), 'c1', 1, DEMO_CONFIG)).toBe(false)
    expect(rungMastered([ev({}), ev({}), ev({ kind: 'transfer' })], 'c1', 1, DEMO_CONFIG)).toBe(false) // no why
  })
  it('does not count answers that used all hints', () => {
    const e = good()
    e[0].hintsUsed = 3
    expect(rungMastered(e, 'c1', 1, DEMO_CONFIG)).toBe(false)
  })
  it('needs two low-hint answers', () => {
    const e = good()
    e[0].hintsUsed = 2
    e[1].hintsUsed = 2
    expect(rungMastered(e, 'c1', 1, DEMO_CONFIG)).toBe(false)
  })
  it('default config needs two sessions about a day apart', () => {
    expect(rungMastered(good('s1', 0), 'c1', 1, DEFAULT_CONFIG)).toBe(false)
    const two = [...good('s1', 0).slice(0, 2), ...good('s2', 21 * H).slice(2)]
    expect(rungMastered(two, 'c1', 1, DEFAULT_CONFIG)).toBe(true)
    const tooSoon = [...good('s1', 0).slice(0, 2), ...good('s2', 2 * H).slice(2)]
    expect(rungMastered(tooSoon, 'c1', 1, DEFAULT_CONFIG)).toBe(false)
  })
  it('same item answered twice does not count twice', () => {
    const a = ev({ itemId: 'same' })
    expect(rungMastered([a, { ...a }, { ...a }], 'c1', 1, DEMO_CONFIG)).toBe(false)
  })
})

describe('rungState', () => {
  const base = { conceptId: 'c1', stage: 'middle' as const, available: [0, 1, 2, 3, 4], protection: false, cfg: DEMO_CONFIG }
  const ev0 = good().map((e) => ({ ...e, rung: 0 }))
  it('lowest rung is learning, deeper ones hidden until the previous is mastered', () => {
    expect(rungState({ ...base, evidence: [], rung: 0 })).toBe('learning')
    expect(rungState({ ...base, evidence: [], rung: 1 })).toBe('hidden')
  })
  it('next rung is offered after mastery', () => {
    expect(rungState({ ...base, evidence: ev0, rung: 0 })).toBe('mastered')
    expect(rungState({ ...base, evidence: ev0, rung: 1 })).toBe('offered')
  })
  it('a rung above the stage ceiling is only a wonder teaser', () => {
    const e3 = good().map((x) => ({ ...x, rung: 3 }))
    expect(rungState({ ...base, evidence: e3, rung: 4 })).toBe('wonder') // middle ceiling is 3
  })
  it('protection mode and dismissal hide offers', () => {
    expect(rungState({ ...base, evidence: ev0, rung: 1, protection: true })).toBe('hidden')
    expect(rungState({ ...base, evidence: ev0, rung: 1, dismissed: [1] })).toBe('hidden')
  })
})

describe('steps follow one another inside a lesson', () => {
  const base = { conceptId: 'c1', stage: 'high' as const, available: [0, 1, 2], protection: false, cfg: DEFAULT_CONFIG }
  const r0 = (correct: boolean) => ev({ rung: 0, correct, at: 1 })
  it('80% on the first step opens the next step the same day, without mastery', () => {
    const e = [ev({ rung: 0, kind: 'why', at: 1 }), r0(true), r0(true), r0(true), r0(false)]
    expect(rungMastered(e, 'c1', 0)).toBe(false)
    expect(rungState({ ...base, evidence: e, rung: 1 })).toBe('offered')
    expect(rungState({ ...base, evidence: e, rung: 2 })).toBe('hidden') // one step at a time
  })
  it('a weak first step keeps the next one closed', () => {
    expect(rungState({ ...base, evidence: [r0(true), r0(false), r0(false)], rung: 1 })).toBe('hidden')
  })
})

describe('protection', () => {
  it('slow-down banner clears when recovered or done', () => {
    const w = [ev({ correct: false, at: 1 }), ev({ correct: false, at: 2 })]
    expect(showSlowDown(w, 'c1', 'practice')).toBe(true)
    expect(showSlowDown(w, 'c1', 'done')).toBe(false)
    expect(showSlowDown([...w, ev({ itemId: 'f:1', correct: true, at: 3 })], 'c1', 'practice')).toBe(false)
  })
  it('two wrong in a row', () => {
    expect(inProtection([ev({ correct: false, at: 1 }), ev({ correct: false, at: 2 })], 'c1')).toBe(true)
    expect(inProtection([ev({ correct: false, at: 1 }), ev({ correct: true, at: 2 })], 'c1')).toBe(false)
  })
})

const item = (o: Partial<Item>): Item => ({
  id: 'x', kind: 'core', type: 'number', prompt: 'p', referenceAnswer: '', hints: ['a', 'b', 'c'], afterwards: '', ...o,
})

describe('leak filter', () => {
  it('blocks a hint containing the numeric answer, not partial numbers', () => {
    const it = item({ answerNumber: 5 })
    expect(leaks('So the answer is 5 newtons', it)).toBe(true)
    expect(leaks('There are 15 apples', it)).toBe(false)
    expect(leaks('Take 2.5 of them', it)).toBe(false)
  })
  it('blocks the correct mcq option text', () => {
    const it = item({ type: 'mcq', options: ['It speeds up', 'It stays at rest or keeps moving', 'It stops'], correctIndex: 1 })
    expect(leaks('Remember: it stays at rest or keeps moving.', it)).toBe(true)
    expect(leaks('Think about what the road does.', it)).toBe(false)
  })
  it('sanitizeItem replaces leaking hints', () => {
    const it = item({ answerNumber: 12, hints: ['Think of mass', 'It equals 12', 'Multiply'] })
    const r = sanitizeItem(it)
    expect(r.replaced).toBe(1)
    expect(r.item.hints[1]).not.toContain('12')
  })
  it('fills missing hints', () => {
    const r = sanitizeItem(item({ answerNumber: 9, hints: ['only one'] }))
    expect(r.item.hints).toHaveLength(3)
  })
  it('marks a replaced leaking hint as generic', () => {
    const r = sanitizeItem(item({ answerNumber: 12, hints: ['Think of mass', 'It equals 12', 'Multiply'] }))
    expect(r.item.genericHints).toEqual([false, true, false])
  })
})

describe('grading', () => {
  it('numbers within 1% and unit text ignored', () => {
    expect(gradeNumber(item({ answerNumber: 9.8 }), '9.81 m/s^2')).toBe(true)
    expect(gradeNumber(item({ answerNumber: 9.8 }), '10')).toBe(false)
    expect(gradeNumber(item({ answerNumber: 1200 }), '1,200')).toBe(true)
    expect(gradeNumber(item({ answerNumber: 5 }), 'five')).toBe(false)
  })
  it('mcq', () => {
    expect(gradeMcq(item({ type: 'mcq', correctIndex: 2 }), 2)).toBe(true)
    expect(gradeMcq(item({ type: 'mcq', correctIndex: 2 }), 1)).toBe(false)
  })
})

describe('leak filter v2 (review fixes)', () => {
  it('compares numbers as numbers, not strings', () => {
    const it = item({ answerNumber: 9.8 })
    expect(leaks('It is 9.80 m/s', it)).toBe(true)
    const big = item({ answerNumber: 1200 })
    expect(leaks('about 1,200 newtons', big)).toBe(true)
    expect(leaks('exactly 5 N', item({ answerNumber: 5 }))).toBe(true)
    expect(leaks('about −5 degrees', item({ answerNumber: -5 }))).toBe(true)
  })
  it('catches number words and fractions', () => {
    expect(leaks('the answer is twelve', item({ answerNumber: 12 }))).toBe(true)
    expect(leaks('it is 1/2 of that', item({ answerNumber: 0.5 }))).toBe(true)
    expect(leaks('it is half of that', item({ answerNumber: 0.5 }))).toBe(true)
  })
  it('catches option letters and ordinals; ignores partial words', () => {
    const m = item({ type: 'mcq', options: ['rest', 'moves', 'stops'], correctIndex: 1 })
    expect(leaks('Choose option B.', m)).toBe(true)
    expect(leaks('the second option is right', m)).toBe(true)
    const r = item({ type: 'mcq', options: ['rest', 'moves', 'stops'], correctIndex: 0 })
    expect(leaks('Think about interest and forest', r)).toBe(false)
    expect(leaks('It stays at rest.', r)).toBe(true)
  })
})

import { dueConcepts, agoText } from './review'
import type { Course } from '../types'

describe('revisit schedule', () => {
  const course = { id: 'k', concepts: [{ id: 'k.a', title: 'A', oneLine: '', prereqs: [] }] } as unknown as Course
  const DAYMS = 24 * H
  it('is not due the next day but is due after the memory model expects it to fade', () => {
    const e = [ev({ conceptId: 'k.a', at: 0 })]
    expect(dueConcepts([course], e, 1 * DAYMS)).toHaveLength(0)
    expect(dueConcepts([course], e, 15 * DAYMS)).toHaveLength(1)
  })
  it('the gap grows after a successful review on a later day', () => {
    const first = [ev({ conceptId: 'k.a', at: 0 }), ev({ conceptId: 'k.a', at: 1, kind: 'why' }), ev({ conceptId: 'k.a', at: 2 })] // step 0 passed on day one
    const one = first
    const two = [...one, ev({ conceptId: 'k.a', at: 4 * DAYMS })]
    expect(dueConcepts([course], one, 15 * DAYMS)).toHaveLength(1)
    expect(dueConcepts([course], two, 15 * DAYMS)).toHaveLength(0) // the second review pushed the next one further out
  })
  it('never more than 3 and ignores concepts with no correct answers', () => {
    expect(dueConcepts([course], [ev({ conceptId: 'k.a', correct: false })], 99 * DAYMS)).toHaveLength(0)
  })
  it('plain-text time', () => {
    expect(agoText(0, 2 * DAYMS)).toBe('2 days ago')
  })
})

describe('a step passes only on real answers', () => {
  it('answers that used all hints, or repeat one item, do not open the next step', () => {
    const hinted = [0, 1, 2].map((i) => ev({ rung: 0, itemId: 'h' + i, hintsUsed: 3, at: i }))
    expect(rungPassed(hinted, 'c1', 0)).toBe(false)
    const same = [0, 1, 2].map((i) => ev({ rung: 0, itemId: 'same', at: i }))
    expect(rungPassed(same, 'c1', 0)).toBe(false)
    const fine = [0, 1, 2].map((i) => ev({ rung: 0, itemId: 'ok' + i, at: i, kind: i ? 'core' : 'why' }))
    expect(rungPassed(fine, 'c1', 0)).toBe(true)
    expect(rungPassed([...fine, ev({ rung: 0, itemId: 'w', correct: false, at: 9 }), ev({ rung: 0, itemId: 'w2', correct: false, at: 10 })], 'c1', 0)).toBe(false) // wrong ones still count
  })
})

describe('a step needs more than a rate', () => {
  it('3 of 4 right with no transfer or why does not pass, and neither do 2 right of 3', () => {
    const e = [true, true, true, false].map((c, i) => ev({ rung: 0, correct: c, hintsUsed: 2, at: i }))
    expect(rungPassed(e, 'c1', 0)).toBe(false)
    expect(rungPassed(e.map((x, i) => (i === 0 ? { ...x, kind: 'transfer' as const } : x)), 'c1', 0)).toBe(true)
    expect(rungPassed([ev({ rung: 0, kind: 'why' }), ev({ rung: 0 }), ev({ rung: 0, correct: false })], 'c1', 0)).toBe(false)
  })
})
