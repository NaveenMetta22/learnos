import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { lessonGaps, gapsToRepairHints } from './completeness.ts'

const W = (n: number, s = 'word') => Array(n).fill(s).join(' ')
const expl = (n = 70) => `**What it is**\n\nThis idea is simple. ${W(n)}.`
const R = (o: any = {}) => ({ rung: 2, label: 'x', predict: 'p', explanation: expl(), example: 'e', items: [], ...o })
const codes = (res: any) => lessonGaps(res).map((g) => `${g.rung}:${g.code}`)
const prac = (o: any = {}) => ({ formula: 'F=ma', latex: 'F = m a', symbols: [], why: '', derivation: ['F = m a'], factors: [], assumptions: ['Assumes: constant mass'], example: { problem: 'p', steps: [], answer: 1, unit: 'N', calc: '1' }, ...o })

describe('lessonGaps', () => {
  it('complete lesson gives none', () => {
    const res = { rungs: [R({ rung: 2 }), R({ rung: 3, practical: prac() }), R({ rung: 4, practical: prac() })] }
    expect(lessonGaps(res)).toEqual([])
  })
  it('thin explanation, empty and short', () => {
    expect(codes({ rungs: [R({ explanation: '' })] })).toContain('2:thin-explanation')
    expect(codes({ rungs: [R({ explanation: W(20) + '.' })] })).toContain('2:thin-explanation')
    expect(codes({ rungs: [R()] })).not.toContain('2:thin-explanation')
  })
  it('floor is lower for rungs 0 and 1', () => {
    expect(codes({ rungs: [R({ rung: 0, explanation: W(35) + '.' })] })).not.toContain('0:thin-explanation')
    expect(codes({ rungs: [R({ rung: 2, explanation: W(35) + '.' })] })).toContain('2:thin-explanation')
  })
  it('no-latex only with a practical', () => {
    expect(codes({ rungs: [R({ rung: 3, practical: prac({ latex: '' }) })] })).toContain('3:no-latex')
    expect(codes({ rungs: [R({ rung: 3, practical: prac({ latex: undefined }) })] })).toContain('3:no-latex')
    expect(codes({ rungs: [R({ rung: 3 })] })).not.toContain('3:no-latex')
    expect(codes({ rungs: [R({ rung: 3, practical: prac() })] })).not.toContain('3:no-latex')
  })
  it('no-derivation for a derivable formula', () => {
    const res = { rungs: [R({ rung: 5, practical: prac({ derivation: [], why: '' }) })] }
    expect(codes(res)).toContain('5:no-derivation')
  })
  it('why saying where it comes from replaces the derivation', () => {
    const res = { rungs: [R({ rung: 5, practical: prac({ derivation: [], why: 'This is a measured law found by experiment.' }) })] }
    expect(codes(res)).not.toContain('5:no-derivation')
  })
  it('no derivation needed for a lone symbol or non-equation', () => {
    expect(codes({ rungs: [R({ rung: 3, practical: prac({ latex: 'x', derivation: [], why: '' }) })] })).not.toContain('3:no-derivation')
    expect(codes({ rungs: [R({ rung: 3, practical: prac({ latex: '5', derivation: [], why: '' }) })] })).not.toContain('3:no-derivation')
  })
  it('no-assumptions on rungs 4 and 5 only', () => {
    expect(codes({ rungs: [R({ rung: 4, practical: prac({ assumptions: [] }) })] })).toContain('4:no-assumptions')
    expect(codes({ rungs: [R({ rung: 5, practical: prac({ assumptions: undefined }) })] })).toContain('5:no-assumptions')
    expect(codes({ rungs: [R({ rung: 3, practical: prac({ assumptions: [] }) })] })).not.toContain('3:no-assumptions')
  })
  it('an "Assumes:" line in the explanation counts', () => {
    const e = expl() + '\n\n**Assumptions**\n\nAssumes: nothing else acts.'
    expect(codes({ rungs: [R({ rung: 4, explanation: e, practical: prac({ assumptions: [] }) })] })).not.toContain('4:no-assumptions')
  })
  it('no-example on quantify and model', () => {
    const p = prac({ example: undefined })
    expect(codes({ rungs: [R({ rung: 3, practical: p })] })).toContain('3:no-example')
    expect(codes({ rungs: [R({ rung: 4, practical: p })] })).toContain('4:no-example')
    expect(codes({ rungs: [R({ rung: 5, practical: p })] })).not.toContain('5:no-example')
  })
  it('worked or numerical satisfies the example', () => {
    const p = prac({ example: undefined })
    expect(codes({ rungs: [R({ rung: 3, practical: p, worked: [{ problem: 'p', steps: [], answer: '1', writeAs: '' }] })] })).not.toContain('3:no-example')
    expect(codes({ rungs: [R({ rung: 3, practical: prac({ example: undefined, numerical: {} }) })] })).not.toContain('3:no-example')
  })
  it('figure-missing when text points to a figure', () => {
    for (const t of ['See the graph below.', 'As the figure shows.', 'the diagram shown above', 'drawn below']) {
      expect(codes({ rungs: [R({ explanation: expl() + ' ' + t })] })).toContain('2:figure-missing')
    }
  })
  it('figure-missing not raised when a figure exists', () => {
    expect(codes({ rungs: [R({ explanation: expl() + ' See the graph below.', figures: [{ kind: 'matrix', rows: [[1]] }] })] })).not.toContain('2:figure-missing')
    expect(codes({ rungs: [R({ explanation: expl() + ' See the figure.', figure: { kind: 'matrix' } })] })).not.toContain('2:figure-missing')
  })
  it('figure-unreferenced is a note', () => {
    const g = lessonGaps({ rungs: [R({ figures: [{ kind: 'matrix' }] })] }).find((x) => x.code === 'figure-unreferenced')
    expect(g?.severity).toBe('note')
  })
  it('figure referenced loosely is fine', () => {
    expect(codes({ rungs: [R({ explanation: expl() + ' The curve rises.', figures: [{}] })] })).not.toContain('2:figure-unreferenced')
  })
  it('undefined-term from items', () => {
    const item = { prompt: 'What does the NMDA do?', options: ['a', 'b'] }
    const g = lessonGaps({ rungs: [R({ items: [item] })] }).find((x) => x.code === 'undefined-term')
    expect(g?.severity).toBe('fix')
    expect(g?.hint).toContain('NMDA')
  })
  it('term taught in explanation or earlier rung is fine', () => {
    const item = { prompt: 'What does the NMDA do?', options: ['a', 'b'] }
    expect(codes({ rungs: [R({ explanation: expl() + ' NMDA opens.', items: [item] })] })).not.toContain('2:undefined-term')
    expect(codes({ rungs: [R({ rung: 1, terms: [{ term: 'NMDA', plain: 'a gate on the cell' }] }), R({ items: [item] })] })).not.toContain('2:undefined-term')
  })
  it('asks-before-teaching', () => {
    expect(codes({ rungs: [R({ explanation: '**Hook**\n\nWhy do things fall? ' + W(70) + '.' })] })).toContain('2:asks-before-teaching')
  })
  it('a statement first, then a question, is fine', () => {
    expect(codes({ rungs: [R({ explanation: '**Hook**\n\nThings fall down. Why? ' + W(70) + '.' })] })).not.toContain('2:asks-before-teaching')
  })
  it('guess-first predict field is not judged', () => {
    expect(codes({ rungs: [R({ predict: 'What do you think happens?' })] })).toEqual([])
  })
  it('biology lesson: definition, no derivation, no figure needed', () => {
    const res = { rungs: [R({ rung: 0 }), R({ rung: 1, terms: [{ term: 'cell', plain: 'the smallest unit of life' }] }), R({ rung: 2 })] }
    expect(lessonGaps(res)).toEqual([])
  })
  it('history lesson: no formula means no formula gaps', () => {
    expect(lessonGaps({ rungs: [R({ rung: 2 }), R({ rung: 7 })], misconceptions: [] })).toEqual([])
  })
  it('calculus lesson with measured-law style practical is fine', () => {
    const p = prac({ latex: '\\frac{d}{dx}x^2 = 2x', derivation: ['limit step'], assumptions: ['Assumes: smooth'] })
    expect(lessonGaps({ rungs: [R({ rung: 3, practical: p }), R({ rung: 4, practical: p })] })).toEqual([])
  })
  it('measured law with why needs no derivation', () => {
    const p = prac({ derivation: [], why: 'An empirical law found by measurement.' })
    expect(codes({ rungs: [R({ rung: 3, practical: p })] })).toEqual([])
  })
  it('hostile input returns [] without throwing', () => {
    for (const x of [null, undefined, 5, 'x', [], {}, { rungs: null }, { rungs: 'a' }, { rungs: [null, 1, 'x', [], { rung: 'a', explanation: 5, practical: 'z', items: 'q', terms: 7, figures: 9 }] }]) {
      expect(() => lessonGaps(x)).not.toThrow()
    }
    expect(lessonGaps(null)).toEqual([])
    expect(lessonGaps({ rungs: null })).toEqual([])
  })
  it('garbage items do not throw', () => {
    const r = R({ items: [null, 5, { prompt: { a: 1 }, options: 'x', terms: [null] }] })
    expect(() => lessonGaps({ rungs: [r] })).not.toThrow()
  })
  it('does not mutate input', () => {
    const res = { rungs: [R({ explanation: '' })] }
    const s = JSON.stringify(res)
    lessonGaps(res)
    expect(JSON.stringify(res)).toBe(s)
  })
  it('is deterministic', () => {
    const res = { rungs: [R({ explanation: '' })] }
    expect(lessonGaps(res)).toEqual(lessonGaps(res))
  })
  it('every gap has rung, code, severity and hint', () => {
    for (const g of lessonGaps({ rungs: [R({ rung: 4, explanation: 'Why? ', practical: prac({ latex: '', assumptions: [] }) })] })) {
      expect(typeof g.rung).toBe('number')
      expect(['fix', 'note']).toContain(g.severity)
      expect(g.hint.length).toBeGreaterThan(10)
    }
  })
})

describe('gapsToRepairHints', () => {
  it('caps at 6, fix first', () => {
    const gaps = [
      { rung: 1, code: 'figure-unreferenced', severity: 'note', hint: 'note hint' },
      ...Array.from({ length: 8 }, (_, i) => ({ rung: i, code: 'no-latex', severity: 'fix', hint: `fix ${i}` })),
    ] as any
    const h = gapsToRepairHints(gaps)
    expect(h).toHaveLength(6)
    expect(h[0]).toBe('fix 0')
    expect(h).not.toContain('note hint')
  })
  it('empty and garbage', () => {
    expect(gapsToRepairHints([])).toEqual([])
    expect(gapsToRepairHints(null as any)).toEqual([])
  })
})

describe('source hygiene', () => {
  it('has no subject words', () => {
    const src = readFileSync(new URL('./completeness.ts', import.meta.url), 'utf8').toLowerCase()
    for (const w of ['physics', 'biology', 'chemistry', 'history', 'calculus', 'newton', 'voltage', 'circuit', 'algebra', 'economics']) expect(src).not.toContain(w)
  })
})
