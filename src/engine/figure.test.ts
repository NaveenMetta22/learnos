import { describe, expect, it } from 'vitest'
import { areaUnder, cleanFigure, figureText, figureValueAt, linearFit, matrixTex, tangentAt } from './figure.ts'
import { evalWith } from './calc.ts'
import type { Figure } from '../types.ts'

const fn = (expr: string, min = 0, max = 2, extra: object = {}) => ({ kind: 'function', x: { label: 'x', min, max }, y: { label: 'y' }, curves: [{ expr, label: 'f' }], ...extra })
type Fn = Extract<Figure, { kind: 'function' }>

describe('cleanFigure', () => {
  it('accepts a sine and the diode curve', () => {
    expect(cleanFigure(fn('sin(x)', 0, 6.28))).not.toBeNull()
    const d = cleanFigure({ ...fn('1e-12*(exp(x/0.026)-1)', 0, 0.8), y: { label: 'I', unit: 'A', min: 0, max: 0.1 } })
    expect(d?.kind).toBe('function')
  })
  it('accepts t as the variable', () => {
    const f = cleanFigure(fn('sin(t)', 0, 3))!
    expect(figureValueAt(f, 0, 1)).toBeCloseTo(Math.sin(1))
  })
  it('computes tangent and area', () => {
    const f = cleanFigure(fn('x^2', 0, 2, { marks: [{ type: 'tangent', x: 1 }] })) as Fn
    expect(tangentAt(f, 1)!.slope).toBeCloseTo(2, 4)
    const g = cleanFigure(fn('x', 0, 2)) as Fn
    expect(areaUnder(g, 0, 2)).toBeCloseTo(2, 6)
  })
  it('linear fit, histogram, bar, step', () => {
    expect(linearFit([[0, 1], [1, 3], [2, 5]])).toEqual({ m: 2, c: 1 } as never)
    const d = (chart: string, points: unknown[], extra = {}) => cleanFigure({ kind: 'data', chart, x: { label: 'a' }, y: { label: 'b' }, points, ...extra })
    expect((d('scatter', [[0, 1], [1, 3]], { fit: 'linear' }) as { fit?: string }).fit).toBe('linear')
    expect(d('histogram', [[0, 3], [1, 5]])).not.toBeNull()
    expect(d('bar', [['red', 3], ['blue', 5]])).not.toBeNull()
    expect(d('step', [[0, 0], [1, 5], [2, 0]])).not.toBeNull()
    expect(d('scatter', [['a', 1]])).toBeNull()
  })
  it('matrix text and vectors', () => {
    expect(matrixTex([[1, 2], [3, 4]])).toBe('$\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}$')
    expect(cleanFigure({ kind: 'matrix', rows: [[1, 2], [3]] })).toBeNull()
    expect(cleanFigure({ kind: 'vectors', vectors: [{ x: 1, y: 0, label: 'e1' }], transform: [[0, -1], [1, 0]] })).not.toBeNull()
  })
  it('rejects bad input', () => {
    expect(cleanFigure({ kind: 'pie' })).toBeNull()
    expect(cleanFigure(null)).toBeNull()
    expect(cleanFigure(fn('foo(1)'))).toBeNull()
    expect(cleanFigure(fn('sqrt(0-1-x*x)'))).toBeNull()
    expect(cleanFigure(fn('x', 2, 2))).toBeNull()
    expect(cleanFigure({ kind: 'data', chart: 'scatter', x: { label: 'a' }, y: { label: 'b' }, points: Array.from({ length: 300 }, (_, i) => [i, i]) })).toBeNull()
    expect(cleanFigure({ ...fn('x'), title: '<script>alert(1)</script>' })).toBeNull()
    expect(cleanFigure({ ...fn('x'), caption: 'see \\href' })).toBeNull()
    expect(cleanFigure(fn('x', 0, 1e12))).toBeNull()
    expect(cleanFigure({ kind: 'matrix', rows: [[1e12]] })).toBeNull()
  })
  it('drops unknown keys and trims text', () => {
    const f = cleanFigure({ ...fn('x'), evil: 1, title: 'a'.repeat(100) }) as unknown as Record<string, unknown>
    expect(f.evil).toBeUndefined()
    expect((f.title as string).length).toBe(60)
  })
  it('figureValueAt matches evalWith; text describes', () => {
    const f = cleanFigure(fn('x^2+1', 0, 3))!
    expect(figureValueAt(f, 0, 1.5)).toBe(evalWith('x^2+1', { x: 1.5 }))
    expect(figureValueAt(f, 1, 1)).toBeNull()
    expect(figureText({ ...f, title: 'T' } as Figure)).toContain('T')
  })
})

describe('cleanFigure svg', () => {
  const svg = '<svg  viewBox="0 0 100 60"><text x="10.0" y="40">Source</text></svg>'
  it('keeps canonical svg, idempotent, text in figureText', () => {
    const f = cleanFigure({ kind: 'svg', caption: 'A\u0007 box', svg, at: 1 })!
    expect(f.kind === 'svg' && f.svg).toBe('<svg viewBox="0 0 100 60"><text x="10" y="40">Source</text></svg>')
    expect(cleanFigure(f)).toEqual(f)
    const t = figureText(f)
    expect(t).toContain('Source')
    expect(t).toContain('A box')
  })
  it('rejects bad input without throwing', () => {
    expect(cleanFigure({ kind: 'svg', caption: '', svg })).toBeNull()
    expect(cleanFigure({ kind: 'svg', caption: 'c' })).toBeNull()
    expect(cleanFigure({ kind: 'svg', caption: 'c', svg: '<svg viewBox="0 0 1 1"><script/></svg>' })).toBeNull()
    expect(cleanFigure({ kind: 'svg', caption: 'x'.repeat(201), svg })).not.toBeNull() // truncated, not rejected
  })
})

describe('cleanFigure at', () => {
  it('keeps an integer 0..40, drops anything else', () => {
    expect((cleanFigure({ ...fn('x'), at: 3 }) as any).at).toBe(3)
    expect((cleanFigure({ ...fn('x'), at: 0 }) as any).at).toBe(0)
    for (const a of [-1, 41, 1.5, '2', null]) expect(cleanFigure({ ...fn('x'), at: a })).not.toHaveProperty('at')
  })
})
