// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { WorkedSolution } from './ConceptCard.tsx'
import type { Worked } from '../types.ts'

afterEach(cleanup)
const w: Worked = {
  problem: 'p', answer: '30', writeAs: '30',
  steps: [{ do: 'Find the area.', why: 'w', expr: '3*4', result: 12 }, { do: 'Multiply by the rate.', why: 'w', expr: 's1*5', result: 60 }, { do: 'Halve it.', why: 'w', expr: 's2/2', result: 30 }],
}
describe('WorkedSolution carry-through', () => {
  it('lets the learner change step 1 and see the final answer move', () => {
    render(<WorkedSolution w={w} n={0} />)
    expect(screen.getByText('What if a step is off?')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Wrong step'), { target: { value: '0' } })
    expect(screen.getByText(/Final answer: 30 becomes 33/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Wrong step'), { target: { value: '2' } })
    expect(screen.getByText(/does not change/)).toBeTruthy()
  })
  it('shows nothing extra for text-only steps (old lessons)', () => {
    render(<WorkedSolution w={{ ...w, steps: w.steps.map((s) => ({ do: s.do, why: s.why })) }} n={0} />)
    expect(screen.queryByText('What if a step is off?')).toBeNull()
  })
})
