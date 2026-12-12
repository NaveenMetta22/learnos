import { describe, expect, it } from 'vitest'
import { sealItem } from './seal.ts'

const svg = { kind: 'svg', caption: 'A box', svg: '<svg viewBox="0 0 100 60"><text x="10" y="40">Box</text></svg>' }
const fn = { kind: 'function', x: { label: 'x', min: 0, max: 4 }, y: { label: 'y' }, curves: [{ expr: 'x^2+1', label: 'p' }] }
const num = { type: 'number', prompt: 'How big is it?', answerNumber: 10, hints: [], afterwards: 'a' }

describe('number items and figures', () => {
  it('a number item never keeps an svg figure, with or without read', () => {
    expect((sealItem({ ...num, figure: svg }) as any).figure).toBeUndefined()
    expect(sealItem({ ...num, figure: svg, read: { curve: 0, x: 3 } })).toBeNull()
    expect(sealItem({ ...num, prompt: 'Read the value in the diagram above.', figure: svg })).toBeNull()
  })
  it('a number item on a function graph needs a passing read, else it is dropped', () => {
    expect(sealItem({ ...num, figure: fn })).toBeNull()
    expect(sealItem({ ...num, figure: fn, read: { curve: 0, x: 2 } })).toBeNull() // y(2)=5, key says 10
    expect(sealItem({ ...num, figure: fn, read: { curve: 0, x: 3 } })).not.toBeNull() // y(3)=10
    expect(sealItem({ ...num, figure: fn, read: { curve: 0, x: 3 } }) as any).toHaveProperty('figure')
  })
  it('mcq items are unaffected by the graph rule', () => {
    expect(sealItem({ type: 'mcq', prompt: 'Which?', options: ['a', 'b'], correctIndex: 0, afterwards: 'a', figure: fn })).not.toBeNull()
  })
})
