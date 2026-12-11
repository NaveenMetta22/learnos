import { describe, expect, it } from 'vitest'
import { ancestors, applyCredits, creditsFrom, dueConcepts, examDays, examDue } from './review.ts'
import { first } from './fsrs.ts'
import type { Course, Evidence } from '../types.ts'

const DAY = 24 * 3600 * 1000
const ev = (o: Partial<Evidence>): Evidence => ({ itemId: Math.random().toString(), conceptId: 'k.c', rung: 0, kind: 'core', correct: true, hintsUsed: 0, session: 's', at: 0, ...o })
const chain = (extra: Partial<Course> = {}): Course => ({ id: 'k', subject: 's', query: 'q', title: 'T', intent: {} as any, addedFromClass: {}, createdAt: 0, lastActiveAt: 0, ...extra,
  concepts: ['a', 'b', 'c', 'd', 'e'].map((x, i, a) => ({ id: `k.${x}`, title: x, oneLine: '', prereqs: i ? [`k.${a[i - 1]}`] : [] })) })

describe('implicit credit', () => {
  it('weights prerequisites 0.5, 0.25, 0.125 and stops at depth 3', () => {
    const w = ancestors(chain(), 'k.e')
    expect([...w.entries()]).toEqual([['k.d', 0.5], ['k.c', 0.25], ['k.b', 0.125]])
  })
  it('pushes a prerequisite review later but never creates or lowers anything', () => {
    const c = chain()
    const base = [ev({ conceptId: 'k.b', at: 0 })]
    const plain = dueConcepts([c], base, 15 * DAY, false, 9)
    expect(plain.map((d) => d.conceptId)).toContain('k.b')
    const withCredit = [...base, ev({ conceptId: 'k.c', at: 13 * DAY })]
    const after = dueConcepts([c], withCredit, 15 * DAY, false, 9)
    expect(after.map((d) => d.conceptId)).not.toContain('k.b')
    const m = first(3, 0)
    expect(applyCredits(m, creditsFrom(c, [ev({ conceptId: 'k.c', at: 13 * DAY })]).filter((x) => x.conceptId === 'k.b')).s).toBeGreaterThan(m.s)
    expect(applyCredits(m, [{ conceptId: 'x', at: -1, weight: 0.5 }])).toEqual(m)
  })
  it('wrong or heavily hinted answers give no credit, and a concept never seen gets no schedule', () => {
    const c = chain()
    expect(creditsFrom(c, [ev({ conceptId: 'k.c', correct: false }), ev({ conceptId: 'k.c', hintsUsed: 3 })])).toEqual([])
    expect(dueConcepts([c], [ev({ conceptId: 'k.c', at: 0 })], 99 * DAY, false, 9).map((d) => d.conceptId)).toEqual(['k.c'])
  })
})

describe('exam mode', () => {
  const date = (d: number) => new Date(d).toISOString().slice(0, 10)
  it('caps intervals to a fraction of the days left and reverts after the date', () => {
    const m = { s: 100, d: 5, at: 0 }
    const exam = 20 * DAY
    expect(examDue(m, exam, 0)).toBeLessThan(10 * DAY)
    expect(examDue(m, exam, exam + DAY)).toBe(100 * DAY)
    expect(examDue(m, null, 0)).toBe(100 * DAY)
  })
  it('brings a far-off review forward in dueConcepts, and counts days left', () => {
    const now = Date.now()
    const e = [ev({ at: now - 3 * DAY })]
    const normal = chain()
    const examC = chain({ examDate: date(now + 6 * DAY) })
    const n = dueConcepts([normal], e, now, false, 9).length
    expect(dueConcepts([examC], e, now, false, 9).length).toBeGreaterThanOrEqual(n)
    expect(examDays(examC, now)).toBeGreaterThanOrEqual(6)
    expect(examDays(chain({ examDate: date(now - 5 * DAY) }), now)).toBeNull()
    expect(examDays(chain(), now)).toBeNull()
  })
})

