import { describe, expect, it } from 'vitest'
import { diagnoseWith } from './diagnose.ts'
import { fence } from './api.ts'
import { DIAGNOSE_SYSTEM } from './prompts.ts'
import { earlierTrap, validTag } from '../src/engine/errortags.ts'

describe('error tags', () => {
  it('accepts only listed tags and the prompt lists them', () => {
    expect(validTag('unit-scale')).toBe('unit-scale')
    expect(validTag('made-up')).toBeUndefined()
    expect(validTag('toString')).toBeUndefined()
    expect(DIAGNOSE_SYSTEM).toContain('sign-direction')
  })
  it('the server keeps a valid tag and drops an invalid one', async () => {
    const r = { pattern: 'You slipped.', reteach: 'x', focus: ['a'] }
    expect((await diagnoseWith({ attempts: [] }, async () => ({ ...r, tag: 'sign-direction' }), fence) as any).tag).toBe('sign-direction')
    expect((await diagnoseWith({ attempts: [] }, async () => ({ ...r, tag: 'nonsense' }), fence) as any).tag).toBeUndefined()
  })
  it('finds the same tag only in a different course, newest first', () => {
    const courses = [{ id: 'a', title: 'Physics' }, { id: 'b', title: 'Maths' }, { id: 'c', title: 'Bio' }]
    const pr = (conceptId: string, updatedAt: number, tag: string) => ({ conceptId, updatedAt, state: { diag: { tag, pattern: `p-${conceptId}` } } })
    const rows = [pr('a.c1', 1, 'unit-scale'), pr('b.c1', 5, 'unit-scale'), pr('c.c1', 9, 'sign-direction'), pr('c.c2', 2, 'unit-scale')]
    expect(earlierTrap('unit-scale', 'c', courses, rows)).toEqual({ course: 'Maths', pattern: 'p-b.c1' })
    expect(earlierTrap('unit-scale', 'a', courses, [pr('a.c1', 1, 'unit-scale')])).toBeNull()
    expect(earlierTrap(undefined, 'a', courses, rows)).toBeNull()
  })
})
