// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import type { CardState, ConceptPack } from '../types.ts'

vi.mock('../db.ts', async (orig) => ({ ...(await orig<typeof import('../db.ts')>()), getTeach: vi.fn(async () => ({ versions: [], beliefs: [], breaks: '', updatedAt: 0 })), putTeach: vi.fn(async () => {}) }))
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getBridge: vi.fn(async () => ''), getImages: vi.fn(async () => []), readUrl: vi.fn(async () => ({})) }))
import ConceptCard from './ConceptCard.tsx'

const practical = {
  formula: 'F = m*a', symbols: [], why: '', derivation: [], factors: [],
  numerical: {
    problem: 'NUMPROB', answer: 12, unit: 'm^2', sensitivity: [],
    steps: [
      { text: 'STEPA mass times acceleration', expr: '3*4', result: 12, unit: 'kg*m^2', verified: true },
      { text: 'STEPB unchecked guess', expr: '', result: 0, unit: '', verified: false },
    ],
  },
}
const mount = () => {
  const pack: ConceptPack = { id: 'c1', title: 'T', context: '', needsFirst: [], rungs: [{ rung: 0, label: 'B', predict: 'p', explanation: 'Teach.', example: '', practical: practical as any, items: [{ id: 'i1', keyId: 'k1', kind: 'core', type: 'text', prompt: 'Q1', referenceAnswer: '', hints: [], afterwards: '' }] }], misconceptions: [], wonder: '', readNext: [] }
  const st: CardState = { rung: 0, phase: 'explain', guess: '', explainShown: null, tried: [], idx: 0, batchStart: 0, hints: 0, answerDraft: '', choice: null, result: null, wrongs: 0, dismissed: [], note: '', ink: {}, diag: null, bridge: null }
  return render(<ConceptCard intent={{ level: 'x', stage: 'high', subject: 's', region: 'r', topic: 't', goal: 'g' }} conceptTitle="T" conceptId="c1" pack={pack} loading={false} loadError={null} evidence={[]} demo={false}
    onEvidence={() => {}} onMore={async () => 2} onRetry={() => {}} onRenew={async () => {}} initial={st} onProgress={() => {}} onHome={() => {}} onCourse={() => {}} ceiling={3} depth="basic" prereqs={[]} onGoTo={() => {}} />)
}
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('worked numerical list', () => {
  it('is an ol.nsteps (never .steps), one li per step with text and verified result', async () => {
    const { container } = mount()
    await screen.findByText('NUMPROB')
    const ol = container.querySelector('ol.nsteps') as HTMLElement
    expect(ol).toBeTruthy()
    expect(ol.classList.contains('steps')).toBe(false)
    expect(container.querySelector('.practical .steps')).toBeNull()
    const lis = ol.querySelectorAll(':scope > li')
    expect(lis).toHaveLength(2)
    expect(lis[0].textContent).toContain('STEPA mass times acceleration')
    expect(lis[0].textContent).toContain('= 12')
    expect(lis[0].classList.contains('unv')).toBe(false)
    expect(lis[1].textContent).toContain('STEPB unchecked guess')
    expect(lis[1].classList.contains('unv')).toBe(true)
    expect(lis[1].textContent).toMatch(/not verified/)
    expect(lis[1].textContent).not.toContain('= 0')
  })
  it('renders units through unitMath: superscript, no raw backslash or caret', async () => {
    const { container } = mount()
    await screen.findByText('NUMPROB')
    const ol = container.querySelector('ol.nsteps') as HTMLElement
    await waitFor(() => expect(ol.querySelector('.katex .msupsub')).toBeTruthy())
    const visible = (el: Element) => { const c = el.cloneNode(true) as Element; c.querySelectorAll('annotation, .katex-mathml').forEach((n) => n.remove()); return c.textContent ?? '' }
    expect(visible(ol)).not.toMatch(/\\|\^/)
    const ans = [...container.querySelectorAll('.practical p')].find((p) => p.textContent?.startsWith('Answer:')) as HTMLElement
    expect(visible(ans)).not.toMatch(/\\|\^/)
    await waitFor(() => expect(ans.querySelector('.katex')).toBeTruthy())
  })
})
