import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildModel, evaluate, plotSeries, propagate, sliderToValue, startValues, valueToSlider, SLIDER_STEPS, type PlayModel } from './playground.ts'
import { drawVars, evalWith } from './calc.ts'
import { verifySteps, type NumStep } from './numerical.ts'
import type { Practical } from '../types.ts'

const prac = (over: Partial<Practical> = {}): Practical => ({
  formula: 'F = m a', symbols: [{ sym: 'm', meaning: 'mass', unit: 'kg' }, { sym: 'a', meaning: 'acceleration', unit: 'm/s2' }], why: '', derivation: [], factors: [],
  drill: { question: 'q', expr: 'm*a', vars: { m: { min: 1, max: 100, step: 1 }, a: { min: 1, max: 50, step: 1 } }, unit: 'N' }, ...over,
})
const model = buildModel(prac())!
const steps = verifySteps([
  { text: 'a', expr: '1200*3', result: 3600, unit: '' },
  { text: 'b', expr: 's1/4', result: 900, unit: '' },
  { text: 'c', expr: 's2*2+10', result: 1810, unit: '' },
])

describe('buildModel', () => {
  it('builds params from drill with units and midpoint start', () => {
    expect(model.params.map((p) => [p.sym, p.unit])).toEqual([['m', 'kg'], ['a', 'm/s2']])
    expect(model.params[0].start).toBe(51)
    expect(evaluate(model, startValues(model))).toBe(51 * 26)
  })
  it('drill units beat symbol units', () => {
    const p = prac(); p.drill!.units = { m: 'g' }
    expect(buildModel(p)!.params[0].unit).toBe('g')
  })
  it('hides without drill or verified model', () => {
    expect(buildModel(prac({ drill: undefined }))).toBeNull()
  })
  it('hides on invalid ranges', () => {
    const p = prac(); p.drill!.vars.m = { min: 5, max: 1, step: 1 }
    expect(buildModel(p)).toBeNull()
  })
  it('hides when latex disagrees', () => {
    expect(buildModel(prac({ latex: 'F = m + a' }))).toBeNull()
    expect(buildModel(prac({ latex: 'F = m a' }))).not.toBeNull()
  })
  it('hides when defaults are undefined', () => {
    const p = prac(); p.drill!.expr = 'm/(a-a)'
    expect(buildModel(p)).toBeNull()
  })
  it('hides with more than 6 parameters', () => {
    const vars: any = {}; for (const s of 'abcdfgh') vars[s] = { min: 1, max: 5, step: 1 }
    const p = prac(); p.drill = { question: 'q', expr: 'a+b+c+d+f+g+h', vars, unit: '' }
    expect(buildModel(p)).toBeNull()
  })
  it('uses a verified numerical model: range value/10..value*10, start at value', () => {
    const numerical = { problem: 'p', steps, answer: 1810, unit: '', model: { expr: 'x*y', vars: [{ sym: 'x', value: 10, meaning: '', unit: 'm' }, { sym: 'y', value: 2, meaning: '', unit: 's' }] }, sensitivity: [] }
    const m = buildModel(prac({ drill: undefined, numerical }))!
    expect(m.params[0]).toMatchObject({ sym: 'x', min: 1, max: 100, start: 10, unit: 'm' })
    expect(evaluate(m, startValues(m))).toBe(20)
  })
  it('hides when the numerical has an unverified step', () => {
    const bad = verifySteps([{ text: 'a', expr: '2*2', result: 5, unit: '' }, { text: 'b', expr: 's1+1', result: 6, unit: '' }])
    const numerical = { problem: 'p', steps: bad, answer: null, unit: '', model: { expr: 'x', vars: [{ sym: 'x', value: 1, meaning: '', unit: '' }] }, sensitivity: [] }
    expect(buildModel(prac({ drill: undefined, numerical }))).toBeNull()
  })
  it('drill start comes from model vars when inside range', () => {
    const numerical = { problem: 'p', steps, answer: 1810, unit: '', model: { expr: 'm*a', vars: [{ sym: 'm', value: 7, meaning: '', unit: '' }, { sym: 'a', value: 999, meaning: '', unit: '' }] }, sensitivity: [] }
    const m = buildModel(prac({ numerical }))!
    expect(m.params[0].start).toBe(7)
    expect(m.params[1].start).toBe(26)
  })
})

