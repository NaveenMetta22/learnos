import { describe, expect, it } from 'vitest'
import { screenRungs, vocabOf } from './vocab.ts'

const q = (prompt: string) => ({ type: 'mcq', prompt, options: ['a', 'b'], correctIndex: 0 })
const dropped = (rungs: any[], concept = {}, ctx = {}) => rungs.map((r) => screenRungs(rungs, concept, ctx).get(r)!.drop.size)

describe('teach before asking, less strict', () => {
  it('a 5-word plain definition teaches the term', () => {
    const it1 = q('Which way does friction act on the sliding box?')
    const r = { rung: 0, explanation: 'Friction pushes against the box as it slides.', terms: [{ term: 'friction', plain: 'a push that resists sliding' }], items: [it1] }
    expect(dropped([r], { title: 'Sliding' }, { later: ['Friction and heat'] })).toEqual([0])
  })
  it('an explanation sentence that defines the term teaches it', () => {
    const r = { rung: 0, explanation: 'Friction is the push that resists sliding between two surfaces.', items: [q('Where does friction act?')] }
    expect(dropped([r], { title: 'Sliding' }, { later: ['Friction and heat'] })).toEqual([0])
  })
  it('an untaught multi-word later title still drops the item', () => {
    const r = { rung: 0, explanation: 'Boxes slide.', items: [q('What does friction heat do?')] }
    expect(dropped([r], { title: 'Sliding' }, { later: ['Friction heat'] })).toEqual([1])
  })
  it('a later one-word everyday title does not drop earlier items', () => {
    const r = { rung: 0, explanation: 'We do work every day when we lift things.', items: [q('How much work does lifting a box take?')] }
    expect(vocabOf([r], { title: 'Lifting' }, { later: ['Work', 'Force', 'Cells'] })).toEqual([])
    expect(dropped([r], { title: 'Lifting' }, { later: ['Work', 'Force', 'Cells'] })).toEqual([0])
  })
  it('the concept own term used in 2+ sentences of rung 0 counts as taught', () => {
    const r = { rung: 0, explanation: 'A balise sits between the rails. The balise tells the train where it is.', items: [q('What does the balise tell the train?')] }
    expect(dropped([r], { title: 'Track marker', term: 'balise' })).toEqual([0])
  })
})
