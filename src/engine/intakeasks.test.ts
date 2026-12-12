import { describe, expect, it } from 'vitest'
import { examDateAsk, EXAM_DATE_ASK_ID, levelAsk, mergeAsks, moduleAsk, moduleOfAnswer } from './intakeasks'
import { STAGE_NAME } from './levels'
import { compactForPlan } from './compact'
import { localExtractsFor, adoptDocs } from './localextracts'
import { memoryStore } from './docstore'

const mods = Array.from({ length: 10 }, (_, i) => ({ code: `ABC${100 + i}`, title: `Title ${i} signals`, file: 'h.pdf', page: i + 1, line: 0, endPage: i + 1, endLine: 5 }))
describe('code triggers', () => {
  it('asks which module when several are found and none is named; max 8 options', () => {
    const a = moduleAsk(mods, 'my course')!
    expect(a.blocking).toBe(true); expect(a.source).toBe('code'); expect(a.ask).toBe('Which module is yours?'); expect(a.options).toHaveLength(8)
    expect(moduleAsk(mods, 'ABC103')).toBeNull()
    expect(moduleAsk(mods, 'abc 103 exam')).toBeNull()
    expect(moduleAsk(mods, 'title 4 signals')).toBeNull()
    expect(moduleAsk(mods.slice(0, 1), 'x')).toBeNull()
    expect(moduleOfAnswer(mods, a.options![2])?.code).toBe('ABC102')
    expect(moduleOfAnswer(mods, 'nothing')).toBeNull()
  })
  it('asks the level (non-blocking, app level names) only when nothing indicates it', () => {
    const a = levelAsk(['Signals and systems', 'transforms'])!
    expect(a.blocking).toBe(false); expect(a.options).toEqual(Object.values(STAGE_NAME))
    expect(levelAsk(['Signals, second semester'])).toBeNull()
    expect(levelAsk(['grade 9 biology'])).toBeNull()
    expect(levelAsk(['x'], { 'which-level': 'University' })).toBeNull()
  })
  it('merges code first and caps at three', () => {
    const m = (id: string) => ({ id, ask: id, why: '', freeText: true, step: 'outline' as const, source: 'model' as const, blocking: false })
    expect(mergeAsks([moduleAsk(mods, 'x')!, levelAsk(['x'])!], [m('a'), m('b'), m('c')]).map((x) => x.id)).toEqual(['which-module', 'which-level', 'a'])
  })
})

describe('compact + local extracts', () => {
  const txt = 'Alpha waves\n\n' + 'Alpha waves have a frequency between eight and twelve hertz and appear when the eyes are closed. '.repeat(30) + '\n\nBeta decay\n\n' + 'Beta decay changes a neutron into a proton inside the nucleus and releases an electron. '.repeat(30)
  it('reads locally, persists per course, serves at most 2 extracts of 700 chars, adopts to the real id and deletes', async () => {
    const store = memoryStore()
    const f = new File([txt], 'notes.txt', { type: 'text/plain' })
    const r = await compactForPlan([f], { courseId: 'tmp', store })
    expect(r.text).toBeDefined()
    expect(r.full).toBeDefined()
    expect(r.note).toBe('')
    await adoptDocs('tmp', 'real', store)
    expect(await store.getCourse('tmp')).toBeUndefined()
    expect(await store.getCourse('real')).toBeDefined()
    const ex = await localExtractsFor('real.c1', 'beta decay neutron proton', store)
    expect(ex.length).toBeGreaterThan(0); expect(ex.length).toBeLessThanOrEqual(2)
    expect(ex[0].file).toBe('notes.txt'); expect(ex.every((e) => e.text.length <= 700 && e.page >= 1)).toBe(true); expect(ex[0].text).toMatch(/Beta decay/i)
    await store.deleteCourse('real')
    expect(await localExtractsFor('real', 'anything', store)).toEqual([])
  })
})

describe('exam date ask', () => {
  it('fires in exam mode with no date; not otherwise', () => {
    const a = examDateAsk(true, ['Physics final'])!
    expect(a.ask).toBe('When is the exam?'); expect(a.blocking).toBe(false); expect(a.options).toBeUndefined(); expect(a.freeText).toBe(true)
    expect(examDateAsk(false, ['Physics final'])).toBeNull()
    expect(examDateAsk(true, ['Physics final on 2027-02-14'])).toBeNull()
    expect(examDateAsk(true, ['Physics', 'exam 14 March 2027'])).toBeNull()
    expect(examDateAsk(true, ['Physics'], { [EXAM_DATE_ASK_ID]: 'soon' })).toBeNull()
  })
  it('a plain typed line gets the level ask only when the level is unknown; cap of 3 holds', () => {
    expect(levelAsk(['calculus'])).not.toBeNull()
    expect(levelAsk(['calculus, first year'])).toBeNull()
    const m = (id: string) => ({ id, ask: id, why: '', freeText: true, step: 'outline' as const, source: 'model' as const, blocking: false })
    expect(mergeAsks([levelAsk(['x'])!, examDateAsk(true, ['x'])!], [m('a'), m('b')]).map((x) => x.id)).toEqual(['which-level', 'exam-date', 'a'])
  })
  it('an answer parses to a date, or stays text without throwing (what App.answerAsks relies on)', async () => {
    const { parseDate } = await import('./intake')
    expect(parseDate('14 March 2027')).toBe('2027-03-14')
    expect(parseDate('next friday')).toBeNull()
  })
})
