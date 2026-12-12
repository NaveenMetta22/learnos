import { describe, expect, it } from 'vitest'
import { lockedUntil, safeStart, stemNumbers } from './playguard.ts'
import { drawVars } from './calc.ts'

const vars = { a: { min: 1, max: 100, step: 1 }, b: { min: 1, max: 100, step: 1 } }
describe('playguard', () => {
  it('extracts numbers from stems', () => {
    expect(stemNumbers(['A 12 kg mass at 3.5 m/s', 'and 1e3 N', '.5'])).toEqual([12, 3.5, 1000, 0.5])
  })
  it('keeps values that are clear of the stem', () => {
    const v = { a: 50, b: 60 }
    expect(safeStart(v, ['mass 12 and 7'], () => ({ a: 1, b: 1 }))).toBe(v)
  })
  it('redraws when a default is within 1% of a stem number', () => {
    let n = 0
    const out = safeStart({ a: 50, b: 60 }, ['speed 50.2'], () => (++n < 3 ? { a: 50, b: 60 } : { a: 20, b: 30 }))
    expect(out).toEqual({ a: 20, b: 30 })
    expect(n).toBe(3)
  })
  it('returns null after 10 failed tries', () => {
    let n = 0
    expect(safeStart({ a: 5, b: 9 }, ['5'], () => { n++; return { a: 5, b: 9 } })).toBeNull()
    expect(n).toBe(10)
  })
  it('works with real drawVars; result never near a stem number', () => {
    for (let i = 0; i < 100; i++) {
      const out = safeStart(drawVars(vars), ['values 50 and 25'], () => drawVars(vars))
      if (out) for (const x of Object.values(out)) { expect(Math.abs(x - 50)).toBeGreaterThan(0.5); expect(Math.abs(x - 25)).toBeGreaterThan(0.25) }
    }
  })
  it('zero stems never block', () => { expect(safeStart({ a: 0, b: 1 }, ['none'], () => ({ a: 0, b: 1 }))).toEqual({ a: 0, b: 1 }) })
  it('zero matches zero', () => { expect(safeStart({ a: 0 }, ['0'], () => ({ a: 0 }))).toBeNull() })
  it('locks until answered', () => {
    expect(lockedUntil(false)).toBe(true)
    expect(lockedUntil(true)).toBe(false)
  })
})
