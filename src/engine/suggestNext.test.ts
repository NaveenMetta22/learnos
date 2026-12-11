import { describe, expect, it } from 'vitest'
import { suggestNext } from './suggestNext.ts'
const a = (s: string) => [...s].map((c) => ({ correct: c === '1' }))
describe('suggestNext', () => {
  it('fewer than 3 answers: more', () => { expect(suggestNext([])).toBe('more'); expect(suggestNext(a('11'))).toBe('more') })
  it('75% or more: next', () => { expect(suggestNext(a('11111'))).toBe('next'); expect(suggestNext(a('1101'))).toBe('next') })
  it('under 75%: review', () => { expect(suggestNext(a('1100'))).toBe('review'); expect(suggestNext(a('110011'))).toBe('review') })
  it('only the last 6 count', () => { expect(suggestNext(a('000000111111'))).toBe('next') })
})
