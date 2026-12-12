import { describe, expect, it } from 'vitest'
import { groundedShare, keepGrounded, undefinedTerms } from './grounded.ts'

const lesson = 'Friction is a force between surfaces that slows sliding. Rough surfaces make more friction.'
const it_ = (prompt: string, basedOn = 'Why it happens', kind = 'core') => ({ prompt, basedOn, kind })

describe('grounded questions', () => {
  it('scores the share of key words found in the lesson', () => {
    expect(groundedShare('Why do rough surfaces make more friction?', lesson)).toBe(1)
    expect(groundedShare('Which planet orbits closest to the sun?', lesson)).toBe(0)
  })
  it('drops an off-topic item from the 4 asked for, down to 3, never below', () => {
    const good = [1, 2, 3, 4].map(() => it_('How does friction slow sliding surfaces?'))
    const out = keepGrounded([...good, it_('Which planet orbits the sun?'), it_('How does friction slow sliding?', '')], lesson)
    expect(out).toHaveLength(4)
    expect(keepGrounded([...good.slice(0, 3), it_('Which planet orbits the sun?')], lesson)).toHaveLength(3) // exactly 4 asked: the bad one goes
    expect(keepGrounded([...good.slice(0, 2), it_('Which planet orbits the sun?'), it_('Another planet question here?')], lesson)).toHaveLength(3) // floor 3
  })
  it('never empties a rung and spares transfer items', () => {
    expect(keepGrounded([it_('Which planet orbits the sun?'), it_('Another planet question here?')], lesson)).toHaveLength(2)
    expect(keepGrounded([...[1, 2, 3, 4].map(() => it_('friction sliding surfaces')), it_('A new setting entirely: bicycles', 'What it is', 'transfer')], lesson)).toHaveLength(5)
  })
})

describe('undefinedTerms', () => {
  const mos = { prompt: 'You see a schematic symbol with three terminals: gate, drain, source. Which switch is it?', options: ['Diode', 'MOSFET', 'Thyristor', 'BJT'] }
  it('flags the founder case', () => {
    expect(undefinedTerms(mos, 'We use switches named semiconductors.').sort()).toEqual(['BJT', 'Diode', 'MOSFET', 'Thyristor'])
    const four = [mos, mos, mos, mos]
    expect(keepGrounded(four, 'x', 3, 0.34, 'We use switches named semiconductors.')).toHaveLength(0)
  })
  it('keeps taught terms, plurals and case variants, and earlier-rung terms', () => {
    expect(undefinedTerms(mos, 'A MOSFET has a gate. diodes, thyristors and bjts are other parts.')).toEqual([])
    expect(undefinedTerms({ prompt: 'Which circuit is it?' }, 'x')).toEqual([])
    expect(undefinedTerms({ prompt: 'Circuit rules: what does Ohm describe?', terms: ['Ohm'] }, 'x')).toEqual(['Ohm'])
    expect(undefinedTerms({ prompt: 'What does Ohm describe?' }, 'earlier rung: ohm law')).toEqual([])
  })
  it('works for biology and calculus', () => {
    expect(undefinedTerms({ prompt: 'What does Zorbification do to the air?' }, 'Air thins.')).toEqual(['Zorbification'])
    expect(undefinedTerms({ prompt: 'Where does the Krebs cycle run?', options: ['Mitochondria', 'Ribosome'], terms: ['Krebs cycle', 'Ribosome'] }, 'Cells have mitochondria.')).toEqual(['Krebs', 'Krebs cycle', 'Ribosome'])
    expect(undefinedTerms({ prompt: 'Where does it run?', options: ['The Krebs cycle', 'The DNA copy'] }, 'Cells have mitochondria.').sort()).toEqual(['DNA', 'Krebs'])
    expect(undefinedTerms({ prompt: 'What does the derivative of f give?', options: ['Slope', 'Area'], terms: ['Area'] }, 'The derivative is a slope.')).toEqual(['Area'])
    expect(undefinedTerms({ prompt: 'Apply the FTC here?' }, 'The FTC links them.')).toEqual([])
  })
  it('rejects an item whose own terms are untaught', () => {
    expect(undefinedTerms({ prompt: 'why?', terms: ['gate', { term: 'saddle point' }] }, 'a gate')).toEqual(['saddle point'])
  })
  it('does not flag ordinary single-word options', () => {
    expect(undefinedTerms({ prompt: 'What happens to the current?', options: ['Higher', 'Rises', 'Decreases', 'Increases'] }, 'Current flows.')).toEqual([])
    expect(undefinedTerms({ prompt: 'What happens to speed?', options: ['Increase', 'Decrease'] }, 'Speed rises. It increases.')).toEqual([])
    expect(undefinedTerms({ prompt: 'Which is it?', options: ['Slope', 'Area'] }, 'The derivative is a slope.')).toEqual([])
  })
  it('flags a single-word option only for acronym, digit or listed term', () => {
    expect(undefinedTerms({ prompt: 'q?', options: ['Rises', 'B12'] }, 'x')).toEqual(['B12'])
    expect(undefinedTerms({ prompt: 'q?', options: ['Rises', 'DNA'] }, 'x').sort()).toEqual(['DNA', 'Rises']) // beside an acronym it is a list of names
    expect(undefinedTerms({ prompt: 'q?', options: ['Rises'], terms: ['Rises'] }, 'x')).toEqual(['Rises'])
  })
  it('does not flag a person name in a stem', () => {
    expect(undefinedTerms({ prompt: 'How many apples does Priya have after giving Sam two?' }, 'Subtract to find what is left.')).toEqual([])
    expect(undefinedTerms({ prompt: 'Priya has 5 apples. How many remain?', options: ['2', '3'] }, 'x')).toEqual([])
  })
  it('ignores maths segments', () => {
    expect(undefinedTerms({ prompt: 'If $P=VI$ and $V=2$, find $P$?', options: ['$VI$', '$R^2$'] }, 'Power is voltage times current.')).toEqual([])
    expect(undefinedTerms({ prompt: 'Find the derivative of $f(x)=x^2$ at the point?' }, 'The derivative is a slope.')).toEqual([])
    expect(undefinedTerms({ prompt: 'What does VI mean here?' }, 'Power.')).toEqual(['VI'])
  })
  it('stems singular and plural alike', () => {
    expect(undefinedTerms({ prompt: 'q?', options: ['MOSFETs', 'BJT'] }, 'A MOSFET is a bjts cousin.')).toEqual([])
    expect(undefinedTerms({ prompt: 'q?', terms: ['increases'] }, 'We increase it.')).toEqual([])
    expect(undefinedTerms({ prompt: 'q?', terms: ['process'] }, 'Many processes run.')).toEqual([])
  })
})
