import { describe, expect, it } from 'vitest'
import type { Evidence, Item } from '../types.ts'
import { conceptComplete, progressOf, rememberRungs, rememberTestedOut, rungsFor, setWriting, stepsOf } from './complete.ts'
import { topicReached } from './depth.ts'
import { leaksLong } from './leakLong.ts'

// n answers on a rung, `right` of them correct, each a distinct item
const run = (rung: number, n: number, right: number, conceptId = 'a'): Evidence[] =>
  Array.from({ length: n }, (_, i) => ({ itemId: `${rung}-${i}`, conceptId, rung, kind: i === 1 ? 'why' : 'core', correct: i < right, hintsUsed: 0, session: 's', at: i + 1 }))

describe('conceptComplete', () => {
  it('is not complete with only some steps passed', () => expect(conceptComplete(run(0, 4, 4), 'a', [0, 1])).toBe(false))
  it('is complete when every step is passed', () => expect(conceptComplete([...run(0, 4, 4), ...run(1, 4, 4)], 'a', [0, 1])).toBe(true))
  it('74% is not enough, 75% is', () => {
    expect(conceptComplete(run(0, 100, 74).slice(-6).map((e, i) => ({ ...e, correct: i < 4 })), 'a', [0])).toBe(false) // 4 of 6
    expect(conceptComplete(run(0, 4, 3), 'a', [0])).toBe(true) // 3 of 4
  })
  it('only counts the steps up to the course depth', () => {
    const basic = { depth: 'basic', intent: { stage: 'high' } } // ceiling 2: steps 0..2
    expect(rungsFor(basic)).toEqual([0, 1, 2])
    expect(conceptComplete([...run(0, 4, 4), ...run(1, 4, 4), ...run(2, 4, 4)], 'a', rungsFor(basic))).toBe(true)
    expect(conceptComplete([...run(0, 4, 4), ...run(1, 4, 4)], 'a', rungsFor(basic))).toBe(false)
  })
  it('the next topic stays closed until the earlier one is complete', () => {
    const c = { depth: 'basic', intent: { stage: 'high' }, concepts: [{ id: 'a', prereqs: [] }, { id: 'b', prereqs: ['a'] }] }
    expect(topicReached(run(0, 4, 4), c, 'b')).toBe(false)
    expect(topicReached([...run(0, 4, 4), ...run(1, 4, 4), ...run(2, 4, 4)], c, 'b')).toBe(true)
  })
})

describe('steps a concept really has', () => {
  const c = { depth: 'advanced', intent: { stage: 'high' } } // ceiling 6
  it('drops a skipped step that has a later one, and keeps the tail', () => {
    rememberRungs('t', [0, 1, 2, 6])
    expect(stepsOf(c, 't')).toEqual([0, 1, 2, 6])
    rememberRungs('u', [0, 1, 2])
    expect(stepsOf(c, 'u')).toEqual([0, 1, 2]) // tail only counts while it is being written
    setWriting('u', [3], true)
    expect(stepsOf(c, 'u')).toEqual([0, 1, 2, 3])
    setWriting('u', [3], false)
  })
  it('a theory-only concept completes after its own steps, and the line follows them', () => {
    const steps = [0, 1, 2]
    const all = [...run(0, 4, 4, 'z'), ...run(1, 4, 4, 'z')]
    expect(progressOf(all, 'z', steps)).toEqual([true, true, false])
    expect(conceptComplete([...all, ...run(2, 4, 4, 'z')], 'z', steps)).toBe(true)
  })
})

describe('leaksLong', () => {
  const num = (answerNumber: number): Item => ({ id: 'i', type: 'number', answerNumber, prompt: 'q' }) as Item
  const text = 'The pair of 2 values rises by 12 each time, then three steps follow.'
  it('ignores a one or two digit answer in long text', () => { expect(leaksLong(text, [num(2)])).toBe(false); expect(leaksLong(text, [num(12)])).toBe(false) })
  it('still catches a 3-digit answer', () => expect(leaksLong('It reaches 150 in the end.', [num(150)])).toBe(true))
})

describe('one source of truth for completion', () => {
  const ultra = { depth: 'ultra', intent: { stage: 'high' } }
  const all = (id: string, rs: number[]) => rs.flatMap((r) => run(r, 4, 4, id))
  it('ultra asks for steps 0..7', () => expect(rungsFor(ultra)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]))
  it('a course without intent falls back to steps 0..2', () => expect(rungsFor({})).toEqual([0, 1, 2]))
  it('a medium theory topic completes after steps 0-2 once nothing else is being written', () => {
    const c = { depth: 'medium', intent: { stage: 'high' }, concepts: [{ id: 'm1', prereqs: [] }, { id: 'm2', prereqs: ['m1'] }] }
    rememberRungs('m1', [0, 1, 2])
    expect(topicReached(all('m1', [0, 1]), c, 'm2')).toBe(false)
    const done = all('m1', [0, 1, 2])
    expect(conceptComplete(done, 'm1', stepsOf(c, 'm1'))).toBe(true)
    expect(topicReached(done, c, 'm2')).toBe(true) // the card's answer and the gate agree
    setWriting('m1', [3], true) // while a write is in flight it is still required
    expect(conceptComplete(done, 'm1', stepsOf(c, 'm1'))).toBe(false)
    setWriting('m1', [3], false)
  })
  it('a passed test-out completes the topic and unlocks the next, until the learner works a later step', () => {
    const c = { depth: 'basic', intent: { stage: 'high' }, concepts: [{ id: 't1', prereqs: [] }, { id: 't2', prereqs: ['t1'] }] }
    const ev = run(0, 3, 3, 't1')
    expect(topicReached(ev, c, 't2')).toBe(false)
    rememberTestedOut('t1')
    expect(topicReached(ev, c, 't2')).toBe(true)
    expect(conceptComplete([...ev, ...run(1, 4, 0, 't1')], 't1', stepsOf(c, 't1'))).toBe(false)
  })
})

describe('leaksLong short numbers', () => {
  const num = (answerNumber: number): Item => ({ id: 'i', type: 'number', answerNumber, prompt: 'q' }) as Item
  it('catches a short answer stated as a result', () => {
    expect(leaksLong('Here 3 x 4 = 12 as shown.', [num(12)])).toBe(true)
    expect(leaksLong('The total is 2.5 units.', [num(2.5)])).toBe(true)
    expect(leaksLong('It equals 0.5 here.', [num(0.5)])).toBe(true)
  })
  it('leaves a number that is not the result', () => {
    expect(leaksLong('A value of 12 appears; 3 x 4 = 120.', [num(12)])).toBe(false)
    expect(leaksLong('It is 2.5 long.', [num(2)])).toBe(false)
  })
})
