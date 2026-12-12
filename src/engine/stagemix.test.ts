import { describe, expect, it } from 'vitest'
import type { Course, Evidence } from '../types.ts'
import { stageHasStarted, stageMixDue } from './review.ts'

const course = { id: 'c', concepts: ['a', 'b', 'c', 'd'].map((id) => ({ id, title: id.toUpperCase(), prereqs: [] })) } as unknown as Course
const ev = (conceptId: string, o: Partial<Evidence> = {}): Evidence => ({ itemId: `${conceptId}1`, conceptId, rung: 0, kind: 'core', correct: true, hintsUsed: 0, session: 's', at: 1000, answer: 'x', ms: 900, ...o })
const NOW = 5 * 24 * 3600 * 1000

describe('mixed review for one stage', () => {
  it('draws only from the stage, only from started concepts, due or not', () => {
    const all = [ev('a'), ev('b'), ev('d')]
    expect(stageMixDue(course, ['a', 'b', 'c'], all, NOW).map((d) => d.conceptId).sort()).toEqual(['a', 'b'])
    expect(stageMixDue(course, ['d'], all, NOW).map((d) => d.conceptId)).toEqual(['d'])
    expect(stageMixDue(course, ['c'], all, NOW)).toEqual([])
  })
  it('a test-out answer alone (tagged or old untagged) does not start a concept', () => {
    const tagged = [ev('a', { source: 'testout' })]
    const oldCheck = [ev('b', { answer: undefined, ms: undefined })]
    expect(stageMixDue(course, ['a', 'b'], [...tagged, ...oldCheck], NOW)).toEqual([])
    expect(stageHasStarted(['a', 'b'], [...tagged, ...oldCheck])).toBe(false)
    expect(stageHasStarted(['a', 'b'], [...tagged, ev('b', { itemId: 'b2' })])).toBe(true)
  })
})
