// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CardState, ConceptPack, Evidence } from '../types.ts'
import type { Teach } from '../engine/teachlog.ts'
import { rebuildLesson } from '../rebuild.ts'

const store: { teach: Teach } = { teach: { versions: [], beliefs: [], breaks: '', updatedAt: 0 } }
vi.mock('../db.ts', async (orig) => ({
  ...(await orig<typeof import('../db.ts')>()),
  getTeach: vi.fn(async () => JSON.parse(JSON.stringify(store.teach))),
  putTeach: vi.fn(async (_id: string, t: Teach) => { store.teach = JSON.parse(JSON.stringify(t)) }),
}))
vi.mock('../api.ts', async (orig) => ({
  ...(await orig<typeof import('../api.ts')>()),
  diagnose: vi.fn(async () => ({ pattern: 'You mixed two ideas.', reteach: 'NEW REVIEW TEXT', focus: ['a'], method: 'story' })),
  reexplain: vi.fn(async () => ({ style: 'x', text: 'NEW ANOTHER TEXT', method: 'picture-first', beliefs: [], breaks: '' })),
  getBridge: vi.fn(async () => ''), getImages: vi.fn(async () => []), readUrl: vi.fn(async () => ({})),
}))
import ConceptCard from './ConceptCard.tsx'
import * as api from '../api.ts'

const v = (n: number, text: string, method: string, from: Teach['versions'][number]['from']) => ({ rung: 0, method, text, at: n * 1000, why: 'why' + n, from })
const three: Teach = { versions: [v(1, 'OLD LESSON TEXT', '', 'lesson'), v(2, 'MIDDLE TEXT', 'story', 'another'), v(3, 'NEWEST TEXT', 'analogy', 'reteach')], beliefs: [], breaks: '', updatedAt: 3000 }
const one: Teach = { versions: [v(1, 'ONLY LESSON TEXT', '', 'lesson')], beliefs: [], breaks: '', updatedAt: 0 }

const pack: ConceptPack = { id: 'c1', title: 'T', context: '', needsFirst: [], rungs: [{ rung: 0, label: 'Basics', predict: 'p', explanation: 'ONLY LESSON TEXT', example: '', items: [
  { id: 'i1', keyId: 'k1', kind: 'core', type: 'text', prompt: 'Q1', referenceAnswer: '', hints: [], afterwards: '' },
  { id: 'i2', keyId: 'k2', kind: 'core', type: 'text', prompt: 'Q2', referenceAnswer: '', hints: [], afterwards: '' }] }], misconceptions: [], wonder: '', readNext: [] }
const state = (phase: CardState['phase']): CardState => ({ rung: 0, phase, guess: '', explainShown: null, tried: [], idx: 0, batchStart: 0, hints: 0, answerDraft: '', choice: null, result: null, wrongs: 0, dismissed: [], note: '', ink: {}, diag: null, bridge: null })
const ev = (id: string, correct: boolean, at: number): Evidence => ({ itemId: id, conceptId: 'c1', rung: 0, kind: 'core', correct, hintsUsed: 0, session: 's', at })
const mount = (phase: CardState['phase'], evidence: Evidence[] = [], onMore = vi.fn(async () => 2), onRenew = vi.fn(async () => {})) => render(
  <ConceptCard intent={{ level: 'x', stage: 'high', subject: 's', region: 'r', topic: 't', goal: 'g' }} conceptTitle="T" conceptId="c1" pack={pack} loading={false} loadError={null} evidence={evidence} demo={false}
    onEvidence={() => {}} onMore={onMore} onRetry={() => {}} onRenew={onRenew} initial={state(phase)} onProgress={() => {}} onHome={() => {}} onCourse={() => {}} ceiling={3} depth="basic" prereqs={[]} onGoTo={() => {}} />)

beforeEach(() => { store.teach = JSON.parse(JSON.stringify(one)); vi.clearAllMocks() })
afterEach(cleanup)

