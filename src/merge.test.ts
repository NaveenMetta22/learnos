import { describe, expect, it } from 'vitest'
import { mergeBackups, mergeRows, pruneTombstones } from './merge.ts'

const b = (tables: Record<string, any[]>, local: Record<string, string> = {}): any => ({ app: 'learnos', schema: 2, exportedAt: '', tables, local })

describe('merging two devices', () => {
  it('keeps the newer progress row and rows that exist on one side only', () => {
    const m = mergeBackups(b({ progress: [{ conceptId: 'a', state: 1, updatedAt: 10 }, { conceptId: 'x', state: 'mine', updatedAt: 1 }] }), b({ progress: [{ conceptId: 'a', state: 2, updatedAt: 20 }, { conceptId: 'y', state: 'theirs', updatedAt: 1 }] }))
    const by = Object.fromEntries(m.tables.progress.map((r: any) => [r.conceptId, r.state]))
    expect(by).toEqual({ a: 2, x: 'mine', y: 'theirs' })
  })
  it('a tie keeps this device\'s row', () => {
    expect(mergeRows('progress', [{ conceptId: 'a', state: 'mine', updatedAt: 5 }], [{ conceptId: 'a', state: 'theirs', updatedAt: 5 }])[0].state).toBe('mine')
  })
  it('uses fetchedAt for packs and lastActiveAt for courses without updatedAt', () => {
    expect(mergeRows('packs', [{ conceptId: 'a', v: 1, fetchedAt: 9 }], [{ conceptId: 'a', v: 2, fetchedAt: 3 }])[0].v).toBe(1)
    expect(mergeRows('courses', [{ id: 'c', v: 1, lastActiveAt: 1 }], [{ id: 'c', v: 2, lastActiveAt: 7 }])[0].v).toBe(2)
    expect(mergeRows('projects', [{ id: 'p', v: 1, updatedAt: 8 }], [{ id: 'p', v: 2, updatedAt: 2 }])[0].v).toBe(1)
  })
  it('unions evidence without repeats and ignores row ids', () => {
    const e = (itemId: string, at: number, id?: number) => ({ id, conceptId: 'c.1', itemId, at })
    const out = mergeRows('evidence', [e('q1', 1, 1), e('q2', 2, 2)], [e('q2', 2, 7), e('q3', 3, 8)])
    expect(out.map((x) => x.itemId).sort()).toEqual(['q1', 'q2', 'q3'])
  })
  it('meta: newer wins, flags stay set, tried steps are united, resume follows the newest', () => {
    const out = mergeRows('meta', [
      { key: 'cleared:c.1', value: true, updatedAt: 1 }, { key: 'tried:c.1', value: [0, 1], updatedAt: 1 }, { key: 'resume', value: { conceptId: 'old', at: 1 }, updatedAt: 1 }, { key: 'cursor', value: 'mine', updatedAt: 9 },
    ], [
      { key: 'cleared:c.1', value: false, updatedAt: 99 }, { key: 'tried:c.1', value: [1, 2], updatedAt: 5 }, { key: 'resume', value: { conceptId: 'new', at: 5 }, updatedAt: 5 }, { key: 'cursor', value: 'theirs', updatedAt: 2 },
    ])
    const by = Object.fromEntries(out.map((r) => [r.key, r.value]))
    expect(by['cleared:c.1']).toBe(true)
    expect(by['tried:c.1']).toEqual([0, 1, 2])
    expect(by.resume.conceptId).toBe('new')
    expect(by.cursor).toBe('mine')
  })
  it('settings: this device wins, the other device adds what is missing', () => {
    expect(mergeBackups(b({}, { 'learnos.name': 'A' }), b({}, { 'learnos.name': 'B', 'learnos.x': '1' })).local).toEqual({ 'learnos.name': 'A', 'learnos.x': '1' })
  })
})

