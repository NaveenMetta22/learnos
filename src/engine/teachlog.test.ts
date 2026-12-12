import { describe, expect, it, vi } from 'vitest'
import { addVersion, alreadyShown, earlier, latest, parseTeach, setDiagnosis, usedMethods, type TeachVersion } from './teachlog.ts'
import { courseMetaKeys, db, exportAll, importAll } from '../db.ts'

const v = (text: string, o: Partial<TeachVersion> = {}): TeachVersion => ({ rung: 1, method: 'story', text, at: 1, why: '', from: 'lesson', ...o })

describe('teachlog', () => {
  it('caps at 10 per rung, dropping the oldest; other rungs untouched', () => {
    let t = parseTeach(null)
    t = addVersion(t, v('other', { rung: 2 }))
    for (let i = 0; i < 11; i++) t = addVersion(t, v('t' + i, { at: i + 1 }))
    const r1 = t.versions.filter((x) => x.rung === 1).map((x) => x.text)
    expect(r1).toHaveLength(10)
    expect(r1).not.toContain('t0')
    expect(t.versions.some((x) => x.rung === 2)).toBe(true)
  })
  it('clips text and ignores duplicates', () => {
    let t = addVersion(parseTeach(null), v('x'.repeat(40000)))
    expect(t.versions[0].text).toHaveLength(30000)
    t = addVersion(t, v('x'.repeat(30000)))
    expect(t.versions).toHaveLength(1)
  })
  it('keeps a 300-word lesson whole but sends only short clips', () => {
    const lesson = 'word '.repeat(400)
    const t = addVersion(parseTeach(null), v(lesson))
    expect(parseTeach(JSON.parse(JSON.stringify(t))).versions[0].text).toBe(lesson)
    expect(alreadyShown(t)[0]).toHaveLength(600)
  })
  it('stores per-version figures, validated and capped at 3, and fills a legacy duplicate', () => {
    const fig = { kind: 'matrix', rows: [[1, 2], [3, 4]] } as any
    let t = addVersion(parseTeach(null), v('a', { figures: [fig, fig, fig, fig] }))
    expect(t.versions[0].figures).toHaveLength(3)
    const back = parseTeach(JSON.parse(JSON.stringify({ ...t, versions: [{ ...t.versions[0], figures: [fig, { kind: 'pie' }], figure: { kind: 'bad' } }] })))
    expect(back.versions[0].figures).toHaveLength(1)
    expect(back.versions[0].figure).toBeUndefined()
    let old = addVersion(parseTeach(null), v('same'))
    old = addVersion(old, v('same', { figures: [fig] }))
    expect(old.versions).toHaveLength(1)
    expect(old.versions[0].figures).toHaveLength(1)
  })
  it('survives damaged input', () => {
    for (const bad of [null, undefined, 'x', 5, [], { versions: 'no' }]) expect(parseTeach(bad).versions).toEqual([])
    const t = parseTeach({ versions: [null, 3, { rung: 'a', text: 'x' }, { rung: 1, text: 5 }, { rung: 1, text: 'ok', from: 'zzz' }], beliefs: [1, 'b'], breaks: 9 })
    expect(t.versions).toHaveLength(1)
    expect(t.versions[0].from).toBe('lesson')
    expect(t.beliefs).toEqual(['b'])
    expect(t.breaks).toBe('')
  })
  it('orders newest first, earlier skips the newest, shown max 6', () => {
    let t = parseTeach(null)
    for (let i = 1; i <= 8; i++) t = addVersion(t, v('t' + i, { at: i, method: i % 2 ? 'a' : 'b' }))
    t = addVersion(t, v('r2', { rung: 2, method: 'c', at: 99 }))
    expect(latest(t, 1)?.text).toBe('t8')
    expect(earlier(t, 1).map((x) => x.text)[0]).toBe('t7')
    expect(earlier(t, 1)).toHaveLength(7)
    expect(alreadyShown(t)).toHaveLength(6)
    expect(alreadyShown(t)[0]).toBe('r2')
    expect(alreadyShown(t, 1)[0]).toBe('t8')
    expect(usedMethods(t, 1).sort()).toEqual(['a', 'b'])
    expect(usedMethods(t)).toContain('c')
    expect(latest(t, 5)).toBeNull()
  })
  it('setDiagnosis limits and replaces', () => {
    let t = setDiagnosis(parseTeach(null), ['a', 'b', 'c', 'd'], 'z'.repeat(300))
    expect(t.beliefs).toHaveLength(3)
    expect(t.breaks).toHaveLength(160)
    t = setDiagnosis(t, ['q'], '')
    expect(t.beliefs).toEqual(['q'])
  })
})

describe('teach records in storage', () => {
  it('round trips through export and import', async () => {
    const rec = addVersion(parseTeach(null), v('hello'))
    const meta = [{ key: 'teach:c1.1', value: rec }]
    const store: Record<string, any[]> = { meta }
    vi.spyOn(db, 'table').mockImplementation(((n: string) => ({ toArray: async () => store[n] ?? [], clear: async () => { store[n] = [] }, bulkAdd: async (r: any[]) => { store[n] = r } })) as any)
    vi.spyOn(db, 'transaction').mockImplementation(((...a: any[]) => a[a.length - 1]()) as any)
    ;(globalThis as any).localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
    const b = await exportAll()
    expect(b.tables.meta).toEqual(meta)
    store.meta = []
    await importAll(b)
    expect(parseTeach(store.meta[0].value).versions[0].text).toBe('hello')
  })
  it('courseMetaKeys picks only this course per-concept keys (teach, tried, cleared, test-out)', () => {
    const keys = ['teach:c1.1', 'tried:c1.2', 'teach:f:c1.3:2', 'teach:c10.1', 'tried:c2.1', 'ideas:c1', 'cursor', 'testout:c1.1']
    expect(courseMetaKeys(keys, 'c1', []).sort()).toEqual(['teach:c1.1', 'teach:f:c1.3:2', 'testout:c1.1', 'tried:c1.2'])
    expect(courseMetaKeys(['teach:legacy'], 'c1', ['legacy'])).toEqual(['teach:legacy'])
  })
})
