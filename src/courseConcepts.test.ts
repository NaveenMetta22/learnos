import { describe, expect, it } from 'vitest'
import { beyondConcepts, courseConcepts, hasBeyond } from './courseConcepts.ts'

const k = (id: string, extra?: boolean) => ({ id, ...(extra ? { extra } : {}) })

describe('courseConcepts', () => {
  it('leaves out "Beyond your course" concepts', () => {
    const c = { concepts: [k('a'), k('b', true), k('c')] }
    expect(courseConcepts(c).map((x) => x.id)).toEqual(['a', 'c'])
    expect(beyondConcepts(c).map((x) => x.id)).toEqual(['b'])
    expect(hasBeyond(c)).toBe(true)
    expect(hasBeyond({ concepts: [k('a')] })).toBe(false)
  })
})
