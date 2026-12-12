import { describe, expect, it } from 'vitest'
import type { Evidence } from '../types.ts'
import { breakerTarget } from './breaker.ts'

const ev = (conceptId: string, correct: boolean, at: number, rung = 0): Evidence => ({ itemId: `${conceptId}${at}${rung}`, conceptId, rung, kind: 'core', correct, hintsUsed: 0, session: 's', at })

describe('3-strike breaker', () => {
  const miss3 = [ev('c', false, 1), ev('c', true, 2), ev('c', false, 3), ev('c', false, 4)]
  it('never fires without a prerequisite', () => expect(breakerTarget(miss3, 'c', 0, [])).toBeNull())
  it('fires on 3 misses within the last 4 on the current step', () => expect(breakerTarget(miss3, 'c', 0, ['p'])).toBe('p'))
  it('does not fire on 2 misses, or on misses of another step', () => {
    expect(breakerTarget([ev('c', false, 1), ev('c', false, 2), ev('c', true, 3)], 'c', 0, ['p'])).toBeNull()
    expect(breakerTarget(miss3, 'c', 1, ['p'])).toBeNull()
  })
  it('stops firing once a right answer pushes a miss out of the last four', () => expect(breakerTarget([...miss3, ev('c', true, 5)], 'c', 0, ['p'])).toBeNull())
  it('picks the weakest prerequisite, not the last one', () => {
    const strong = [ev('a', true, 1), ev('a', true, 2), ev('a', true, 3)]
    const weak = [ev('b', false, 1), ev('b', false, 2)]
    expect(breakerTarget([...miss3, ...strong, ...weak], 'c', 0, ['b', 'a'])).toBe('b')
    expect(breakerTarget([...miss3, ...strong, ...weak], 'c', 0, ['a', 'b'])).toBe('b')
  })
})
