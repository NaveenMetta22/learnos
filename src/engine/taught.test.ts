import { describe, it, expect } from 'vitest'
import { buildTaught } from './taught.ts'

const rung: any = {
  rung: 1, label: 'x', predict: 'p', explanation: 'Air is thin. '.repeat(400), example: '',
  terms: [{ term: 'Pressure', plain: 'push per area' }],
  figure: { kind: 'function', title: 'Boiling curve' },
  practical: { formula: 'p = F / A', latex: 'p = \\frac{F}{A}' },
  items: [
    { id: 'a', kind: 'core', type: 'mcq', prompt: 'q', options: ['x', 'y'], correctIndex: 1, optionWhy: ['', 'w'], referenceAnswer: 'SECRET', hints: [], afterwards: '' },
    { id: 'b', kind: 'core', type: 'number', prompt: 'q2', answerNumber: 42, referenceAnswer: 'SECRET', hints: [], afterwards: '' },
  ],
}

describe('buildTaught', () => {
  const t = buildTaught(rung, { misconceptions: [{ wrong: 'Heat is a substance', fix: 'f' }] }, ['cold flows in'])
  it('has the expected shape and clips', () => {
    expect(t.rung).toBe(1)
    expect(t.explanation.length).toBe(3000)
    expect(t.terms).toEqual([{ term: 'Pressure', plain: 'push per area' }])
    expect(t.figures).toEqual([{ title: 'Boiling curve' }])
    expect(t.formulas).toEqual(['p = \\frac{F}{A}', 'p = F / A'])
    expect(t.misconceptions).toEqual(['Heat is a substance', 'cold flows in'])
    expect(t.itemTypes).toEqual(['mcq', 'number'])
  })
  it('holds no answer fields anywhere', () => {
    const s = JSON.stringify(t)
    for (const k of ['referenceAnswer', 'answerNumber', 'optionWhy', 'correctIndex', 'keyId', 'SECRET']) expect(s).not.toContain(k)
  })
})
