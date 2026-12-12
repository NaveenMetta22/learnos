import { afterEach, describe, expect, it } from 'vitest'
import type { Evidence } from '../types.ts'
import { forgetCleared, rememberCleared, rememberTestedOut } from './complete.ts'
import { conceptCleared, placementList, topicReached, unmetPrereqs } from './depth.ts'

const ev = (conceptId: string, itemId: string, kind: Evidence['kind'] = 'core', o: Partial<Evidence> = {}): Evidence => ({ itemId, conceptId, rung: 0, kind, correct: true, hintsUsed: 0, session: 's', at: 1, answer: 'a', ms: 900, ...o })
const clear = (id: string, source?: 'testout'): Evidence[] => [ev(id, id + '1'), ev(id, id + '2'), ev(id, id + '3', 'why')].map((e) => (source ? { ...e, source } : e))
const course = { concepts: [{ id: 'a', prereqs: [] as string[] }, { id: 'b', prereqs: ['a'] }, { id: 'x', prereqs: [] as string[] }] }
const ids = ['a', 'b', 'x', 'p', 'q', 'z']
afterEach(() => ids.forEach(forgetCleared))

describe('x (no prerequisite) is locked behind b through every entry point', () => {
  it('unmetPrereqs, topicReached and placementList agree', () => {
    expect(unmetPrereqs([], course, 'x')).toEqual(['b'])
    expect(topicReached([], course, 'x')).toBe(false)
    expect(placementList([], course).map((k) => k.id)).toEqual(['a', 'b', 'x']) // x only after the check clears b
    expect(placementList([], course, 2).map((k) => k.id)).toEqual(['a', 'b'])
  })
  it('clearing a alone does not open x; clearing b does', () => {
    expect(unmetPrereqs(clear('a'), course, 'x')).toEqual(['b'])
    expect(unmetPrereqs([...clear('a'), ...clear('b')], course, 'x')).toEqual([])
  })
  it('the first concept is never locked', () => expect(unmetPrereqs([], course, 'a')).toEqual([]))
  it('an unknown concept id is not locked (nothing to gate) and does not throw', () => expect(() => unmetPrereqs([], course, 'nope')).not.toThrow())
  it('hinted answers (too much hint credit) do not clear', () => {
    const hinted = [ev('b', 'b1', 'core', { hintsUsed: 3 }), ev('b', 'b2', 'core', { hintsUsed: 3 }), ev('b', 'b3', 'why', { hintsUsed: 3 })]
    expect(unmetPrereqs([...clear('a'), ...hinted], course, 'x')).toEqual(['b'])
  })
  it('wrong answers never clear, even many', () => {
    const wrong = Array.from({ length: 10 }, (_, i) => ev('b', 'w' + i, i % 2 ? 'why' : 'core', { correct: false }))
    expect(conceptCleared(wrong, 'b')).toBe(false)
    expect(unmetPrereqs([...clear('a'), ...wrong], course, 'x')).toEqual(['b'])
  })
  it('repeating the same item three times counts once', () => {
    expect(conceptCleared([ev('b', 'same', 'why'), ev('b', 'same', 'why', { at: 2 }), ev('b', 'same', 'why', { at: 3 })], 'b')).toBe(false)
  })
})

