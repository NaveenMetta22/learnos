import { describe, expect, it, vi } from 'vitest'
import type { ConceptPack, Course, Evidence } from '../types.ts'
import { sameExpr } from './calc.ts'
import { dueQueue, formulaId } from './review.ts'
import { debugOn } from '../store.ts'

const DAY = 24 * 3600 * 1000, NOW = 100 * DAY
const course = (id: string) => ({ id, title: id, concepts: [{ id: `${id}.1`, title: `t${id}`, prereqs: [] }] }) as unknown as Course
const ev = (conceptId: string, rung: number, at: number, correct = true): Evidence => ({ itemId: conceptId + rung, conceptId, rung, kind: 'core', correct, hintsUsed: 0, session: 's', at })
const pack = (id: string): ConceptPack => ({ id, title: id, rungs: [{ rung: 0, practical: { formula: 'a*b' } }] }) as unknown as ConceptPack
const vars = { a: { min: 1, max: 9, step: 1 }, b: { min: 1, max: 9, step: 1 } }

describe('formula cards', () => {
  it('joins the queue after a correct answer, then follows its own schedule', () => {
    const c = [course('c1')], p = [pack('c1.1')]
    expect(dueQueue(c, [], p, NOW)).toEqual([])
    expect(dueQueue(c, [ev('c1.1', 0, NOW - 50 * DAY)], p, NOW).some((x) => x.formula)).toBe(true)
    const fid = formulaId('c1.1', 0)
    expect(dueQueue(c, [ev('c1.1', 0, NOW - 50 * DAY), ev(fid, 0, NOW)], p, NOW).some((x) => x.formula)).toBe(false)
  })
  it('mixes courses: none side by side while another is due', () => {
    const c = [course('c1'), course('c2')]
    const e = [ev('c1.1', 0, 1), ev('c2.1', 0, 2)]
    const q = dueQueue(c, e, [pack('c1.1'), pack('c2.1')], NOW)
    expect(q.length).toBe(4)
    q.slice(1).forEach((x, i) => expect(x.courseId).not.toBe(q[i].courseId))
  })
  it('sameExpr: a*b equals b*a, a+b does not', () => {
    expect(sameExpr('a*b', 'b*a', vars)).toBe(true)
    expect(sameExpr('a+b', 'a*b', vars)).toBe(false)
  })
})

describe('debugOn', () => {
  it('follows the URL or the stored switch', () => {
    const store: Record<string, string> = {}
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null })
    vi.stubGlobal('location', { search: '' })
    expect(debugOn()).toBe(false)
    store['learnos.debug'] = '1'
    expect(debugOn()).toBe(true)
    delete store['learnos.debug']
    vi.stubGlobal('location', { search: '?debug' })
    expect(debugOn()).toBe(true)
    vi.unstubAllGlobals()
  })
})

import { withoutOpen } from './review.ts'
import { courseIdOf } from '../db.ts'
describe('due list and card ids', () => {
  const item = (conceptId: string, f?: string) => ({ courseId: 'c', conceptId, title: conceptId, overdueDays: 0, ...(f ? { formula: { id: f, rung: 0 } } : {}) })
  it('keeps concept items when no formula card is open, and hides only the open one', () => {
    const due = [item('c.1'), item('c.2', 'f:c.2:0'), item('c.3', 'f:c.3:0')]
    expect(withoutOpen(due, null)).toHaveLength(3)
    expect(withoutOpen(due, due[1]).map((d) => d.conceptId)).toEqual(['c.1', 'c.3'])
    expect(withoutOpen(due, due[0])).toHaveLength(3)
  })
  it('a formula card id belongs to its course', () => {
    expect(courseIdOf('f:c.n:3')).toBe('c')
    expect(courseIdOf('c.n')).toBe('c')
  })
})
