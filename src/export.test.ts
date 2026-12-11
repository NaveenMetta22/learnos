import { describe, expect, it } from 'vitest'
import { buildBib, buildTex, texEscape } from './export.ts'

describe('texEscape', () => {
  it('escapes every LaTeX special character once', () => {
    expect(texEscape('& % $ # _ { } ~ ^ \\')).toBe('\\& \\% \\$ \\# \\_ \\{ \\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{}')
  })
  it('does not re-escape inserted commands', () => { expect(texEscape('a\\b')).toBe('a\\textbackslash{}b') })
  it('leaves plain text alone', () => { expect(texEscape('Plain text, 50.')).toBe('Plain text, 50.') })
})

describe('buildTex', () => {
  it('builds a document with escaped content', () => {
    const t = buildTex('A & B', 'x_y', [{ heading: '100%', paras: ['cost $5'], items: [{ done: true, text: 'a#b' }] }])
    expect(t).toContain('\\title{A \\& B}')
    expect(t).toContain('\\section*{100\\%}')
    expect(t).toContain('cost \\$5')
    expect(t).toContain('a\\#b')
    expect(t.trim().endsWith('\\end{document}')).toBe(true)
  })
})

describe('buildBib', () => {
  const p = { title: 'Fish & Chips: a {study}', authors: ['Ada Lovelace', 'Alan Turing'], year: 2020, venue: 'J. of 100%', url: 'https://x.org/a' }
  it('writes an entry with escaped fields', () => {
    const b = buildBib([p])
    expect(b).toContain('@article{Lovelace2020fish,')
    expect(b).toContain('author = {Ada Lovelace and Alan Turing}')
    expect(b).toContain('title = {Fish \\& Chips: a \\{study\\}}')
    expect(b).toContain('journal = {J. of 100\\%}')
  })
  it('makes keys unique and omits empty fields', () => {
    const b = buildBib([p, p, { ...p, year: null, venue: "" }])
    expect(b).toContain('@article{Lovelace2020fisha,')
    expect(b).not.toMatch(/year = \{\}|journal = \{\}/)
    expect(b.match(/@article\{/g)).toHaveLength(3)
  })
})
