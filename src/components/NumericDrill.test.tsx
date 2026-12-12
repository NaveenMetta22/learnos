// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import NumericDrill from './NumericDrill.tsx'

afterEach(() => vi.restoreAllMocks())

describe('NumericDrill plot', () => {
  it('shows no plot, dot or answer until the question is answered correctly', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0) // a = 2, so the answer is 7
    const drill = { expr: 'a * 2 + 3', vars: { a: { min: 2, max: 20, step: 1 } }, question: 'Find the result when a = {a}.', unit: '', unitCheck: 'ok' } as never
    const { container } = render(<NumericDrill drill={drill} conceptId="c" rung={1} evidence={[]} onEvidence={() => {}} />)
    const before = container.innerHTML
    expect(screen.queryByText('Plot it')).toBeNull()
    expect(container.querySelector('svg, circle, [aria-label*="marked"], [title]')).toBeNull()
    expect(before).not.toMatch(/marked point|result = 7/)
    fireEvent.change(container.querySelector('input')!, { target: { value: '99' } })
    fireEvent.click(screen.getByText('Check'))
    expect(screen.queryByText('Plot it')).toBeNull()
    expect(container.querySelector('svg')).toBeNull()
    fireEvent.change(container.querySelector('input')!, { target: { value: '7' } })
    fireEvent.click(screen.getByText('Check'))
    fireEvent.click(screen.getByText('Plot it'))
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/marked point a = 2, result = 7/)
  })
})
