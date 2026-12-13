import { describe, expect, it } from 'vitest'
import { inlineModel, planFormulas, revealsOpen, displayFormulas } from './formulaplay.ts'
import { evalWith } from './calc.ts'
import { evaluate, startValues } from './playground.ts'
import type { Practical } from '../types.ts'

const prac = (over: Partial<Practical> = {}): Practical => ({ formula: 'F = m a', symbols: [{ sym: 'm', meaning: 'mass', unit: 'kg' }, { sym: 'a', meaning: 'acceleration', unit: 'm/s^2' }], why: '', derivation: [], factors: [], ...over })
const withModel = prac({ numerical: { problem: 'p', steps: [], answer: null, unit: '', sensitivity: [], model: { expr: 'm*a', vars: [{ sym: 'm', value: 4, meaning: 'mass', unit: 'kg' }, { sym: 'a', value: 3, meaning: 'acc', unit: 'm/s^2' }] } } })

describe('inlineModel', () => {
  it('builds a model whose output matches evalWith', () => {
    const m = inlineModel('F = m a', withModel)!
    expect(m).not.toBeNull()
    expect(m.madeUp).toBe(false)
    expect(inlineModel('F = m k', withModel)!.madeUp).toBe(true) // k has no verified value
    const pm = inlineModel('F = m a')!
    const v = startValues(pm)
    expect(evaluate(pm, v)).toBe(evalWith(pm.expr, v))
    expect(pm.params.map((q) => q.display)).toEqual(['m', 'a'])
    expect(evaluate(pm, v)).toBe(1)
  })
  it('uses verified ranges and symbols when the practical has them', () => {
    const m = inlineModel('P = m a', withModel)!
    const q = m.params[0]
    expect(m.madeUp).toBe(false)
    expect([q.min, q.max, q.start]).toEqual([0.4, 40, 4])
    expect(q.unit).toBe('kg'); expect(q.meaning).toBe('mass')
  })
  it('gives nothing for plain text, numbers only, or more than 4 names', () => {
    expect(inlineModel('hello world')).toBeNull()
    expect(inlineModel('2 + 3')).toBeNull()
    expect(inlineModel('y = a + b + c + d + f')).toBeNull()
  })
  it('is hidden while an open drill is the same formula, and shown once answered', () => {
    const d = { expr: 'm*a', vars: { m: { min: 1, max: 9, step: 1 }, a: { min: 1, max: 9, step: 1 } }, answered: false }
    expect(inlineModel('F = m a', undefined, [d])).toBeNull()
    expect(revealsOpen(inlineModel('F = m a')!, [d])).toBe(true)
    expect(inlineModel('F = m a', undefined, [{ ...d, answered: true }])).not.toBeNull()
  })
})

describe('planFormulas', () => {
  const f = ['a = b c', 'x = y z', 'p = q r', 's = t u', 'g = h i']
  const parts = f.map((t) => `Text $$${t}$$ more`)
  it('caps at 3 per lesson', () => {
    const plan = planFormulas([parts])
    expect(plan[0].size).toBe(3)
  })
  it('only display math, one per part, no repeats or skipped expressions', () => {
    expect(displayFormulas('inline $a = b c$ here')).toEqual([])
    const plan = planFormulas([['$$a = b c$$ and $$x = y z$$'], ['$$a = b c$$', 'no math']], undefined, undefined, [])
    expect(plan[0].get(0)!.tex).toBe('a = b c')
    expect(plan[1].size).toBe(0)
    expect(planFormulas([['$$a = b c$$']], undefined, undefined, ['a=bc'])[0].size).toBe(0)
  })
})
