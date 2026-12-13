import { describe, expect, it } from 'vitest'
import { SCHEMA, parseBackup, validateBackup } from './db.ts'

const good = () => ({ app: 'learnos', schema: SCHEMA, exportedAt: '2026-01-01T00:00:00Z', tables: { courses: [{ id: 'c1' }], evidence: [{ id: 5, conceptId: 'c1.a' }], meta: [{ key: 'cursor', value: 1 }] }, local: { 'learnos.name': 'A', other: 'x' } })

describe('backup validation', () => {
  it('accepts a good file, fills missing tables, drops unknown keys and evidence ids', () => {
    const b = validateBackup({ ...good(), tables: { ...good().tables, junk: [{}] } })
    expect(b.tables.packs).toEqual([])
    expect(b.tables.evidence[0]).toEqual({ conceptId: 'c1.a' })
    expect('junk' in b.tables).toBe(false)
    expect(b.local).toEqual({ 'learnos.name': 'A' })
  })
  it('upgrades a schema 1 file that has no local section', () => {
    const { local: _l, ...old } = good()
    expect(validateBackup({ ...old, schema: 1 }).local).toEqual({})
  })
  it('rejects wrong app, newer schema, non-array tables, non-string ids, bad JSON, huge text', () => {
    expect(() => validateBackup({ ...good(), app: 'x' })).toThrow()
    expect(() => validateBackup({ ...good(), schema: SCHEMA + 1 })).toThrow(/newer/)
    expect(() => validateBackup({ ...good(), tables: { courses: {} } })).toThrow()
    expect(() => validateBackup({ ...good(), tables: { courses: [{ id: 7 }] } })).toThrow(/id/)
    expect(() => validateBackup({ ...good(), tables: { courses: [1] } })).toThrow()
    expect(() => parseBackup('{nope')).toThrow()
    expect(() => parseBackup(' '.repeat(50 * 1024 * 1024 + 1))).toThrow(/too large/)
  })
})

import { ownedKeys, scrubLocal } from './db.ts'
describe('delete a course', () => {
  const rows = [{ id: 1, c: 'a.x', cid: 'a' }, { id: 2, c: 'b.x', cid: 'b' }, { id: 3, c: 'a.y', cid: undefined }, { id: 4, c: 'z', cid: undefined }]
  it('picks only this course\'s rows', () => {
    expect(ownedKeys(rows, 'a', ['z'], (r) => r.id, (r) => r.c, (r) => r.cid)).toEqual([1, 3, 4])
  })
  it('scrubs recents and course keys', () => {
    const r = scrubLocal(['learnos.course:a', 'learnos.course:ab', 'learnos.course:a:x', 'learnos.name'], JSON.stringify([{ courseId: 'a' }, { courseId: 'b' }]), 'a')
    expect(r.remove).toEqual(['learnos.course:a', 'learnos.course:a:x'])
    expect(JSON.parse(r.recent!)).toEqual([{ courseId: 'b' }])
    expect(scrubLocal([], '{bad', 'a').recent).toBeNull()
  })
})

describe('backup secrets and intent', () => {
  it('ignores learnos.keys on import', () => {
    const b = validateBackup({ ...good(), local: { 'learnos.keys': '{"custom":{}}', 'learnos.name': 'A' } })
    expect(b.local).toEqual({ 'learnos.name': 'A' })
  })
  it('rejects a course whose intent field is not a string', () => {
    expect(() => validateBackup({ ...good(), tables: { courses: [{ id: 'c1', intent: { place: {} } }] } })).toThrow(/damaged/)
    expect(() => validateBackup({ ...good(), tables: { courses: [{ id: 'c1', intent: { place: 'x' } }] } })).not.toThrow()
  })
})

import { keyHeaders, plainAscii } from './keys.ts'
describe('plain ascii headers', () => {
  it('skips values fetch cannot carry', () => {
    expect(plainAscii('abc 123')).toBe(true)
    expect(plainAscii('é')).toBe(false)
    const h = keyHeaders({ gemini: [], openrouter: null, nvidia: null, custom: { key: 'k'.repeat(20), base: 'https://é.example', model: 'm1x' }, search: null })
    expect(h['x-learnos-custom-base']).toBeUndefined()
    expect(h['x-learnos-custom-model']).toBe('m1x')
  })
})

import { vi } from 'vitest'
import { db, exportAll, importAll } from './db.ts'
import { _resetOffset, learnOffset } from './clock.ts'
describe('device id stays with the browser', () => {
  it('is left out of an export and kept on import', async () => {
    const ls: Record<string, any> = { getItem: (k: string) => ls[k] ?? null, setItem: (k: string, v: string) => { ls[k] = v }, removeItem: (k: string) => { delete ls[k] } }
    ;(globalThis as any).localStorage = ls
    ls['learnos.device'] = 'tablet'; ls['learnos.name'] = 'A'
    vi.spyOn(db, 'table').mockReturnValue({ toArray: async () => [], clear: async () => {}, bulkAdd: async () => {} } as any)
    vi.spyOn(db, 'transaction').mockImplementation(((...a: any[]) => a[a.length - 1]()) as any)
    const b = await exportAll()
    expect(b.local['learnos.device']).toBeUndefined()
    await importAll({ ...b, local: { 'learnos.device': 'laptop', 'learnos.name': 'B' } })
    expect(ls['learnos.device']).toBe('tablet')
    expect(ls['learnos.name']).toBe('B')
  })
})

describe('restoring a backup', () => {
  it('re-stamps restored rows so older tombstones elsewhere cannot delete them; sync imports keep stamps', async () => {
    const ls: Record<string, any> = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    ;(globalThis as any).localStorage = ls
    const added: Record<string, any[]> = {}
    let cur = ''
    vi.spyOn(db, 'table').mockImplementation(((t: string) => { cur = t; return { toArray: async () => [], clear: async () => {}, bulkAdd: async (rows: any[]) => { added[t] = rows } } }) as any)
    vi.spyOn(db, 'transaction').mockImplementation(((...a: any[]) => a[a.length - 1]()) as any)
    const bk = { app: 'learnos', schema: 2, exportedAt: '', tables: { courses: [{ id: 'c', updatedAt: 5 }], evidence: [{ conceptId: 'c.1', itemId: 'q', at: 5 }] }, local: {} }
    const before = Date.now()
    await importAll(bk)
    expect(added.courses[0].updatedAt).toBeGreaterThanOrEqual(before); expect(added.evidence[0].at).toBe(5)
    await importAll(bk, { keepStamps: true })
    expect(added.courses[0].updatedAt).toBe(5)
    void cur
  })
  it('re-stamps a restore with the corrected clock', async () => {
    const added: Record<string, any[]> = {}
    vi.spyOn(db, 'table').mockImplementation(((t: string) => ({ toArray: async () => [], clear: async () => {}, bulkAdd: async (rows: any[]) => { added[t] = rows } })) as any)
    vi.spyOn(db, 'transaction').mockImplementation(((...a: any[]) => a[a.length - 1]()) as any)
    const n = Date.now(); learnOffset(n - 3600_000, n, n)
    try { await importAll({ app: 'learnos', schema: 2, exportedAt: '', tables: { courses: [{ id: 'c', updatedAt: 5 }] }, local: {} }) } finally { _resetOffset() }
    expect(added.courses[0].updatedAt).toBeLessThan(n - 3500_000)
  })
})
