import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HOUR, TTL, UA, createCache } from './cache.ts'

let dir: string
let t = 1_000_000
const now = () => t
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'findcache-')); t = 1_000_000 })
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('find cache', () => {
  it('stores under sha1 names and expires searches after 24 h', () => {
    const c = createCache(dir, now)
    c.set('q1', [{ a: 1 }])
    expect(fs.readdirSync(dir)[0]).toMatch(/^[0-9a-f]{40}\.json$/)
    t += 23 * HOUR
    expect(c.get('q1')).toEqual([{ a: 1 }])
    t += 2 * HOUR
    expect(c.get('q1')).toBeUndefined()
  })
  it('catalogues last 7 days, empty results 6 hours', () => {
    const c = createCache(dir, now)
    c.set('cat', [1], 'catalogue')
    c.set('none', [], 'search')
    t += 7 * HOUR
    expect(c.get('none')).toBeUndefined()
    t += TTL.catalogue - 8 * HOUR
    expect(c.get('cat')).toEqual([1])
    t += 2 * HOUR
    expect(c.get('cat')).toBeUndefined()
  })
  it('evicts oldest files past the cap', () => {
    const c = createCache(dir, now, 2000)
    for (let i = 0; i < 5; i++) { t += 1000; c.set('k' + i, 'x'.repeat(800)) }
    const left = fs.readdirSync(dir).length
    expect(left).toBeLessThan(5)
    expect(c.get('k4')).toBeDefined()
    expect(c.get('k0')).toBeUndefined()
  })
  it('clear() empties it; the user agent has no personal data', () => {
    const c = createCache(dir, now)
    c.set('a', [1]); c.set('b', [2])
    c.clear()
    expect(fs.readdirSync(dir)).toEqual([])
    expect(UA).toBe('learnos (+https://github.com/mettanaveen/learnos)')
  })
  it('a broken file is a miss', () => {
    const c = createCache(dir, now)
    c.set('a', [1])
    fs.writeFileSync(path.join(dir, fs.readdirSync(dir)[0]), '{nope')
    expect(c.get('a')).toBeUndefined()
  })
})
