import { describe, expect, it } from 'vitest'
import { samplePlot, scalePlot } from './plot.ts'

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
