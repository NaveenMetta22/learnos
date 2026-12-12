import { describe, expect, it } from 'vitest'
import { mergeBackups, pruneTombstones, SKEW_MS, TOMBSTONE_TTL_MS, type Tombstone } from './merge.ts'

const DAY = 24 * 3600_000
const NOW = 1_800_000_000_000
const bk = (tables: Record<string, any[]>) => ({ tables, local: {} as Record<string, string> })
const course = { id: 'c1', title: 'x', updatedAt: NOW - 3600_000 }
const prog = (updatedAt: number) => ({ conceptId: 'c1.a', courseId: 'c1', state: 's', updatedAt })
const rows = (m: ReturnType<typeof bk>, t: string) => m.tables[t] ?? []

describe('clock skew in merge', () => {
  it('a delete from a +1 day clock does not outlive honest later study (course stays gone only for older rows)', () => {
    const mine = bk({ courses: [], progress: [], tombstones: [{ kind: 'course', id: 'c1', deletedAt: NOW + DAY }] })
    const peer = bk({ courses: [course], progress: [prog(NOW - 60_000)] })
    const m = mergeBackups(mine, peer, NOW)
    expect(rows(m, 'courses')).toHaveLength(0) // honest older rows are deleted
    expect((m.tables.tombstones as Tombstone[])[0].deletedAt).toBeLessThanOrEqual(NOW + SKEW_MS) // and the tombstone no longer sits a day ahead
    const later = mergeBackups(m, bk({ courses: [course], progress: [prog(NOW + SKEW_MS + 1000)] }), NOW + 2 * SKEW_MS)
    expect(rows(later, 'progress')).toHaveLength(1) // real study after it revives
  })
  it('a delete from a -1 day clock still deletes older honest rows', () => {
    const mine = bk({ tombstones: [{ kind: 'course', id: 'c1', deletedAt: NOW - DAY }] })
    const peer = bk({ courses: [{ ...course, updatedAt: NOW - 2 * DAY }], progress: [prog(NOW - 2 * DAY)] })
    expect(rows(mergeBackups(mine, peer, NOW), 'courses')).toHaveLength(0)
  })
  it('a future row stamp gains no more than SKEW_MS over an honest one', () => {
    // both stamps are beyond now + SKEW_MS: they tie, so the +1 day row does not outrank the +1 hour row (this device's row is kept)
    const hour = bk({ progress: [{ ...prog(NOW + 3600_000), state: 'hour' }] })
    const day = bk({ progress: [{ ...prog(NOW + DAY), state: 'day' }] })
    expect(rows(mergeBackups(hour, day, NOW), 'progress')[0].state).toBe('hour')
    // and once real time passes the +1h stamp, the honest row wins over nothing but a stamp that is no longer ahead
    const later = bk({ progress: [{ ...prog(NOW + 2 * DAY), state: 'honest' }] })
    expect(rows(mergeBackups(day, later, NOW + 3 * DAY), 'progress')[0].state).toBe('honest')
  })
  it('a future tombstone is clamped and expires with the others', () => {
    const t: Tombstone = { kind: 'course', id: 'c1', deletedAt: NOW + 400 * DAY }
    const [p] = pruneTombstones([t], NOW)
    expect(p.deletedAt).toBe(NOW + SKEW_MS)
    expect(pruneTombstones([p], NOW + TOMBSTONE_TTL_MS + SKEW_MS + 1)).toHaveLength(0)
  })
  it('honest data merges as before', () => {
    const a = bk({ progress: [{ ...prog(NOW - 2000), state: 'old' }] })
    const b = bk({ progress: [{ ...prog(NOW - 1000), state: 'new' }] })
    expect(rows(mergeBackups(a, b, NOW), 'progress')[0].state).toBe('new')
  })
})
