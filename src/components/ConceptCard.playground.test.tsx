// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { CardState, ConceptPack, Practical } from '../types.ts'
import { buildModel } from '../engine/playground.ts'

vi.mock('../db.ts', async (orig) => ({ ...(await orig<typeof import('../db.ts')>()), getTeach: vi.fn(async () => ({ versions: [], beliefs: [], breaks: '', updatedAt: 0 })), putTeach: vi.fn(async () => {}) }))
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getBridge: vi.fn(async () => ''), getImages: vi.fn(async () => []), readUrl: vi.fn(async () => ({})) }))
import ConceptCard from './ConceptCard.tsx'

const steps = [{ text: 'a', expr: '2*3', result: 6, unit: '', verified: true }, { text: 'b', expr: 's1*0.7', result: 4.2, unit: '', verified: true }]
const practical: Practical = {
  formula: 'E = m v', symbols: [{ sym: 'm', meaning: 'mass', unit: 'kg' }, { sym: 'v', meaning: 'speed', unit: 'm/s' }], why: '', derivation: [], factors: [],
  drill: { question: 'q', expr: 'm*v', vars: { m: { min: 1, max: 1000, step: 1 }, v: { min: 1, max: 10, step: 1 } }, unit: 'J' },
  numerical: { problem: 'p', steps, answer: 4.2, unit: '', sensitivity: [] },
}
const start = Object.fromEntries(buildModel(practical)!.params.map((q) => [q.sym, q.start]))
const mount = (prompt: string) => {
  const pack: ConceptPack = { id: 'c1', title: 'T', context: '', needsFirst: [], rungs: [{ rung: 3, label: 'Numbers', predict: 'p', explanation: 'Energy of a moving thing.', example: '', practical, items: [
    { id: 'i1', keyId: 'k1', kind: 'core', type: 'number', prompt, answerNumber: null, answerUnit: 'J', referenceAnswer: '', hints: [], afterwards: '' }] }], misconceptions: [], wonder: '', readNext: [] }
  const st: CardState = { rung: 3, phase: 'explain', guess: '', explainShown: null, tried: [], idx: 0, batchStart: 0, hints: 0, answerDraft: '', choice: null, result: null, wrongs: 0, dismissed: [], note: '', ink: {}, diag: null, bridge: null }
  return render(<ConceptCard intent={{ level: 'x', stage: 'high', subject: 's', region: 'r', topic: 't', goal: 'g' }} conceptTitle="T" conceptId="c1" pack={pack} loading={false} loadError={null} evidence={[]} demo={false}
    onEvidence={() => {}} onMore={async () => 2} onRetry={() => {}} onRenew={async () => {}} initial={st} onProgress={() => {}} onHome={() => {}} onCourse={() => {}} ceiling={7} depth="ultra" prereqs={[]} onGoTo={() => {}} />)
}
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('Playground inside a lesson', () => {
  it('shows under the formula and gives a result while no open question uses its numbers', async () => {
    mount('A mass of 7123 kg moves at 913 m/s. Find the energy.')
    expect(await screen.findByText('Try it: change the numbers')).toBeTruthy()
    expect(screen.getByText(/^The formula gives:/).textContent).not.toContain('Answer the question below first')
  })
  it('masks the result while an open question prints the playground start numbers', async () => {
    mount(`A mass of ${start.m} kg moves at ${start.v} m/s. Find the energy.`)
    await screen.findByText('Try it: change the numbers')
    expect(screen.getByText(/^The formula gives:/).textContent).toContain('Answer the question below first')
    expect(screen.getByLabelText(/^You change: m/)).toBeTruthy()
  })
})
