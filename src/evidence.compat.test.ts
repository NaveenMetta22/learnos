import { describe, expect, it } from 'vitest'
import type { Evidence } from './types.ts'
describe('evidence records', () => {
  it('old records without an answer still fit the type and read as empty', () => {
    const old: Evidence = { itemId: 'i', conceptId: 'c', rung: 0, kind: 'core', correct: false, hintsUsed: 0, session: 's', at: 1 }
    expect(old.answer ?? '').toBe('')
  })
  it('a test-out answer saved before the source tag is recognised; a lesson answer is not', async () => {
    const { isTestOut } = await import('./engine/depth.ts')
    const old: Evidence = { itemId: 'i', conceptId: 'c', rung: 0, kind: 'core', correct: true, hintsUsed: 0, session: 's', at: 1 }
    expect(isTestOut([old], old)).toBe(true)
    expect(isTestOut([{ ...old, source: 'testout', answer: 'a' }], { ...old, source: 'testout', answer: 'a' })).toBe(true)
    const lesson = { ...old, answer: 'a', ms: 800 }
    expect(isTestOut([lesson], lesson)).toBe(false)
  })
})
