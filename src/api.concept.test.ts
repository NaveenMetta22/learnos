import { describe, expect, it, vi } from 'vitest'
import { getConcept } from './api.ts'

describe('getConcept new fields', () => {
  it('clips meetAgain to 3 x 160 chars and never cuts why', async () => {
    const body = { title: 'T', rungs: [{ rung: 0, label: 'L', predict: 'Hook', why: 'w'.repeat(400), explanation: 'e', example: 'x', items: [{ keyId: 'k', kind: 'core', type: 'text', prompt: 'Q?' }] }], meetAgain: ['a'.repeat(300), 'b', 'c', 'd'] }
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => body }))
    const p = await getConcept({ level: 'Class 7', stage: 'middle', subject: 'Algebra', region: 'general', topic: 'Algebra', goal: 'understand' }, 'T', { id: 'c1', title: 'T', oneLine: '', term: 'T', prereqs: [] }, [], [0])
    expect(p.meetAgain).toHaveLength(3)
    expect(p.meetAgain![0]).toHaveLength(160)
    expect(p.rungs[0].why).toHaveLength(400)
    vi.unstubAllGlobals()
  })
})
