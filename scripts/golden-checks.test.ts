import { describe, expect, it } from 'vitest'
import { checkConcept, checkOutline, checkText } from './golden-checks.ts'

const outline = () => ({
  ok: true, title: 'Motion', intent: { level: 'Class 8', stage: 'middle', subject: 'Physics', region: 'India' },
  concepts: [
    { id: 'c1', title: 'Rest and motion', oneLine: 'When is something moving?', prereqs: [] },
    { id: 'c2', title: 'Speed', oneLine: 'How fast.', prereqs: ['c1'] },
    { id: 'c3', title: 'Velocity', oneLine: 'Speed with direction.', prereqs: ['c2'] },
    { id: 'c4', title: 'Acceleration', oneLine: 'Change in velocity.', prereqs: ['c3'] },
  ],
})
const item = (o: object = {}) => ({ keyId: 'k1', kind: 'core', type: 'mcq', prompt: 'Which is faster?', options: ['A', 'B'], hints: ['h1', 'h2', 'h3'], ...o })
const lesson = () => ({
  title: 'Speed', context: 'Bus ride to school',
  rungs: [{ rung: 0, label: 'Notice', predict: 'What happens?', example: 'A bus.', explanation: Array(30).fill('word').join(' '), items: [item(), item({ keyId: 'k2', prompt: 'Another?', type: 'number', options: undefined, answerUnit: 'm/s' })] }],
})

describe('golden outline checks', () => {
  it('passes a good outline', () => expect(checkOutline(outline())).toEqual([]))
  it('flags duplicate titles, missing and cyclic prereqs, non-foundational start', () => {
    const o = outline()
    o.concepts[3].title = 'speed'
    o.concepts[1].prereqs = ['c9']
    expect(checkOutline(o).join('|')).toMatch(/duplicate concept title.*does not exist/)
    const c = outline()
    c.concepts[0].prereqs = ['c4']
    const r = checkOutline(c).join('|')
    expect(r).toMatch(/cycle/)
    expect(r).toMatch(/not foundational/)
  })
  it('flags clarify responses and too few concepts', () => {
    expect(checkOutline({ ok: false, clarify: 'Which?' })[0]).toMatch(/clarify/)
    expect(checkOutline({ ...outline(), concepts: [] }).join()).toMatch(/concept count/)
  })
})

describe('golden concept checks', () => {
  it('passes a good lesson', () => expect(checkConcept(lesson())).toEqual([]))
  it('flags sealed answers in client JSON', () => {
    const l: any = lesson()
    l.rungs[0].items[0].correctIndex = 1
    l.rungs[0].items[1].answerNumber = 5
    expect(checkConcept(l).filter((x) => /answer leak/.test(x))).toHaveLength(2)
  })
  it('flags missing item fields', () => {
    const l: any = lesson()
    l.rungs[0].items[0] = { kind: 'bogus', type: 'mcq', hints: [1, 2, 3, 4] }
    const r = checkConcept(l).join('|')
    expect(r).toMatch(/keyId missing/); expect(r).toMatch(/bad kind/); expect(r).toMatch(/prompt missing/); expect(r).toMatch(/hints/); expect(r).toMatch(/options/)
  })
  it('recomputes drills and worked examples', () => {
    const good: any = lesson()
    good.rungs[0].practical = { drill: { question: 'v with {u} and {t}?', expr: 'u+2*t', vars: { u: { min: 1, max: 5, step: 1 }, t: { min: 1, max: 5, step: 1 } }, unit: 'm/s' }, example: { calc: '2*3+1', answer: 7 } }
    expect(checkConcept(good)).toEqual([])
    const bad: any = lesson()
    bad.rungs[0].practical = { drill: { question: 'v with {u}?', expr: 'u+z', vars: { u: { min: 1, max: 5, step: 1 } }, unit: 'm' }, example: { calc: '2*3', answer: 9 } }
    const r = checkConcept(bad).join('|')
    expect(r).toMatch(/cannot be recomputed/); expect(r).toMatch(/does not equal answer/)
  })
  it('flags non-https grounding links', () => {
    const l: any = lesson()
    l.grounding = [{ title: 'x', url: 'http://example.com' }]
    expect(checkConcept(l).join()).toMatch(/not https/)
  })
})

describe('optional new fields', () => {
  it('accepts a lesson without them and flags bad ones', () => {
    expect(checkConcept(lesson()).join()).not.toMatch(/meetAgain|why must/)
    const l: any = lesson()
    l.meetAgain = ['a', 'b', 'c', 'd']
    l.rungs[0].why = 'x'.repeat(300)
    expect(checkConcept(l).join()).toMatch(/meetAgain.*why must/s)
  })
})

describe('text checks', () => {
  it('flags html, markdown, placeholders, http links', () => {
    expect(checkText({ a: '<b>hi</b>' })).toHaveLength(1)
    expect(checkText({ a: 'this is **bold**' })).toHaveLength(1)
    expect(checkText({ a: 'TODO fill', b: 'Hello {{name}}' })).toHaveLength(2)
    expect(checkText({ a: 'see http://x.org/a' })).toHaveLength(1)
  })
  it('allows plain maths and https', () => {
    expect(checkText({ a: 'if x < 5 and y > 2 then v = u + a*t', b: 'see https://en.wikipedia.org/wiki/Speed' })).toEqual([])
  })
})
