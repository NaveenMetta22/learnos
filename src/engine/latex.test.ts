import { describe, expect, it } from 'vitest'
import { cleanLatex, formulaText, splitMath, stripMath, unitMath } from './latex.ts'

describe('latex gate', () => {
  it('strips delimiters', () => { expect(cleanLatex('$$F = ma$$')).toBe('F = ma'); expect(cleanLatex('\\[ v = \\frac{d}{t} \\]')).toBe('v = \\frac{d}{t}') })
  it('rejects dangerous or broken input', () => {
    for (const bad of ['\\href{http://x}{y}', '\\url{x}', '\\input{a}', '\\def\\x{1}', '\\frac{a}{b', 'a}{b', 'x'.repeat(601), '', 5]) expect(cleanLatex(bad as any)).toBe('')
  })
  it('falls back to the plain formula', () => {
    expect(formulaText({ formula: 'F = m*a', latex: 'F = ma' })).toBe('F = m*a')
    expect(formulaText({ formula: '', latex: 'F = ma' })).toBe('F = ma')
  })
  it('allows matrices, rejects other environments, 600 cap', () => {
    expect(cleanLatex('\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}')).not.toBe('')
    expect(cleanLatex('\\begin{document}x\\end{document}')).toBe('')
    expect(cleanLatex('x'.repeat(600))).not.toBe('')
  })
  it('colour commands are refused, \\ce and \\pu are not', () => {
    for (const c of ['\\color{red}x', '\\textcolor{red}{x}', '\\colorbox{red}{x}', '\\fcolorbox{a}{b}{x}', '\\pagecolor{red}']) expect(cleanLatex(c), c).toBe('')
    expect(cleanLatex('\\ce{H2O}')).toBe('\\ce{H2O}')
    expect(cleanLatex('\\pu{5 mol}')).toBe('\\pu{5 mol}')
  })
  it('stripMath', () => {
    expect(stripMath('area $\\frac{1}{2}bh$ ok')).toBe('area (1)/(2)bh ok')
    expect(stripMath('costs $5 and $10')).toBe('costs $5 and $10')
    expect(stripMath('pay \\$5')).toBe('pay $5')
    expect(stripMath('$$x^2$$')).toBe('x^2')
  })
  const maths = ['$x$', '$V$', '$a + b$', '$P=VI$', '$x^2$', '$\\pi$', '$v_0$', '$R1$', '$2x$', '$a-b$', '$m/s$', '$x<y$', '$I*R$', '$F$', '$dx$', '$e^{-x}$']
  const text = ['costs $5 and $10', 'pay $20 or $30 each', '$5.50 to $7', 'from $1,000 to $2,000', 'it is $5 today', 'save $5-$7', 'a $ b $ c', 'only $', '$5,$10', '$ x $', 'ten $9.99 items', 'cost $5 or $6 or $7']
  it.each(maths)('%s is maths', (m) => { expect(splitMath('see ' + m + ' here').some((g) => g.math)).toBe(true) })
  it.each(text)('%s stays text', (m) => { expect(splitMath(m).some((g) => g.math)).toBe(false); expect(stripMath(m)).toBe(m) })
  it('a price pair next to maths pairs correctly', () => { expect(splitMath('$5 and $x^2$').filter((g) => g.math).map((g) => g.s)).toEqual(['x^2']) })
})

describe('bare LaTeX written without dollars', () => {
  it('treats a bare \\mathrm unit as maths and drops the spacing command', () => {
    const segs = splitMath('is 16\\ \\mathrm{s^{-1}}. What')
    expect(segs.some((g) => g.math && g.s === '\\mathrm{s^{-1}}')).toBe(true)
    expect(segs.filter((g) => !g.math).map((g) => g.s).join('')).toBe('is 16 . What')
  })
  it('takes a bare \\frac with both groups, and leaves an unbalanced one as text', () => {
    expect(splitMath('rate \\frac{a}{b} here').some((g) => g.math && g.s === '\\frac{a}{b}')).toBe(true)
    expect(splitMath('oops \\mathrm{s^{-1 end').every((g) => !g.math)).toBe(true)
  })
  it('unitMath turns a plain unit into display maths and leaves other text alone', () => {
    expect(unitMath('s^-1')).toBe('$\\mathrm{s^{-1}}$')
    expect(unitMath('m')).toBe('m')
    expect(unitMath('\\mathrm{m\\,s^{-1}}')).toBe('$\\mathrm{m\\,s^{-1}}$')
    expect(unitMath('')).toBe('')
  })
})

describe('units and bare commands', () => {
  it('keeps unit factors apart', () => { expect(unitMath('m s^-1')).toBe('$\\mathrm{m\\,s^{-1}}$') })
  it('captures trailing exponent groups of a bare command', () => {
    expect(splitMath('rate \\mathrm{s}^{-1} here')).toEqual([{ math: false, s: 'rate ' }, { math: true, s: '\\mathrm{s}^{-1}' }, { math: false, s: ' here' }])
    expect(splitMath('\\mathrm{m}_{a}^{2}x')[0]).toEqual({ math: true, s: '\\mathrm{m}_{a}^{2}' })
    expect(splitMath('\\mathrm{s}^{1}^{2}^{3}').map((g) => g.s)).toEqual(['\\mathrm{s}^{1}^{2}', '^{3}'])
  })
  it('leaves prices and ordinary text alone', () => {
    expect(splitMath('costs $5 and $10 ^{x}')).toEqual([{ math: false, s: 'costs $5 and $10 ^{x}' }])
    expect(splitMath('x^{2} and a_{b}')).toEqual([{ math: false, s: 'x^{2} and a_{b}' }])
  })
})
