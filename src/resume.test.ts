import { describe, expect, it } from 'vitest'
import { cardLoaded, currentQuestion, newerRow, pickResume, prepareResume } from './resume.ts'
import { resumeTarget } from './route.ts'

const courses = [{ id: 'c1', subject: 's', concepts: [{ id: 'c1.1' }, { id: 'c1.2' }] }]
const saved: any = { rung: 2, phase: 'guess', guess: 'my own guess', answerDraft: 'half an answer', idx: 3 }

describe('reopening at the exact place', () => {
  it('loads the saved rung, guess, draft and question index before the card may be drawn', async () => {
    const r = await prepareResume({ courseId: 'c1', conceptId: 'c1.2' }, courses, async (id) => (id === 'c1.2' ? saved : null))
    expect(r?.view).toEqual({ name: 'card', courseId: 'c1', conceptId: 'c1.2' })
    const initial = { [r!.initial![0]]: r!.initial![1] }
    expect(initial['c1.2']).toMatchObject({ rung: 2, guess: 'my own guess', answerDraft: 'half an answer', idx: 3 })
    expect(cardLoaded({}, 'c1.2')).toBe(false) // not drawn before it is loaded
    expect(cardLoaded(initial, 'c1.2')).toBe(true)
    expect(cardLoaded({ 'c1.2': null }, 'c1.2')).toBe(true) // looked up, nothing saved yet
  })
  it('opens a course or field view without a card, and drops a stale entry', async () => {
    expect((await prepareResume({ courseId: 'c1' }, courses, async () => null))?.initial).toBeUndefined()
    expect(await prepareResume({ courseId: 'gone', conceptId: 'x' }, courses, async () => null)).toBeNull()
  })
  it('a failing lookup still opens the card (empty), never hangs', async () => {
    const r = await prepareResume({ courseId: 'c1', conceptId: 'c1.1' }, courses, async () => { throw new Error('db') })
    expect(r?.initial).toEqual(['c1.1', null])
  })
  it('the position saved in the database wins over the browser list', () => {
    expect(pickResume({ courseId: 'c1', conceptId: 'c1.2', at: 5 }, [{ courseId: 'c9' }])).toEqual({ courseId: 'c1', conceptId: 'c1.2' })
    expect(pickResume(undefined, [{ courseId: 'c9' }])).toEqual({ courseId: 'c9' })
    expect(pickResume({ field: 'Physics', at: 1 }, [])).toEqual({ courseId: '', field: 'Physics' })
  })
})

describe('which view reopens', () => {
  const cs = [{ id: 'c1', subject: 's', field: 'Physics', concepts: [{ id: 'c1.1' }] }]
  const pick = (row: any, recent: any[] = [{ courseId: 'c1' }]) => resumeTarget(pickResume(row, recent), cs)
  it('Home saved after visiting a course reopens on Home, not on the recent course', () => {
    expect(pick({ view: 'home', at: 2 })).toEqual({ name: 'home' })
  })
  it('a mixed-review round reopens on Home; the settings flag survives', () => {
    expect(pick({ view: 'mixed', at: 2 })).toEqual({ name: 'home' })
    expect(pick({ view: 'trace', at: 2 })).toBeNull() // the removed Trace view in an old save falls back to Home
    expect(pickResume({ view: 'home', settings: true, at: 1 }, [])).toMatchObject({ view: 'home', settings: true })
  })
  it('a course keeps its tab; a concept and a book reopen exactly', () => {
    expect(pickResume({ courseId: 'c1', tab: 'apply', at: 1 }, [])).toMatchObject({ courseId: 'c1', tab: 'apply' })
    expect(pick({ courseId: 'c1', tab: 'apply', at: 1 })).toEqual({ name: 'course', courseId: 'c1' })
    expect(pick({ courseId: 'c1', conceptId: 'c1.1', at: 1 })).toEqual({ name: 'card', courseId: 'c1', conceptId: 'c1.1' })
    expect(pick({ view: 'book', courseId: 'c1', at: 1 })).toEqual({ name: 'book', courseId: 'c1' })
    expect(pick({ field: 'Physics', at: 1 })).toEqual({ name: 'field', field: 'Physics' })
  })
  it('a deleted course or lesson is stale: null (Home), never another course', () => {
    expect(pick({ courseId: 'gone', at: 1 })).toBeNull()
    expect(pick({ courseId: 'c1', conceptId: 'x', at: 1 })).toBeNull()
    expect(pick({ view: 'book', courseId: 'gone', at: 1 })).toBeNull()
  })
  it('the newer of database row and browser copy wins', () => {
    expect(newerRow({ view: 'home', at: 1 }, { courseId: 'c1', at: 2 })).toMatchObject({ courseId: 'c1' })
    expect(newerRow({ view: 'home', at: 3 }, { courseId: 'c1', at: 2 })).toMatchObject({ view: 'home' })
    expect(newerRow(undefined, { view: 'home', at: 2 })).toMatchObject({ view: 'home' })
  })
})

describe('current question from evidence', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
  it('is the first item without an answer', () => {
    expect(currentQuestion(items, [])).toBe(0)
    expect(currentQuestion(items, [{ itemId: 'a' }, { itemId: 'b' }])).toBe(2)
    expect(currentQuestion(items, [{ itemId: 'b' }])).toBe(0)
  })
  it('respects the batch start and reports the end when all are answered', () => {
    expect(currentQuestion(items, [{ itemId: 'a' }], 2)).toBe(2)
    expect(currentQuestion(items, items.map((i) => ({ itemId: i.id })))).toBe(4)
  })
})