describe('explanation history', () => {
  it('shows the newest with its method and the older ones in a closed fold', async () => {
    store.teach = three
    mount('explain')
    expect(await screen.findByText('NEWEST TEXT')).toBeTruthy()
    expect(screen.getByText('A different way to see it')).toBeTruthy()
    expect(screen.getByText(/This time: compare the idea with something familiar/)).toBeTruthy()
    const fold = screen.getByText('Earlier explanations (2)').closest('details')!
    expect(fold.open).toBe(false)
    expect(fold.className).toContain('fold')
    fireEvent.click(screen.getByText('Earlier explanations (2)'))
    expect(fold.open).toBe(true)
    expect(screen.getByText('MIDDLE TEXT')).toBeTruthy()
    expect(screen.getByText('OLD LESSON TEXT')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\$|\\/)
  })
  it('a step with only the lesson version shows no fold', async () => {
    mount('explain')
    await screen.findByText('ONLY LESSON TEXT')
    expect(screen.queryByText(/Earlier explanations/)).toBeNull()
    expect(screen.queryByText('A different way to see it')).toBeNull()
  })
  it('after a reload a re-teach request sends what was shown and the methods used, read from storage', async () => {
    store.teach = three
    const a = mount('explain')
    await screen.findByText('NEWEST TEXT')
    a.unmount()
    mount('explain')
    await screen.findByText('NEWEST TEXT')
    fireEvent.click(screen.getByText('Explain another way'))
    await waitFor(() => expect(api.reexplain).toHaveBeenCalled())
    const ctx = (api.reexplain as any).mock.calls[0][10]
    expect(ctx.usedMethods.sort()).toEqual(['analogy', 'story'])
    expect(ctx.alreadyShown.slice(0, 3)).toEqual(['NEWEST TEXT', 'MIDDLE TEXT', 'OLD LESSON TEXT'])
    await waitFor(() => expect(store.teach.versions.some((x) => x.text === 'NEW ANOTHER TEXT' && x.method === 'picture-first' && x.from === 'another')).toBe(true))
  })
})

describe('More questions', () => {
  it('with fewer than two misses asks for questions only', async () => {
    const onMore = vi.fn(async () => 2)
    mount('done', [ev('i1', false, 5)], onMore)
    fireEvent.click(await screen.findByText('More questions'))
    await waitFor(() => expect(onMore).toHaveBeenCalled())
    expect(api.diagnose).not.toHaveBeenCalled()
  })
  it('with two misses since the last re-teach reviews first and keeps the new explanation', async () => {
    const onMore = vi.fn(async () => 2)
    mount('done', [ev('i1', false, 5), ev('i2', false, 6)], onMore)
    fireEvent.click(await screen.findByText('More questions'))
    await waitFor(() => expect(onMore).toHaveBeenCalled())
    expect(api.diagnose).toHaveBeenCalledTimes(1)
    expect(store.teach.versions.map((x) => x.text)).toContain('NEW REVIEW TEXT')
    expect(store.teach.versions.find((x) => x.text === 'NEW REVIEW TEXT')?.method).toBe('story')
  })
})

describe('Rebuild', () => {
  it('saves the old explanation before dropping, passes the reteach, and adds the new one from rebuild', async () => {
    const order: string[] = []
    store.teach = { versions: [], beliefs: ['b1'], breaks: '', updatedAt: 0 }
    store.teach.versions.push(v(2, 'EARLIER', 'story', 'another'))
    let current: ConceptPack | null = pack
    let sent: any
    await rebuildLesson({
      id: 'c1', old: pack, evidence: [ev('i1', false, 1)],
      getTeach: async () => JSON.parse(JSON.stringify(store.teach)),
      putTeach: async (_i, t) => { order.push('put'); store.teach = JSON.parse(JSON.stringify(t)) },
      drop: async () => { order.push('drop'); expect(store.teach.versions.some((x) => x.text === 'ONLY LESSON TEXT' && x.from === 'lesson')).toBe(true); current = null },
      write: async (_r, re) => { sent = re; current = { ...pack, rungs: [{ ...pack.rungs[0], explanation: 'REBUILT TEXT' }] } },
      restore: async () => {}, read: async () => current,
    })
    expect(order.slice(0, 2)).toEqual(['put', 'drop'])
    expect(sent).toEqual({ avoidMethods: ['story'], beliefs: ['b1'], wrong: ['Q1'] })
    expect(store.teach.versions.find((x) => x.text === 'REBUILT TEXT')?.from).toBe('rebuild')
    expect(store.teach.versions.some((x) => x.text === 'ONLY LESSON TEXT')).toBe(true)
  })
  it('puts the old lesson back when the rewrite fails', async () => {
    const restore = vi.fn(async () => {})
    await expect(rebuildLesson({ id: 'c1', old: pack, evidence: [], getTeach: async () => store.teach, putTeach: async () => {}, drop: async () => {}, write: async () => { throw new Error('offline') }, restore, read: async () => null })).rejects.toThrow('offline')
    expect(restore).toHaveBeenCalledWith(pack)
  })
})
