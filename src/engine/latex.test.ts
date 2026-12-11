import { describe, expect, it } from 'vitest'
import { cleanLatex, formulaText } from './latex.ts'

describe('latex gate', () => {
  it('strips delimiters', () => { expect(cleanLatex('$$F = ma$$')).toBe('F = ma'); expect(cleanLatex('\\[ v = \\frac{d}{t} \\]')).toBe('v = \\frac{d}{t}') })
  it('rejects dangerous or broken input', () => {
    for (const bad of ['\\href{http://x}{y}', '\\url{x}', '\\input{a}', '\\def\\x{1}', '\\frac{a}{b', 'a}{b', 'x'.repeat(301), '', 5]) expect(cleanLatex(bad as any)).toBe('')
  })
  it('falls back to the plain formula', () => {
    expect(formulaText({ formula: 'F = m*a', latex: 'F = ma' })).toBe('F = m*a')
    expect(formulaText({ formula: '', latex: 'F = ma' })).toBe('F = ma')
  })
})
