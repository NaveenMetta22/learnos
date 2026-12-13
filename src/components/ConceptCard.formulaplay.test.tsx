// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { CardState, ConceptPack, Practical } from '../types.ts'

vi.mock('../db.ts', async (orig) => ({ ...(await orig<typeof import('../db.ts')>()), getTeach: vi.fn(async () => ({ versions: [], beliefs: [], breaks: '', updatedAt: 0 })), putTeach: vi.fn(async () => {}) }))
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getBridge: vi.fn(async () => ''), getImages: vi.fn(async () => []), readUrl: vi.fn(async () => ({})) }))
import ConceptCard from './ConceptCard.tsx'

const steps = [{ text: 'a', expr: '2*3', result: 6, unit: '', verified: true }, { text: 'b', expr: 's1*0.7', result: 4.2, unit: '', verified: true }]
const practical: Practical = {
  formula: 'E = m v', symbols: [{ sym: 'm', meaning: 'mass', unit: 'kg' }, { sym: 'v', meaning: 'speed', unit: 'm/s' }], why: '', derivation: [], factors: [],
  drill: { question: 'q', expr: 'm*v', vars: { m: { min: 1, max: 1000, step: 1 }, v: { min: 1, max: 10, step: 1 } }, unit: 'J' },
  numerical: { problem: 'p', steps, answer: 4.2, unit: '', sensitivity: [] },
}
const mount = (explanation: string, prac: Practical = practical, evidence: CardState extends never ? never : any[] = []) => {
  const pack: ConceptPack = { id: 'c1', title: 'T', context: '', needsFirst: [], rungs: [{ rung: 3, label: 'Numbers', predict: 'p', explanation, example: '', practical: prac, items: [
    { id: 'i1', keyId: 'k1', kind: 'core', type: 'number', prompt: 'A mass of 7123 kg moves at 913 m/s. Find the energy.', answerNumber: null, answerUnit: 'J', referenceAnswer: '', hints: [], afterwards: '' }] }], misconceptions: [], wonder: '', readNext: [] }
  const st: CardState = { rung: 3, phase: 'explain', guess: '', explainShown: null, tried: [], idx: 0, batchStart: 0, hints: 0, answerDraft: '', choice: null, result: null, wrongs: 0, dismissed: [], note: '', ink: {}, diag: null, bridge: null }
  return render(<ConceptCard intent={{ level: 'x', stage: 'high', subject: 's', region: 'r', topic: 't', goal: 'g' }} conceptTitle="T" conceptId="c1" pack={pack} loading={false} loadError={null} evidence={evidence} demo={false}
    onEvidence={() => {}} onMore={async () => 2} onRetry={() => {}} onRenew={async () => {}} initial={st} onProgress={() => {}} onHome={() => {}} onCourse={() => {}} ceiling={7} depth="ultra" prereqs={[]} onGoTo={() => {}} />)
}
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

const tries = () => screen.queryAllByText('Try it')

describe('Try it sliders in lesson text', () => {
  it('offers one per display formula, three at most per lesson, after the part', () => {
    const text = ['a = b c', 'x = y z', 'p = q r', 's = t u', 'g = h i'].map((t) => `**Lead ${t}.** Words.\n\n$$${t}$$`).join('\n\n')
    mount(text, { ...practical, drill: undefined })
    expect(tries()).toHaveLength(3)
  })
  it('offers nothing for plain text or inline maths', () => {
    mount('Just words with $a = b c$ inline and 5 + 3.', { ...practical, drill: undefined })
    expect(tries()).toHaveLength(0)
  })
  it('hides a formula the open drill is built on, shows it once answered', () => {
    mount('Words.\n\n$$E = x y$$', { ...practical, drill: { ...practical.drill!, expr: 'x*y', vars: { x: { min: 1, max: 9, step: 1 }, y: { min: 1, max: 9, step: 1 } } } })
    expect(tries()).toHaveLength(0)
    cleanup() // answered: a different formula over the same names is no longer hidden
    const other = { ...practical, drill: { ...practical.drill!, expr: 'x+y', vars: { x: { min: 1, max: 9, step: 1 }, y: { min: 1, max: 9, step: 1 } } } }
    mount('Words.\n\n$$E = x y$$', other, [{ itemId: 'num:c1:3:zz', conceptId: 'c1', rung: 3, kind: 'core', correct: true, hintsUsed: 0, session: 's', at: 1 }])
    expect(tries()).toHaveLength(1)
  })
})
