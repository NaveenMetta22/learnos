import { describe, expect, it } from 'vitest'
import type { Item } from '../types.ts'
import { gradeMcq, gradeNumber, isUndone, parseNumber } from './grade.ts'
import { convert, checkUnits } from './units.ts'

const num = (n: number | null | undefined): Item => ({ id: 'i', kind: 'core', type: 'number', prompt: '', answerNumber: n, referenceAnswer: '', hints: [], afterwards: '' })
const mcq = (i?: number): Item => ({ id: 'i', kind: 'core', type: 'mcq', prompt: '', options: ['a', 'b', 'c'], correctIndex: i, referenceAnswer: '', hints: [], afterwards: '' })

describe('parseNumber', () => {
  it.each([
    ['1,000', 1000], ['1.000', 1], ['1,000,000', 1e6], ['−5', -5], ['–5', -5], ['3.0e8', 3e8], ['3e8', 3e8],
    ['3×10^8', 3e8], ['3 x 10^8', 3e8], ['3 × 10^{8}', 3e8], ['1.2*10^-3', 1.2e-3], ['1.2 × 10^−3', 1.2e-3], ['.5', 0.5], ['-.5', -0.5], ['12 m/s', 12], ['  7  ', 7],
  ])('%s -> %s', (s, v) => expect(parseNumber(s)).toBeCloseTo(v as number, 12))
  it.each([[''], ['abc'], ['NaN'], ['Infinity'], ['-Infinity'], ['1e999']])('%j -> null', (s) => expect(parseNumber(s as string)).toBeNull())
  it('-0 parses to zero', () => expect(Math.abs(parseNumber('-0') as number)).toBe(0))
})

describe('gradeNumber', () => {
  it('thousands comma vs decimal point are different numbers', () => {
    expect(gradeNumber(num(1000), '1,000')).toBe(true)
    expect(gradeNumber(num(1000), '1.000')).toBe(false)
    expect(gradeNumber(num(1), '1.000')).toBe(true)
  })
  it('unicode minus', () => { expect(gradeNumber(num(-5), '−5')).toBe(true); expect(gradeNumber(num(5), '−5')).toBe(false) })
  it('scientific notation forms', () => {
    for (const t of ['3.0e8', '3×10^8', '3 x 10^8', '3e8', '300000000']) expect(gradeNumber(num(3e8), t), t).toBe(true)
    expect(gradeNumber(num(1.2e-3), '1.2*10^-3')).toBe(true)
    expect(gradeNumber(num(1.2e-3), '1.2*10^3')).toBe(false)
  })
  it('.5 and trailing unit', () => { expect(gradeNumber(num(0.5), '.5')).toBe(true); expect(gradeNumber(num(9.8), '9.8 m/s^2')).toBe(true) })
  it('3/4 is a fraction in lowest terms, equal to 0.75 (and not to 3)', () => {
    expect(gradeNumber(num(0.75), '3/4')).toBe(true)
    expect(gradeNumber(num(3), '3/4')).toBe(false)
  })
  it('percentages: 25% is 25 or 0.25 for a unitless item, 25 for a % item', () => {
    expect(gradeNumber(num(25), '25%')).toBe(true)
    expect(gradeNumber(num(0.25), '25%')).toBe(true)
    expect(gradeNumber(num(0.5), '25%')).toBe(false)
    expect(gradeNumber({ ...num(25), answerUnit: '%' } as Item, '25%')).toBe(true)
    expect(gradeNumber({ ...num(25), answerUnit: '%' } as Item, '0.25 %')).toBe(false)
  })
  it('tolerance edge: exactly 1% passes, just outside fails', () => {
    expect(gradeNumber(num(100), '101')).toBe(true)
    expect(gradeNumber(num(100), '99')).toBe(true)
    expect(gradeNumber(num(100), '101.01')).toBe(false)
    expect(gradeNumber(num(100), '98.99')).toBe(false)
  })
  it('tolerance is relative for negatives too', () => {
    expect(gradeNumber(num(-100), '-101')).toBe(true)
    expect(gradeNumber(num(-100), '-102')).toBe(false)
    expect(gradeNumber(num(-100), '100')).toBe(false)
  })
  it('wrong sign never matches', () => expect(gradeNumber(num(5), '-5')).toBe(false))
  it('answer zero needs zero; -0 is zero', () => {
    expect(gradeNumber(num(0), '0')).toBe(true)
    expect(gradeNumber(num(0), '-0')).toBe(true)
    expect(gradeNumber(num(0), '0.001')).toBe(false)
  })
  it('empty, NaN, Infinity, words are wrong', () => {
    for (const t of ['', '   ', 'NaN', 'Infinity', '-Infinity', 'one', 'e']) expect(gradeNumber(num(1), t), t).toBe(false)
  })
  it('a missing, null or non-finite key never grades right', () => {
    expect(gradeNumber(num(null), '0')).toBe(false)
    expect(gradeNumber(num(undefined), '0')).toBe(false)
    expect(gradeNumber(num(NaN), 'NaN')).toBe(false)
    expect(gradeNumber(num(Infinity), '1e999')).toBe(false)
  })
  it('a long typed text with the right number first is graded without hanging', () => {
    const t = '5' + ' x'.repeat(50000)
    const t0 = Date.now()
    gradeNumber(num(5), t)
    expect(Date.now() - t0).toBeLessThan(1000)
  })
})

