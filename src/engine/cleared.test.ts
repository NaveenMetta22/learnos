import { describe, expect, it } from 'vitest'
import type { Evidence } from '../types.ts'
import { forgetCleared, rememberCleared, rememberTestedOut } from './complete.ts'
import { conceptCleared, topicReached, unmetPrereqs } from './depth.ts'

const ev = (itemId: string, kind: Evidence['kind'], hintsUsed = 0, conceptId = 'a', correct = true): Evidence => ({ itemId, conceptId, rung: 0, kind, correct, hintsUsed, session: 's1', at: 1, answer: 'a', ms: 900 })
const full = (id: string): Evidence[] => [0, 1, 2].flatMap((r) => ['core', 'core', 'why', 'core'].map((k, i) => ({ ...ev(`${r}${i}`, k as Evidence['kind'], 0, id), rung: r })))
const course = { concepts: [{ id: 'a', prereqs: [] }, { id: 'b', prereqs: ['a'] }, { id: 'c', prereqs: ['gone'] }] }

describe('cleared (opens the next concept)', () => {
  it('needs 3 distinct correct items with a transfer or why', () => {
    expect(conceptCleared([ev('1', 'core'), ev('2', 'core'), ev('3', 'transfer')], 'a')).toBe(true)
    expect(conceptCleared([ev('1', 'core'), ev('2', 'core'), ev('3', 'core')], 'a')).toBe(false)
    expect(conceptCleared([ev('1', 'core'), ev('1', 'core'), ev('3', 'why')], 'a')).toBe(false)
  })
  it('does not count answers that leaned on hints', () => expect(conceptCleared([ev('1', 'core', 2), ev('2', 'core', 2), ev('3', 'why', 2)], 'a')).toBe(false))
  it('hint cost: three right answers with 2 hints each never clear', () => expect(conceptCleared([ev('1', 'core', 2), ev('2', 'transfer', 2), ev('3', 'why', 2)], 'a')).toBe(false))
  it('hint cost: credit must reach 2.3 and a transfer or why must be unhinted', () => {
    expect(conceptCleared([ev('1', 'core'), ev('2', 'core', 1), ev('3', 'why')], 'a')).toBe(true) // 1 + 0.65 + 1
    expect(conceptCleared([ev('1', 'core'), ev('2', 'core'), ev('3', 'why', 1)], 'a')).toBe(false) // the why was hinted
    expect(conceptCleared([ev('1', 'core', 1), ev('2', 'core', 1), ev('3', 'why')], 'a')).toBe(true) // 0.65 + 0.65 + 1 = 2.3, exactly enough
  })
  it('a guessed right answer followed by misses does not clear', () => expect(conceptCleared([ev('1', 'core'), ev('2', 'core', 0, 'a', false), ev('3', 'why', 0, 'a', false), ev('4', 'transfer', 0, 'a', false)], 'a')).toBe(false))
  it('ignores wrong answers', () => expect(conceptCleared([ev('1', 'core', 0, 'a', false), ev('2', 'core'), ev('3', 'why')], 'a')).toBe(false))
})
describe('locking', () => {
  it('locks until the prerequisite is cleared', () => expect(unmetPrereqs([], course, 'b')).toEqual(['a']))
  it('opens once every step is passed', () => expect(unmetPrereqs(full('a'), course, 'b')).toEqual([]))
  it('never re-locks a concept already started', () => expect(unmetPrereqs([ev('9', 'core', 0, 'b')], course, 'b')).toEqual([]))
  it('ignores a self-prerequisite and a cycle', () => {
    const bad = { concepts: [{ id: 'a', prereqs: ['b'] }, { id: 'b', prereqs: ['a', 'b'] }] }
    expect(unmetPrereqs([], bad, 'a')).toEqual([])
    expect(unmetPrereqs([], bad, 'b')).toEqual(['a'])
  })
  it('a prerequisite that no longer exists falls back to the previous concept', () => expect(unmetPrereqs([], course, 'c')).toEqual(['b']))
})

describe('test-out evidence', () => {
  const ev3 = [ev('t1', 'core'), ev('t2', 'transfer'), ev('t3', 'why')]
  it('two right and one wrong do not clear anything', () => expect(unmetPrereqs([ev('t1', 'core'), ev('t2', 'transfer'), ev('t3', 'why', 0, 'a', false)], course, 'b')).toEqual(['a']))
  it('a passed test-out is marked, and that clears the prerequisite and opens the next concept', () => {
    const zc = { concepts: [{ id: 'z', prereqs: [] }, { id: 'y', prereqs: ['z'] }] }
    const z3 = ev3.map((e) => ({ ...e, conceptId: 'z' }))
    expect(unmetPrereqs(z3.slice(0, 2), zc, 'y')).toEqual(['z']) // too few answers alone
    rememberTestedOut('z')
    expect(unmetPrereqs(z3, zc, 'y')).toEqual([])
  })
})

describe('contents reveal',()=>{
  const lin = { concepts: [{ id: 'a', prereqs: [] }, { id: 'b', prereqs: [] }, { id: 'c', prereqs: [] }] }
  const done = full('a')
  it('shows the first topic, hides later ones until the one before is cleared', () => {
    expect(topicReached([], lin, 'a')).toBe(true)
    expect(topicReached([], lin, 'b')).toBe(false)
    expect(topicReached(done, lin, 'b')).toBe(true)
    expect(topicReached(done, lin, 'c')).toBe(false)
  })
  it('uses listed prerequisites, and keeps a started topic visible', () => {
    expect(topicReached([], course, 'b')).toBe(false)
    expect(topicReached(done, course, 'b')).toBe(true)
    expect(topicReached([ev('9', 'core', 0, 'b')], course, 'b')).toBe(true)
  })
})

describe('cleared is monotonic', () => {
  const c2 = { concepts: [{ id: 'm', prereqs: [] }, { id: 'n', prereqs: ['m'] }] }
  const good = [ev('1', 'core', 0, 'm'), ev('2', 'core', 0, 'm'), ev('3', 'why', 0, 'm')]
  const misses = Array.from({ length: 8 }, (_, i) => ({ ...ev(`x${i}`, 'core', 0, 'm', false), rung: 1, at: 10 + i }))
  it('later misses on other steps never undo a live clear', () => expect(unmetPrereqs([...good, ...misses], c2, 'n')).toEqual([]))
  it('the persisted flag keeps a dependent open even if the evidence no longer clears', () => {
    expect(unmetPrereqs([], c2, 'n')).toEqual(['m'])
    rememberCleared('m')
    expect(unmetPrereqs([...misses], c2, 'n')).toEqual([]) // "reload": flag loaded from db.meta, evidence alone does not clear
  })
  it('erasing the data clears the flag', () => {
    forgetCleared('m')
    expect(unmetPrereqs([], c2, 'n')).toEqual(['m'])
  })
})
