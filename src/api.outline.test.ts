import { describe, expect, it, vi } from 'vitest'
import { getOutline } from './api.ts'

const reply = (intent: object) => ({ ok: true, title: 'Rail', intent: { level: 'MSc', stage: 'postgrad', subject: 'Railways', region: 'Germany', topic: 'Railways', goal: 'understand', ...intent }, concepts: [{ id: 'c1', title: 'Track', oneLine: 'x', prereqs: [] }] })
const run = async (intent: object) => {
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => reply(intent) }))
  const o: any = await getOutline('railways masters RWTH Aachen')
  vi.unstubAllGlobals()
  return o
}

describe('getOutline place', () => {
  it('keeps place, clipped to 80 chars', async () => {
    expect((await run({ place: 'Aachen (RWTH Aachen University)' })).intent.place).toBe('Aachen (RWTH Aachen University)')
    expect((await run({ place: 'x'.repeat(200) })).intent.place).toHaveLength(80)
  })
  it('drops missing or non-string place', async () => {
    expect((await run({})).intent.place).toBeUndefined()
    expect((await run({ place: '' })).intent.place).toBeUndefined()
    expect((await run({ place: 42 })).intent.place).toBeUndefined()
  })
})

describe('getOutline stage', () => {
  it('asks for the level when the model gives no valid stage', async () => {
    for (const stage of [undefined, '', 'wizard']) {
      const o = await run({ stage })
      expect(o.ok).toBe(false)
      expect(o.clarify).toMatch(/level/)
    }
  })
  it('keeps a valid stage', async () => { expect((await run({})).intent.stage).toBe('postgrad') })
})
