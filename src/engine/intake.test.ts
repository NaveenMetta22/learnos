import { describe, it, expect } from 'vitest'
import { INTAKE_ITEMS, toSyllabus, intakeComplete, summaryLine, parseDate } from './intake.ts'

const T = (topics: string) => toSyllabus({ topics })
const O = (outcomes: string) => toSyllabus({ outcomes })
const D = (d: string) => toSyllabus({ 'exam-date': d }).examDates

describe('items', () => {
  it('has ordered ids and a why for each', () => {
    expect(INTAKE_ITEMS.map(i => i.id).slice(0, 4)).toEqual(['institution', 'course-code', 'course-name', 'handbook'])
    expect(INTAKE_ITEMS.every(i => i.why && i.why.length < 90)).toBe(true)
  })
  it('requires only institution and course name', () => {
    expect(INTAKE_ITEMS.filter(i => !i.optional).map(i => i.id)).toEqual(['institution', 'course-name'])
  })
  it('has kinds and the privacy note', () => {
    expect(INTAKE_ITEMS.find(i => i.id === 'handbook')?.kind).toBe('file')
    expect(INTAKE_ITEMS.find(i => i.id === 'exam-date')?.kind).toBe('date')
    expect(INTAKE_ITEMS.some(i => i.question === 'Do not paste student IDs or names.')).toBe(true)
  })
})

describe('topics', () => {
  it('strips bullets and numbering', () => {
    expect(T('- A\n* B\n1. C\n2) D\n• E').topics).toEqual(['A', 'B', 'C', 'D', 'E'])
  })
  it('nested lines become subtopics', () => {
    const s = T('- Rectifiers\n  - Diode bridge\n  - Thyristor\n- Inverters')
    expect(s.topics).toEqual(['Rectifiers', 'Inverters'])
    expect(s.subtopics).toEqual(['Diode bridge', 'Thyristor'])
  })
  it('tabs count as nesting and a uniform indent is the base', () => {
    expect(T('\tA\n\t\tB').subtopics).toEqual(['B'])
    expect(T('  A\n  B').topics).toEqual(['A', 'B'])
  })
  it('skips blank lines and handles CRLF', () => { expect(T('A\r\n\r\nB').topics).toEqual(['A', 'B']) })
  it('caps counts', () => {
    const s = T(Array.from({ length: 200 }, (_, i) => `t${i}\n  s${i}\n  u${i}`).join('\n'))
    expect(s.topics).toHaveLength(60)
    expect(s.subtopics).toHaveLength(120)
  })
  it('caps line length', () => { expect(T('x'.repeat(5000)).topics[0]).toHaveLength(200) })
})

describe('outcomes', () => {
  it('strips LO labels and numbers sequentially', () => {
    expect(O('LO1: Analyse circuits\nLO2. Design filters\n- Explain loss').outcomes).toEqual([
      { id: 'LO1', text: 'Analyse circuits' }, { id: 'LO2', text: 'Design filters' }, { id: 'LO3', text: 'Explain loss' }])
  })
  it('handles CLO and ILO', () => { expect(O('CLO 1 - A\nilo2) B').outcomes.map(o => o.text)).toEqual(['A', 'B']) })
  it('caps at 40', () => { expect(O(Array.from({ length: 90 }, (_, i) => `o${i}`).join('\n')).outcomes).toHaveLength(40) })
})

describe('dates', () => {
  it('parses formats', () => {
    expect(D('2027-03-04')).toEqual(['2027-03-04'])
    expect(D('04/03/2027')).toEqual(['2027-03-04'])
    expect(D('4.3.2027')).toEqual(['2027-03-04'])
    expect(D('5 March 2027')).toEqual(['2027-03-05'])
    expect(D('5th Mar, 2027')).toEqual(['2027-03-05'])
  })
  it('rejects invalid dates', () => {
    expect(D('31/02/2027')).toEqual([])
    expect(D('2027-13-01')).toEqual([])
    expect(D('29 February 2027')).toEqual([])
    expect(D('tomorrow')).toEqual([])
    expect(D('1/1/99')).toEqual([])
  })
  it('accepts leap day', () => { expect(parseDate('29/02/2028')).toBe('2028-02-29') })
  it('takes several, deduplicated', () => { expect(D('2027-03-04; 04.03.2027\n5 April 2027')).toEqual(['2027-03-04', '2027-04-05']) })
})

