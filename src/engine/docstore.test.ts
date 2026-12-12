import { describe, it, expect } from 'vitest'
import { compactForPlan, memoryStore } from './docstore'
import { fakePdf, openFor, pdfFile } from './docfixtures'

const mk = () => fakePdf([['Intro', 'Algebra is the study of symbols and rules for manipulating them in equations.'], ['Calculus studies change and accumulation using limits and derivatives of functions.']], [{ title: 'Algebra', dest: [{ n: 0 }] }, { title: 'Calculus', dest: [{ n: 1 }] }, { title: 'Limits', dest: [{ n: 1 }] }])

describe('docstore', () => {
  it('round-trips, reuses cached files, accounts size and deletes per course', async () => {
    const store = memoryStore()
    let opened = 0
    const openPdf = async (d: Uint8Array) => { opened++; return openFor({ 'a.pdf': mk() })(d) }
    const a = await compactForPlan([pdfFile('a.pdf')], { courseId: 'c1', store, openPdf })
    expect(opened).toBe(1)
    expect(a.stats).toMatchObject({ files: 1, pages: 2, cached: 0 })
    expect(a.planText).toContain('Algebra')
    const b = await compactForPlan([pdfFile('a.pdf')], { courseId: 'c1', store, openPdf })
    expect(opened).toBe(1) // nothing re-read
    expect(b.stats.cached).toBe(1)
    expect(b.planText).toBe(a.planText)
    expect(b.index.search('derivatives limits')[0].page).toBe(2)
    const u = await store.usage('c1')
    expect(u.files).toBe(1)
    expect(u.bytes).toBeGreaterThan(0)
    expect((await store.usage('other')).files).toBe(0)
    await store.deleteCourse('c1')
    expect((await store.usage()).files).toBe(0)
    expect(await store.getCourse('c1')).toBeUndefined()
  })
  it('works without a course id (no persistence) and reports skipped and scanned files', async () => {
    const r = await compactForPlan([pdfFile('s.pdf'), pdfFile('x.bin')], { openPdf: openFor({ 's.pdf': fakePdf([[], []]) }) })
    expect(r.stats.scanned).toEqual(['s.pdf'])
    expect(r.stats.skipped[0].name).toBe('x.bin')
    expect(r.stats.planTokens).toBeLessThanOrEqual(3000)
  })
})
