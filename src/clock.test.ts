import { afterEach, describe, expect, it } from 'vitest'
import { _resetOffset, learnOffset, loadOffset, offsetValue, syncNow } from './clock.ts'
import { mergeBackups } from './merge.ts'

afterEach(() => _resetOffset())
const DAY = 24 * 3600_000
describe('sync clock', () => {
  it('centres the round trip: offset = server - midpoint', () => {
    learnOffset(10_000, 1000, 3000)
    expect(offsetValue()).toBe(8000)
    expect(Math.abs(syncNow() - (Date.now() + 8000))).toBeLessThan(50)
  })
  it('ignores a slow round trip, non-finite input and keeps the last good offset', () => {
    learnOffset(5000, 0, 1000)
    const good = offsetValue()
    learnOffset(99_000, 0, 5001)
    learnOffset(NaN, 0, 10)
    learnOffset(1, NaN, 10)
    learnOffset(1, 20, 10)
    expect(offsetValue()).toBe(good)
  })
  it('clamps the offset to 7 days', () => {
    const n = Date.now()
    learnOffset(n + 30 * DAY, n, n)
    expect(offsetValue()).toBe(7 * DAY)
    learnOffset(n - 30 * DAY, n, n)
    expect(offsetValue()).toBe(-7 * DAY)
  })
  it('loads a stored offset and ignores junk', () => {
    loadOffset(-7200_000)
    expect(offsetValue()).toBe(-7200_000)
    loadOffset(NaN); loadOffset('x')
    expect(offsetValue()).toBe(-7200_000)
  })
  it('a device 2 h fast: a tombstone stamped at server time loses to a later honest edit 1 minute after', () => {
    const real = Date.now()
    const fast = real + 2 * 3600_000
    learnOffset(real, fast, fast) // the device clock reads 2 h ahead of the server
    const stamp = fast + offsetValue() // what syncNow() gives on that device
    expect(Math.abs(stamp - real)).toBeLessThan(5)
    const bk = (tables: any) => ({ app: 'learnos', schema: 2, exportedAt: '', tables, local: {} }) as any
    const m = mergeBackups(
      bk({ courses: [], tombstones: [{ kind: 'course', id: 'c', deletedAt: stamp }] }),
      bk({ courses: [{ id: 'c', title: 'x', updatedAt: real + 60_000 }], tombstones: [] }),
      real + 120_000,
    )
    expect(m.tables.courses.map((c: any) => c.id)).toEqual(['c'])
  })
})
