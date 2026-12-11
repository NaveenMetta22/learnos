import { describe, expect, it } from 'vitest'
import type { Evidence } from '../types.ts'
import { fadeStage } from './fade.ts'

const ev = (id: string, o: Partial<Evidence> = {}): Evidence => ({ itemId: id, conceptId: 'c', rung: 3, kind: 'core', correct: true, hintsUsed: 0, session: 's', at: 1, ...o })
describe('fadeStage', () => {
  it('fades with distinct good answers on this step only', () => {
    expect(fadeStage([], 'c', 3)).toBe('full')
    expect(fadeStage([ev('a'), ev('a')], 'c', 3)).toBe('partial') // same item twice counts once
    expect(fadeStage([ev('a'), ev('b', { hintsUsed: 2 }), ev('c', { correct: false }), ev('d', { rung: 4 })], 'c', 3)).toBe('partial')
    expect(fadeStage([ev('a'), ev('b'), ev('c')], 'c', 3)).toBe('alone')
  })
})
