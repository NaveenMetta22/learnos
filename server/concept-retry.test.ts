import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-rt-')), 'keys.json')
const { retryThin, undefinedByRung } = await import('./api.ts')
const { sealConcept } = await import('./seal.ts')

const item = (p: string, o: string[]) => ({ kind: 'core', type: 'mcq', prompt: p, options: o, correctIndex: 0, referenceAnswer: o[0], basedOn: 'x', hints: [], afterwards: '' })
const good = (n: number) => ({ rung: n, explanation: 'Water boils at a lower temperature on a mountain because the air above it is thin.', items: [item('Why does water boil sooner on a mountain?', ['thin air', 'water', 'mountain', 'temperature']), item('What is thin on a mountain?', ['air', 'water', 'mountain', 'temperature'])] })
const bad = (n: number) => ({ rung: n, explanation: 'Water boils at a lower temperature on a mountain.', items: [item('What does Zorbification do to water?', ['Quenchon', 'Heat', 'Cold', 'Nothing'])] })
const run = async (first: any, second: any) => {
  const ask = vi.fn(async () => second)
  const bads = undefinedByRung(first)
  const out = sealConcept(first)
  await retryThin(out, bads, ask)
  return { out, ask }
}

describe('concept retry', () => {
  it('bad first, good second: merged, no flag, retry asked only for the bad rung', async () => {
    const { out, ask } = await run({ rungs: [good(0), bad(1)] }, { rungs: [good(1)] })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0][0]).toEqual([1])
    expect(ask.mock.calls[0][1]).toContain('Zorbification')
    expect(out.rungs.every((r: any) => !r.needsRetry && !r.thin && r.items.length === 2)).toBe(true)
  })
  it('still bad: thin, one retry only', async () => {
    const { out, ask } = await run({ rungs: [good(0), bad(1)] }, { rungs: [bad(1)] })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(out.rungs[1].thin).toBe(true)
    expect(out.rungs[1].needsRetry).toBeUndefined()
    expect(out.rungs[0].thin).toBeUndefined()
  })
  it('no flag: no retry call', async () => {
    const { ask } = await run({ rungs: [good(0)] }, null)
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('retry wording', () => {
  it('asks to expand the teaching, not shrink it', async () => {
    const { ask } = await run({ rungs: [good(0), bad(1)] }, { rungs: [good(1)] })
    const note = ask.mock.calls[0][1] as string
    expect(note).toContain('Expand the explanation')
    expect(note).toContain('never shorten')
  })
})
