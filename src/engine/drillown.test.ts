import { describe, expect, it } from 'vitest'
import { drillIsOwn } from './drillown.ts'

const r1 = { min: 1, max: 9, step: 1 }
const p = { formula: 'F = m * a', latex: 'F = m a', symbols: [{ sym: 'F' }, { sym: 'm' }, { sym: 'a' }] }
describe('drill must be the lesson formula', () => {
  it('drops a bare-variable stand-in and keeps a drill with two of the formula variables', () => {
    expect(drillIsOwn({ expr: '-a', vars: { a: r1 } }, p)).toBe(false)
    expect(drillIsOwn({ expr: 'm*a', vars: { m: r1, a: r1 } }, p)).toBe(true)
  })
  it('drops a drill sharing no variable with the formula', () => {
    expect(drillIsOwn({ expr: 'x*y', vars: { x: r1, y: r1 } }, p)).toBe(false)
    expect(drillIsOwn({ expr: 'x*a', vars: { x: r1, a: r1 } }, p)).toBe(true)
  })
  it('without any formula variable to compare, two variables are enough', () => {
    expect(drillIsOwn({ expr: 'x*y', vars: { x: r1, y: r1 } }, { formula: '' })).toBe(true)
  })
  it('keeps a valid one-variable formula, rejects bare, negated and scaled variables', () => {
    const q = { formula: 'f = 1/T', latex: 'f = \\frac{1}{T}', symbols: [{ sym: 'f' }, { sym: 'T' }] }
    expect(drillIsOwn({ expr: '1/T', vars: { T: r1 } }, q)).toBe(true)
    expect(drillIsOwn({ expr: 'a^2', vars: { a: r1 } }, { formula: 'y = a^2' })).toBe(true)
    for (const e of ['a', '-a', '2*a', 'a/3', '(a)*5']) expect(drillIsOwn({ expr: e, vars: { a: r1 } }, p), e).toBe(false)
    expect(drillIsOwn({ expr: 'a*3', vars: { a: r1 } }, { formula: '', symbols: [{ sym: 'a' }] })).toBe(true) // the formula itself has one variable
    expect(drillIsOwn({ expr: '5', vars: {} }, p)).toBe(false)
    expect(drillIsOwn({ expr: '1/x', vars: { x: r1 } }, p)).toBe(false) // shares nothing
  })
  it('the playground falls back without a drill', async () => {
    const { buildModel } = await import('./playground.ts')
    const base: any = { formula: 'F = m a', symbols: [], why: '', derivation: [], factors: [] }
    expect(buildModel(base)).toBeNull() // no drill, no verified numerical model: no playground, the lesson stays
  })
})
