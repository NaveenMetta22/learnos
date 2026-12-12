// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { CardState, ConceptPack } from '../types.ts'

vi.mock('../db.ts', async (orig) => ({
  ...(await orig<typeof import('../db.ts')>()),
  getTeach: vi.fn(async () => ({ versions: [], beliefs: [], breaks: '', updatedAt: 0 })),
  putTeach: vi.fn(async () => {}),
}))
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getBridge: vi.fn(async () => ''), getImages: vi.fn(async () => []), readUrl: vi.fn(async () => ({})) }))
import ConceptCard from './ConceptCard.tsx'
const mount = (st: CardState | null, ev: any[]) => {
  const items = ['Q1', 'Q2', 'Q3', 'Q4'].map((q, i) => ({ id: `i${i + 1}`, keyId: `k${i + 1}`, kind: 'core', type: 'text', prompt: q, referenceAnswer: '', hints: [], afterwards: '' }))
  const pack: ConceptPack = { id: 'c1', title: 'T', context: '', needsFirst: [], rungs: [{ rung: 0, label: 'Basics', predict: 'p', explanation: 'THE EXPLANATION', example: '', items: items as any }], misconceptions: [], wonder: '', readNext: [] }
  return render(<ConceptCard intent={{ level: 'x', stage: 'high', subject: 's', region: 'r', topic: 't', goal: 'g' }} conceptTitle="T" conceptId="c1" pack={pack} loading={false} loadError={null} evidence={ev} demo={false}
    onEvidence={() => {}} onMore={async () => 2} onRetry={() => {}} onRenew={async () => {}} initial={st} onProgress={() => {}} onHome={() => {}} onCourse={() => {}} ceiling={3} depth="basic" prereqs={[]} onGoTo={() => {}} />)
}
const answered = (n: number) => Array.from({ length: n }, (_, i) => ({ itemId: `i${i + 1}`, conceptId: 'c1', rung: 0, kind: 'core', correct: true, hintsUsed: 0, session: 's', at: i + 1 }))
const saved = (over: Partial<CardState>): CardState => ({ rung: 0, phase: 'practice', guess: 'my guess', explainShown: null, tried: [], idx: 2, batchStart: 0, hints: 0, answerDraft: '', choice: null, result: null, wrongs: 0, dismissed: [], note: '', ink: {}, diag: null, bridge: null, ...over })
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('ConceptCard reopens at the current question', () => {
  it('2 of 4 answered, saved position kept: opens on question 3, no explanation', () => {
    mount(saved({}), answered(2))
    expect(screen.getByText(/Question 3 of 4/)).toBeTruthy()
    expect(screen.queryByText('THE EXPLANATION')).toBeNull()
    expect(screen.getByText('Show explanation')).toBeTruthy()
  })
  it('answers recorded but the saved index lagged behind: still question 3', () => {
    mount(saved({ idx: 1 }), answered(2))
    expect(screen.getByText(/Question 3 of 4/)).toBeTruthy()
  })
  it('saved progress lost but 2 answers on record: question 3, not the explanation', () => {
    mount(null, answered(2))
    expect(screen.getByText(/Question 3 of 4/)).toBeTruthy()
  })
})
