// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import axe from 'axe-core'
import Figure from './Figure.tsx'
import { cleanFigure } from '../engine/figure.ts'

const ax = { label: 'a', unit: 'V' }
const raws = [
  { kind: 'function', x: { label: 'V', unit: 'V', min: 0, max: 0.8 }, y: { label: 'I', unit: 'A', min: 0, max: 0.1 }, curves: [{ expr: '1e-12*(exp(x/0.026)-1)', label: 'diode' }, { expr: 'sin(x)', label: 's' }], marks: [{ type: 'point', x: 0.5 }, { type: 'tangent', x: 0.4 }, { type: 'area', x: 0.1, x2: 0.3 }, { type: 'vline', x: 0.6 }] },
  { kind: 'function', x: { label: 'x', min: 0, max: 10 }, y: { label: 'y' }, curves: [{ expr: 'exp(x*3)', label: 'e' }] },
  { kind: 'data', chart: 'scatter', x: ax, y: ax, points: [[0, 1], [1, 3], [2, 5.5]], fit: 'linear' },
  { kind: 'data', chart: 'histogram', x: ax, y: ax, points: [[0, 3], [1, 5]] },
  { kind: 'data', chart: 'bar', x: ax, y: ax, points: [['a', 3], ['b', 5]] },
  { kind: 'data', chart: 'step', x: ax, y: ax, points: [[0, 0], [1, 5], [2, 0]] },
  { kind: 'matrix', rows: [[1, 2], [3, 4]] },
  { kind: 'vectors', vectors: [{ x: 1, y: 2, label: 'v' }], transform: [[2, 0], [0, 1]] },
  { kind: 'vectors', vectors: [{ x: 1, y: 2, label: 'v' }] },
]
describe('Figure', () => {
  raws.forEach((r, i) => it(`draws ${r.kind} #${i}`, () => {
    const fig = cleanFigure({ ...r, title: 'T', caption: 'C' })!
    expect(fig).not.toBeNull()
    const { container } = render(<Figure figure={fig} />)
    expect(container.querySelector('[role=img]')?.getAttribute('aria-label')).toContain('T')
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
  }))
})

const SVG = '<svg viewBox="0 0 100 60"><rect x="5" y="5" width="40" height="20"/><text x="10" y="40" text-anchor="middle">Source</text></svg>'
describe('Figure svg', () => {
  it('draws labels, note and caption', () => {
    const fig = cleanFigure({ kind: 'svg', caption: 'A box', svg: SVG })!
    const { container, getByText } = render(<Figure figure={fig} />)
    getByText('Source'); getByText('A box'); getByText('AI-drawn diagram, not to scale')
    const s = container.querySelector('svg')!
    expect(s.getAttribute('role')).toBe('img')
    expect(s.getAttribute('aria-label')).toBe('A box')
    expect(s.getAttribute('stroke')).toBe('currentColor')
    expect(container.querySelector('img')).toBeNull()
  })
  it('hostile svg never reaches the DOM', () => {
    const hostile = '<svg viewBox="0 0 10 10" onload="x()"><script>alert(1)</script></svg>'
    expect(cleanFigure({ kind: 'svg', caption: 'c', svg: hostile })).toBeNull()
    // also bypass cleanFigure: Figure re-parses and renders nothing for bad input
    const { container } = render(<Figure figure={{ kind: 'svg', caption: 'c', svg: hostile }} />)
    const h = '<svg viewBox="0 0 10 10" onload="x()"><g href="javascript:x()" onclick="y()"><rect x="1" y="1" width="2" height="2" href="j" onload="z()"/></g></svg>'
    const r2 = render(<Figure figure={{ kind: 'svg', caption: 'c', svg: h }} />)
    for (const c of [container, r2.container]) {
      expect(c.querySelector('script')).toBeNull()
      expect(c.innerHTML).not.toMatch(/\son\w+=|href|script|javascript/i)
    }
    expect(r2.container.querySelector('rect')).not.toBeNull()
  })
  it('has no axe violations', async () => {
    const { container } = render(<Figure figure={cleanFigure({ kind: 'svg', caption: 'A box', svg: SVG })!} />)
    const r = await axe.run(container, { resultTypes: ['violations'] })
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
  })
})