describe('deleted courses (tombstones)', () => {
  const T = Date.now() - 86400_000 // recent, so pruning keeps them
  const tb = (id: string, deletedAt: number) => ({ kind: 'course' as const, id, deletedAt })
  const full = (stamp: number) => ({
    courses: [{ id: 'c', updatedAt: stamp }], packs: [{ conceptId: 'c.1', courseId: 'c', fetchedAt: stamp }], progress: [{ conceptId: 'c.1', courseId: 'c', state: 1, updatedAt: stamp }],
    evidence: [{ conceptId: 'c.1', itemId: 'q', at: stamp }], meta: [{ key: 'cleared:c.1', value: true, updatedAt: stamp }, { key: 'ideas:c', value: [], updatedAt: stamp }, { key: 'cursor', value: 1, updatedAt: 1 }],
    projects: [{ id: 'p', courseId: 'c', updatedAt: stamp }],
  })
  it('delete on A, stale B: stays deleted on both sides of the merge', () => {
    const a = b({ courses: [], tombstones: [tb('c', T + 100)] }), stale = b(full(T + 50))
    for (const m of [mergeBackups(a, stale), mergeBackups(stale, a)]) {
      expect(m.tables.courses).toEqual([]); expect(m.tables.packs).toEqual([]); expect(m.tables.progress).toEqual([]); expect(m.tables.evidence).toEqual([])
      expect(m.tables.projects).toEqual([]); expect(m.tables.meta.map((r: any) => r.key)).toEqual(['cursor']); expect(m.tables.tombstones).toEqual([tb('c', T + 100)])
    }
  })
  it('a course made again after the delete wins over the tombstone', () => {
    const m = mergeBackups(b({ tombstones: [tb('c', T + 100)] }), b(full(T + 200)))
    expect(m.tables.courses.length).toBe(1); expect(m.tables.packs.length).toBe(1); expect(m.tables.evidence.length).toBe(1)
  })
  it('one row touched after the delete keeps the whole course (rows older than the delete too) and drops the tombstone', () => {
    const a = b({ courses: [], tombstones: [tb('c', T + 100)] })
    const touched = full(T + 50); touched.courses = [{ id: 'c', updatedAt: T + 300 }]
    for (const m of [mergeBackups(a, b(touched)), mergeBackups(b(touched), a)]) {
      expect(m.tables.courses.length).toBe(1); expect(m.tables.packs.length).toBe(1); expect(m.tables.progress.length).toBe(1); expect(m.tables.evidence.length).toBe(1)
      expect(m.tables.meta.map((r: any) => r.key).sort()).toEqual(['cleared:c.1', 'cursor', 'ideas:c']); expect(m.tables.projects.length).toBe(1); expect(m.tables.tombstones).toEqual([])
    }
  })
  it('nothing touched after the delete: every row of the course goes, even a fresh-looking course row of another course stays', () => {
    const other = { courses: [{ id: 'z', updatedAt: T + 900 }], packs: [], progress: [], evidence: [], meta: [], projects: [] }
    const m = mergeBackups(b({ tombstones: [tb('c', T + 100)] }), b({ ...full(T + 50), courses: [...full(T + 50).courses, ...other.courses] }))
    expect(m.tables.courses.map((c: any) => c.id)).toEqual(['z']); expect(m.tables.packs).toEqual([])
  })
  it('a restored backup (rows stamped now) survives a stale side that still holds the tombstone', () => {
    const restored = b(full(Date.now() + 1000)) // importAll re-stamps restored rows with the current time
    const disk = b({ courses: [], tombstones: [tb('c', T + 100)] })
    for (const m of [mergeBackups(restored, disk), mergeBackups(disk, restored)]) { expect(m.tables.courses.length).toBe(1); expect(m.tables.packs.length).toBe(1); expect(m.tables.tombstones).toEqual([]) }
  })
  it('browser settings of a deleted course do not come back from the other side', () => {
    const m = mergeBackups(b({ tombstones: [tb('c', T + 100)] }, { 'learnos.name': 'A' }), b({}, { 'learnos.course:c': '1', 'learnos.course:c:x': '1', 'learnos.course:cc': '1', 'learnos.recent': JSON.stringify([{ courseId: 'c' }, { courseId: 'cc' }]) }))
    expect(m.local['learnos.course:c']).toBeUndefined(); expect(m.local['learnos.course:c:x']).toBeUndefined(); expect(m.local['learnos.course:cc']).toBe('1')
    expect(JSON.parse(m.local['learnos.recent'])).toEqual([{ courseId: 'cc' }])
  })
  it('tombstones merge by union, latest deletedAt wins; old payloads without them merge', () => {
    const m = mergeBackups(b({ tombstones: [tb('c', T + 100), tb('d', T + 5000)] }), b({ tombstones: [tb('c', T + 300)] }))
    expect(Object.fromEntries(m.tables.tombstones.map((t: any) => [t.id, t.deletedAt]))).toEqual({ c: T + 300, d: T + 5000 })
    expect(mergeBackups(b({ courses: [{ id: 'x', updatedAt: 1 }] }), b({ courses: [{ id: 'y', updatedAt: 1 }] })).tables.courses.length).toBe(2)
  })
  it('prunes to the newest 5000 and drops those older than a year', () => {
    const now = Date.now()
    const many = Array.from({ length: 5200 }, (_, i) => tb(`k${i}`, now - i * 1000))
    const out = pruneTombstones([...many, tb('old', now - 400 * 24 * 3600_000)], now)
    expect(out.length).toBe(5000); expect(out[0].id).toBe('k0'); expect(out.some((t) => t.id === 'old')).toBe(false)
  })
})

describe('deleted projects (tombstones)', () => {
  const T = Date.now() - 86400_000
  const ptb = (id: string, deletedAt: number) => ({ kind: 'project' as const, id, deletedAt })
  it('delete a project on A, stale B: stays deleted; a newer project with that id survives; a course tombstone does not collide', () => {
    const a = b({ projects: [], tombstones: [ptb('p', T + 100)] }), stale = b({ projects: [{ id: 'p', courseId: 'c', updatedAt: T + 50 }, { id: 'q', courseId: 'c', updatedAt: T + 50 }] })
    for (const m of [mergeBackups(a, stale), mergeBackups(stale, a)]) expect(m.tables.projects.map((r: any) => r.id)).toEqual(['q'])
    expect(mergeBackups(a, b({ projects: [{ id: 'p', courseId: 'c', updatedAt: T + 200 }] })).tables.projects.length).toBe(1)
    const both = mergeBackups(b({ tombstones: [ptb('x', T + 1)] }), b({ tombstones: [{ kind: 'course', id: 'x', deletedAt: T + 2 }] }))
    expect(both.tables.tombstones.length).toBe(2)
  })
})
