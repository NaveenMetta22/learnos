import { describe, expect, it } from 'vitest'
import type { Figure } from '../types.ts'
import { placeFigures } from './figplace.ts'

const m = (n: number, at?: number): Figure => ({ kind: 'matrix', rows: [[n]], ...(at === undefined ? {} : { at }) })
const P = ['one', 'two', 'three', 'four']
const slots = (r: Map<number, Figure[]>) => [...r].map(([k, v]) => [k, v.length])

describe('placeFigures', () => {
  it('uses a valid at', () => expect(slots(placeFigures(P, [m(1, 2)]))).toEqual([[2, 1]]))
  it('invalid at falls back to the reference word', () => {
    expect(slots(placeFigures(['a', 'b', 'see the Graph here', 'd'], [m(1, 9)]))).toEqual([[2, 1]])
    expect(slots(placeFigures(['a', 'b', 'c'], [m(1, 1.5)]))).toEqual([[1, 1]])
  })
  it('legacy goes after the paragraph saying the graph below', () => expect(slots(placeFigures(['x', 'y', 'the graph below shows', 'z'], [], m(1)))).toEqual([[2, 1]]))
  it('whole words only', () => expect(slots(placeFigures(['a', 'b', 'figures'], [m(1)]))).toEqual([[1, 1]]))
  it('no reference word goes after part 1, single part after it', () => {
    expect(slots(placeFigures(P, [m(1)]))).toEqual([[1, 1]])
    expect(slots(placeFigures(['only'], [m(1)]))).toEqual([[0, 1]])
  })
  it('distinct and same slots keep order', () => {
    expect(slots(placeFigures(P, [m(1, 0), m(2, 2), m(3, 3)]))).toEqual([[0, 1], [2, 1], [3, 1]])
    expect(placeFigures(P, [m(1, 1), m(2, 1)]).get(1)).toEqual([m(1, 1), m(2, 1)])
  })
  it('max 3 and dedupe', () => {
    expect([...placeFigures(P, [m(1, 0), m(2, 0), m(3, 0), m(4, 0)]).values()].flat()).toHaveLength(3)
    expect([...placeFigures(P, [m(1, 1)], m(1, 1)).values()].flat()).toHaveLength(1)
  })
  it('empty', () => {
    expect(placeFigures(P, []).size).toBe(0)
    expect(placeFigures([], [m(1)]).size).toBe(0)
  })
})
