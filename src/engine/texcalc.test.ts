import { describe, expect, it } from 'vitest'
import { consistent, evalNamed, latexToCalc } from './texcalc.ts'
import src from './texcalc.ts?raw'

const val = (tex: string, v: Record<string, number>): number | null => {
  const r = latexToCalc(tex)
  return r ? evalNamed(r.expr, v) : null
}
const near = (a: number | null, b: number): void => { expect(a).not.toBeNull(); expect(Math.abs((a as number) - b)).toBeLessThan(1e-9 * Math.max(1, Math.abs(b))) }
const R = { min: 1, max: 10, step: 1 }

describe('latexToCalc supported', () => {
  it('v=u+at', () => {
    const r = latexToCalc('v=u+at')
    expect(r?.expr).toBe('u+a*t')
    expect(r?.names).toEqual(['u', 'a', 't'])
  })
  it('right side of the last =', () => { near(val('a = b = 2x', { x: 3 }), 6) })
  it('no = uses the whole string', () => { near(val('3x+1', { x: 2 }), 7) })
  it('gravitation with subscripts', () => {
    const r = latexToCalc('F=\\frac{Gm_1m_2}{r^2}')
    expect(r?.names).toEqual(['G', 'm1', 'm2', 'r'])
    near(val('F=\\frac{Gm_1m_2}{r^2}', { G: 2, m1: 3, m2: 4, r: 2 }), 6)
  })
  it('kinetic energy keeps (1/2)', () => {
    expect(latexToCalc('E=\\frac{1}{2}mv^2')?.expr).toBe('(1/2)*m*v^2')
    near(val('E=\\frac{1}{2}mv^2', { m: 2, v: 3 }), 9)
  })
  it('pendulum', () => { near(val('T=2\\pi\\sqrt{\\frac{L}{g}}', { L: 4, g: 1 }), 4 * Math.PI) })
  it('quadratic formula', () => { near(val('x=\\frac{-b+\\sqrt{b^2-4ac}}{2a}', { a: 1, b: 5, c: 4 }), -1) })
  it('cube root', () => { near(val('\\sqrt[3]{V}', { V: 27 }), 3) })
  it('exponential decay', () => { near(val('e^{-t/\\tau}', { t: 2, tau: 2 }), Math.exp(-1)); expect(latexToCalc('e^{-t/\\tau}')?.names).toEqual(['t', 'tau']) })
  it('sin theta', () => { near(val('\\sin\\theta', { theta: 1 }), Math.sin(1)) })
  it('sin with brackets and power', () => { near(val('\\sin(x)^2', { x: 1 }), Math.sin(1) ** 2) })
  it('functions', () => {
    near(val('\\cos x', { x: 0.5 }), Math.cos(0.5))
    near(val('\\tan x', { x: 0.5 }), Math.tan(0.5))
    near(val('\\arcsin x', { x: 0.5 }), Math.asin(0.5))
    near(val('\\arccos x', { x: 0.5 }), Math.acos(0.5))
    near(val('\\arctan x', { x: 0.5 }), Math.atan(0.5))
    near(val('\\exp(x)', { x: 1 }), Math.E)
    near(val('\\ln x', { x: 2 }), Math.log(2))
    near(val('\\log x', { x: 100 }), 2)
  })
  it('units stripped', () => {
    near(val('v = 3x\\,\\mathrm{m/s}', { x: 2 }), 6)
    near(val('E = mc^2 \\; \\text{J}', { m: 1, c: 3 }), 9)
  })
  it('spacing ignored', () => { near(val('a\\,\\!b\\;c\\quad d', { a: 1, b: 2, c: 3, d: 4 }), 24) })
  it('implicit multiplication', () => {
    expect(latexToCalc('2mgh')?.expr).toBe('2*m*g*h')
    near(val('2\\pi r', { r: 1 }), 2 * Math.PI)
    near(val('\\frac{1}{2}mv^2', { m: 2, v: 3 }), 9)
  })
  it('cdot, times, div', () => { near(val('a\\cdot b\\times c\\div d', { a: 2, b: 3, c: 4, d: 6 }), 4) })
  it('left right and big variants', () => {
    near(val('\\left(a+b\\right)^2', { a: 1, b: 2 }), 9)
    near(val('\\Big(a+b\\Big)c', { a: 1, b: 2, c: 2 }), 6)
    near(val('\\( a+b \\)c', { a: 1, b: 2, c: 2 }), 6)
  })
  it('subscripts fold into names', () => {
    expect(latexToCalc('v_0+at')?.names).toEqual(['v0', 'a', 't'])
    expect(latexToCalc('m_{1}')?.names).toEqual(['m1'])
  })
  it('greek names', () => { expect(latexToCalc('\\omega t+\\phi')?.names).toEqual(['omega', 't', 'phi']) })
  it('power forms', () => {
    near(val('x^2', { x: 3 }), 9)
    near(val('x^{a+1}', { x: 2, a: 1 }), 4)
    near(val('x^23', { x: 2 }), 12)
    near(val('-x^2', { x: 3 }), -9)
    near(val('2^{-1}', {}), 0.5)
  })
  it('decimals and subtraction', () => { near(val('9.8 - x', { x: 1.8 }), 8) })
  it('nested fractions', () => { near(val('\\dfrac{1}{\\frac{1}{a}+\\frac{1}{b}}', { a: 2, b: 2 }), 1) })
  it('division wraps products', () => { near(val('\\frac{a}{bc}', { a: 12, b: 2, c: 3 }), 2) })
})

