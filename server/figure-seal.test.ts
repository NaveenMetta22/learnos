import { describe, expect, it } from 'vitest'
import { sealConcept, sealItem } from './seal.ts'

const fig = (o: any = {}) => ({ kind: 'function', x: { label: 'Voltage', unit: 'V', min: 0, max: 1 }, y: { label: 'Current', unit: 'mA' }, curves: [{ expr: 'exp(10*x)', label: 'diode' }], junk: 1, ...o })
const num = (o: any = {}) => ({ type: 'number', prompt: 'Read the current from the graph at x = 0.5.', answerNumber: Math.exp(5), hints: [], afterwards: 'a', figure: fig(), read: { curve: 0, x: 0.5 }, ...o })

describe('figure sealing', () => {
  it('keeps a valid figure, normalised, and sends no key', () => {
    const s: any = sealItem(num())
    expect(s.figure.junk).toBeUndefined()
    expect(s.figure.curves[0].expr).toBe('exp(10*x)')
    for (const k of ['answerNumber', 'read', 'afterwards']) expect(s).not.toHaveProperty(k)
  })
  it('drops a figure-dependent item with a bad figure, and a read value that is wrong', () => {
    expect(sealItem(num({ figure: { kind: 'nope' } }))).toBeNull()
    expect(sealItem(num({ answerNumber: 7 }))).toBeNull()
    expect(sealItem(num({ answerNumber: Math.exp(5) * 1.005 }))).not.toBeNull()
  })
  it('checks a polynomial read value', () => {
    const f = fig({ curves: [{ expr: 'x^2+1', label: 'p' }], x: { label: 'x', min: 0, max: 4 } })
    expect(sealItem(num({ figure: f, read: { curve: 0, x: 3 }, answerNumber: 10 }))).not.toBeNull()
    expect(sealItem(num({ figure: f, read: { curve: 0, x: 3 }, answerNumber: 9 }))).toBeNull()
  })
  it('drops an item that says "from the graph" with no figure', () => {
    expect(sealItem({ type: 'number', prompt: 'From the graph, what is the slope?', answerNumber: 3 })).toBeNull()
  })
  it('removes a figure whose caption holds the answer; keeps the item if it does not need it', () => {
    const s: any = sealItem({ type: 'number', prompt: 'How large is the gain?', answerNumber: 4242, figure: fig({ caption: 'Gain reaches 4242 here' }) })
    expect(s).toBeTruthy()
    expect(s.figure).toBeUndefined()
    expect(sealItem(num({ figure: fig({ caption: 'value is 148.4' }), answerNumber: 148.4 }))).toBeNull()
  })
  it('rung figure: cleaned, invalid removed, one that states an answer is kept; no figure unchanged', () => {
    const rung = (f: any) => ({ rung: 1, explanation: 'Plain words.', items: [{ type: 'number', prompt: 'How many?', answerNumber: 4242, afterwards: 'x' }], ...(f === undefined ? {} : { figure: f }) })
    const r: any = sealConcept({ rungs: [rung(fig()), rung({ kind: 'x' }), rung(fig({ caption: 'it is 4242' })), rung(undefined)] })
    expect(r.rungs[0].figure.junk).toBeUndefined()
    expect(r.rungs[0].figure.kind).toBe('function')
    expect(r.rungs[1].items.length).toBe(1)
    expect(r.rungs[1]).not.toHaveProperty('figure')
    expect(r.rungs[2].figure.caption).toBe('it is 4242') // teach fully: a teaching figure is never dropped for what it says
    expect(sealItem(num({ figure: fig({ caption: 'value is 148.4' }), answerNumber: 148.4 }))).toBeNull() // an ITEM figure that labels the asked quantity is still refused
    expect(r.rungs[3]).not.toHaveProperty('figure')
    expect(JSON.stringify(r)).not.toContain('answerNumber')
  })
})

describe('placed figures and long teaching', () => {
  const rung = (extra: any, ex = 'Part one.\n\nPart two.\n\nPart three.') => ({ rung: 1, explanation: ex, items: [{ type: 'number', prompt: 'How many?', answerNumber: 4242, afterwards: 'x' }], ...extra })
  it('keeps up to 3, keeps one that states an answer, dedupes, clamps at', () => {
    const f = (o: any = {}) => fig({ ...o })
    const r: any = sealConcept({ rungs: [rung({ figures: [f({ at: 1 }), f({ at: 1 }), f({ at: 30, title: 'b' }), f({ caption: 'it is 4242', at: 0 }), f({ title: 'c', at: 2 }), f({ title: 'd' })] })] })
    const fs = r.rungs[0].figures
    expect(fs.length).toBe(3)
    expect(fs.map((x: any) => x.at)).toEqual([1, 2, 0])
    expect(JSON.stringify(fs)).toContain('4242')
  })
  it('drops invalid at; legacy figure unchanged', () => {
    const r: any = sealConcept({ rungs: [rung({ figure: fig(), figures: [fig({ at: -1 }), fig({ at: 1.5, title: 'x' })] })] })
    expect(r.rungs[0].figure.kind).toBe('function')
    expect(r.rungs[0].figure).not.toHaveProperty('at')
    expect(r.rungs[0].figures.some((x: any) => 'at' in x)).toBe(false)
  })
  it('a 6000-char explanation passes through untruncated', () => {
    const ex = Array.from({ length: 30 }, (_, i) => `**Part ${i}**\nWater boils sooner on a mountain because the air above it is thin, part ${i}.`).join('\n\n').padEnd(6000, ' x')
    const r: any = sealConcept({ rungs: [{ rung: 0, explanation: ex, items: [] }] })
    expect(r.rungs[0].explanation.length).toBeGreaterThanOrEqual(5990)
  })
})
