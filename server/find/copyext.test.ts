import { describe, expect, it } from 'vitest'
import { copiesExtract, findCopied } from './copyext.ts'

const EX = 'The second law of thermodynamics states that the entropy of an isolated system never decreases over time.'
describe('copy check', () => {
  it('flags an 8-word run, ignoring case and punctuation', () => {
    const t = 'In class we saw that, the ENTROPY of an isolated system, never decreases over time, which matters.'
    const h = findCopied(t, [EX])
    expect(h).toHaveLength(1)
    expect(h[0].run).toContain('entropy of an isolated system never decreases over time')
  })
  it('does not flag a 7-word run or a paraphrase', () => {
    expect(copiesExtract('the entropy of an isolated system never decreases', [EX])).toBe(true) // exactly 8 words
    expect(copiesExtract('Total disorder cannot fall inside a sealed box as time passes.', [EX])).toBe(false)
    expect(copiesExtract('entropy of an isolated system never decreases', [EX])).toBe(false) // 7 words
  })
})
