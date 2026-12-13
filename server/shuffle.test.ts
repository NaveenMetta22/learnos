import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gradeSealed, peekKey, sealItem } from './seal.ts'

const raw = (over: object = {}) => ({ kind: 'core', type: 'mcq', prompt: 'Which is a light source?', options: ['Sun', 'Moon', 'Mirror', 'Window'], correctIndex: 0, optionWhy: ['right', 'wrong a', 'wrong b', 'wrong c'], hints: ['a', 'b', 'c'], ...over })
const noCheck = async () => ({ verdict: 'correct', feedback: '' })
const keyOf = (it: any) => peekKey(it.keyId) as any

beforeEach(() => { process.env.LEARNOS_KEEP_ORDER = '' }) // the real behaviour, not the fixed order the other tests use
afterEach(() => { process.env.LEARNOS_KEEP_ORDER = '1' })

describe('choices are mixed', () => {
  it('the right answer does not always come first, and the key moves with it', async () => {
    const seen = new Set<number>()
    for (let n = 0; n < 60; n++) {
      const it: any = sealItem(raw())
      const key = keyOf(it)
      expect(it.options).toEqual(key.options)
      expect(key.options[key.correctIndex]).toBe('Sun')
      expect(key.optionWhy[key.correctIndex]).toBe('right') // the per-option notes follow their options
      expect([...key.options].sort()).toEqual(['Mirror', 'Moon', 'Sun', 'Window'])
      seen.add(key.correctIndex)
      const shownIdx = it.options.indexOf('Sun')
      expect((await gradeSealed(it.keyId, shownIdx, '', noCheck)).ok).toBe(true) // grading follows the shown position
      expect((await gradeSealed(it.keyId, (shownIdx + 1) % 4, '', noCheck)).ok).toBe(false)
    }
    expect(seen.size).toBeGreaterThanOrEqual(3) // 60 draws over 4 places
  })
  it('options that point at each other keep the writer\'s order', () => {
    const opts = ['Heat', 'Light', 'Both of the above', 'Neither']
    for (let n = 0; n < 20; n++) expect(keyOf(sealItem(raw({ options: opts, correctIndex: 2, optionWhy: [] }))).options).toEqual(opts)
  })
})
