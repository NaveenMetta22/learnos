import { afterEach, describe, expect, it } from 'vitest'
import { _resetOffset, setOffsetFromServer, syncNow } from './clock.ts'

afterEach(() => _resetOffset())
const DAY = 24 * 3600_000
describe('sync clock', () => {
  it('applies the server offset', () => {
    setOffsetFromServer(new Date(Date.now() - 3600_000).toISOString())
    expect(Math.abs(syncNow() - (Date.now() - 3600_000))).toBeLessThan(50)
  })
  it('ignores invalid input and keeps the last good offset', () => {
    setOffsetFromServer(new Date(Date.now() + 3600_000).toISOString())
    for (const bad of ['nope', '', undefined, null, 5]) setOffsetFromServer(bad)
    expect(Math.abs(syncNow() - (Date.now() + 3600_000))).toBeLessThan(50)
  })
  it('clamps the offset to 7 days', () => {
    setOffsetFromServer(new Date(Date.now() + 30 * DAY).toISOString())
    expect(Math.abs(syncNow() - (Date.now() + 7 * DAY))).toBeLessThan(50)
    setOffsetFromServer(new Date(Date.now() - 30 * DAY).toISOString())
    expect(Math.abs(syncNow() - (Date.now() - 7 * DAY))).toBeLessThan(50)
  })
})
