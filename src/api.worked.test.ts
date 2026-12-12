import { describe, expect, it, vi } from 'vitest'
import { getConcept } from './api.ts'

const rung = (worked: unknown) => ({ rung: 0, label: 'L', predict: 'Hook', why: 'w', explanation: 'e', example: 'x', items: [{ keyId: 'k', kind: 'core', type: 'text', prompt: 'Q?' }], worked })
async function run(worked: unknown) {
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ title: 'T', rungs: [rung(worked)] }) }))
  try {
    return await getConcept({ level: 'Class 7', stage: 'middle', subject: 'Algebra', region: 'general', topic: 'Algebra', goal: 'understand' }, 'T', { id: 'c1', title: 'T', oneLine: '', term: 'T', prereqs: [] }, [], [0])
  } finally { vi.unstubAllGlobals() }
}

describe('getConcept worked solutions', () => {
  it('keeps worked; a wrong step keeps its text but loses its numbers', async () => {
    const p = await run([{ problem: 'Add 2 and 3', steps: [{ do: 'Add the numbers', why: 'sum', expr: '2+3', result: 5 }, { do: 'Then add one', why: 'one more', expr: 's1+1', result: 7 }], answer: '5', writeAs: 'x = 5' }])
    const w = p.rungs[0].worked!
    expect(w).toHaveLength(1)
    expect(w[0].problem).toBe('Add 2 and 3')
    expect(w[0].steps).toHaveLength(2)
    expect(w[0].steps[0]).toMatchObject({ do: 'Add the numbers', expr: '2+3', result: 5 })
    expect(w[0].steps[1].do).toBe('Then add one')
    expect(w[0].steps[1].expr).toBeFalsy()
    expect(w[0].steps[1].result).toBeFalsy()
  })
  it('malformed worked gives no worked field', async () => {
    for (const bad of [null, [null], [{ problem: 'P' }], [{ problem: 'P', steps: [] }], 'nope']) {
      const p = await run(bad)
      expect(p.rungs[0].worked).toBeUndefined()
    }
  })
  it('keeps at most 4', async () => {
    const one = (i: number) => ({ problem: `P${i}`, steps: [{ do: 'step', why: 'because' }], answer: 'a', writeAs: 'w' })
    const p = await run([1, 2, 3, 4, 5, 6].map(one))
    expect(p.rungs[0].worked).toHaveLength(4)
  })
})
