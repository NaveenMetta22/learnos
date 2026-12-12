import { describe, expect, it } from 'vitest'
import { mergeBackups, mergeRows, stampOf } from './merge.ts'

const ev = (conceptId: string, itemId: string, at: number, extra: object = {}) => ({ conceptId, itemId, at, correct: true, ...extra })

describe('mergeRows: evidence', () => {
  it('is the union; the same answer on both sides is kept once; nothing is lost', () => {
    const a = [ev('c', 'i1', 1), ev('c', 'i2', 2)], b = [ev('c', 'i2', 2), ev('c', 'i3', 3)]
    const m = mergeRows('evidence', a, b)
    expect(m).toHaveLength(3)
    expect(m.map((e) => e.itemId).sort()).toEqual(['i1', 'i2', 'i3'])
  })
  it('two different answers to the same item at the same instant on different devices... both kept when at differs, so a retry is never lost', () => {
    expect(mergeRows('evidence', [ev('c', 'i1', 1, { correct: false })], [ev('c', 'i1', 2)])).toHaveLength(2)
  })
  it('is commutative in content and idempotent', () => {
    const a = [ev('c', 'i1', 1)], b = [ev('c', 'i2', 2), ev('d', 'i1', 1)]
    const k = (r: any[]) => r.map((e) => `${e.conceptId}${e.itemId}${e.at}`).sort()
    expect(k(mergeRows('evidence', a, b))).toEqual(k(mergeRows('evidence', b, a)))
    expect(k(mergeRows('evidence', mergeRows('evidence', a, b), b))).toEqual(k(mergeRows('evidence', a, b)))
  })
  it('does not mutate its inputs', () => {
    const a = [ev('c', 'i1', 1)], b = [ev('c', 'i2', 2)]
    mergeRows('evidence', a, b)
    expect(a).toHaveLength(1); expect(b).toHaveLength(1)
  })
})

describe('mergeRows: keyed tables', () => {
  it('newer updatedAt wins either way round', () => {
    const o = { id: 'c1', title: 'old', updatedAt: 1 }, n = { id: 'c1', title: 'new', updatedAt: 2 }
    expect(mergeRows('courses', [o], [n])[0].title).toBe('new')
    expect(mergeRows('courses', [n], [o])[0].title).toBe('new')
  })
  it('equal stamps keep this device', () => {
    expect(mergeRows('courses', [{ id: 'c1', title: 'mine', updatedAt: 5 }], [{ id: 'c1', title: 'disk', updatedAt: 5 }])[0].title).toBe('mine')
  })
  it('a row with no stamp never beats one with a stamp (clock skew / missing stamp)', () => {
    expect(mergeRows('courses', [{ id: 'c1', title: 'stamped', updatedAt: 3 }], [{ id: 'c1', title: 'nostamp' }])[0].title).toBe('stamped')
    expect(mergeRows('courses', [{ id: 'c1', title: 'nostamp' }], [{ id: 'c1', title: 'stamped', updatedAt: 3 }])[0].title).toBe('stamped')
  })
  it('a garbage stamp counts as 0', () => { expect(stampOf({ updatedAt: 'x' })).toBe(0); expect(stampOf({ updatedAt: NaN })).toBe(0); expect(stampOf({})).toBe(0) })
  it('a device clock far in the future wins only by its own stamp (documented limit), but rows on one side only always survive', () => {
    const m = mergeRows('courses', [{ id: 'a', updatedAt: 1 }], [{ id: 'b', updatedAt: 9e15 }])
    expect(m.map((r) => r.id).sort()).toEqual(['a', 'b'])
  })
  it('progress rows merge per concept', () => {
    const m = mergeRows('progress', [{ conceptId: 'x', state: 1, updatedAt: 5 }, { conceptId: 'y', state: 1, updatedAt: 1 }], [{ conceptId: 'x', state: 2, updatedAt: 4 }, { conceptId: 'y', state: 2, updatedAt: 9 }])
    expect(m.find((r) => r.conceptId === 'x')!.state).toBe(1)
    expect(m.find((r) => r.conceptId === 'y')!.state).toBe(2)
  })
})

describe('mergeRows: meta flags', () => {
  it.each(['cleared:c1.1', 'testout:c1.1', 'testout-tried:c1.1'])('%s once true stays true, whichever side is newer', (key) => {
    const t = { key, value: true, updatedAt: 1 }, f = { key, value: false, updatedAt: 99 }
    expect(mergeRows('meta', [t], [f])[0].value).toBe(true)
    expect(mergeRows('meta', [f], [t])[0].value).toBe(true)
  })
  it('a flag on one side only survives', () => {
    expect(mergeRows('meta', [], [{ key: 'cleared:z', value: true }])[0].value).toBe(true)
  })
  it('tried: lists are unioned, so an attempted step is never forgotten', () => {
    const m = mergeRows('meta', [{ key: 'tried:c', value: [0, 1], updatedAt: 5 }], [{ key: 'tried:c', value: [1, 2], updatedAt: 3 }])
    expect(m[0].value).toEqual([0, 1, 2])
  })
  it('other meta follows the newer stamp', () => {
    expect(mergeRows('meta', [{ key: 'k', value: 'a', updatedAt: 1 }], [{ key: 'k', value: 'b', updatedAt: 2 }])[0].value).toBe('b')
  })
})

describe('mergeBackups', () => {
  const bk = (tables: any, local: any = {}) => ({ app: 'learnos', schema: 2, exportedAt: '', tables, local }) as any
  it('merges every table and keeps tables on one side only', () => {
    const m = mergeBackups(bk({ evidence: [ev('c', 'i1', 1)], courses: [{ id: 'a', updatedAt: 1 }] }), bk({ evidence: [ev('c', 'i2', 2)], packs: [{ conceptId: 'p', fetchedAt: 1 }] }))
    expect(m.tables.evidence).toHaveLength(2)
    expect(m.tables.courses).toHaveLength(1)
    expect(m.tables.packs).toHaveLength(1)
  })
  it('this device wins local settings, disk-only settings survive', () => {
    const m = mergeBackups(bk({}, { a: '1' }), bk({}, { a: '2', b: '3' }))
    expect(m.local).toEqual({ a: '1', b: '3' })
  })
  it('an unknown table is not dropped from either side', () => {
    const m = mergeBackups(bk({ weird: [{ x: 1 }] }), bk({ other: [{ y: 1 }] }))
    expect(m.tables.weird).toEqual([{ x: 1 }])
    expect(m.tables.other).toBeDefined()
  })
  it('merging twice changes nothing', () => {
    const a = bk({ evidence: [ev('c', 'i1', 1)], meta: [{ key: 'cleared:c', value: true }] }), b = bk({ evidence: [ev('c', 'i2', 2)], meta: [{ key: 'cleared:c', value: false, updatedAt: 9 }] })
    const once = mergeBackups(a, b), twice = mergeBackups(once, b)
    expect(twice.tables).toEqual(once.tables)
  })
})
