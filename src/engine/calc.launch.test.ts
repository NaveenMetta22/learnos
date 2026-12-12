import { describe, expect, it } from 'vitest'
import { calcMatches, evalCalc, evalWith, gradeTyped } from './calc.ts'
import { cleanLatex } from './latex.ts'
import { evalNamed, latexToCalc } from './texcalc.ts'

describe('evalCalc: errors give null, never Infinity/NaN', () => {
  it.each(['1/0', '0/0', '1/(2-2)', 'ln(0)', 'ln(-1)', 'sqrt(-1)', 'log(0)', 'asin(2)', 'acos(-2)', '10^400', '(-8)^0.5', '', ' ', '2+', '(1', '1)', '1 2', '2a', 'x', 'foo(1)', 'sin(1,2)', 'tan(pi/2)*0+1/0', '1e999', '2**3'])('%j', (e) => {
    const v = evalCalc(e)
    if (e === 'tan(pi/2)*0+1/0') expect(v).toBeNull()
    else expect(v === null || Number.isFinite(v)).toBe(true)
    if (!['2**3'].includes(e)) expect(v).toBeNull()
  })
  it('2**3 is not silently read as 2*3 = 6', () => expect(evalCalc('2**3')).not.toBe(6))
  it('1/(1/0) is not 0', () => expect(evalCalc('1/(1/0)')).toBeNull())
  it('rejects code-like input', () => { for (const e of ['process.exit()', 'constructor', '__proto__', 'alert(1)', 'a=1']) expect(evalCalc(e)).toBeNull() })
  it('length cap', () => expect(evalCalc('1+'.repeat(100) + '1')).toBeNull())
  it('deep nesting is rejected, not a stack overflow', () => expect(evalCalc('('.repeat(60) + '1' + ')'.repeat(60))).toBeNull())
})

describe('precedence', () => {
  it.each([['2+3*4', 14], ['(2+3)*4', 20], ['2^3^2', 512], ['-2^2', -4], ['2^-1', 0.5], ['10-2-3', 5], ['8/4/2', 1], ['2*3^2', 18], ['-(-3)', 3], ['1,200+1', 1201], ['6÷3', 2], ['4×2', 8], ['5−2', 3]])('%s = %s', (e, v) => expect(evalCalc(e as string)).toBeCloseTo(v as number, 9))
  it('a comma that is not a thousands separator is rejected', () => expect(evalCalc('1,2')).toBeNull())
  it('constants and functions', () => {
    expect(evalCalc('pi')).toBeCloseTo(Math.PI, 12)
    expect(evalCalc('e^1')).toBeCloseTo(Math.E, 12)
    expect(evalCalc('sqrt(16)+abs(-2)')).toBe(6)
    expect(evalCalc('log(1000)')).toBeCloseTo(3, 12)
    expect(evalCalc('ln(e)')).toBeCloseTo(1, 12)
  })
})

describe('implicit multiplication is not guessed in calc', () => {
  it('2a and (1)(2) and 2(3) are rejected', () => { for (const e of ['2a', '(1)(2)', '2(3)', '2 3']) expect(evalCalc(e), e).toBeNull() })
  it('but typed drill answers read 2a as 2*a', () => {
    const vars = { a: { min: 1, max: 9, step: 1 } }
    expect(gradeTyped('2a', 'a*2', vars)).toBe('right')
    expect(gradeTyped('3a', 'a*2', vars)).toBe('wrong')
    expect(gradeTyped('banana!', 'a*2', vars)).toBe('unreadable')
  })
})

describe('degrees vs radians', () => {
  it('sin is radians, sind is degrees', () => {
    expect(evalCalc('sin(30)')).not.toBeCloseTo(0.5, 3)
    expect(evalCalc('sind(30)')).toBeCloseTo(0.5, 12)
    expect(evalCalc('cosd(60)')).toBeCloseTo(0.5, 12)
    expect(evalCalc('sin(deg(30))')).toBeCloseTo(0.5, 12)
    expect(evalCalc('sin(pi/6)')).toBeCloseTo(0.5, 12)
    expect(evalCalc('cosd(90)')).toBeCloseTo(0, 12)
  })
  it('tand(90) is not a huge finite number accepted as an answer', () => {
    const v = evalCalc('tand(90)')
    expect(v === null || Math.abs(v) > 1e10).toBe(true)
    expect(calcMatches('tand(90)', 0)).toBe(false)
  })
})

