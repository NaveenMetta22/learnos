import { describe, expect, it } from 'vitest'
import { cleanSource } from './sourceclean.ts'

const base = { id: 'S1', kind: 'textbook', title: 'T', url: 'https://x.org/a', provider: 'p' }

describe('cleanSource tier and badge', () => {
  it('keeps a valid tier and badge', () => {
    const c = cleanSource({ ...base, tier: 2, badge: 'Open textbook' })!
    expect(c.tier).toBe(2)
    expect(c.badge).toBe('Open textbook')
  })
  it('drops an invalid tier or badge', () => {
    for (const tier of [0, 5, 1.5, '2']) expect(cleanSource({ ...base, tier })!.tier).toBeUndefined()
    for (const badge of ['<b>x</b>', 'x'.repeat(31), 5]) expect(cleanSource({ ...base, badge })!.badge).toBeUndefined()
  })
})
