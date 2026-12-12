import { describe, expect, it } from 'vitest'
import { calcMatches, evalCalc, evalWith, validRanges, drawVars } from './calc.ts'

describe('worked-example arithmetic check', () => {
  it('evaluates simple expressions', () => expect(evalCalc('0.5 * 2 * 3^2')).toBe(9))
  it('accepts unicode operators and thousands commas', () => expect(evalCalc('1,200 × 2 ÷ 4')).toBe(600))
  it('accepts exponent notation', () => expect(evalCalc('6.67e-11 * 5e24')).toBeCloseTo(3.335e14, -10))
  it('handles a minus before a power and leading zeros', () => {
    expect(evalCalc('-2^2')).toBe(-4)
    expect(evalCalc('(-2)^2')).toBe(4)
    expect(evalCalc('3*-2^2')).toBe(-12)
    expect(evalCalc('05 + 1')).toBe(6)
    expect(evalCalc('1.05 * 2')).toBeCloseTo(2.1)
  })
  it('rejects letters and calls', () => {
    for (const bad of ['alert(1)', 'process.exit()', '2 * x', 'E', '1e', 'constructor', '(1)(2)', '1 + ']) expect(evalCalc(bad)).toBeNull()
  })
  it('rejects division by zero and huge strings', () => {
    expect(evalCalc('1/0')).toBeNull()
    expect(evalCalc('1+'.repeat(100) + '1')).toBeNull()
  })
  it('matches within 1 percent', () => {
    expect(calcMatches('20 / 4', 5)).toBe(true)
    expect(calcMatches('20 / 4', 5.04)).toBe(true)
    expect(calcMatches('20 / 4', 6)).toBe(false)
  })
  it('does not wave through tiny numbers', () => {
    expect(calcMatches('6.67e-11 * 5', 3.335e-10)).toBe(true)
    expect(calcMatches('6.67e-11 * 5', 9e-10)).toBe(false)
    expect(calcMatches('1 - 1', 0)).toBe(true)
  })
  it('does not match when the model got the number wrong', () => expect(calcMatches('0.5 * 2 * 3^2', 18)).toBe(false))
})

describe('drill templates', () => {
  it('evaluates with variables', () => {
    expect(evalWith('a^2/(2*b)', { a: 12, b: 4 })).toBe(18)
    expect(evalWith('-a^2', { a: 3 })).toBe(-9)
    expect(evalWith('a*b', { a: -2.5, b: 2 })).toBe(-5)
  })
  it('rejects anything but declared single letters', () => {
    expect(evalWith('ab', { a: 1, b: 2 })).toBeNull()
    expect(evalWith('2a', { a: 5 })).toBeNull()
    expect(evalWith('a(2)', { a: 5 })).toBeNull()
    expect(evalWith('a*x', { a: 1 })).toBeNull()
    expect(evalWith('alert(a)', { a: 1 })).toBeNull()
    expect(evalWith('a', { e: 1 })).toBeNull()
    expect(evalWith('1/a', { a: 0 })).toBeNull()
    expect(evalWith('a', { a: 1, b: 1, c: 1, d: 1, f: 1 })).toBeNull()
  })
  it('checks ranges and draws on the grid', () => {
    expect(validRanges({ a: { min: 1, max: 10, step: 1 } })).toBe(true)
    expect(validRanges({ a: { min: 1, max: 1e9, step: 1 } })).toBe(false)
    expect(validRanges({ a: { min: 0, max: 10, step: 0 } })).toBe(false)
    expect(validRanges({ e: { min: 0, max: 10, step: 1 } })).toBe(false)
    expect(drawVars({ a: { min: 10, max: 30, step: 5 } }, () => 0.99).a).toBe(30)
  })
})

import { gradeTyped, sameExpr } from './calc.ts'
describe('typed formula answers', () => {
  const v = { p: { min: 1, max: 9, step: 1 }, n: { min: 1, max: 9, step: 1 } }
  it('reads v=, 2a, and capitals; says unreadable instead of wrong', () => {
    expect(gradeTyped('c = p*n', 'p*n', v)).toBe('right')
    expect(gradeTyped('P*N', 'p*n', v)).toBe('right')
    expect(gradeTyped('2p', '2*p', v)).toBe('right')
    expect(gradeTyped('p+n', 'p*n', v)).toBe('wrong')
    expect(gradeTyped('p*q', 'p*n', v)).toBe('unreadable')
    expect(gradeTyped('pn', 'p*n', v)).toBe('unreadable')
  })
  it('gives the same answer every time', () => {
    const r = Array.from({ length: 20 }, () => sameExpr('p*n+1', 'p*n+1.005', v))
    expect(new Set(r).size).toBe(1)
  })
})

describe('whitelisted functions and constants', () => {
  it('evaluates them', () => {
    expect(evalCalc('exp(0)')).toBe(1)
    expect(evalCalc('sin(pi/2)')).toBe(1)
    expect(evalCalc('sqrt(16)')).toBe(4)
    expect(evalCalc('ln(e)')).toBe(1)
    expect(evalCalc('log(1000)')).toBeCloseTo(3)
    expect(evalCalc('abs(-3)*2')).toBe(6)
    expect(evalCalc('2e3 + e - e')).toBeCloseTo(2000)
    expect(evalCalc('-sqrt(4)^2')).toBe(-4)
  })
  it('evaluates a diode curve at a point', () => {
    expect(evalWith('a*(exp(x/b)-1)', { a: 1e-12, x: 0.026, b: 0.026 })).toBeCloseTo(1.718e-12, 14)
  })
  it('rejects everything else', () => {
    for (const bad of ['2a', 'foo(1)', 'constructor', 'Math.PI', '__proto__', 'x y', 'eval(1)', 'Sin(1)', 'PI', 'sin', 'sin 1', 'sin()', 'sin(1,2)', 'sin(1)(2)', 'pi(2)', '2pi']) expect(evalCalc(bad)).toBeNull()
    expect(evalWith('x y', { x: 1 })).toBeNull()
    expect(evalWith('constructor', { x: 1 })).toBeNull()
    expect(evalWith('x.toString()', { x: 1 })).toBeNull()
  })
  it('gives null on domain errors and overflow', () => {
    for (const bad of ['ln(-1)', 'sqrt(-1)', 'ln(0)', 'asin(2)', 'exp(1000)', '1/0']) expect(evalCalc(bad)).toBeNull()
  })
  it('a declared variable beats a constant or function name of the same letter', () => {
    expect(evalWith('a*pi', { a: 2 })).toBeCloseTo(2 * Math.PI)
    expect(evalWith('x', { x: 7 })).toBe(7)
  })
  it('limits nesting', () => {
    expect(evalCalc('sin('.repeat(8) + '1' + ')'.repeat(8))).not.toBeNull()
    expect(evalCalc('sin('.repeat(9) + '1' + ')'.repeat(9))).toBeNull()
    expect(evalCalc('('.repeat(30) + '1' + ')'.repeat(30))).toBeNull()
  })
  it('is fast', () => {
    const t = Date.now()
    for (let i = 0; i < 5000; i++) evalWith('a*(exp(x/b)-1)+sin(x)', { a: 1, x: i / 5000, b: 2 })
    expect(Date.now() - t).toBeLessThan(1000)
  })
  it('plots and grades with functions', () => {
    const v = { x: { min: 0, max: 3, step: 1 } }
    expect(sameExpr('sin(x)^2+cos(x)^2', '1', v)).toBe(true)
    expect(gradeTyped('2sin(x)', '2*sin(x)', v)).toBe('right')
  })
})
