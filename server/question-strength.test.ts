import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-qs-')), 'keys.json')
const { sealItem, sealConcept, peekKey } = await import('./seal.ts')

const curve = (extra: object = {}) => ({ kind: 'function', x: { label: 'x', min: 0, max: 4 }, y: { label: 'y' }, curves: [{ expr: 'x^2+1', label: 'p' }], ...extra })
const num = (o: any = {}) => ({ type: 'number', prompt: 'Read the value from the graph.', answerNumber: 10, hints: [], afterwards: 'a', figure: curve(), read: { curve: 0, x: 3 }, ...o })

describe('read by y and calc', () => {
  it('reads x from y; more than 1% off drops the item', () => {
    expect(sealItem(num({ read: { curve: 0, y: 10 }, answerNumber: 3 }))).not.toBeNull()
    expect(sealItem(num({ read: { curve: 0, y: 10 }, answerNumber: 3.2 }))).toBeNull()
  })
  it('a wrong calc drops the item; a near one sets the exact value', () => {
    expect(sealItem({ type: 'number', prompt: 'How much?', answerNumber: 61, calc: '12*5', hints: [], afterwards: '' })).toBeNull()
    const s: any = sealItem({ type: 'number', prompt: 'How much?', answerNumber: 60.2, calc: '12*5', hints: [], afterwards: '' })
    expect(s).not.toBeNull()
    expect(peekKey(s.keyId)!.answerNumber).toBe(60)
    expect(peekKey(s.keyId)!.skill).toBe('calc')
  })
})

describe('regions in a question figure', () => {
  it('shows letters and keeps real labels in the key', () => {
    const f = curve({ marks: [{ type: 'region', x: 0, x2: 1, label: 'rising' }, { type: 'region', x: 1, x2: 3, label: 'flat' }] })
    const s: any = sealItem({ type: 'mcq', prompt: 'Which region of the graph is steepest?', options: ['B', 'A', 'C', 'D'], correctIndex: 0, hints: [], afterwards: '', figure: f })
    expect(s.figure.marks.map((m: any) => m.label)).toEqual(['A', 'B'])
    expect(peekKey(s.keyId)!.regionLabels).toEqual(['rising', 'flat'])
  })
})

describe('trace questions', () => {
  const node = (id: string, x: number, y: number) => ({ id, x, y })
  const fig = { kind: 'schematic', nodes: [node('a', 0, 3), node('b', 4, 3), node('c', 8, 3), node('d', 4, 0)], parts: [{ type: 'source', from: 'a', to: 'b', label: 'Feed' }, { type: 'oneway', from: 'b', to: 'c', label: 'Gate' }, { type: 'box', from: 'b', to: 'd', label: 'Tank' }], paths: [{ label: 'main', parts: [0, 1] }, { label: 'side', parts: [0, 2] }] }
  const t = (o: any = {}) => ({ type: 'mcq', prompt: 'Which route does the flow take through the diagram above?', options: ['Feed → Gate', 'Feed → Tank', 'Gate → Tank', 'Tank → Feed'], correctIndex: 0, hints: [], afterwards: '', figure: fig, trace: { path: 0 }, ...o })
  it('a correct trace is kept, the question figure has no paths, the key remembers the path', () => {
    const s: any = sealItem(t({ options: ['Feed → Gate', 'Feed → Tank', 'Tank → Feed', 'Feed → Tank → Feed'].slice(0, 3).concat(['Tank → Feed']) }))
    expect(s).not.toBeNull()
    expect(s.figure.paths).toBeUndefined()
    expect(s.figure.parts).toHaveLength(3)
    expect(peekKey(s.keyId)!.trace).toEqual({ path: 0 })
    expect(peekKey(s.keyId)!.skill).toBe('trace')
  })
  it('a key that does not spell the path, or a wrong option that is not a connected route, drops the item', () => {
    expect(sealItem(t({ correctIndex: 1 }))).toBeNull()
    expect(sealItem(t({ options: ['Feed → Gate', 'Feed → Tank', 'Gate → Tank', 'Gate → Tank'] }))).toBeNull()
    expect(sealItem(t({ options: ['Feed → Gate', 'Feed → Tank', 'Tank → Feed', 'Feed → Nowhere'] }))).toBeNull()
    expect(sealItem(t({ trace: { path: 5 } }))).toBeNull()
  })
})

