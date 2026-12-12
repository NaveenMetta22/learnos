import { describe, expect, it } from 'vitest'
import { isList, missingTopics, splitTopics } from './topics.ts'

describe('splitTopics', () => {
  it('splits lines and drops dates and admin lines', () => {
    const t = '06.11.2025 Basics – Infrastructure & Capacity\n27.11.2025 Timetabling\n08.01.2026 Backup\n22.01.2026 Exercise 1 – Queuing'
    expect(splitTopics(t).topics).toEqual(['Basics – Infrastructure & Capacity', 'Timetabling', 'Exercise 1 – Queuing'])
  })
  it('splits one line of dated topics', () => {
    expect(splitTopics('Introduction to ATP, ATP Systems Indusi I60 and I60R  05.05.26 ATP System PZB 90  12.05.26 ATP System LZB  19.05.26 ETCS I').topics).toEqual(['Introduction to ATP, ATP Systems Indusi I60 and I60R', 'ATP System PZB 90', 'ATP System LZB', 'ETCS I'])
  })
  it('splits commas, semicolons, bullets and numbers', () => {
    expect(splitTopics('Limits, Derivatives, Integrals, Series').topics).toHaveLength(4)
    expect(splitTopics('Vectors; Matrices; Eigenvalues').topics).toHaveLength(3)
    expect(splitTopics('- Fractions\n- Decimals\n- Ratios').topics).toEqual(['Fractions', 'Decimals', 'Ratios'])
    expect(splitTopics('1. Atoms\n2) Bonds\n3. Reactions').topics).toEqual(['Atoms', 'Bonds', 'Reactions'])
  })
  it('does not turn a normal request into a list', () => {
    expect(isList('Class 9 Science USA Laws of Motion')).toBe(false)
    expect(isList('Algebra, USA')).toBe(false)
    expect(isList('Limits\nDerivatives\nIntegrals')).toBe(true)
  })
})

describe('missingTopics', () => {
  it('finds listed topics a plan skipped', () => {
    const titles = ['Timetabling Principles', 'Capacity Analysis and Waiting Times']
    expect(missingTopics(titles, ['Timetabling', 'Capacity Analysis', 'Level Crossing'])).toEqual(['Level Crossing'])
  })
})

describe('splitTopics: context lines', () => {
  const ctx = (text: string, title?: string) => splitTopics(text, title)
  it('keeps the course title, institution, level and teacher out of the topics (several subjects)', () => {
    const law = ctx('Contract Law\nUniversity of Leeds\nLLM\nProf. Smith\nOffer and acceptance\nConsideration\nRemedies for breach', 'Contract Law')
    expect(law.topics).toEqual(['Offer and acceptance', 'Consideration', 'Remedies for breach'])
    expect(law.context).toEqual(['Contract Law', 'University of Leeds', 'LLM', 'Prof. Smith'])
    const bio = ctx('Cell Biology\nUniversität Wien\nBachelor\nSemester 2\nThe cell membrane\nMitosis\nMeiosis')
    expect(bio.topics).toEqual(['Cell Biology', 'The cell membrane', 'Mitosis', 'Meiosis'])
    expect(bio.context).toEqual(['Universität Wien', 'Bachelor', 'Semester 2'])
    const hist = ctx('Modern European History\nMasters\nUniversidad de Salamanca\nThe French Revolution\nIndustrialisation\nThe Great War', 'modern european history')
    expect(hist.topics).toHaveLength(3)
    expect(hist.context).toContain('Masters')
  })
  it('drops module codes, TU / institute lines and an all-caps place with a city', () => {
    const eng = ctx('RWTH Aachen\nEE-301\nTU Munich\nInstitute of Technology\nTiming diagrams\nSignals\nFilters')
    expect(eng.topics).toEqual(['Timing diagrams', 'Signals', 'Filters'])
    expect(eng.context).toHaveLength(4)
  })
  it('keeps real acronym topics', () => {
    const cs = ctx('Networks\nTCP\nUDP\nTCP congestion control\nDNS')
    expect(cs.topics).toContain('UDP')
    expect(cs.topics).toContain('TCP')
    expect(cs.topics).toContain('DNS')
    expect(ctx('Intro\nUDP\nTCP vs UDP\nRouting\nSwitching\nHTTP').topics).toContain('UDP')

  })
})

describe('splitTopics: hierarchy', () => {
  it('reads dotted numbering, parents and levels', () => {
    const r = splitTopics('1 Mechanics\n1.1 Kinematics\n1.2 Dynamics\n1.2.1 Newton laws\n2 Waves\n2.1 Sound')
    expect(r.items.map((i) => [i.title, i.level, i.number, i.parent])).toEqual([
      ['Mechanics', 1, '1', undefined], ['Kinematics', 2, '1.1', 0], ['Dynamics', 2, '1.2', 0], ['Newton laws', 3, '1.2.1', 2], ['Waves', 1, '2', undefined], ['Sound', 2, '2.1', 4],
    ])
  })
  it('reads roman, letter and indented bullets', () => {
    const r = splitTopics('I. Foundations\n   A. Axioms\n   B. Proofs\nII. Analysis')
    expect(r.items.map((i) => i.level)).toEqual([1, 2, 2, 1])
    const b = splitTopics('- Cells\n  - Membrane\n  - Nucleus\n- Genetics')
    expect(b.items.map((i) => [i.title, i.level, i.parent])).toEqual([['Cells', 1, undefined], ['Membrane', 2, 0], ['Nucleus', 2, 0], ['Genetics', 1, undefined]])
    expect(splitTopics('1. Atoms\n  a) Nuclei\n  b) Electrons\n2. Bonds').items.map((i) => i.level)).toEqual([1, 2, 2, 1])
  })
  it('does not read a date as a number', () => {
    expect(splitTopics('06.11.2025 Timetabling\n13.11.2025 Capacity').items.map((i) => [i.title, i.number])).toEqual([['Timetabling', undefined], ['Capacity', undefined]])
  })
})
