import { describe, expect, it } from 'vitest'
import type { ConceptPack, Course, Evidence, Item } from '../types.ts'
import { dueConcepts, mixedReview, reviewsOf } from './review.ts'
import { courseMetaKeys } from '../db.ts'

const DAY = 24 * 3600 * 1000
const T0 = 50 * DAY // midday-safe: day starts are computed locally
let n = 0
const ev = (o: Partial<Evidence>): Evidence => ({ itemId: `i${n++}`, conceptId: 'k.a', rung: 0, kind: 'core', correct: true, hintsUsed: 0, session: 's', at: T0, ...o })
// a first level passed on day 0: three right answers incl. a why
const passedDay0 = (cid = 'k.a', at = T0): Evidence[] => [ev({ conceptId: cid, at }), ev({ conceptId: cid, at: at + 1, kind: 'why' }), ev({ conceptId: cid, at: at + 2 })]

describe('review grading', () => {
  it('a perfect learning day grades good, never easy', () => expect(reviewsOf(passedDay0())[0].grade).toBe(3))
  it('a later perfect day on a passed step can grade easy', () => {
    const r = reviewsOf([...passedDay0(), ev({ at: T0 + 3 * DAY }), ev({ at: T0 + 3 * DAY + 1 })])
    expect(r.map((x) => x.grade)).toEqual([3, 4])
  })
  it('misses on a brand-new step are not a lapse on the concept', () => {
    const r = reviewsOf([...passedDay0(), ev({ rung: 1, correct: false, at: T0 + 3 * DAY }), ev({ rung: 1, correct: false, at: T0 + 3 * DAY + 1 })])
    expect(r).toHaveLength(1) // that day is not a review at all
  })
  it('misses on a passed step still count, together with the passed-step items only', () => {
    const r = reviewsOf([...passedDay0(), ev({ correct: false, at: T0 + 3 * DAY }), ev({ rung: 1, correct: true, at: T0 + 3 * DAY + 1 })])
    expect(r[1].grade).toBe(1)
  })
})

describe('due order', () => {
  const course = { id: 'k', concepts: [{ id: 'k.a', title: 'A', oneLine: '', prereqs: [] }, { id: 'k.b', title: 'B', oneLine: '', prereqs: [] }] } as unknown as Course
  it('sorts by recall probability, not whole overdue days', () => {
    // b: one hard learning day (small stability) 20 days ago; a: good day 30 days ago. Both overdue by about the same whole days
    const e = [...passedDay0('k.a', T0).map((x) => ({ ...x, correct: true })), ev({ conceptId: 'k.b', at: T0 + 10 * DAY, correct: false }), ev({ conceptId: 'k.b', at: T0 + 10 * DAY + 1 })]
    const now = T0 + 60 * DAY
    const out = dueConcepts([course], e, now, false, 9)
    expect(out.length).toBe(2)
    expect(out[0].r!).toBeLessThanOrEqual(out[1].r!)
  })
})

describe('mixed review', () => {
  const item = (id: string): Item => ({ id, kind: 'core', type: 'mcq', prompt: 'q', options: ['a', 'b'], correctIndex: 0, referenceAnswer: '', hints: [], afterwards: '' })
  const pack = (id: string): ConceptPack => ({ id, title: id, rungs: [{ rung: 0, items: [item(`${id}-1`), item(`${id}-2`), item(`${id}-9`)] }] }) as unknown as ConceptPack
  const due = ['k.a', 'k.b', 'k.c', 'k.d', 'k.e', 'k.f'].map((conceptId) => ({ courseId: 'k', conceptId, title: conceptId, overdueDays: 1 }))
  const evid = due.flatMap((d) => [ev({ conceptId: d.conceptId, itemId: `${d.conceptId}-1` }), ev({ conceptId: d.conceptId, itemId: `${d.conceptId}-2`, kind: 'why' }), ev({ conceptId: d.conceptId, itemId: `${d.conceptId}-3` })])
  it('takes one unseen passed-step item from each of up to 5 due concepts, none side by side', () => {
    const out = mixedReview(due, due.map((d) => pack(d.conceptId)), evid)
    expect(out).toHaveLength(5)
    out.slice(1).forEach((x, i) => expect(x.conceptId).not.toBe(out[i].conceptId))
    expect(out.every((x) => x.item.id.endsWith('-9') && x.rung === 0)).toBe(true)
  })
  it('leaves out a concept that has not passed a step or has no unseen question', () => {
    expect(mixedReview(due.slice(0, 2), [pack('k.a'), pack('k.b')], evid.filter((e) => e.conceptId === 'k.a'))).toHaveLength(1)
  })
})

describe('erased data', () => {
  it('a deleted course takes its cleared, test-out and tried markers with it', () => {
    const keys = ['cleared:k.a', 'testout:k.a', 'testout-tried:k.a', 'tried:k.a', 'teach:k.a', 'cleared:z.a', 'cursor']
    expect(courseMetaKeys(keys, 'k', ['k.a'])).toEqual(['cleared:k.a', 'testout:k.a', 'testout-tried:k.a', 'tried:k.a', 'teach:k.a'])
  })
})