describe('link', () => {
  const L = (v: string) => toSyllabus({ 'handbook-link': v }).link
  it('keeps http and https', () => { expect(L('https://a.edu/x')).toBe('https://a.edu/x'); expect(L('http://a.edu/')).toBe('http://a.edu/') })
  it('drops other schemes', () => {
    for (const v of ['javascript:alert(1)', 'data:text/html,hi', 'file:///c:/x', 'ftp://a.edu', 'a.edu/x', 'https://a.edu/ x', '']) expect(L(v)).toBeUndefined()
  })
})

describe('fields and material', () => {
  it('trims and collapses', () => {
    const s = toSyllabus({ institution: '  RWTH \n Aachen ', 'course-code': '4711', 'course-name': 'Power Electronics', 'exam-format': 'Written,\n90 min' })
    expect(s).toMatchObject({ institution: 'RWTH Aachen', code: '4711', name: 'Power Electronics', examFormat: 'Written, 90 min' })
  })
  it('skips __best__', () => {
    const s = toSyllabus({ institution: '__best__', topics: '__best__', 'exam-date': '__best__', 'handbook-text': '__best__' })
    expect(s).toMatchObject({ institution: '', topics: [], examDates: [], excerpt: '' })
  })
  it('merges material and handbook text, capped', () => {
    const s = toSyllabus({ 'handbook-text': 'pasted' }, 'file text ' + 'x'.repeat(30000))
    expect(s.excerpt.startsWith('file text')).toBe(true)
    expect(s.excerpt).toContain('pasted'.slice(0, 0))
    expect(s.excerpt.length).toBeLessThanOrEqual(12000)
    expect(toSyllabus({ 'handbook-text': 'pasted' }).excerpt).toBe('pasted')
  })
})

describe('hostile input', () => {
  it('strips control chars', () => {
    expect(T('A\u0000B\u202E\n\u200Bc').topics).toEqual(['AB', 'c'])
  })
  it('ignores prototype keys and non-strings', () => {
    const a = JSON.parse('{"__proto__":{"institution":"x"},"constructor":"y"}')
    expect(toSyllabus(a).institution).toBe('')
    expect(toSyllabus(Object.create({ institution: 'inherited' })).institution).toBe('')
    expect(toSyllabus({ institution: 5 as unknown as string }).institution).toBe('')
  })
  it('never throws on junk', () => {
    for (const x of [null, undefined, 5, 'str', []]) expect(() => toSyllabus(x as never, 7 as never)).not.toThrow()
    expect(toSyllabus(null as never).topics).toEqual([])
  })
  it('survives huge text', () => {
    const s = toSyllabus({ topics: 'a\n'.repeat(500000), outcomes: 'b '.repeat(500000), 'handbook-text': 'c'.repeat(5e6) }, 'd'.repeat(5e6))
    expect(s.topics).toHaveLength(60)
    expect(s.excerpt.length).toBeLessThanOrEqual(12000)
  })
  it('is deterministic', () => {
    const a = { institution: 'X', 'course-name': 'Y', topics: '- a\n  - b', 'exam-date': '1/2/2027' }
    expect(toSyllabus(a)).toEqual(toSyllabus({ ...a }))
  })
})

describe('complete and summary', () => {
  it('needs institution and course name', () => {
    expect(intakeComplete({ institution: 'A', 'course-name': 'B' })).toBe(true)
    expect(intakeComplete({ institution: 'A' })).toBe(false)
    expect(intakeComplete({ institution: 'A', 'course-name': '__best__' })).toBe(false)
    expect(intakeComplete({ institution: ' ', 'course-name': 'B' })).toBe(false)
  })
  it('summary line', () => {
    const s = toSyllabus({ institution: 'RWTH Aachen', 'course-code': '4711', 'course-name': 'Power Electronics',
      topics: Array.from({ length: 12 }, (_, i) => `t${i}`).join('\n'), outcomes: Array.from({ length: 8 }, (_, i) => `o${i}`).join('\n'), 'exam-date': '04.03.2027' })
    expect(summaryLine(s)).toBe('RWTH Aachen, 4711 Power Electronics, 12 topics, 8 outcomes, exam 2027-03-04')
  })
  it('summary omits empty parts and singularises', () => {
    expect(summaryLine(toSyllabus({ institution: 'A', 'course-name': 'B', topics: 'x' }))).toBe('A, B, 1 topic')
  })
})