describe('rung strength', () => {
  const item = (o: any) => ({ kind: 'core', type: 'mcq', prompt: 'What does the tap open and close?', options: ['The flow of water', 'The plants', 'The hose colour', 'The weather'], correctIndex: 0, referenceAnswer: 'x', basedOn: 'x', hints: ['a', 'b', 'c'], afterwards: 'ok', optionWhy: ['', 'a', 'b', 'c'], ...o })
  const EXPL = 'A garden tap opens and closes the flow of water to the plants through a hose. The hose carries water.'
  const rung = (items: any[], extra: any = {}) => ({ rung: 2, label: 'L', predict: 'x', explanation: EXPL, items, ...extra })
  const a = item({ skill: 'predict' }), b = item({ skill: 'why', prompt: 'Why does the hose carry water to the plants?', options: ['It leads the water there', 'The plants pull it', 'The weather', 'The colour'] })
  it('one skill only: flagged for the retry with a note', () => {
    const r = sealConcept({ rungs: [rung([a, { ...a, prompt: 'What carries water to the plants?', options: ['The hose', 'The cloud', 'The sky', 'The soil'] }])] }).rungs[0]
    expect(r.needsRetry).toBe(true)
    expect(r.retryNotes.join(' ')).toContain('2 different question skills')
  })
  it('two skills, no figure: no flag', () => {
    expect(sealConcept({ rungs: [rung([a, b])] }).rungs[0].needsRetry).toBeUndefined()
  })
  it('an exact figure without a read or trace item is flagged', () => {
    const r = sealConcept({ rungs: [rung([a, b], { figures: [curve()] })] }).rungs[0]
    expect(r.needsRetry).toBe(true)
    expect(r.retryNotes.join(' ')).toContain('"read" or "trace"')
    const ok = sealConcept({ rungs: [rung([a, b, num({ skill: 'read' })], { figures: [curve()] })] }).rungs[0]
    expect(ok.needsRetry).toBeUndefined()
  })
  it('older output with no skills is never flagged', () => {
    const noSkill = (x: any) => { const { skill: _s, ...rest } = x; return rest }
    expect(sealConcept({ rungs: [rung([noSkill(a), noSkill(b)], { figures: [curve()] })] }).rungs[0].needsRetry).toBeUndefined()
  })
  it('a correct answer that shares under half its key words with the lesson is dropped', () => {
    const far = item({ prompt: 'What does the tap do to the stream?', options: ['Pressurised turbulent cavitation', 'The plants', 'The hose colour', 'The weather'] })
    const r = sealConcept({ rungs: [rung([a, b, far])] }).rungs[0]
    expect(r.items.map((i: any) => i.prompt)).not.toContain(far.prompt)
  })
})

describe('lesson figures keep what they teach; the question words must not hold the answer', () => {
  const node = (id: string, x: number, y: number) => ({ id, x, y })
  const sch = { kind: 'schematic', nodes: [node('a', 0, 3), node('b', 4, 3), node('c', 8, 3), node('d', 4, 0)], parts: [{ type: 'source', from: 'a', to: 'b', label: 'Feed' }, { type: 'oneway', from: 'b', to: 'c', label: 'Gate' }, { type: 'box', from: 'b', to: 'd', label: 'Tank' }], paths: [{ label: 'main', parts: [0, 1] }, { label: 'side', parts: [0, 2] }] }
  const EXPL = 'The flow takes a route through the diagram. Water enters at the Feed, then passes the Gate before it leaves. The Tank holds spare water beside the Feed.'
  const trace = (o: any = {}) => ({ kind: 'core', type: 'mcq', prompt: 'Which route does the flow take through the diagram above?', options: ['Feed → Gate', 'Feed → Tank', 'Tank → Feed', 'Tank → Feed'], correctIndex: 0, referenceAnswer: 'x', basedOn: 'x', hints: ['a', 'b', 'c'], afterwards: 'ok', figure: sch, trace: { path: 0 }, ...o })
  it('a teaching figure keeps its routes', () => {
    const r: any = sealConcept({ rungs: [{ rung: 0, label: 'L', predict: 'x', explanation: EXPL, figures: [sch], items: [trace()] }] })
    expect(r.rungs[0].items).toHaveLength(1)
    expect(r.rungs[0].figures[0].paths).toHaveLength(2)
    expect(r.rungs[0].items[0].figure.paths).toBeUndefined()
  })
  it('a hint that spells the correct route is dropped, and a stem that does is refused', () => {
    expect((sealItem(trace({ hints: ['Think about Feed -> Gate', 'plain'] })) as any).hints).toEqual(expect.not.arrayContaining(['Think about Feed -> Gate']))
    expect(sealItem(trace({ prompt: 'Does the flow go Feed → Gate through the diagram above?' }))).toBeNull()
  })
  it('a hint naming the real label of the correct region is dropped', () => {
    const f = curve({ marks: [{ type: 'region', x: 0, x2: 1, label: 'rising' }, { type: 'region', x: 1, x2: 3, label: 'flat' }] })
    const q = { type: 'mcq', prompt: 'Which region of the graph is steepest?', options: ['B', 'A', 'C', 'D'], correctIndex: 0, hints: ['It is the flat part', 'look'], afterwards: '', figure: f }
    expect((sealItem(q) as any).hints).not.toContain('It is the flat part')
  })
})