describe('latexToCalc unsupported gives null', () => {
  const bad = [
    '\\sum_{i}x_i', '\\int x\\,dx', '\\lim_{x\\to0}x', '\\partial f', '\\nabla f', 'a\\pm b', 'a\\mp b', '|x|', '\\left|x\\right|',
    '\\vec{F}=m\\vec{a}', 'F=m\\dot{x}', '\\hat{x}', '\\bar{x}', '\\begin{matrix}a\\end{matrix}', 'a<b', 'a>b', 'a\\leq b', 'x=a\\approx b',
    'a\\propto b', "f'", 'x!', '\\foo{x}', '\\mathrm{m}\\cdot\\mathrm{s}', 'x\\mathrm{m}^2', '{x', 'x}', '(x', 'x)', '', '   ', 'v=',
    '\\frac{1}', '\\frac12', '\\sin^2 x', 'x^{', 'x_', 'x^2^3', '\\Delta x', '1,000x', 'a&b', 'p_i', 'x$',
  ]
  for (const b of bad) it(`null: ${JSON.stringify(b)}`, () => { expect(latexToCalc(b)).toBeNull() })
  it('over 300 chars', () => { expect(latexToCalc('x+'.repeat(150) + 'x')).toBeNull(); expect(latexToCalc('x'.repeat(301))).toBeNull() })
})

describe('consistent', () => {
  it('ok when expr matches', () => {
    expect(consistent('v=u+at', 'u+a*t', { u: R, a: R, t: R })).toBe('ok')
    expect(consistent('E=\\frac{1}{2}mv^2', '0.5*m*v^2', { m: R, v: R })).toBe('ok')
    expect(consistent('T=2\\pi\\sqrt{\\frac{L}{g}}', '2*pi*sqrt(l/g)', { l: R, g: R })).toBe('ok')
  })
  it('renamed letters still ok', () => {
    expect(consistent('v=u+at', 'x+y*z', { x: R, y: R, z: R })).toBe('ok')
    expect(consistent('F=\\frac{Gm_1m_2}{r^2}', 'a*b*c/d^2', { a: R, b: R, c: R, d: R })).toBe('ok')
    expect(consistent('E=\\frac{1}{2}mv^2', 'x^2*y/2', { x: R, y: R })).toBe('ok')
  })
  it('extra term disagrees', () => {
    expect(consistent('v=u+at', 'u+a*t+t', { u: R, a: R, t: R })).toBe('disagree')
    expect(consistent('E=\\frac{1}{2}mv^2', 'm*v^2', { m: R, v: R })).toBe('disagree')
    expect(consistent('T=2\\pi\\sqrt{\\frac{L}{g}}', '2*pi*sqrt(l*g)', { l: R, g: R })).toBe('disagree')
  })
  it('constant vs variable is unchecked', () => {
    expect(consistent('v=gt', '9.8*t', { t: R })).toBe('unchecked')
    expect(consistent('v=gt', 'g*t', { t: R })).toBe('unchecked')
  })
  it('unchecked on parse failure or bad vars', () => {
    expect(consistent('\\sum x_i', 'x', { x: R })).toBe('unchecked')
    expect(consistent('x+y', 'x+y', { E: R, y: R })).toBe('unchecked')
    expect(consistent('a+b+c+d+f', 'a+b+c+d+f', { a: R, b: R, c: R, d: R, f: R })).toBe('unchecked')
    expect(consistent('5', '5', {})).toBe('unchecked')
  })
  it('unchecked when expr never evaluates', () => { expect(consistent('x+y', 'q+x', { x: R, y: R })).toBe('unchecked') })
  it('is deterministic', () => {
    const a = consistent('x=\\frac{-b+\\sqrt{b^2-4ac}}{2a}', '(-b+sqrt(b^2-4*a*c))/(2*a)', { a: R, b: R, c: R })
    expect(a).toBe(consistent('x=\\frac{-b+\\sqrt{b^2-4ac}}{2a}', '(-b+sqrt(b^2-4*a*c))/(2*a)', { a: R, b: R, c: R }))
  })
})

describe('hostile input', () => {
  const hostile = [
    '{'.repeat(1000) + 'x' + '}'.repeat(1000), '{'.repeat(120) + 'x' + '}'.repeat(120), '('.repeat(140) + 'x' + ')'.repeat(140),
    'x'.repeat(100000), 'a\u0000b', 'a\u001fb', 'a\u007fb', 'x\n=y', 'x\u00e9', '__proto__', 'constructor', '\\__proto__', 'x_{__proto__}',
    'toString', '\\frac'.repeat(60), '^'.repeat(50), '\\sqrt[\\sqrt[\\sqrt[', '-'.repeat(200),
  ]
  for (const h of hostile) {
    it(`never throws: ${JSON.stringify(h.slice(0, 20))}`, () => {
      expect(() => latexToCalc(h)).not.toThrow()
      expect(() => consistent(h, h, { x: R })).not.toThrow()
      expect(consistent(h, 'x', { x: R })).toBe('unchecked')
    })
  }
  it('prototype names do not parse into anything evaluable', () => {
    expect(latexToCalc('__proto__')).toBeNull()
    expect(consistent('constructor', 'x', { x: R })).toBe('unchecked')
    expect(evalNamed('x', { __proto__: 1 } as unknown as Record<string, number>)).toBeNull()
  })
  it('non-string input', () => { expect(latexToCalc(undefined as unknown as string)).toBeNull() })
})

describe('source safety', () => {
  it('uses no eval or Function', () => {
    const code = src.replace(/\/\/.*$/gm, '')
    expect(/\beval\s*\(/.test(code)).toBe(false)
    expect(/\bnew\s+Function\b|\bFunction\s*\(/.test(code)).toBe(false)
  })
})
