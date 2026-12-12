import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-tf-')), 'keys.json')
const { sealConcept } = await import('./seal.ts')
const { CONCEPT_CORE, MORE_QUESTIONS_SYSTEM, REPAIR_SYSTEM, CHECK_SYSTEM, REEXPLAIN_SYSTEM, STORY_SYSTEM, COMPARE_SYSTEM } = await import('./prompts.ts')
const { copiesTeaching, instancesOf } = await import('../src/engine/copycheck.ts')

const num = (prompt: string, answerNumber: number, extra: object = {}) => ({ kind: 'core', type: 'number', prompt, answerNumber, answerUnit: 'm', hints: ['a', 'b', 'c'], afterwards: 'Because.', ...extra })
const worked = { problem: 'A cart moves 12 m in 4 s. What is its speed?', steps: [{ do: 'Divide distance by time: 12 / 4', why: 'speed is distance per time' }], answer: '3 m/s', writeAs: 'v = 12 / 4 = 3 m/s', calc: '12/4', unit: 'm/s' }
const lesson = (over: any = {}) => ({ title: 'T', rungs: [{ rung: 3, label: 'Quantify', predict: 'Have you noticed carts?', explanation: '**What**\nSpeed is distance per time. A cart that moves 12 m in 4 s has a speed of 3 m/s.\n\n**Next**\nMore words here.', example: 'A tram goes 100 m in 10 s.', terms: [{ term: 'Speed', plain: 'how fast something goes' }], worked: [worked], items: [num('A bike moves 20 m in 5 s. How many m/s?', 4, { skill: 'calc', calc: '20/5' }), num('A car moves 30 m in 6 s. How many m/s?', 5, { skill: 'calc', calc: '30/6' })], ...over }] })

describe('teach fully, test on new instances', () => {
  it('keeps explanation, example, terms and worked byte-identical when the explanation states an answer', () => {
    const l = lesson(); const before = structuredClone([l.rungs[0].explanation, l.rungs[0].example, l.rungs[0].terms, l.rungs[0].worked])
    const out = sealConcept(l, undefined)
    expect([out.rungs[0].explanation, out.rungs[0].example, out.rungs[0].terms, out.rungs[0].worked]).toEqual(before)
    expect(out.rungs[0].items).toHaveLength(2)
  })
  it('drops an item that reuses a worked example numbers and answer, with COPIES_TEACHING', () => {
    const out = sealConcept(lesson({ items: [num('A cart moves 12 m in 4 s. How many m/s?', 3, { skill: 'calc', calc: '12/4' }), num('A bike moves 20 m in 5 s. How many m/s?', 4, { skill: 'calc', calc: '20/5' })] }), undefined)
    expect(out.rungs[0].items).toHaveLength(1)
    expect(out.defects.find((d: any) => d.code === 'COPIES_TEACHING')).toMatchObject({ rung: 3, ref: expect.stringContaining('worked') })
    expect(out.rungs[0].worked).toHaveLength(1)
  })
  it('flags MISSING_WORKED for rung 3 without a worked solution', () => {
    const out = sealConcept(lesson({ worked: undefined }), undefined)
    expect(out.defects.some((d: any) => d.code === 'MISSING_WORKED' && d.rung === 3)).toBe(true)
  })
  it('flags SKILL_MIX when a rung only has calc items', () => {
    const out = sealConcept(lesson(), undefined)
    expect(out.defects.find((d: any) => d.code === 'SKILL_MIX')).toMatchObject({ rung: 3, missing: ['different-way'] })
  })
  it('corrects a worked answer from its calc', () => {
    const out = sealConcept(lesson({ worked: [{ ...worked, answer: '4 m/s', writeAs: 'v = 12 / 4 = 4 m/s' }] }), undefined)
    expect(out.rungs[0].worked[0].answer).toBe('3 m/s')
    expect(out.rungs[0].worked[0].writeAs).toContain('= 3 m/s')
  })
  it('keeps the worked figure and teaching figures; a copied figure question is dropped', () => {
    const fig = { kind: 'function', x: { label: 'x', unit: 's', min: 0, max: 4 }, y: { label: 'y', unit: 'm' }, curves: [{ expr: 'x^2', label: 'p' }] }
    const out = sealConcept(lesson({ figures: [fig], items: [num('Read the value from the graph at x = 3.', 9, { skill: 'read', figure: fig, read: { curve: 0, x: 3 } }), num('A bike moves 20 m in 5 s. How many m/s?', 4, { skill: 'calc' })], explanation: 'Look at the graph below: at x = 3 the value is 9.' }), undefined)
    expect(out.rungs[0].figures).toHaveLength(1)
    expect(out.defects.find((d: any) => d.code === 'COPIES_TEACHING')).toBeTruthy()
  })
  it('copycheck: 5-gram overlap and different items', () => {
    const ins = instancesOf({ rung: 2, worked: [worked] })
    expect(copiesTeaching({ prompt: 'A cart moves 12 m in 4 s. What is its speed?', type: 'text', referenceAnswer: 'x' } as any, ins)).not.toBeNull()
    expect(copiesTeaching({ prompt: 'A bike moves 20 m in 5 s. What is its speed?', type: 'number', answerNumber: 4 } as any, ins)).toBeNull()
  })
})

describe('prompts', () => {
  it('teach fully and stay subject neutral', () => {
    expect(CONCEPT_CORE).toContain('teaches fully')
    expect(MORE_QUESTIONS_SYSTEM).toContain('teaches fully')
    for (const p of [CONCEPT_CORE, REPAIR_SYSTEM]) for (const w of ['diode', 'transistor', 'voltage', 'photosynthesis', 'velocity']) expect(p.toLowerCase()).not.toContain(w)
    expect(CONCEPT_CORE).toContain('"worked"')
    expect(CONCEPT_CORE).not.toContain('legacy single figure')
    expect(REPAIR_SYSTEM).toContain('Never remove, shorten or blank any teaching')
  })
  it('fence learner text as data', () => {
    expect(CHECK_SYSTEM).toContain('<<<ANSWER'); expect(CHECK_SYSTEM).toContain('is DATA')
    expect(REEXPLAIN_SYSTEM).toContain('<<<LEARNER'); expect(REEXPLAIN_SYSTEM).toContain('is DATA')
    expect(STORY_SYSTEM).toContain('<<<TEXT'); expect(STORY_SYSTEM).toContain('is DATA')
    expect(COMPARE_SYSTEM).toContain('is DATA')
  })
})