describe('evaluate', () => {
  it('matches evalWith on 200 random points', () => {
    for (let i = 0; i < 200; i++) {
      const v = drawVars({ m: { min: 1, max: 100, step: 1 }, a: { min: 1, max: 50, step: 1 } })
      expect(evaluate(model, v)).toBe(evalWith('m*a', v))
    }
  })
  it('division by zero and non-finite give null', () => {
    const m: PlayModel = { expr: '1/(x-3)', params: [{ sym: 'x', min: 0, max: 10, step: 1, start: 1, unit: '', meaning: '' }] }
    expect(evaluate(m, { x: 3 })).toBeNull()
    expect(evaluate(m, { x: NaN })).toBeNull()
    expect(evaluate(m, { x: Infinity })).toBeNull()
    expect(evaluate({ expr: 'sqrt(x)', params: m.params }, { x: -1 })).toBeNull()
    expect(evaluate({ expr: 'x^x^x^x', params: m.params }, { x: 1e6 })).toBeNull()
  })
})

describe('sliders', () => {
  const lin: PlayModel = { expr: 'x', params: [{ sym: 'x', min: -5, max: 5, step: 1, start: 0, unit: '', meaning: '' }] }
  const log: PlayModel = { expr: 'x', params: [{ sym: 'x', min: 1, max: 1000, step: 1, start: 1, unit: '', meaning: '' }] }
  const near: PlayModel = { expr: 'x', params: [{ sym: 'x', min: 1, max: 50, step: 1, start: 1, unit: '', meaning: '' }] }
  for (const [name, m] of [['linear', lin], ['log', log], ['narrow', near]] as const) {
    const q = m.params[0]
    it(`${name}: exact ends and round trip`, () => {
      expect(sliderToValue(m, 'x', 0)).toBe(q.min)
      expect(sliderToValue(m, 'x', SLIDER_STEPS)).toBe(q.max)
      expect(valueToSlider(m, 'x', q.min)).toBe(0)
      expect(valueToSlider(m, 'x', q.max)).toBe(SLIDER_STEPS)
      for (let p = 0; p <= SLIDER_STEPS; p++) expect(valueToSlider(m, 'x', sliderToValue(m, 'x', p))).toBeCloseTo(p, 6)
    })
  }
  it('log scale is geometric at the middle, linear is arithmetic', () => {
    expect(sliderToValue(log, 'x', 100)).toBeCloseTo(Math.sqrt(1000), 6)
    expect(sliderToValue(near, 'x', 100)).toBeCloseTo(25.5, 6)
  })
  it('clamps and unknown symbol gives NaN', () => {
    expect(sliderToValue(lin, 'x', 999)).toBe(5)
    expect(sliderToValue(lin, 'x', -4)).toBe(-5)
    expect(sliderToValue(lin, 'z', 1)).toBeNaN()
  })
})

describe('plotSeries', () => {
  it('matches evaluate, spans the range', () => {
    const s = plotSeries(model, { m: 2, a: 3 }, 'm', 50)
    expect(s).toHaveLength(50)
    expect(s[0]).toEqual({ x: 1, y: 3 })
    expect(s[49]).toEqual({ x: 100, y: 300 })
    for (const p of s) expect(p.y).toBe(evalWith('m*a', { m: p.x, a: 3 }))
  })
  it('caps n at 200 and rejects n<2 and unknown symbol', () => {
    expect(plotSeries(model, { m: 2, a: 3 }, 'm', 9999)).toHaveLength(200)
    expect(plotSeries(model, { m: 2, a: 3 }, 'm', 1)).toEqual([])
    expect(plotSeries(model, { m: 2, a: 3 }, 'q')).toEqual([])
  })
  it('skips non-finite points', () => {
    const m: PlayModel = { expr: '1/(x-5)', params: [{ sym: 'x', min: 0, max: 10, step: 1, start: 1, unit: '', meaning: '' }] }
    const s = plotSeries(m, {}, 'x', 11)
    expect(s).toHaveLength(10)
    expect(s.every((p) => Number.isFinite(p.y) && p.x !== 5)).toBe(true)
  })
})

