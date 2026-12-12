import { describe, expect, it } from 'vitest'
import { cleanFigure, figureRead, figureText, questionFigure, sampleCurve } from './figure.ts'
import { evalWith } from './calc.ts'
import { breakPoints } from './plot.ts'
import { chainNodes, isRoute, pathAnswer, sameRoute } from './schematic.ts'
import type { Figure } from '../types.ts'

const fn = (expr: string, min = 0, max = 2, extra: object = {}) => ({ kind: 'function', x: { label: 'x', min, max }, y: { label: 'y' }, curves: [{ expr, label: 'f' }], ...extra })

describe('figure-only functions', () => {
  it('step, ramp, sign and wrap work in figures and nowhere else', () => {
    const pts = sampleCurve('step(x-0.7)*(x-0.7)/0.1', 0, 2)
    expect(pts.find((p) => Math.abs(p.x - 1) < 0.006)!.y).toBeCloseTo(3, 0)
    expect(pts[0].y).toBeCloseTo(0)
    expect(evalWith('ramp(x-1)', { x: 3 }, true)).toBe(2)
    expect(evalWith('sign(x)', { x: -4 }, true)).toBe(-1)
    expect(evalWith('wrap(x)', { x: 7 }, true)).toBeCloseTo(7 - 2 * Math.PI)
    expect(evalWith('step(x)', { x: 1 })).toBeNull() // typed answers and drills do not get them
  })
  it('a sawtooth and a switching curve are accepted', () => {
    expect(cleanFigure(fn('wrap(x)/6.28', 0, 20))).not.toBeNull()
    expect(cleanFigure(fn('step(sin(x))', 0, 12))).not.toBeNull()
  })
  it('a step breaks the drawn line at the jump', () => {
    const segs = breakPoints(sampleCurve('step(x-1)', 0, 2), { range: 1, jumpFrac: 0.4 })
    expect(segs.length).toBe(2)
  })
})

describe('regions', () => {
  const base = fn('x', 0, 10, { marks: [{ type: 'region', x: 1, x2: 4, label: 'first' }, { type: 'region', x: 4, x2: 9, label: 'second' }, { type: 'region', x: 5, x2: 2, label: 'bad' }, { type: 'region', x: 1, x2: 2 }] })
  it('keeps well-formed regions only', () => {
    const f = cleanFigure(base) as Extract<Figure, { kind: 'function' }>
    expect(f.marks!.map((m) => m.label)).toEqual(['first', 'second'])
    expect(figureText(f)).toContain('region first')
  })
  it('a question figure shows letters and hands back the real labels', () => {
    const q = questionFigure(cleanFigure(base)!)
    expect((q.fig as any).marks.map((m: any) => m.label)).toEqual(['A', 'B'])
    expect(q.regionLabels).toEqual(['first', 'second'])
    expect(figureText(q.fig)).not.toContain('first')
  })
})

describe('reading a figure', () => {
  it('curve read by y uses bisection; two crossings are ambiguous', () => {
    const f = cleanFigure(fn('x^2', 0, 4))!
    expect(figureRead(f, { curve: 0, y: 9 })).toBeCloseTo(3, 6)
    expect(figureRead(f, { curve: 0, x: 3 })).toBeCloseTo(9, 9)
    expect(figureRead(cleanFigure(fn('sin(x)', 0, 6))!, { curve: 0, y: 0.5 })).toBeNull()
  })
  it('a data line that doubles back is read by interpolation', () => {
    const line = cleanFigure({ kind: 'data', chart: 'line', x: { label: 'a' }, y: { label: 'b' }, points: [[0, 0], [4, 8], [4, 2], [0, 1]] })!
    expect((line as any).chart).toBe('line')
    expect(figureRead(line, { x: 2 })).toBeNull() // two different values at x=2 (the loop)
    const up = cleanFigure({ kind: 'data', chart: 'line', x: { label: 'a' }, y: { label: 'b' }, points: [[0, 0], [10, 20]] })!
    expect(figureRead(up, { x: 2.5 })).toBeCloseTo(5)
    expect(figureRead(up, { y: 10 })).toBeCloseTo(5)
  })
})

describe('stack and schematic validation', () => {
  it('stack is kept only with two or more curves', () => {
    const two = { kind: 'function', x: { label: 't', min: 0, max: 1 }, y: { label: 'v' }, curves: [{ expr: 'x', label: 'a' }, { expr: 'x^2', label: 'b' }], stack: true }
    expect((cleanFigure(two) as any).stack).toBe(true)
    expect((cleanFigure({ ...two, curves: [two.curves[0]] }) as any).stack).toBeUndefined()
  })
  const node = (id: string, x: number, y: number) => ({ id, x, y })
  const sch = (parts: object[], extra: object = {}) => ({ kind: 'schematic', nodes: [node('a', 0, 3), node('b', 4, 3), node('c', 8, 3), node('d', 4, 0)], parts, ...extra })
  const P = [{ type: 'source', from: 'a', to: 'b', label: 'Feed' }, { type: 'oneway', from: 'b', to: 'c', label: 'Gate' }, { type: 'box', from: 'b', to: 'd', label: 'Tank' }]
  it('accepts connected paths and builds the route text', () => {
    const f = cleanFigure(sch(P, { paths: [{ label: 'main', parts: [0, 1] }] })) as Extract<Figure, { kind: 'schematic' }>
    expect(pathAnswer(f, 0)).toBe('Feed → Gate')
    expect(sameRoute('feed -> gate', pathAnswer(f, 0)!)).toBe(true)
    expect(isRoute(f, 'Feed → Tank')).toBe(true)
    expect(isRoute(f, 'Gate → Tank')).toBe(false)
  })
  it('rejects a broken chain, a wrong direction, unknown endpoints, duplicate ids and too many parts', () => {
    expect(cleanFigure(sch(P, { paths: [{ label: 'x', parts: [0, 2, 1] }] }))).toBeNull() // Feed -> Tank ends at d, Gate starts at b
    expect(cleanFigure(sch(P, { paths: [{ label: 'x', parts: [1, 0] }] }))).toBeNull() // one-way walked backwards then disconnected
    expect(cleanFigure(sch([{ type: 'wire', from: 'a', to: 'zz', label: 'L' }]))).toBeNull()
    expect(cleanFigure({ ...sch(P), nodes: [node('a', 0, 0), node('a', 1, 1)] })).toBeNull()
    expect(cleanFigure(sch(Array.from({ length: 21 }, () => ({ type: 'wire', from: 'a', to: 'b', label: 'L' }))))).toBeNull()
    expect(cleanFigure(sch([{ type: 'wire', from: 'a', to: 'b', label: 'x'.repeat(30) }]))).not.toBeNull() // clipped to 24, not rejected
    expect(cleanFigure(sch([{ type: 'wire', from: 'a', to: 'b', label: '<b>' }]))).toBeNull()
    expect(chainNodes(P as any, [0, 1])).toEqual(['a', 'b', 'c'])
  })
})
