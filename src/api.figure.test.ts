import { describe, expect, it, vi } from 'vitest'
import { getConcept } from './api.ts'

const fig = (extra: object = {}) => ({ kind: 'function', x: { label: 'x', min: 0, max: 2 }, y: { label: 'y' }, curves: [{ expr: 'x^2', label: 'f' }], ...extra })
const item = (extra: object = {}) => ({ keyId: 'k', kind: 'core', type: 'text', prompt: 'Q?', ...extra })
const rung = (extra: object = {}, items: object[] = [item()]) => ({ rung: 0, label: 'L', predict: 'P', why: 'w', explanation: 'e', example: 'x', items, ...extra })
const run = async (body: object) => {
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => body }))
  const p = await getConcept({ level: 'Class 7', stage: 'middle', subject: 'Algebra', region: 'general', topic: 'Algebra', goal: 'understand' }, 'T', { id: 'c1', title: 'T', oneLine: '', term: 'T', prereqs: [] }, [], [0, 3])
  vi.unstubAllGlobals()
  return p
}

describe('getConcept figures and teaching length', () => {
  it('keeps rung figures (with at), legacy figure, item figure and read', async () => {
    const p = await run({ title: 'T', rungs: [rung({ figures: [fig({ at: 1 }), { kind: 'bogus' }], figure: fig(), thin: true }, [item({ figure: fig(), read: { curve: 0, x: 1.5 }, optionWhy: ['a', 'b'] })])] })
    const r = p.rungs[0]
    expect(r.figures).toHaveLength(1)
    expect(r.figures![0].at).toBe(1)
    expect(r.figure?.kind).toBe('function')
    expect(r.thin).toBe(true)
    expect(r.items[0].figure?.kind).toBe('function')
    expect(r.items[0].read).toEqual({ curve: 0, x: 1.5 })
    expect(JSON.stringify(p)).not.toContain('optionWhy')
  })
  it('drops an invalid figure and bad read without failing the rung', async () => {
    const p = await run({ title: 'T', rungs: [rung({ figure: { kind: 'bogus' } }, [item({ figure: 5, read: { curve: -1, x: 1 } })])] })
    expect(p.rungs).toHaveLength(1)
    expect(p.rungs[0].figure).toBeUndefined()
    expect(p.rungs[0].figures).toBeUndefined()
    expect(p.rungs[0].items[0].figure).toBeUndefined()
    expect(p.rungs[0].items[0].read).toBeUndefined()
  })
  it('old payload parses without figure fields', async () => {
    const r = (await run({ title: 'T', rungs: [rung()] })).rungs[0]
    expect('figure' in r || 'figures' in r || 'thin' in r).toBe(false)
    expect('figure' in r.items[0] || 'read' in r.items[0]).toBe(false)
  })
  it('does not cut long teaching text', async () => {
    const steps = Array.from({ length: 30 }, (_, i) => `step ${i}`)
    const p = await run({ title: 'T', rungs: [rung({ why: 'w'.repeat(3000), explanation: 'e'.repeat(9000) })], needsFirst: [] })
    expect(p.rungs[0].why).toHaveLength(3000)
    expect(p.rungs[0].explanation).toHaveLength(9000)
    const q = await run({ title: 'T', rungs: [{ ...rung({ practical: { formula: 'F=ma', why: 'y'.repeat(3000), derivation: steps } }), rung: 3 }] })
    const pr = q.rungs[0].practical!
    expect(pr.why).toHaveLength(3000)
    expect(pr.derivation).toHaveLength(30)
  })
  it('keeps a rung whose questions were all dropped, as thin with no items', async () => {
    const r = (await run({ title: 'T', rungs: [rung({ explanation: 'teach me' }, [])] })).rungs[0]
    expect(r.explanation).toBe('teach me')
    expect(r.thin).toBe(true)
    expect(r.items).toEqual([])
  })
})
