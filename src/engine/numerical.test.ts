import { describe, expect, it } from 'vitest'
import { cleanNumerical, describeChange, evalNamed, sensitivityOf, substSteps, verifySteps } from './numerical.ts'

const steps = [
  { text: 'Mass times speed', expr: '1200*3', result: 3600, unit: 'kg m/s' },
  { text: 'Divide by time', expr: 's1/4', result: 900, unit: 'N' },
  { text: 'Wrong on purpose', expr: 's2*2', result: 1000, unit: 'N' },
  { text: 'Uses the wrong step', expr: 's3+1', result: 1801, unit: 'N' },
  { text: 'Not a calculation', expr: 'foo(4)', result: 2, unit: '' },
]
describe('step verification', () => {
  it('verifies each step and chains s1, s2', () => {
    const v = verifySteps(steps)
    expect(v.map((s) => s.verified)).toEqual([true, true, false, false, false])
  })
  it('a step that uses an unverified step is never verified, even if its own sum is right', () => expect(verifySteps(steps)[3].verified).toBe(false))
  it('rejects code, missing results and bad shapes', () => {
    expect(verifySteps([{ text: 't', expr: 'process.exit()', result: 1 }])[0].verified).toBe(false)
    expect(verifySteps([{ text: 't', expr: '1+1' }])[0].verified).toBe(false)
    expect(verifySteps('nope')).toEqual([])
  })
})
describe('sensitivity', () => {
  it('evaluates named values', () => {
    expect(evalNamed('m*v^2/2', { m: 2, v: 3 })).toBe(9)
    expect(evalNamed('m*x', { m: 2 })).toBeNull()
    expect(evalNamed('ab', { a: 1, b: 2 })).toBeNull()
  })
  it('computes doubling effects in code', () => {
    const { rows } = sensitivityOf({ expr: 'm*v^2/2', vars: [{ sym: 'm', value: 2, meaning: 'mass' }, { sym: 'v', value: 3, meaning: 'speed' }] }, 9)
    expect(rows.find((r) => r.sym === 'm')!.factor).toBeCloseTo(2)
    expect(rows.find((r) => r.sym === 'v')!.factor).toBeCloseTo(4)
    expect(rows.find((r) => r.sym === 'v')!.text).toContain('300%')
  })
  it('drops the table when the expression does not reproduce the answer', () => expect(sensitivityOf({ expr: 'm*v', vars: [{ sym: 'm', value: 2 }, { sym: 'v', value: 3 }] }, 9).rows).toEqual([]))
  it('words a fall and no change', () => {
    expect(describeChange('x', 0.5)).toContain('falls by about 50%')
    expect(describeChange('x', 1)).toContain('barely')
  })
})
describe('cleanNumerical', () => {
  it('keeps a good problem, flags the bad step, and needs 2 steps and a problem', () => {
    const n = cleanNumerical({ problem: 'p', unit: 'N', answer: 900, steps: steps.slice(0, 2), model: { expr: 'm*v/t', vars: [{ sym: 'm', value: 1200 }, { sym: 'v', value: 3 }, { sym: 't', value: 4 }] } })!
    expect(n.steps.filter((s) => s.verified).length).toBe(2)
    expect(n.answer).toBe(900)
    expect(n.sensitivity.length).toBe(3)
    expect(cleanNumerical({ problem: '', steps })).toBeUndefined()
    expect(cleanNumerical({ problem: 'p', steps: steps.slice(0, 1) })).toBeUndefined()
  })
  it('shows no final answer when the LAST step failed, even if an earlier one verified (no wrong unit on an earlier value)', () => {
    const n = cleanNumerical({ problem: 'p', unit: 'm/s^2', answer: 0.9, steps: [{ text: 'a', expr: '1200*3', result: 3600, unit: 'N' }, { text: 'b', expr: 's1/4', result: 900, unit: 'N' }, { text: 'c', expr: 's2/1000', result: 0.7, unit: 'm/s^2' }] })!
    expect(n.steps.map((s) => s.verified)).toEqual([true, true, false])
    expect(n.answer).toBeNull()
    expect(n.unit).toBe('')
    expect(n.sensitivity).toEqual([])
  })
  it('never reports an answer from an unverified step', () => expect(cleanNumerical({ problem: 'p', answer: 1000, steps: [steps[2], steps[3]] })!.answer).toBeNull())
})

describe('substSteps', () => {
  it('substitutes verified results and flags unusable ones', () => {
    expect(substSteps('s1/4+s2', (k) => (k === 1 ? 8 : k === 2 ? -2 : null))).toEqual({ sub: '(8)/4+(-2)', ok: true })
    expect(substSteps('s3*2', () => null).ok).toBe(false)
    expect(substSteps('1+1', () => null, false).ok).toBe(false)
  })
})
