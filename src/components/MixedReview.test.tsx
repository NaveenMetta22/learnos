// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import MixedReview from './MixedReview.tsx'

const mi = { courseId: 'c1', conceptId: 'c1.b', title: 'Beta idea', rung: 1, item: { id: 'i1', kind: 'core', type: 'mcq', prompt: 'Pick one', options: ['A', 'B'], correctIndex: 1, referenceAnswer: '', hints: [], afterwards: 'Because B.' } }
vi.mock('../db.ts', async (orig) => ({ ...(await orig<any>()), listPacks: async () => [] }))
vi.mock('../engine/review.ts', async (orig) => ({ ...(await orig<any>()), dueQueue: () => [], mixedReview: () => [mi] }))
afterEach(cleanup)

describe('MixedReview', () => {
  it('shows the first item and records evidence on its own concept', async () => {
    const onEvidence = vi.fn()
    render(<MixedReview courses={[]} evidence={[]} demo={false} onEvidence={onEvidence} onHome={() => {}} />)
    await screen.findByText('Beta idea')
    fireEvent.click(screen.getByLabelText('B'))
    fireEvent.click(screen.getByText('Check'))
    await waitFor(() => expect(onEvidence).toHaveBeenCalled())
    expect(onEvidence.mock.calls[0][0]).toMatchObject({ conceptId: 'c1.b', itemId: 'i1', correct: true, hintsUsed: 0 })
    fireEvent.click(await screen.findByText('Finish'))
    expect(screen.getByText(/Done — 1 of 1 right/)).toBeTruthy()
  })
  it('a stage round uses its own back label', async () => {
    render(<MixedReview courses={[{ id: 'c1', concepts: [] } as any]} evidence={[]} demo={false} onEvidence={() => {}} onHome={() => {}} onlyIds={['c1.b']} backLabel="Back to the course" />)
    await screen.findByText('Beta idea')
    fireEvent.click(screen.getByLabelText('A'))
    fireEvent.click(screen.getByText('Check'))
    fireEvent.click(await screen.findByText('Finish'))
    expect(screen.getByText('Back to the course')).toBeTruthy()
  })
})
