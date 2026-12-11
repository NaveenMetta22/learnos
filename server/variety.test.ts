import { describe, expect, it } from 'vitest'
import { dedupeItems, tooClose } from './variety.ts'

describe('variety', () => {
  it('flags the same pattern', () => {
    expect(tooClose('What is the unknown in 3x + 2 = 11?', 'What is the unknown in 5y + 1 = 16?')).toBe(true)
    expect(tooClose('What is the unknown in 3x + 2 = 11?', 'A shop charges 5 rupees per pen plus 20 for delivery. Write the cost for n pens.')).toBe(false)
  })
  it('drops repeats of earlier questions and of earlier items in the same batch', () => {
    const r = dedupeItems([{ prompt: 'Why do we use a letter for the unknown number?' }, { prompt: 'Why do we use a letter for an unknown number in algebra?' }, { prompt: 'Find the mistake: Asha says 2x + 3x = 5x^2. What went wrong?' }], [])
    expect(r.kept.map((i) => i.prompt)).toEqual(['Why do we use a letter for the unknown number?', 'Find the mistake: Asha says 2x + 3x = 5x^2. What went wrong?'])
    expect(dedupeItems([{ prompt: 'Why do we use a letter for the unknown number?' }], ['Why do we use a letter for the unknown number?']).kept).toEqual([])
  })
})

import { dropRepeatsByMeaning } from './variety.ts'
describe('dropRepeatsByMeaning', () => {
  const items = [{ prompt: 'a' }, { prompt: 'b' }, { prompt: 'c' }]
  it('drops the judged repeats', async () => { expect(await dropRepeatsByMeaning(items, ['x'], async () => ({ repeats: [1] }))).toEqual([items[0], items[2]]) })
  it('keeps all when the judge throws', async () => { expect(await dropRepeatsByMeaning(items, ['x'], async () => { throw new Error('no') })).toBe(items) })
  it('keeps all on a bad shape', async () => { expect(await dropRepeatsByMeaning(items, ['x'], async () => 'junk')).toBe(items) })
  it('may empty: a known repeat is never kept when earlier prompts exist', async () => { expect(await dropRepeatsByMeaning(items, ['x'], async () => ({ repeats: [0, 1, 2] }))).toEqual([]) })
})

import { acceptRetry } from './variety.ts'
describe('acceptRetry', () => {
  const raw = [{ rung: 1, items: [1, 2] }, { rung: 2, items: [1] }]
  it('rejects empty, wrong rung number, fewer items', () => {
    expect(acceptRetry(raw, [])).toBe(false)
    expect(acceptRetry(raw, [{ rung: 1, items: [1, 2] }, { rung: 3, items: [1] }])).toBe(false)
    expect(acceptRetry(raw, [{ rung: 1, items: [1] }, { rung: 2, items: [1] }])).toBe(false)
  })
  it('accepts equal or more', () => {
    expect(acceptRetry(raw, [{ rung: 2, items: [1, 2] }, { rung: 1, items: [1, 2] }])).toBe(true)
  })
})