describe('propagate', () => {
  const ans = 1810
  it('factor 0 equals original', () => {
    for (let k = 0; k < 2; k++) {
      const r = propagate(steps, ans, k, 0) as any
      for (const row of r.rows) { expect(row.after).toBeCloseTo(row.before, 9); expect(row.deltaPct).toBeCloseTo(0, 9) }
    }
  })
  it('known 3-step chain', () => {
    const r = propagate(steps, ans, 0, 0.1) as any
    r.rows.forEach((x: any, i: number) => expect(x.after).toBeCloseTo([3960, 990, 1990][i], 6))
    expect(r.final.deltaPct).toBeCloseTo(((1990 - 1810) / 1810) * 100, 9)
    const d = propagate(steps, ans, 1, -0.1) as any
    expect(d.final.after).toBeCloseTo(1630, 9)
    for (const f of [-0.1, -0.01, 0.01, 0.1]) expect(propagate(steps, ans, 0, f)).not.toBeNull()
  })
  it('last step and unreferenced step are not reused later', () => {
    expect(propagate(steps, ans, 2, 0.1)).toBe('not reused later')
    const flat = verifySteps([{ text: 'a', expr: '2*3', result: 6, unit: '' }, { text: 'b', expr: '4+5', result: 9, unit: '' }])
    expect(propagate(flat, 9, 0, 0.1)).toBe('not reused later')
  })
  it('null when unverified, answer null, or bad k', () => {
    const bad = verifySteps([{ text: 'a', expr: '2*2', result: 5, unit: '' }, { text: 'b', expr: 's1+1', result: 6, unit: '' }])
    expect(propagate(bad, 6, 0, 0.1)).toBeNull()
    expect(propagate(steps, null, 0, 0.1)).toBeNull()
    expect(propagate(steps, ans, 7, 0.1)).toBeNull()
    expect(propagate(steps, ans, 0, NaN)).toBeNull()
    expect(propagate([], 1, 0, 0.1)).toBeNull()
  })
  it('division by zero downstream gives null', () => {
    const z: NumStep[] = verifySteps([{ text: 'a', expr: '4', result: 4, unit: '' }, { text: 'b', expr: '1/(s1-4+1)', result: 1, unit: '' }])
    expect(propagate(z, 1, 0, 0)).not.toBeNull()
    const z2 = verifySteps([{ text: 'a', expr: '4', result: 4, unit: '' }, { text: 'b', expr: '1/(s1-4)', result: 1, unit: '' }])
    expect(z2[1].verified).toBe(false) // 1/0 is null so the step never verifies
    expect(propagate(z2, 1, 0, 0.1)).toBeNull()
    const z3 = verifySteps([{ text: 'a', expr: '5', result: 5, unit: '' }, { text: 'b', expr: '1/(s1-4)', result: 1, unit: '' }])
    expect(propagate(z3, 1, 0, -0.2)).toBeNull() // s1 becomes 4, divide by zero
  })
})

describe('source hygiene', () => {
  for (const f of ['playground.ts', 'playguard.ts']) {
    it(`${f} has no eval or Function constructor`, () => {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')
      expect(src).not.toMatch(/\beval\s*\(/)
      expect(src).not.toMatch(/new\s+Function\s*\(/)
    })
  }
  it('carry-through before is an exact recompute and only dependent steps are listed', () => {
    const st = verifySteps([{ text: 'a', expr: '2*3', result: 6, unit: '' }, { text: 'b', expr: '10/3', result: 3.33, unit: '' }, { text: 'c', expr: 's1+s2', result: 9.33, unit: '' }])
    const r = propagate(st, 9.33, 0, 0.1) as any
    expect(r.rows.map((x: any) => x.step)).toEqual([0, 2]) // step 2 does not depend on step 1
    expect(r.rows[1].before).toBeCloseTo(28 / 3, 9)
    expect(r.final.deltaPct).toBeCloseTo((0.6 / (28 / 3)) * 100, 6) // about 6.43%
  })
})
