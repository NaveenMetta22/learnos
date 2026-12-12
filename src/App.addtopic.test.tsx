import { describe, expect, it } from 'vitest'
import type { Evidence } from './types.ts'
import { normTitle } from '../server/outline.ts'
import { unmetPrereqs, topicReached } from './engine/depth.ts'
import { stagesOf } from './engine/stages.ts'

// App.tsx cannot be rendered in a unit test (it boots db, server status and the service worker), and its add-topic code (addToCourse / addMany) is inline.
// So this covers the contract those functions rely on, through the real modules they call: the chain they build (each new topic behind the one before it,
// the first behind the course's last), the shared lock, plural-insensitive duplicate detection, and stage coverage once topics are appended.
// The chain below is built with the same rule as App.tsx addMany (prev new topic, else the course's last concept).
const lesson = (conceptId: string, n = 1): Evidence => ({ itemId: `${conceptId}-${n}`, conceptId, rung: 0, kind: (['core', 'transfer', 'why'] as const)[n % 3], correct: true, hintsUsed: 0, session: 's', at: n, answer: 'x', ms: 800 })
const base = { id: 'c', concepts: [{ id: 'c.a', title: 'Alpha', prereqs: [] as string[] }, { id: 'c.b', title: 'Beta', prereqs: ['c.a'] }] }
const append = (course: typeof base, titles: string[]) => {
  const fresh = titles.map((t, i) => ({ id: `c.t${i}`, title: t, prereqs: [i ? `c.t${i - 1}` : course.concepts[course.concepts.length - 1]?.id] }))
  return { ...course, concepts: [...course.concepts, ...fresh] }
}
const sameKey = (t: string) => normTitle(t) || t.trim().toLowerCase()

describe('adding topics to an existing course', () => {
  it('a chain of added topics opens one at a time, in order, behind the existing course', () => {
    const c = append(base, ['One', 'Two', 'Three'])
    expect(c.concepts[2].prereqs).toEqual(['c.b'])
    expect(c.concepts[3].prereqs).toEqual(['c.t0'])
    expect(unmetPrereqs([], c, 'c.t0')).toEqual(['c.b'])
    expect(topicReached([], c, 'c.t1')).toBe(false)
    // a started added topic never re-locks, and clearing the one before opens the next
    const done = ['c.a', 'c.b'].flatMap((id) => [1, 2, 3].map((n) => lesson(id, n)))
    expect(unmetPrereqs(done, c, 'c.t0')).toEqual([])
    expect(unmetPrereqs([...done, lesson('c.t1')], c, 'c.t1')).toEqual([])
  })
  it('adding to an empty course starts a chain with no prerequisite on its first topic', () => {
    const c = append({ id: 'c', concepts: [] }, ['One', 'Two'])
    expect(c.concepts[0].prereqs).toEqual([undefined])
    expect(unmetPrereqs([], c, 'c.t0')).toEqual([])
  })
  it('a repeated or plural title is recognised as already in the course', () => {
    const c = append(base, ['Derivative'])
    expect(c.concepts.some((k) => sameKey(k.title) === sameKey('Derivatives'))).toBe(true)
    expect(c.concepts.some((k) => sameKey(k.title) === sameKey('Gamma'))).toBe(false)
  })
  it('stages still cover every concept once after topics are appended', () => {
    const many = append({ id: 'c', concepts: Array.from({ length: 9 }, (_, i) => ({ id: `c.k${i}`, title: `Idea ${i}`, prereqs: [] as string[] })) }, ['One', 'Two'])
    expect(stagesOf({ concepts: many.concepts }).flatMap((s) => s.conceptIds)).toEqual(many.concepts.map((k) => k.id))
  })
})