describe('gradeMcq', () => {
  it('right and wrong', () => { expect(gradeMcq(mcq(1), 1)).toBe(true); expect(gradeMcq(mcq(1), 0)).toBe(false) })
  it('out of range, negative, NaN, fractional never right', () => {
    for (const c of [-1, 3, 99, NaN, 1.5, Infinity]) expect(gradeMcq(mcq(1), c), String(c)).toBe(false)
  })
  it('no key means never right', () => { expect(gradeMcq(mcq(undefined), 0)).toBe(false); expect(gradeMcq(mcq(undefined), NaN)).toBe(false) })
  it('a string index is not equal', () => expect(gradeMcq(mcq(1), '1' as unknown as number)).toBe(false))
})

describe('units', () => {
  it('converts within a kind', () => {
    expect(convert(1, 'km', 'm')).toBeCloseTo(1000, 9)
    expect(convert(25, '°C', 'K')).toBeCloseTo(298.15, 9)
    expect(convert(500, 'mA', 'A')).toBeCloseTo(0.5, 9)
    expect(convert(1, 'h', 's')).toBeCloseTo(3600, 9)
  })
  it('rejects the wrong kind of unit', () => {
    expect(convert(1, 'm', 's')).toBeNull()
    expect(convert(1, 'kg', 'N')).toBeNull()
    expect(convert(1, 'A', 'V')).toBeNull()
  })
  it('rejects unreadable units and non-finite values', () => {
    expect(convert(1, 'blorp', 'm')).toBeNull()
    expect(convert(NaN, 'm', 'km')).toBeNull()
    expect(convert(Infinity, 'm', 'km')).toBeNull()
  })
  it('checkUnits flags a formula giving the wrong kind of answer', () => {
    expect(checkUnits('v*t', { v: 'm/s', t: 's' }, 'm')).toBe('ok')
    expect(checkUnits('v*t', { v: 'm/s', t: 's' }, 's')).toBe('mismatch')
    expect(checkUnits('v+t', { v: 'm/s', t: 's' }, 'm')).toBe('mismatch')
  })
})