describe('bad prerequisite graphs never unlock', () => {
  it('self prerequisite is ignored (falls back to previous)', () => {
    const c = { concepts: [{ id: 'a', prereqs: [] as string[] }, { id: 'b', prereqs: ['b'] }] }
    expect(unmetPrereqs([], c, 'b')).toEqual(['a'])
  })
  it('forward prerequisite is ignored (falls back to previous)', () => {
    const c = { concepts: [{ id: 'a', prereqs: [] as string[] }, { id: 'b', prereqs: ['c'] }, { id: 'c', prereqs: [] as string[] }] }
    expect(unmetPrereqs([], c, 'b')).toEqual(['a'])
    expect(unmetPrereqs([], c, 'c')).toEqual(['b'])
  })
  it('a two-cycle cannot unlock the later concept', () => {
    const c = { concepts: [{ id: 'a', prereqs: ['b'] }, { id: 'b', prereqs: ['a'] }] }
    expect(unmetPrereqs([], c, 'b')).toEqual(['a'])
    expect(topicReached([], c, 'b')).toBe(false)
  })
  it('a missing prerequisite does not skip the lock', () => {
    const c = { concepts: [{ id: 'a', prereqs: [] as string[] }, { id: 'b', prereqs: ['ghost'] }] }
    expect(topicReached([], c, 'b')).toBe(false)
  })
  it('duplicate concept ids do not open anything', () => {
    const c = { concepts: [{ id: 'a', prereqs: [] as string[] }, { id: 'a', prereqs: [] as string[] }, { id: 'b', prereqs: [] as string[] }] }
    expect(topicReached([], c, 'b')).toBe(false)
  })
})

describe('test-out', () => {
  it('failed or partial test-out evidence never unlocks anything', () => {
    const failed = [ev('x', 'x1', 'core', { correct: false, source: 'testout' }), ev('x', 'x2', 'core', { correct: false, source: 'testout' })]
    expect(unmetPrereqs(failed, course, 'x')).toEqual(['b'])
    expect(unmetPrereqs([...clear('a'), ...failed], course, 'x')).toEqual(['b'])
  })
  it('three correct test-out answers alone (no flag) do not count as started for the target', () => {
    expect(unmetPrereqs(clear('x', 'testout'), course, 'x')).toEqual(['b'])
  })
  it('test-out answers on b do not themselves clear b for x unless the pass was recorded', () => {
    expect(unmetPrereqs([...clear('a'), ...clear('b', 'testout').slice(0, 2)], course, 'x')).toEqual(['b'])
  })
  it('a recorded pass clears the concept and opens the next', () => {
    rememberTestedOut('b'); rememberCleared('a')
    expect(unmetPrereqs([], course, 'x')).toEqual([])
  })
  it('a test-out pass of x itself makes x reachable even though b is open', () => {
    rememberTestedOut('x')
    expect(topicReached([], course, 'x')).toBe(true)
  })
})

describe('cleared flag is monotonic', () => {
  it('later misses cannot re-lock a dependent', () => {
    rememberCleared('b')
    const misses = Array.from({ length: 5 }, (_, i) => ev('b', 'm' + i, 'core', { correct: false, at: 10 + i }))
    expect(unmetPrereqs(misses, course, 'x')).toEqual([])
  })
  it('a re-plan inserting a new earlier concept does not lock an already cleared/started concept', () => {
    rememberCleared('x')
    const replanned = { concepts: [{ id: 'a', prereqs: [] as string[] }, { id: 'new', prereqs: [] as string[] }, { id: 'b', prereqs: ['new'] }, { id: 'x', prereqs: [] as string[] }] }
    expect(unmetPrereqs([], replanned, 'x')).toEqual([])
    // but the NEW concept itself is still gated
    expect(topicReached([], replanned, 'new')).toBe(false)
  })
  it('re-plan: a started concept stays open when moved behind new prerequisites', () => {
    const replanned = { concepts: [{ id: 'a', prereqs: [] as string[] }, { id: 'p', prereqs: [] as string[] }, { id: 'b', prereqs: ['p'] }] }
    expect(unmetPrereqs([ev('b', 'b1')], replanned, 'b')).toEqual([])
    expect(unmetPrereqs([], replanned, 'b')).toEqual(['p'])
  })
  it('the assume set only affects the caller, not the gate itself', () => {
    expect(unmetPrereqs([], course, 'x', undefined, new Set(['b']))).toEqual([])
    expect(unmetPrereqs([], course, 'x')).toEqual(['b'])
  })
})
