import { describe, expect, it } from 'vitest'
import { sealConcept, sealItem } from './seal.ts'

const svgFig = (label = 'Source', o: any = {}) => ({ kind: 'svg', caption: 'A box', svg: `<svg viewBox="0 0 100 60"><text x="10" y="40">${label}</text></svg>`, ...o })
const fnFig = { kind: 'function', x: { label: 'x', min: 0, max: 4 }, y: { label: 'y' }, curves: [{ expr: 'x^2+1', label: 'p' }] }
const rung = (figures: any[]) => ({ rung: 1, explanation: 'Plain words.', items: [{ type: 'number', prompt: 'How many?', answerNumber: 4242, afterwards: 'x' }], figures })

describe('svg sealing', () => {
  it('drops a read item backed by svg, keeps one backed by a function figure', () => {
    const q = { type: 'number', prompt: 'Read the value from the figure above.', answerNumber: 10, hints: [], afterwards: 'a', read: { curve: 0, x: 3 } }
    expect(sealItem({ ...q, figure: svgFig() })).toBeNull()
    expect(sealItem({ ...q, figure: fnFig })).not.toBeNull()
  })
  it('keeps one svg per rung, other kinds stay', () => {
    const r: any = sealConcept({ rungs: [rung([svgFig('One'), svgFig('Two'), fnFig])] })
    expect(r.rungs[0].figures.map((f: any) => f.kind)).toEqual(['svg', 'function'])
    expect(r.rungs[0].figures[0].svg).toContain('One')
  })
  it('keeps a teaching svg that labels a value; an ITEM svg that labels the answer is dropped or refused', () => {
    const r: any = sealConcept({ rungs: [rung([svgFig('4242')])] })
    expect(r.rungs[0].figures).toHaveLength(1) // teach fully: fully labelled teaching figures stay
    const mcq = { type: 'mcq', prompt: 'Which part stores charge?', options: ['Capacitor', 'Resistor'], correctIndex: 0, afterwards: 'a' }
    expect(sealItem({ ...mcq, figure: svgFig('Capacitor') })).toBeTruthy() // figure not needed: dropped, item kept
    expect((sealItem({ ...mcq, figure: svgFig('Capacitor') }) as any).figure).toBeUndefined()
    expect(sealItem({ ...mcq, prompt: 'Which part in the diagram above stores charge?', figure: svgFig('Capacitor') })).toBeNull()
  })
  it('passes a clean svg unchanged and drops a hostile one', () => {
    const f = svgFig()
    const r: any = sealConcept({ rungs: [rung([f, svgFig('x', { svg: '<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>' })])] })
    expect(r.rungs[0].figures).toEqual([f])
    const hostile = rung([svgFig('x', { svg: '<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>' })])
    expect(sealConcept({ rungs: [hostile] }).rungs[0]).not.toHaveProperty('figures')
  })
})
