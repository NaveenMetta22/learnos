// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { CardState, ConceptPack, Figure } from '../types.ts'

vi.mock('../db.ts', async (orig) => ({ ...(await orig<typeof import('../db.ts')>()), getTeach: vi.fn(async () => ({ versions: [], beliefs: [], breaks: '', updatedAt: 0 })), putTeach: vi.fn(async () => {}) }))
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getBridge: vi.fn(async () => ''), getImages: vi.fn(async () => []), readUrl: vi.fn(async () => ({})) }))
import ConceptCard from './ConceptCard.tsx'

const fig = (title: string): Figure => ({ kind: 'matrix', rows: [[1, 2], [3, 4]], title })
const mount = (state: Partial<CardState>) => {
  const pack: ConceptPack = { id: 'c1', title: 'T', context: '', needsFirst: [], rungs: [{ rung: 0, label: 'Basics', predict: 'p', explanation: 'Teaching text.', example: '', figures: [fig('TEACHFIG')], items: [
    { id: 'i1', keyId: 'k1', kind: 'core', type: 'text', prompt: 'Q1 about the diagram', referenceAnswer: '', hints: [], afterwards: '', figure: fig('QFIG') }] }], misconceptions: [], wonder: '', readNext: [] }
  const st: CardState = { rung: 0, phase: 'practice', guess: '', explainShown: null, tried: [], idx: 0, batchStart: 0, hints: 0, answerDraft: '', choice: null, result: null, wrongs: 0, dismissed: [], note: '', ink: {}, diag: null, bridge: null, ...state }
  return render(<ConceptCard intent={{ level: 'x', stage: 'high', subject: 's', region: 'r', topic: 't', goal: 'g' }} conceptTitle="T" conceptId="c1" pack={pack} loading={false} loadError={null} evidence={[]} demo={false}
    onEvidence={() => {}} onMore={async () => 2} onRetry={() => {}} onRenew={async () => {}} initial={st} onProgress={() => {}} onHome={() => {}} onCourse={() => {}} ceiling={3} depth="basic" prereqs={[]} onGoTo={() => {}} />)
}
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('teaching figures while a question with a picture is open', () => {
  it('stay drawn when the learner looks back before answering (teach fully; copied questions are dropped by the seal)', async () => {
    mount({})
    fireEvent.click(await screen.findByText('Show explanation'))
    await screen.findByText('Teaching text.')
    expect(await screen.findByText('TEACHFIG')).toBeTruthy()
  })
  it('are drawn again once the question is answered', async () => {
    mount({ result: { ok: true } })
    fireEvent.click(await screen.findByText('Show explanation'))
    expect(await screen.findByText('TEACHFIG')).toBeTruthy()
  })
})
