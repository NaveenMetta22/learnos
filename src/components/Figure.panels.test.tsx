// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Figure from './Figure.tsx'
import { cleanFigure } from '../engine/figure.ts'

describe('stacked panels, regions and schematics', () => {
  it('draws one panel per curve on a shared axis', () => {
    const f = cleanFigure({ kind: 'function', x: { label: 't', unit: 's', min: 0, max: 10 }, y: { label: 'v' }, stack: true, curves: [{ expr: 'sin(x)', label: 'in' }, { expr: 'step(sin(x))', label: 'out' }, { expr: 'ramp(wrap(x))', label: 'saw' }] })!
    const { container } = render(<Figure figure={f} />)
    expect(container.querySelectorAll('svg[data-panel]')).toHaveLength(3)
    expect(container.querySelectorAll('path[stroke-width="2"]').length).toBeGreaterThanOrEqual(3)
  })
  it('draws region labels', () => {
    const f = cleanFigure({ kind: 'function', x: { label: 'x', min: 0, max: 10 }, y: { label: 'y' }, curves: [{ expr: 'x', label: 'f' }], marks: [{ type: 'region', x: 1, x2: 4, label: 'lower band' }] })!
    expect(render(<Figure figure={f} />).container.textContent).toContain('lower band')
  })
  it('draws a schematic with its parts, a title for screen readers and a route key', () => {
    const f = cleanFigure({ kind: 'schematic', title: 'Flow', nodes: [{ id: 'a', x: 0, y: 3 }, { id: 'b', x: 5, y: 3 }, { id: 'c', x: 9, y: 3 }], parts: [{ type: 'source', from: 'a', to: 'b', label: 'Feed' }, { type: 'switch', from: 'b', to: 'c', ctrl: 'a', label: 'Gate' }], paths: [{ label: 'main route', parts: [0, 1] }] })!
    const { container } = render(<Figure figure={f} />)
    expect(container.querySelectorAll('[data-part]')).toHaveLength(2)
    expect(container.querySelector('[role=img]')?.getAttribute('aria-label')).toContain('Feed')
    expect(container.textContent).toContain('main route')
    expect(container.querySelector('[data-path]')).not.toBeNull()
  })
})
