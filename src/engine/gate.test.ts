import { describe, expect, it } from 'vitest'
import type { Evidence } from '../types.ts'
import { normTitle } from '../../server/outline.ts'
import { isTestOut, placementList, topicReached, unmetPrereqs } from './depth.ts'

const course = { concepts: [{ id: 'a', prereqs: [] as string[] }, { id: 'b', prereqs: ['a'] }, { id: 'x', prereqs: [] as string[] }, { id: 'y', prereqs: ['gone'] }] }
const e = (conceptId: string, correct: boolean, source?: 'testout'): Evidence => ({ itemId: `${conceptId}1`, conceptId, rung: 0, kind: 'core', correct, hintsUsed: 0, session: 's', at: 1, ...(source ? {} : { answer: 'x', ms: 900 }), ...(source ? { source } : {}) })

describe('one gate for every path', () => {
  it('a concept with no prerequisite is locked behind the previous one', () => {
    expect(unmetPrereqs([], course, 'x')).toEqual(['b'])
    expect(topicReached([], course, 'x')).toBe(false)
    expect(unmetPrereqs([], course, 'y')).toEqual(['x']) // only invalid prerequisites: the previous one
    expect(unmetPrereqs([], course, 'a')).toEqual([])
  })
  it('a failed test-out answer does not unlock; a lesson answer does', () => {
    expect(unmetPrereqs([e('x', false, 'testout')], course, 'x')).toEqual(['b'])
    expect(topicReached([e('x', false, 'testout')], course, 'x')).toBe(false)
    expect(unmetPrereqs([e('x', false)], course, 'x')).toEqual([])
  })
  it('old test-out answers (no source tag) do not unlock; normal old and new answers do', () => {
    const bare = (conceptId: string, n: number, extra: Partial<Evidence> = {}): Evidence => ({ itemId: `${conceptId}${n}`, conceptId, rung: 0, kind: 'core', correct: false, hintsUsed: 0, session: 's', at: n, ...extra })
    const oldCheck = [bare('x', 1), bare('x', 2)]
    expect(unmetPrereqs(oldCheck, course, 'x')).toEqual(['b'])
    expect(topicReached(oldCheck, course, 'x')).toBe(false)
    expect(oldCheck.every((r) => isTestOut(oldCheck, r))).toBe(true)
    expect(unmetPrereqs([bare('x', 1, { answer: 'a', ms: 5 })], course, 'x')).toEqual([]) // lesson answers carry answer and time
    expect(unmetPrereqs([bare('x', 1, { hintsUsed: 1 })], course, 'x')).toEqual([])
    expect(unmetPrereqs([bare('x', 1, { rung: 1 })], course, 'x')).toEqual([])
    expect(unmetPrereqs([bare('x', 1), bare('x', 2), bare('x', 3), bare('x', 4)], course, 'x')).toEqual([]) // a check has at most 3
    expect(unmetPrereqs([bare('x', 1), bare('x', 2, { session: 't' })], course, 'x')).toEqual([])
    expect(unmetPrereqs([bare('x', 1), bare('x', 2, { answer: 'a' })], course, 'x')).toEqual([])
  })
  it('placement walks the course in order through the same gate', () => {
    expect(placementList([], course).map((k) => k.id)).toEqual(['a', 'b', 'x'])
  })
  it('plural-insensitive titles match', () => expect(normTitle('Derivative')).toBe(normTitle('Derivatives')))
})
