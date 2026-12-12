import { describe, expect, it } from 'vitest'
import { cardLoaded, currentQuestion, newerRow, pickResume, prepareResume } from './resume.ts'
import { resumeTarget } from './route.ts'

const courses = [{ id: 'c1', subject: 's', concepts: [{ id: 'c1.1' }, { id: 'c1.2' }] }]

describe('resumeTarget with stale entries falls back (null = Home)', () => {
  it('deleted course', () => { expect(resumeTarget({ courseId: 'gone' }, courses)).toBeNull(); expect(resumeTarget({ courseId: 'gone', conceptId: 'c1.1' }, courses)).toBeNull() })
  it('deleted concept in an existing course', () => expect(resumeTarget({ courseId: 'c1', conceptId: 'c1.9' }, courses)).toBeNull())
  it('concept id that belongs to another course', () => expect(resumeTarget({ courseId: 'zz', conceptId: 'c1.1' }, courses)).toBeNull())
  it('no courses at all', () => expect(resumeTarget({ courseId: 'c1', conceptId: 'c1.1' }, [])).toBeNull())
  it('undefined entry', () => expect(resumeTarget(undefined, courses)).toBeNull())
  it('an old "trace" view (no longer exists) does not crash and never opens a mystery page', () => {
    const t = resumeTarget({ courseId: 'c1', conceptId: 'c1.1', view: 'trace' as any }, courses)
    expect(t === null || ['card', 'course', 'home'].includes(t.name)).toBe(true)
    expect(() => resumeTarget({ courseId: 'gone', view: 'trace' as any }, courses)).not.toThrow()
    expect(resumeTarget({ courseId: 'gone', view: 'trace' as any }, courses)).toBeNull()
  })
  it('home and mixed always reopen on Home', () => { expect(resumeTarget({ courseId: 'gone', view: 'home' }, courses)).toEqual({ name: 'home' }); expect(resumeTarget({ courseId: 'c1', view: 'mixed' }, courses)).toEqual({ name: 'home' }) })
  it('a book of a deleted course is dropped', () => expect(resumeTarget({ courseId: 'gone', view: 'book' }, courses)).toBeNull())
  it('a field with no courses is dropped', () => expect(resumeTarget({ courseId: '', field: 'Nope' }, courses)).toBeNull())
})

describe('prepareResume', () => {
  it('deleted concept: null, and the progress lookup is never called', async () => {
    let called = 0
    expect(await prepareResume({ courseId: 'c1', conceptId: 'nope' }, courses, async () => { called++; return null })).toBeNull()
    expect(called).toBe(0)
  })
  it('old trace view with a deleted course: null (Home)', async () => expect(await prepareResume({ courseId: 'gone', view: 'trace' as any }, courses, async () => null)).toBeNull())
  it('a lookup that rejects still opens the card, empty', async () => {
    const r = await prepareResume({ courseId: 'c1', conceptId: 'c1.2' }, courses, () => Promise.reject(new Error('x')))
    expect(r?.initial).toEqual(['c1.2', null])
  })
  it('undefined entry is null', async () => expect(await prepareResume(undefined, courses, async () => null)).toBeNull())
})

describe('pickResume / newerRow', () => {
  it('carries tab, settings and field through, drops empty fields', () => {
    expect(pickResume({ courseId: 'c1', conceptId: 'c1.1', tab: 'notes', settings: true, at: 1 }, [])).toEqual({ courseId: 'c1', conceptId: 'c1.1', tab: 'notes', settings: true })
  })
  it('an empty row falls back to the browser list; nothing at all is undefined', () => {
    expect(pickResume({ at: 3 }, [{ courseId: 'c9' }])).toEqual({ courseId: 'c9' })
    expect(pickResume(undefined, [])).toBeUndefined()
  })
  it('a row with only a view still resumes', () => expect(pickResume({ view: 'home' }, [{ courseId: 'c9' }])).toEqual({ courseId: '', view: 'home' }))
  it('newerRow: later at wins; equal stamps keep the first; one missing returns the other', () => {
    expect(newerRow({ courseId: 'a', at: 1 }, { courseId: 'b', at: 2 })?.courseId).toBe('b')
    expect(newerRow({ courseId: 'a', at: 2 }, { courseId: 'b', at: 1 })?.courseId).toBe('a')
    expect(newerRow({ courseId: 'a', at: 5 }, { courseId: 'b', at: 5 })?.courseId).toBe('a')
    expect(newerRow(undefined, { courseId: 'b' })?.courseId).toBe('b')
    expect(newerRow({ courseId: 'a' }, undefined)?.courseId).toBe('a')
    expect(newerRow(undefined, undefined)).toBeUndefined()
  })
  it('a row with at missing on one side (clock skew) does not beat a stamped row', () => {
    expect(newerRow({ courseId: 'a', at: 10 }, { courseId: 'b' })?.courseId).toBe('a')
  })
})

describe('currentQuestion', () => {
  const items = ['q1', 'q2', 'q3', 'q4'].map((id) => ({ id }))
  it('first unanswered', () => { expect(currentQuestion(items, [])).toBe(0); expect(currentQuestion(items, [{ itemId: 'q1' }, { itemId: 'q2' }])).toBe(2) })
  it('all answered gives length', () => expect(currentQuestion(items, items.map((i) => ({ itemId: i.id })))).toBe(4))
  it('answers recorded out of order or with a gap point at the gap', () => expect(currentQuestion(items, [{ itemId: 'q1' }, { itemId: 'q3' }])).toBe(1))
  it('evidence for deleted items is ignored', () => expect(currentQuestion(items, [{ itemId: 'gone' }, { itemId: 'q1' }])).toBe(1))
  it('batchStart skips earlier batches; negative or too large are safe', () => {
    expect(currentQuestion(items, [], 2)).toBe(2)
    expect(currentQuestion(items, [], -5)).toBe(0)
    expect(currentQuestion(items, [], 99)).toBe(4)
  })
  it('empty batch is 0', () => expect(currentQuestion([], [{ itemId: 'x' }])).toBe(0))
  it('reload after answering N gives N (same view/question restored)', () => {
    for (let n = 0; n <= 4; n++) expect(currentQuestion(items, items.slice(0, n).map((i) => ({ itemId: i.id })))).toBe(n)
  })
})

describe('cardLoaded', () => {
  it('only after a lookup (null counts)', () => { expect(cardLoaded({}, 'a')).toBe(false); expect(cardLoaded({ a: null }, 'a')).toBe(true); expect(cardLoaded({ a: null }, 'constructor')).toBe(false) })
})
