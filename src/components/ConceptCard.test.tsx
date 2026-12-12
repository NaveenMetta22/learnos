// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { CardState, ConceptPack, Figure } from '../types.ts'

vi.mock('../db.ts', async (orig) => ({
  ...(await orig<typeof import('../db.ts')>()),
  getTeach: vi.fn(async () => ({ versions: [], beliefs: [], breaks: '', updatedAt: 0 })),
  putTeach: vi.fn(async () => {}),
}))
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getBridge: vi.fn(async () => ''), getImages: vi.fn(async () => []), readUrl: vi.fn(async () => ({})) }))
import ConceptCard from './ConceptCard.tsx'

const fig = (title: string, at?: number): Figure => ({ kind: 'matrix', rows: [[1, 2], [3, 4]], title, ...(at === undefined ? {} : { at }) })
const mount = (explanation: string, extra: Record<string, unknown> = {}) => {
  const pack: ConceptPack = { id: 'c1', title: 'T', context: '', needsFirst: [], rungs: [{ rung: 0, label: 'Basics', predict: 'p', explanation, example: '', items: [
    { id: 'i1', keyId: 'k1', kind: 'core', type: 'text', prompt: 'Q1', referenceAnswer: '', hints: [], afterwards: '' }], ...extra }], misconceptions: [], wonder: '', readNext: [] }
  const st: CardState = { rung: 0, phase: 'explain', guess: '', explainShown: null, tried: [], idx: 0, batchStart: 0, hints: 0, answerDraft: '', choice: null, result: null, wrongs: 0, dismissed: [], note: '', ink: {}, diag: null, bridge: null }
  return render(<ConceptCard intent={{ level: 'x', stage: 'high', subject: 's', region: 'r', topic: 't', goal: 'g' }} conceptTitle="T" conceptId="c1" pack={pack} loading={false} loadError={null} evidence={[]} demo={false}
    onEvidence={() => {}} onMore={async () => 2} onRetry={() => {}} onRenew={async () => {}} initial={st} onProgress={() => {}} onHome={() => {}} onCourse={() => {}} ceiling={3} depth="basic" prereqs={[]} onGoTo={() => {}} />)
}
const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('figures in the explanation', () => {
  it('draws each figure after its part, with maths intact', async () => {
    mount('PART0 with $x^2$ here\n\nPART1 about $y=2$\n\nPART2 plain\n\nPART3 end $z$', { figures: [fig('FIGA', 1), fig('FIGB', 3)] })
    const p = ['PART0', 'PART1', 'PART2', 'PART3'].map((t) => screen.getByText((_, el) => el?.tagName === 'P' && !!el.textContent?.startsWith(t)))
    const a = await screen.findByText('FIGA'), b = screen.getByText('FIGB')
    expect(before(p[1], a) && before(a, p[2])).toBe(true)
    expect(before(p[3], b)).toBe(true)
    expect(document.querySelectorAll('figure.figure')).toHaveLength(2)
    expect(p[0].textContent).not.toMatch(/\$|\\\\/)
  })
  it('a legacy figure lands after the paragraph saying the graph below', async () => {
    mount('First idea.\n\nSecond idea.\n\nLook at the graph below.\n\nLast words.', { figure: fig('LEG') })
    const leg = await screen.findByText('LEG'), g = screen.getByText(/graph below/), last = screen.getByText('Last words.')
    expect(before(g, leg) && before(leg, last)).toBe(true)
    expect(document.querySelectorAll('figure.figure')).toHaveLength(1)
  })
  it('a rung without figures shows none', async () => {
    mount('One.\n\nTwo.')
    await screen.findByText('Two.')
    expect(document.querySelector('figure.figure')).toBeNull()
  })
})

describe('a rung with zero questions', () => {
  it('shows the thin notice and a way back, and is not marked understood', async () => {
    const r = mount('Teaching text stays.', { thin: true, items: [] })
    expect(screen.getByText(/Teaching text stays/)).toBeTruthy()
    expect(screen.getByText(/only a few questions/)).toBeTruthy()
    expect(screen.queryByText(/Got it, try questions/)).toBeNull()
    expect(screen.getByText('Rebuild this lesson')).toBeTruthy()
    expect(r.container.textContent).not.toMatch(/You.ve got/)
  })
})

describe('worked solutions', () => {
  it('render the problem, each step with its why, the answer and a boxed way to write it', async () => {
    mount('Teaching.', { worked: [{ problem: 'WPROB', steps: [{ do: 'STEPONE', why: 'BECAUSEONE' }, { do: 'STEPTWO', why: 'BECAUSETWO' }], answer: '60 units', writeAs: 'WRITEASLINE' }] })
    expect(await screen.findByText('WPROB')).toBeTruthy()
    expect(screen.getByText('STEPONE')).toBeTruthy()
    expect(screen.getByText(/BECAUSETWO/)).toBeTruthy()
    expect(screen.getByText('How to write it')).toBeTruthy()
    expect(screen.getByText('WRITEASLINE')).toBeTruthy()
    expect(document.querySelectorAll('.worked ol li')).toHaveLength(2)
  })
})
