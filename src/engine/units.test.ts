import { describe, expect, it } from 'vitest'
import { checkUnits, convert, dimOf } from './units.ts'

describe('unit check', () => {
  it('multiplies and divides dimensions', () => {
    expect(checkUnits('v*t', { v: 'm/s', t: 's' }, 'm')).toBe('ok')
    expect(checkUnits('m*a', { m: 'kg', a: 'm s-1' }, 'N')).toBe('mismatch')
    expect(dimOf('kg*m/s^2')).toEqual(dimOf('N'))
    expect(dimOf('km')).toEqual(dimOf('m'))
  })
  it('flags adding unlike things and a wrong result', () => {
    expect(checkUnits('a+b', { a: 'm', b: 's' }, 'm')).toBe('mismatch')
    expect(checkUnits('v*t', { v: 'm/s', t: 's' }, 's')).toBe('mismatch')
    expect(checkUnits('0.5*m*v^2', { m: 'kg', v: 'm/s' }, 'J')).toBe('ok')
  })
  it('never guesses', () => {
    expect(checkUnits('a*b', { a: 'm' }, 'm')).toBe('unchecked')
    expect(checkUnits('a*b', { a: 'm', b: 'apples' }, 'm')).toBe('unchecked')
    expect(checkUnits('a*b', undefined, 'm')).toBe('unchecked')
    expect(checkUnits('a^b', { a: 'm', b: '' }, 'm')).toBe('unchecked')
  })
})

describe('numbers, scale, denominators', () => {
  it('a number may hide a constant: not a mismatch', () => {
    expect(checkUnits('m*9.8*h', { m: 'kg', h: 'm' }, 'J')).not.toBe('mismatch')
    expect(checkUnits('5+v*t', { v: 'm/s', t: 's' }, 'm')).toBe('ok')
    expect(checkUnits('5+v*t', { v: 'm/s', t: 's' }, 's')).toBe('mismatch')
  })
  it('compares scale as well as dimension', () => {
    expect(checkUnits('v*t', { v: 'km/h', t: 'min' }, 'm')).toBe('mismatch')
    expect(checkUnits('v*t', { v: 'm/s', t: 's' }, 'm')).toBe('ok')
    expect(checkUnits('v*t', { v: 'km/h', t: 'h' }, 'km')).toBe('ok')
    expect(checkUnits('3.6*v', { v: 'm/s' }, 'km/h')).toBe('unchecked')
  })
  it('reads J/kg K as J/(kg K)', () => {
    expect(dimOf('J/kg K')).toEqual(dimOf('J/(kg*K)'))
    expect(dimOf('J/kg·K')).toEqual(dimOf('J/(kg*K)'))
    expect(dimOf('J/kg*K')).not.toEqual(dimOf('J/(kg*K)'))
  })
})

describe('units hardening', () => {
  it('inherited object members are not units', () => {
    for (const u of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
      expect(dimOf(u), u).toBeNull()
      expect(convert(1, `5 ${u}`, 'm')).toBeNull()
    }
  })
})
