import { describe, expect, it } from 'vitest'
import { drillSlots, evalCalc, fillDrill, gradeTyped, sameExpr } from './calc.ts'
import { gradeNumber, parseNumber } from './grade.ts'
import { cleanLatex, plainMath, splitMath } from './latex.ts'
import { breakPoints, samplePlot, scalePlot } from './plot.ts'
import { consistent, latexToCalc } from './texcalc.ts'
import { checkUnits, convert, dimOf } from './units.ts'

const v15 = { a: { min: 1, max: 5, step: 1 }, b: { min: 1, max: 5, step: 1 } }

describe('calc: undefined draws', () => {
  it('identical formulas are the same even when some draws are undefined', () => {
    expect(sameExpr('1/(a-b)', '1/(a-b)', v15)).toBe(true)
    expect(sameExpr('sqrt(a-b)', 'sqrt(a-b)', v15)).toBe(true)
    expect(gradeTyped('1/(a-b)', '1/(a-b)', v15)).toBe('right')
  })
  it('still different when only one side is undefined, or the values differ', () => {
    expect(sameExpr('1/(a-b)', '1/(a+b)', v15)).toBe(false)
    expect(sameExpr('a+b', 'a*b', v15)).toBe(false)
  })
  it('1/(1/0) is not a number', () => { expect(evalCalc('1/(1/0)')).toBeNull(); expect(evalCalc('2^1000^2')).toBeNull() })
})
describe('calc: degrees', () => {
  it('radians by default, degrees with sind/cosd/tand or deg()', () => {
    expect(evalCalc('sin(30)')).toBeCloseTo(-0.988, 3)
    expect(evalCalc('sind(30)')).toBeCloseTo(0.5, 9)
    expect(evalCalc('cosd(60)')).toBeCloseTo(0.5, 9)
    expect(evalCalc('tand(45)')).toBeCloseTo(1, 9)
    expect(evalCalc('sin(deg(30))')).toBeCloseTo(0.5, 9)
  })
})
describe('drill placeholders', () => {
  it('only {{name}} is replaced; TeX is untouched', () => {
    const q = 'A car goes $\\frac{v}{t}$ with $t={{t}}\\ \\mathrm{s}$ and $v={{v}}\\ \\mathrm{m}$'
    expect(drillSlots(q).sort()).toEqual(['t', 'v'])
    expect(fillDrill(q, { t: 8, v: 120 })).toBe('A car goes $\\frac{v}{t}$ with $t=8\\ \\mathrm{s}$ and $v=120\\ \\mathrm{m}$')
  })
  it('old {name} works only when unambiguous', () => {
    expect(fillDrill('Cost {p} each, {n} items', { p: 3, n: 4 })).toBe('Cost 3 each, 4 items')
    expect(fillDrill('$t={t}\\ \\mathrm{s}$', { t: 8, s: 120 })).toBe('$t=8\\ \\mathrm{s}$')
    expect(fillDrill('$\\frac{v}{t}$ x^{t} x_{t}', { t: 8, v: 2 })).toBe('$\\frac{v}{t}$ x^{t} x_{t}')
    expect(drillSlots('$\\frac{v}{t}$')).toEqual([])
  })
})
describe('parseNumber', () => {
  it.each([
    ['.5', 0.5], ['-.5', -0.5], ['\u22125', -5], ['\u20132.5', -2.5], ['1.2e+3', 1200], ['1.2e-3', 0.0012], ['1.2*10^-3', 0.0012], ['1.2\u00d710^-3', 0.0012],
    ['1.2 x 10^-3', 0.0012], ['1.2 \u00d7 10^{-3}', 0.0012], ['1.2\u00b710^3', 1200], ['1,200', 1200], ['12.5 m/s', 12.5], ['5.', 5], ['\u22121.5e2', -150],
  ])('%s', (s, n) => expect(parseNumber(s)).toBeCloseTo(n, 10))
  it('no number', () => expect(parseNumber('abc')).toBeNull())
  it('grading uses it', () => { expect(gradeNumber({ answerNumber: -0.5 } as any, '\u2212.5')).toBe(true); expect(gradeNumber({ answerNumber: 0.0012 } as any, '1.2 x 10^-3')).toBe(true) })
})
describe('texcalc', () => {
  const ev = (tex: string, vals: Record<string, number>) => { const r = latexToCalc(tex)!; return r && evalCalc(r.expr.replace(/[a-z]/g, (l) => (l in vals ? `(${vals[l]})` : l))) }
  it('\\sin 2x is sin(2x)', () => { expect(latexToCalc('y = \\sin 2x')!.expr).toBe('sin(2*x)'); expect(ev('\\sin 2x', { x: 0.3 })).toBeCloseTo(Math.sin(0.6), 9) })
  it('\\sin x \\cos x stays a product of two calls', () => expect(latexToCalc('\\sin x \\cos x')!.expr).toBe('sin(x)*cos(x)'))
  it('stops at + and -', () => expect(latexToCalc('\\sin 2x + 1')!.expr).toBe('sin(2*x)+1'))
  it('ln, log, log_b', () => {
    expect(latexToCalc('\\ln x')!.expr).toBe('ln(x)')
    expect(latexToCalc('\\log x')!.expr).toBe('log(x)')
    expect(ev('\\log_2 x', { x: 8 })).toBeCloseTo(3, 9)
  })
  it('degrees', () => {
    expect(ev('\\sin(30^\\circ)', {})).toBeCloseTo(0.5, 9)
    expect(ev('\\cos 60^{\\circ}', {})).toBeCloseTo(0.5, 9)
  })
  it('trailing unit groups incl. nested braces and \\, spacing', () => {
    expect(latexToCalc('a = \\frac{v}{t}\\,\\mathrm{m\\,s^{-2}}')!.expr).toBe('(v/t)')
    expect(latexToCalc('F = m a\\ \\mathrm{N}')!.expr).toBe('m*a')
    expect(latexToCalc('E = m c^2 \\, \\text{J}')!.expr).toBe('m*c^2')
  })
  it('consistency check is no longer skipped when the LaTeX has a unit', () => {
    expect(consistent('a = \\frac{v}{t}\\,\\mathrm{m\\,s^{-2}}', 'v/t', { v: 1, t: 1 })).toBe('ok')
    expect(consistent('a = \\frac{v}{t}\\,\\mathrm{m\\,s^{-2}}', 'v*t', { v: 1, t: 1 })).toBe('disagree')
  })
})
describe('units', () => {
  it('prefixes M G n u and units bar t kWh', () => {
    const pa = dimOf('Pa'), w = dimOf('W')
    expect(dimOf('MPa')).toEqual(pa); expect(dimOf('GW')).toEqual(w); expect(dimOf('nm')).toEqual(dimOf('m')); expect(dimOf('us')).toEqual(dimOf('s'))
    expect(dimOf('bar')).toEqual(pa); expect(dimOf('t')).toEqual(dimOf('kg')); expect(dimOf('kWh')).toEqual(dimOf('J'))
    expect(dimOf('\u00b0C')).toEqual(dimOf('K'))
  })
  it('scale is checked', () => {
    expect(checkUnits('a*b', { a: 'MPa', b: 'm^2' }, 'MN')).toBe('ok')
    expect(checkUnits('a*b', { a: 'MPa', b: 'm^2' }, 'kN')).toBe('mismatch')
  })
  it('convert', () => {
    expect(convert(2, 'MPa', 'Pa')).toBeCloseTo(2e6, 3); expect(convert(1, 'bar', 'kPa')).toBeCloseTo(100, 6); expect(convert(1, 'kWh', 'J')).toBeCloseTo(3.6e6, 0)
    expect(convert(25, '\u00b0C', 'K')).toBeCloseTo(298.15, 9); expect(convert(300, 'K', '\u00b0C')).toBeCloseTo(26.85, 9); expect(convert(1, 't', 'kg')).toBeCloseTo(1000, 9)
    expect(convert(1, 'm', 's')).toBeNull()
  })
})
describe('plot segments', () => {
  it('breaks at an asymptote and at undefined samples', () => {
    const vars = { x: { min: 0, max: 6, step: 0 } }
    const segs = breakPoints(samplePlot('1/(x-3)', vars, 'x', {}, 49))
    expect(segs.length).toBeGreaterThanOrEqual(2)
    for (const s of segs) expect(s.every((p) => p.x < 3) || s.every((p) => p.x > 3)).toBe(true)
    expect(breakPoints(samplePlot('sqrt(x-3)', vars, 'x', {}, 49)).length).toBe(1)
    expect(breakPoints([{ x: 0, y: 1 }, { x: 1, y: 2 }, { x: 5, y: 3 }, { x: 6, y: 4 }]).length).toBe(2)
  })
  it('a smooth curve through zero is one piece', () => expect(breakPoints(samplePlot('x-3', { x: { min: 0, max: 6, step: 0 } }, 'x', {}, 49)).length).toBe(1))
  it('tan x gets one M per branch', () => {
    const sc = scalePlot(samplePlot('tan(x)', { x: { min: 0, max: 6, step: 0 } }, 'x', {}, 80), 480, 240, { l: 0, r: 0, t: 0, b: 0 })!
    expect((sc.path.match(/M/g) ?? []).length).toBeGreaterThanOrEqual(2)
  })
})
describe('latex: environments, length, delimiters, fallback', () => {
  it('maps align*/gather*/equation* for KaTeX display', () => {
    expect(cleanLatex('\\begin{align*} a &= b \\\\ c &= d \\end{align*}')).toBe('\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}')
    expect(cleanLatex('\\begin{gather*} a \\\\ b \\end{gather*}')).toContain('{gathered}')
    expect(cleanLatex('\\begin{equation*} x=1 \\end{equation*}')).toBe('x=1')
    expect(cleanLatex('\\begin{document}x\\end{document}')).toBe('')
  })
  it('length cap is raisable for display formulas', () => {
    const long = 'x+'.repeat(400) + '1'
    expect(cleanLatex(long)).toBe(''); expect(cleanLatex(long, 1500)).not.toBe('')
  })
  it('\\( \\) and \\[ \\] in prose', () => {
    const s = splitMath('Speed \\(v = \\frac{d}{t}\\) and \\[E=mc^2\\] done')
    expect(s.map((g) => [g.math, g.display ?? false])).toEqual([[false, false], [true, false], [false, false], [true, true], [false, false]])
    expect(s[1].s).toBe('v = \\frac{d}{t}')
  })
  it('readable plain text', () => {
    expect(plainMath('\\frac{v^2}{2a}')).toBe('(v^2)/(2a)')
    expect(plainMath('\\sqrt{x}')).toBe('\u221a(x)')
    expect(plainMath('\\begin{align} a &= b \\\\ c &= d \\end{align}')).toBe('a = b\nc = d')
    expect(plainMath('a\\\\c')).toBe('a\nc')
    expect(plainMath('F \\cdot d \\times 2 \\alpha \\mathrm{kg} \\text{ m}')).toBe('F \u00b7 d \u00d7 2 \u03b1 kg m')
    expect(plainMath('x^{2} + y_{ij} + e^{-t/2}')).toBe('x^2 + y_(ij) + e^(-t/2)')
    expect(plainMath('30^\\circ')).toBe('30^\u00b0')
  })
})
