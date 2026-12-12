import { describe, expect, it } from 'vitest'
import { niceTicks, samplePlot, scalePlot } from './plot.ts'

const vars = { a: { min: 0, max: 10, step: 1 }, b: { min: 1, max: 5, step: 1 } }
describe('plot sampling', () => {
  it('gives 50 points over the range with others held', () => {
    const p = samplePlot('a * b', vars, 'a', { a: 3, b: 2 })
    expect(p).toHaveLength(50)
    expect(p[0]).toEqual({ x: 0, y: 0 })
    expect(p[49].x).toBe(10)
    expect(p[49].y).toBeCloseTo(20)
  })
  it('skips non-finite points', () => {
    const p = samplePlot('10 / a', vars, 'a', { a: 1, b: 1 })
    expect(p.length).toBe(49) // a = 0 divides by zero
    expect(p.every((q) => Number.isFinite(q.y))).toBe(true)
  })
  it('returns nothing for an unknown variable or a bad expression', () => {
    expect(samplePlot('a * b', vars, 'z', { a: 1, b: 1 })).toEqual([])
    expect(samplePlot('a * q', vars, 'a', { a: 1, b: 1 })).toEqual([])
  })
})
describe('niceTicks', () => {
  it.each([
    [2, 20, [5, 10, 15, 20]],
    [-20, -2, [-20, -15, -10, -5]],
    [0, 1, [0, 0.2, 0.4, 0.6, 0.8, 1]],
    [0.001, 0.005, [0.001, 0.002, 0.003, 0.004, 0.005]],
    [-3, 7, [-2, 0, 2, 4, 6]],
  ])('%s..%s', (a, b, want) => expect(niceTicks(a, b)).toEqual(want))
  it('stays within 6 ticks and inside the range, and keeps zero', () => {
    for (const [a, b] of [[0, 97], [-1.3, 8.7], [1234, 1299], [-0.07, 0.03], [0, 1e6]]) {
      const t = niceTicks(a, b)
      expect(t.length).toBeGreaterThanOrEqual(2); expect(t.length).toBeLessThanOrEqual(6)
      expect(t.every((v) => v >= a && v <= b)).toBe(true)
      if (a < 0 && b > 0) expect(t).toContain(0)
    }
    expect(niceTicks(1, 1)).toEqual([])
  })
})
describe('plot scaling', () => {
  const pad = { l: 10, r: 10, t: 10, b: 10 }
  it('maps the corners and flips y', () => {
    const s = scalePlot([{ x: 0, y: 0 }, { x: 10, y: 5 }], 120, 60, pad)!
    expect(s.path).toBe('M10.0 50.0 L110.0 10.0')
    expect([s.xMin, s.xMax, s.yMin, s.yMax]).toEqual([0, 10, 0, 5])
  })
  it('handles a flat line and too few points', () => {
    expect(scalePlot([{ x: 0, y: 3 }, { x: 1, y: 3 }], 120, 60, pad)!.path).toBe('M10.0 30.0 L110.0 30.0')
    expect(scalePlot([{ x: 0, y: 3 }], 120, 60, pad)).toBeNull()
  })
})

describe('niceTicks edge cases', () => {
  it('finishes on huge offsets with unique labels', () => {
    for (const [a, b] of [[1e10, 1e10 + 1e-5], [3e8, 3e8 + 1e-6], [1e300, 1.5e300], [1e-300, 2e-300], [-9, -1], [-5, 5]]) {
      const t = niceTicks(a, b)
      expect(t.length).toBeLessThanOrEqual(6)
      expect(new Set(t.map(String)).size).toBe(t.length)
    }
    expect(niceTicks(-5, 5)).toContain(0)
  })
  it('refuses bad input', () => {
    for (const [a, b] of [[1, 1], [NaN, 1], [0, Infinity], [2, 1]]) expect(niceTicks(a, b)).toEqual([])
  })
  it('scalePlot treats a float-noise range as a flat line with one tick', () => {
    const pad = { l: 10, r: 10, t: 10, b: 10 }
    const sc = scalePlot([{ x: 0, y: 1e10 }, { x: 1, y: 1e10 + 1e-5 }], 120, 60, pad)!
    expect(sc.yTicks).toEqual([1e10])
    expect(sc.path).toBe('M10.0 30.0 L110.0 30.0')
    expect(scalePlot([{ x: 0, y: 1e300 }, { x: 1, y: 1e300 }], 120, 60, pad)!.yTicks).toEqual([1e300])
  })
})