describe('general forms and units (any subject)', () => {
  const pa = { ...num(101325), answerUnit: 'Pa' } as Item
  const sec = { ...num(0.25), answerUnit: 's' } as Item
  it('fractions, roots and scale words read as numbers', () => {
    expect(parseNumber('3/4')).toBeCloseTo(0.75, 12)
    expect(parseNumber('-1/4')).toBeCloseTo(-0.25, 12)
    expect(parseNumber('\\frac{3}{4}')).toBeCloseTo(0.75, 12)
    expect(parseNumber('\\sqrt{2}')).toBeCloseTo(Math.SQRT2, 12)
    expect(parseNumber('2√3')).toBeCloseTo(2 * Math.sqrt(3), 12)
    expect(parseNumber('sqrt(16)')).toBe(4)
    expect(parseNumber('2.5 million')).toBe(2.5e6)
    expect(parseNumber('1/0')).toBeNull()
    expect(parseNumber('12 m/s')).toBe(12)
  })
  it('prefixed and spelled-out units convert, unlike units are wrong, a bare number stays right', () => {
    for (const t of ['101325', '101325 Pa', '101.325 kPa', '1.01325 bar', '0.101325 MPa', '101.325 kilopascals']) expect(gradeNumber(pa, t), t).toBe(true)
    for (const t of ['101325 kPa', '101325 N', '101325 s', '101.325 Pa']) expect(gradeNumber(pa, t), t).toBe(false)
    for (const t of ['0.25 s', '250 ms', '250 milliseconds', '0.25 seconds', '250 µs']) expect(gradeNumber(sec, t), t).toBe(t === '250 µs' ? false : true)
    expect(gradeNumber(sec, '250 m')).toBe(false)
  })
})

