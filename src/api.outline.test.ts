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

describe('getOutline previous / was / courseId', () => {
  const concepts = (...was: unknown[]) => was.map((w, i) => ({ id: `n${i}`, title: `T${i}`, oneLine: 'x', prereqs: [], was: w }))
  const go = async (cs: any[], ...args: any[]) => {
    let body: any
    vi.stubGlobal('fetch', async (_u: string, init: any) => { body = JSON.parse(init.body); return { ok: true, json: async () => ({ ...reply({}), concepts: cs }) } })
    const o: any = await (getOutline as any)('q', undefined, undefined, ...args)
    vi.unstubAllGlobals()
    return { o, body }
  }
  it('sends previous only when given, clipped to 64 and 200 chars', async () => {
    expect('previous' in (await go(concepts(undefined))).body).toBe(false)
    const prev = Array.from({ length: 70 }, (_, i) => ({ id: `p${i}`, title: 'y'.repeat(300), status: 'done' }))
    const { body } = await go(concepts(undefined), prev)
    expect(body.previous).toHaveLength(64)
    expect(body.previous[0].title).toHaveLength(200)
  })
  it('keeps was only if sent, first use wins, strips hostile values', async () => {
    const prev = [{ id: 'a', title: 'A', status: 'new' }, { id: 'b', title: 'B', status: 'new' }]
    const { o } = await go(concepts('a', 'a', 'zzz', 5, 'b\u0000', 'b'), prev)
    expect(o.concepts.map((c: any) => c.was)).toEqual(['a', undefined, undefined, undefined, 'b', undefined])
    expect((await go(concepts('a'))).o.concepts[0].was).toBeUndefined()
    const long = 'q'.repeat(100)
    expect((await go(concepts(long), [{ id: long, title: 't' }])).o.concepts[0].was).toBeUndefined()
  })
  it('courseId option scopes ids; default is unchanged', async () => {
    expect((await go(concepts(undefined), undefined, { courseId: 'abc' })).o.concepts[0].id).toBe('abc.n0')
    expect((await go(concepts(undefined))).o.concepts[0].id).toMatch(/^[a-z0-9]+\.n0$/)
  })
})
