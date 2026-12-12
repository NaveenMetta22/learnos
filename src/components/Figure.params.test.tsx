// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import Figure from './Figure.tsx'
import { cleanFigure, figureValueAt } from '../engine/figure.ts'
import type { Figure as Fig } from '../types.ts'

afterEach(cleanup)
const raw = { kind: 'function', x: { label: 'time', unit: 's', min: 0, max: 10 }, y: { label: 'height', unit: 'm' }, curves: [{ expr: 'a*x^2', label: 'h' }], marks: [{ type: 'point', x: 2 }],
  params: [{ sym: 'a', label: 'Acceleration', unit: 'm/s^2', min: 1, max: 9, step: 1, value: 2 }] }
const fig = cleanFigure(raw) as Fig
const path = () => document.querySelector('svg path[stroke-width="2"]')?.getAttribute('d')

describe('function figure with sliders', () => {
  it('cleanFigure keeps valid params and rejects bad ones', () => {
    expect((fig as Extract<Fig, { kind: 'function' }>).params).toHaveLength(1)
    expect(cleanFigure({ ...raw, params: [{ ...raw.params[0], sym: 'x' }] })).toBeNull()
    expect(cleanFigure({ ...raw, params: [{ ...raw.params[0], value: 99 }] })).toBeNull()
    expect(cleanFigure({ ...raw, params: [{ ...raw.params[0], sym: 'e' }] })).toBeNull()
    expect(figureValueAt(fig, 0, 2)).toBe(8) // starting value 2: 2*2^2
  })
  it('slider and number box re-draw the curve; aria-valuetext carries the unit', () => {
    render(<Figure figure={fig} />)
    const r = screen.getByRole('slider') as HTMLInputElement
    expect(r.getAttribute('aria-valuetext')).toBe('2 m/s^2')
    const d0 = path()
    fireEvent.change(r, { target: { value: '5' } })
    expect(r.getAttribute('aria-valuetext')).toBe('5 m/s^2')
    expect(path()).not.toBe(d0)
    const n = screen.getByLabelText('Acceleration value') as HTMLInputElement
    fireEvent.change(n, { target: { value: '50' } })
    expect(n.value).toBe('9') // clamped to the range
  })
  it('without stems there is no readout; with a matching open question it is masked', () => {
    const a = render(<Figure figure={fig} />)
    expect(screen.queryByRole('status')).toBeNull()
    a.unmount()
    render(<Figure figure={fig} stems={[]} />)
    expect(screen.getByRole('status').textContent).toMatch(/At time = 2: height = 8/)
    cleanup()
    render(<Figure figure={fig} stems={['The height at 2 s is asked; a is 2 m/s^2']} />)
    expect(screen.getByRole('status').textContent).toBe('Answer the question below first')
    expect(document.querySelector('svg circle')).toBeNull()
  })
  it('an asymptote is not joined', () => {
    const f = cleanFigure({ kind: 'function', x: { label: 'x', min: -5, max: 5 }, y: { label: 'y', min: -10, max: 10 }, curves: [{ expr: 'k/x', label: 'k/x' }], params: [{ sym: 'k', label: 'k', min: 1, max: 5, value: 1 }] }) as Fig
    render(<Figure figure={f} />)
    expect((path() ?? '').match(/M/g)?.length).toBeGreaterThanOrEqual(2)
  })
})
