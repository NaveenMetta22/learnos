import { afterEach, describe, expect, it, vi } from 'vitest'

const entries = [{ course: 'Braking', concept: 'Force balance', depth: 2, results: ['F = ma'], assumes: ['rigid body'] }]
let list: typeof entries = entries
vi.mock('./profile.ts', () => ({ loadLearned: async () => list, loadProfile: async () => undefined }))
const { getOutline, getConcept } = await import('./api.ts')

const intent = { level: 'MSc', stage: 'postgrad', subject: 'Physics', region: 'general', topic: 'Aero', goal: 'understand' }
const outline = { ok: true, title: 'Aero', intent, concepts: [
  { id: 'a', title: 'Drag', oneLine: 'x', prereqs: [], linked: 'Braking > Force balance\u0001' },
  { id: 'b', title: 'Lift', oneLine: 'x', prereqs: [], linked: 42 },
] }
const lesson = { title: 'T', rungs: [{ rung: 0, label: 'L', predict: 'p', why: 'w', explanation: 'e', example: 'x', items: [{ keyId: 'k', kind: 'core', type: 'text', prompt: 'Q?' }] }],
  links: [
    { course: 'Braking', concept: 'Force balance', result: 'F = ma\u0002', extends: 'to air', assumes: ['no wind'] },
    { course: '', concept: 'x', result: 'bad' }, 'junk',
    { course: 'B', concept: 'C', result: 'r', extends: '', assumes: [] },
    { course: 'B', concept: 'D', result: 'third' },
  ] }
let sent: any
const fake = (reply: unknown) => vi.stubGlobal('fetch', async (_u: string, init: any) => { sent = JSON.parse(init.body); return { ok: true, json: async () => reply } })
afterEach(() => { vi.unstubAllGlobals(); list = entries })
const node = { id: 'c1.a', title: 'Drag', oneLine: '', prereqs: [] }

describe('learned notes in requests', () => {
  it('outline sends learned and keeps a clean linked', async () => {
    fake(outline)
    const o: any = await getOutline('aerodynamics')
    expect(sent.learned).toEqual(entries)
    expect(o.concepts[0].linked).toBe('Braking > Force balance')
    expect(o.concepts[1].linked).toBeUndefined()
  })
  it('omits learned when empty', async () => {
    list = []
    fake(outline)
    await getOutline('aerodynamics')
    expect('learned' in sent).toBe(false)
  })
  it('concept: first lesson sends learned, More questions does not; links sanitised, max 2, malformed dropped', async () => {
    fake(lesson)
    const p = await getConcept(intent as any, 'Aero', node, [], [0])
    expect(sent.learned).toEqual(entries)
    expect(p.links).toHaveLength(2)
    expect(p.links![0]).toEqual({ course: 'Braking', concept: 'Force balance', result: 'F = ma', extends: 'to air', assumes: ['no wind'] })
    await getConcept(intent as any, 'Aero', node, [], [0], ['asked before'])
    expect('learned' in sent).toBe(false)
  })
})
