// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import PlotIt from './PlotIt.tsx'

describe('PlotIt', () => {
  it('draws ticks, titles and a summary label with the current point', () => {
    const drill = { expr: 'a * 2', vars: { a: { min: 2, max: 20, step: 1 } }, unit: 's^-1' } as never
    const { container } = render(<PlotIt drill={drill} start={{ a: 5 }} />)
    const svg = screen.getByRole('img')
    expect(svg.getAttribute('aria-label')).toMatch(/^Plot of result \(s\^-1\) against a, from 2 to 20; result runs from 4 to 40; marked point a = 5, result = 10$/)
    expect(container.querySelectorAll('svg text').length).toBeGreaterThanOrEqual(6)
    expect(container.querySelectorAll('svg text').length).toBeLessThanOrEqual(12)
    expect(container.querySelector('svg circle')).not.toBeNull()
    expect(container.querySelector('.plot-xtitle')?.textContent).toBe('a')
  })
})

describe('PlotIt controlled mode', () => {
  const drill = { expr: 'a * b', vars: { a: { min: 2, max: 20, step: 1 }, b: { min: 1, max: 5, step: 1 } } } as never
  it('draws the given point and shows no sliders or selector', () => {
    const { container } = render(<PlotIt drill={drill} held={{ a: 3, b: 2 }} x="a" point={{ a: 7, b: 2 }} />)
    expect(container.querySelector('svg')!.getAttribute('aria-label')).toMatch(/marked point a = 7, result = 14$/)
    expect(container.querySelector('svg circle')).not.toBeNull()
    expect(container.querySelector('input, select')).toBeNull()
  })
  it('uncontrolled mode still shows its own controls', () => {
    const { container } = render(<PlotIt drill={drill} start={{ a: 3, b: 2 }} />)
    expect(container.querySelector('select')).not.toBeNull()
    expect(container.querySelector('input[type=range]')).not.toBeNull()
  })
})
