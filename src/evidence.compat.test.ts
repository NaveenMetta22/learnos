import { describe, expect, it } from 'vitest'
import type { Evidence } from './types.ts'
describe('evidence records', () => {
  it('old records without an answer still fit the type and read as empty', () => {
    const old: Evidence = { itemId: 'i', conceptId: 'c', rung: 0, kind: 'core', correct: false, hintsUsed: 0, session: 's', at: 1 }
    expect(old.answer ?? '').toBe('')
  })
})
