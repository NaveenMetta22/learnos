// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { CardState, ConceptPack, Source } from '../types.ts'
import { bookAsk, mergeGrounding, wantsBookAsk } from '../engine/grounding.ts'

vi.mock('../db.ts', async (orig) => ({ ...(await orig<typeof import('../db.ts')>()), getTeach: vi.fn(async () => ({ versions: [], beliefs: [], breaks: '', updatedAt: 0 })), putTeach: vi.fn(async () => {}) }))
const matchSources = vi.fn()
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getBridge: vi.fn(async () => ''), getImages: vi.fn(async () => []), readUrl: vi.fn(async () => ({})), matchSources: (...a: unknown[]) => matchSources(...a) }))
import ConceptCard from './ConceptCard.tsx'

const src: Source = { id: 'S1', key: 'k:1', provider: 'openstax', kind: 'textbook', title: 'Open Rates Book', authors: [], publisher: 'OpenStax', url: 'https://example.org/b', licence: { code: 'CC BY' }, extract: 'x', score: 0.9, fetched: '2026-12-12' }
const pack = (over: Partial<ConceptPack> = {}): ConceptPack => ({
  id: 'c1', title: 'T', context: '', needsFirst: [], misconceptions: [], wonder: '', readNext: [],
  rungs: [{ rung: 0, label: 'Basics', predict: 'p', explanation: '**One** First part here.\n\n**Two** Second part here.', example: '', items: [] }], ...over,
})
const saved: CardState = { rung: 0, phase: 'explain', guess: 'g', explainShown: null, tried: [], idx: 0, batchStart: 0, hints: 0, answerDraft: '', choice: null, result: null, wrongs: 0, dismissed: [], note: '', ink: {}, diag: null, bridge: null }
const mount = (pk: ConceptPack, extra: object = {}) => render(<ConceptCard intent={{ level: 'x', stage: 'high', subject: 's', region: 'r', topic: 't', goal: 'g' }} conceptTitle="T" conceptId="c1" pack={pk} loading={false} loadError={null} evidence={[]} demo={false}
  onEvidence={() => {}} onMore={async () => 2} onRetry={() => {}} onRenew={async () => {}} initial={saved} onProgress={() => {}} onHome={() => {}} onCourse={() => {}} ceiling={3} depth="basic" prereqs={[]} onGoTo={() => {}} {...extra} />)
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('sources in the lesson', () => {
  it('chips after the cited part, "not yet matched" after the other', () => {
    mount(pack({ sources: [src], grounded: { parts: 2, cited: 1 }, matchedAt: 1, cites: [{ part: 'r0.e0', ids: ['S1'], how: 'writer', score: 0.5 }] }))
    expect(screen.getAllByText(/OpenStax · Open Rates Book/).length).toBe(1)
    expect(screen.getAllByText('not yet matched to a source').length).toBe(1)
  })
  it('an old lesson shows no chips', () => {
    mount(pack())
    expect(screen.queryByText('not yet matched to a source')).toBeNull()
  })
  it('the "Where this comes from" line says how many parts matched; old lessons keep the AI draft line', () => {
    mount(pack({ sources: [src], grounded: { parts: 2, cited: 1 }, matchedAt: 1, cites: [{ part: 'r0.e0', ids: ['S1'], how: 'writer', score: 0.5 }] }))
    fireEvent.click(screen.getByRole('tab', { name: 'Where this comes from' }))
    expect(screen.getByText(/Written by AI from 1 source; 1 of 2 parts matched/)).toBeTruthy()
    expect(screen.queryByText(/Written by an AI model as a draft/)).toBeNull()
    cleanup()
    mount(pack())
    fireEvent.click(screen.getByRole('tab', { name: 'Where this comes from' }))
    expect(screen.getByText(/Written by an AI model as a draft/)).toBeTruthy()
  })
  it('matches in the background once, then hands the result to the owner', async () => {
    matchSources.mockResolvedValue({ cites: [], sources: [src], grounded: { parts: 2, cited: 0 } })
    const onGrounding = vi.fn()
    mount(pack({ sources: [src], grounded: { parts: 2, cited: 0 } }), { onGrounding })
    await waitFor(() => expect(onGrounding).toHaveBeenCalledTimes(1), { timeout: 4000 })
    expect(matchSources).toHaveBeenCalledTimes(1)
  })
})

describe('few matches raise the book question', () => {
  const low = pack({ sources: [], grounded: { parts: 2, cited: 0 }, cites: [], matchedAt: 5 })
  it('low grounding after matching: a non-blocking code ask', () => {
    expect(wantsBookAsk(low)).toBe(true)
    expect(bookAsk('c1')).toMatchObject({ ask: 'Do you have a course book or handout?', blocking: false, source: 'code', step: 'lesson' })
  })
  it('not before matching, not for old lessons, not when well matched or a book was found', () => {
    expect(wantsBookAsk({ ...low, matchedAt: undefined })).toBe(false)
    expect(wantsBookAsk(pack())).toBe(false)
    expect(wantsBookAsk({ ...low, sources: [src], cites: [{ part: 'r0.e0', ids: ['S1'], how: 'matched', score: 0.5 }, { part: 'r0.e1', ids: ['S1'], how: 'matched', score: 0.5 }] })).toBe(false)
    expect(wantsBookAsk({ ...low, sources: [src] })).toBe(false) // a textbook was found
  })
})

describe('merging a later level', () => {
  it('new sources get new ids and the cites follow', () => {
    const old = pack({ sources: [src], cites: [{ part: 'r0.e0', ids: ['S1'], how: 'writer', score: 0.5 }] })
    const fresh = pack({ sources: [{ ...src, key: 'k:2', id: 'S1', title: 'Other' }], cites: [{ part: 'r1.e0', ids: ['S1'], how: 'writer', score: 0.5 }] })
    const m = mergeGrounding(old, fresh, [1])
    expect(m.sources!.map((s) => s.id)).toEqual(['S1', 'S2'])
    expect(m.cites!.find((c) => c.part === 'r1.e0')!.ids).toEqual(['S2'])
  })
})