describe('calcMatches tolerance', () => {
  it('within 1%', () => { expect(calcMatches('100', 101)).toBe(true); expect(calcMatches('100', 102)).toBe(false) })
  it('zero answer needs ~0', () => { expect(calcMatches('0', 0)).toBe(true); expect(calcMatches('0.1', 0)).toBe(false) })
  it('unreadable never matches', () => { expect(calcMatches('1/0', 0)).toBe(false); expect(calcMatches('', 0)).toBe(false) })
})

describe('evalWith / evalNamed', () => {
  it('too many variables or bad names are rejected', () => {
    expect(evalWith('a', { a: 1, b: 2, c: 3, d: 4, f: 5 })).toBeNull()
    expect(evalWith('e', { e: 2 })).toBeNull() // e is never a variable
    expect(evalWith('a', { a: NaN })).toBeNull()
    expect(evalWith('a+1', { a: Infinity })).toBeNull()
  })
  it('a variable named like a function cannot be called', () => expect(evalWith('a(2)', { a: 3 })).toBeNull())
  it('evalNamed handles long names', () => expect(evalNamed('v0*t', { v0: 3, t: 4 })).toBe(12))
})

// LaTeX cleaning must never change what a formula computes.
describe('latex repairs never change values', () => {
  const pts = [{ a: 2, b: 3 }, { a: 0.5, b: 7 }, { a: 5, b: 1.5 }]
  const forms: Array<[string, string]> = [
    ['a^2 + b^2', 'a^2+b^2'],
    ['\\frac{a}{b}', 'a/b'],
    ['\\frac{a+b}{a-b+10}', '(a+b)/(a-b+10)'],
    ['\\sqrt{a^2+b^2}', 'sqrt(a^2+b^2)'],
    ['a \\cdot b', 'a*b'],
    ['a \\times b', 'a*b'],
    ['2ab', '2*a*b'],
    ['\\left(a+b\\right)^2', '(a+b)^2'],
    ['x = a^{b}', 'a^b'],
    ['a^{-1}', 'a^-1'],
    ['\\frac{1}{2} a b^2', '1/2*a*b^2'],
    ['\\sin a + \\cos b', 'sin(a)+cos(b)'],
    ['\\ln(a b)', 'ln(a*b)'],
    ['a b^2', 'a*b^2'],
    ['-a^2', '-(a^2)'],
  ]
  for (const [tex, plain] of forms) {
    it(`${tex}`, () => {
      for (const wrap of [(t: string) => t, (t: string) => `$${t}$`, (t: string) => `$$${t}$$`, (t: string) => `\\(${t}\\)`, (t: string) => `\\[${t}\\]`, (t: string) => `  ${t}  `]) {
        const cleaned = cleanLatex(wrap(tex))
        expect(cleaned, 'cleaned').not.toBe('')
        const r = latexToCalc(cleaned)
        expect(r, 'parse ' + cleaned).not.toBeNull()
        const sub = (e: string) => e
        for (const p of pts) {
          const got = evalWith(sub(r!.expr), p as Record<string, number>)
          const want = evalWith(plain, p as Record<string, number>)
          expect(got).not.toBeNull()
          expect(got!).toBeCloseTo(want!, 9)
        }
      }
    })
  }
  it('cleaning is idempotent', () => {
    for (const [tex] of forms) { const c = cleanLatex(`$${tex}$`); expect(cleanLatex(c)).toBe(c) }
  })
  it('refuses dangerous commands and unbalanced braces', () => {
    for (const t of ['\\href{x}{y}', '\\input{f}', '\\def\\a{1}', '\\frac{1}{2', '}{', '\\begin{evil}x\\end{evil}', '\\url{http://x}']) expect(cleanLatex(t), t).toBe('')
  })
  it('an inline unit does not change the value', () => {
    const r = latexToCalc('F = a b \\mathrm{N}')
    expect(r).not.toBeNull()
    expect(evalWith(r!.expr, { a: 2, b: 3 })).toBe(6)
  })
  it('a division by zero in LaTeX evaluates to null, not Infinity', () => {
    const r = latexToCalc('\\frac{1}{a-a}')
    if (r) expect(evalWith(r.expr, { a: 3 })).toBeNull()
  })
  it('non-ASCII or huge input is refused', () => { expect(latexToCalc('a×b')).toBeNull(); expect(latexToCalc('a+'.repeat(5000))).toBeNull() })
})