describe('hardening (review fixes)', () => {
  const m64 = { ...num(64), answerUnit: 'm' } as Item
  it('a huge pasted answer grades fast (no catastrophic regex)', () => {
    for (const t of ['1'.repeat(100000), '1.'.repeat(50000), '4'.repeat(4000) + '!', '5' + ' x'.repeat(50000), '('.repeat(100000)]) {
      const t0 = performance.now()
      gradeNumber(num(5), t); parseNumber(t)
      expect(performance.now() - t0, t.slice(0, 8)).toBeLessThan(50)
    }
  })
  it('prototype-named units never throw', () => {
    for (const u of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty', 'kconstructor', 'milliconstructor', 'constructors']) {
      expect(() => gradeNumber(m64, `64 ${u}`), u).not.toThrow()
      expect(() => convert(1, u, 'm'), u).not.toThrow()
      expect(() => checkUnits('a', { a: u }, 'm'), u).not.toThrow()
    }
    expect(gradeNumber(m64, '64 constructor')).toBe(true) // unreadable trailing word: the number stands
  })
  it('the first unit is judged even when trailing text is unreadable', () => {
    for (const t of ['64 km approx', '64 mm long', '64 mm (millimetres)', '64 kms', '64 s approx']) expect(gradeNumber(m64, t), t).toBe(false)
    for (const t of ['64 m approx', '64 m long', '64 m (metres)', '64 metres', '64 meters.', '64']) expect(gradeNumber(m64, t), t).toBe(true)
  })
  it('temperature offsets follow the parsed unit', () => {
    const K = { ...num(298.15), answerUnit: 'K' } as Item
    for (const t of ['25 celsius', '25 °C', '25 degC', '25 C', '25 degrees celsius', '298.15 K', '298.15', '77 °F', '77 fahrenheit']) expect(gradeNumber(K, t), t).toBe(true)
    for (const t of ['298 celsius', '298 °C', '298.15 °F']) expect(gradeNumber(K, t), t).toBe(false)
    const C = { ...num(25), answerUnit: '°C' } as Item
    for (const t of ['298.15 K', '298.15 kelvin', '25 celsius', '77 °F']) expect(gradeNumber(C, t), t).toBe(true)
    const coulomb = { ...num(5), answerUnit: 'C' } as Item
    expect(gradeNumber(coulomb, '5 C')).toBe(true)
    expect(gradeNumber(coulomb, '5 K')).toBe(false)
  })
  it('temperature differences are 1:1 only when the item says so', () => {
    const dK = { ...num(10), answerUnit: 'K (change)' } as Item
    expect(gradeNumber(dK, '10 °C')).toBe(true)
    expect(gradeNumber({ ...num(10), answerUnit: 'ΔK' } as Item, '10 celsius')).toBe(true)
    expect(gradeNumber({ ...num(10), answerUnit: 'K' } as Item, '10 °C')).toBe(false)
  })
  it('reads roots, fractions, mixed numbers, powers and rejects the rest', () => {
    const v = (s: string) => parseNumber(s)
    expect(v('√3/2')).toBeCloseTo(Math.sqrt(3) / 2, 12)
    expect(v('1/√2')).toBeCloseTo(Math.SQRT1_2, 12)
    expect(v('\\frac{\\sqrt3}{2}')).toBeCloseTo(Math.sqrt(3) / 2, 12)
    expect(v('\\frac{\\sqrt{3}}{2}')).toBeCloseTo(Math.sqrt(3) / 2, 12)
    expect(v('2 1/2')).toBe(2.5)
    expect(v('10^8')).toBe(1e8)
    expect(v('2^6')).toBe(64)
    expect(v('1,5')).toBe(1.5)
    expect(v('1,000')).toBe(1000)
    expect(v('2π')).toBeCloseTo(2 * Math.PI, 12)
    for (const t of ['1,5,6', '1,5.5', '5 6', '5 +', '5 = 6', '3/0', '1/0', '10^999']) expect(v(t), t).toBeNull()
  })
  it('an undone calculation gets no credit', () => {
    expect(gradeNumber(num(64), '128/2')).toBe(false)
    expect(gradeNumber(num(60), '120/2')).toBe(false)
    expect(gradeNumber(num(64), '2^6')).toBe(false)
    expect(gradeNumber(num(4), 'sqrt(16)')).toBe(false)
    expect(gradeNumber(num(7), '3+4')).toBe(false)
    expect(gradeNumber(num(6), '2*3')).toBe(false)
    expect(gradeNumber(num(2.5), '5/2')).toBe(true)
    expect(gradeNumber(num(2.5), '2 1/2')).toBe(true)
    expect(gradeNumber(num(0.75), '3/4')).toBe(true)
    expect(gradeNumber(num(0.5), '2/4')).toBe(false)
    expect(gradeNumber(num(1.5), '3/2')).toBe(true)
    expect(gradeNumber(num(1), '5/5')).toBe(false)
    expect(gradeNumber(num(Math.SQRT2), '√2')).toBe(true)
    expect(gradeNumber(num(2 * Math.sqrt(3)), '2√3')).toBe(true)
    expect(gradeNumber(num(Math.sqrt(3) / 2), '√3/2')).toBe(true)
    expect(gradeNumber(num(Math.sqrt(3) / 2), '2√3/4')).toBe(false)
    expect(gradeNumber(num(1 / 3), '1/3')).toBe(true)
    expect(gradeNumber(num(Math.PI), 'π')).toBe(true)
    expect(gradeNumber(num(Math.PI / 2), 'π/2')).toBe(true)
    expect(gradeNumber(num(1e8), '10^8')).toBe(true)
    expect(isUndone('128/2')).toBe(true)
    expect(isUndone('3/4')).toBe(false)
  })
  it('a scale word in the item is satisfied by the spelled-out number', () => {
    const b = { ...num(5), answerUnit: 'billion dollars' } as Item
    for (const t of ['5', '5000000000', '5 billion', '$5 billion', '5 billion dollars']) expect(gradeNumber(b, t), t).toBe(true)
    expect(gradeNumber(b, '5000000')).toBe(false)
  })
})

describe('false accepts (review fixes)', () => {
  const it4 = { answerNumber: 4 } as Item
  it('a second number makes the answer unreadable', () => {
    expect(gradeNumber(it4, '4 or 5')).toBe(false)
    expect(gradeNumber({ answerNumber: 2 } as Item, '2 x 3')).toBe(false)
    expect(gradeNumber({ answerNumber: 2 } as Item, '2 x3')).toBe(false)
    expect(parseNumber('4 or 5')).toBeNull()
    expect(parseNumber('9.8 m/s^2')).toBe(9.8)
    expect(parseNumber('5 kg/m3')).toBe(5)
  })
  it('percent: 0.25% is 0.0025, 25% is 25 or 0.25', () => {
    expect(gradeNumber({ answerNumber: 0.25 } as Item, '0.25%')).toBe(false)
    expect(gradeNumber({ answerNumber: 0.0025 } as Item, '0.25%')).toBe(true)
    expect(gradeNumber({ answerNumber: 0.25 } as Item, '25%')).toBe(true)
    expect(gradeNumber({ answerNumber: 25 } as Item, '25%')).toBe(true)
  })
})
