import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BREAKER_MS, createLimiter, SkippedError } from './limiter.ts'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('limiter', () => {
  it('arxiv calls are serialised, at least 3 s apart', async () => {
    const lim = createLimiter()
    const starts: number[] = []
    const call = () => lim.run('arxiv', async () => { starts.push(Date.now()); return 1 })
    const ps = [call(), call(), call()]
    await vi.advanceTimersByTimeAsync(10_000)
    await Promise.all(ps)
    expect(starts).toHaveLength(3)
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(3000)
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(3000)
  })
  it('openalex allows 5 per second', async () => {
    const lim = createLimiter()
    const starts: number[] = []
    const ps = Array.from({ length: 5 }, () => lim.run('openalex', async () => { starts.push(Date.now()) }))
    await vi.advanceTimersByTimeAsync(1000)
    await Promise.all(ps)
    expect(starts[4] - starts[0]).toBeLessThanOrEqual(1000)
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(200)
  })
  it('open textbook library: a second call inside the crawl delay is skipped, not queued', async () => {
    const lim = createLimiter()
    await lim.run('opentextbooks', async () => 1)
    await expect(lim.run('opentextbooks', async () => 2)).rejects.toMatchObject({ code: 'rate-limited' })
  })
  it('a call that takes more than 4 s times out', async () => {
    const lim = createLimiter()
    const p = lim.run('crossref', () => new Promise(() => undefined))
    const seen = expect(p).rejects.toBeInstanceOf(SkippedError)
    await vi.advanceTimersByTimeAsync(4001)
    await seen
  })
  it('breaker opens for an hour after 429 or 403, then closes', async () => {
    const lim = createLimiter()
    await expect(lim.run('doaj', async () => { throw Object.assign(new Error('x'), { status: 429 }) })).rejects.toThrow()
    expect(lim.isOpen('doaj')).toBe(true)
    let ran = false
    await expect(lim.run('doaj', async () => { ran = true })).rejects.toMatchObject({ code: 'breaker-open' })
    expect(ran).toBe(false)
    await vi.advanceTimersByTimeAsync(BREAKER_MS + 1)
    expect(lim.isOpen('doaj')).toBe(false)
    await expect(lim.run('doaj', async () => 'ok')).resolves.toBe('ok')
  })
  it('503 opens the breaker', async () => {
    const lim = createLimiter()
    await expect(lim.run('doaj', async () => { throw Object.assign(new Error('x'), { status: 503 }) })).rejects.toThrow()
    expect(lim.isOpen('doaj')).toBe(true)
  })
  it('breaker reads the status from the message, other errors do not open it', async () => {
    const lim = createLimiter()
    await expect(lim.run('core', async () => { throw new Error('api.core.ac.uk 403') })).rejects.toThrow()
    expect(lim.isOpen('core')).toBe(true)
    await expect(lim.run('wikibooks', async () => { throw new Error('boom 500') })).rejects.toThrow()
    expect(lim.isOpen('wikibooks')).toBe(false)
  })
})
