import { describe, expect, it } from 'vitest'
import { isList, missingTopics, splitTopics } from './topics.ts'

describe('splitTopics', () => {
  it('splits lines and drops dates and admin lines', () => {
    const t = '06.11.2025 Basics – Infrastructure & Capacity\n27.11.2025 Timetabling\n08.01.2026 Backup\n22.01.2026 Exercise 1 – Queuing'
    expect(splitTopics(t)).toEqual(['Basics – Infrastructure & Capacity', 'Timetabling', 'Exercise 1 – Queuing'])
  })
  it('splits one line of dated topics', () => {
    expect(splitTopics('Introduction to ATP, ATP Systems Indusi I60 and I60R  05.05.26 ATP System PZB 90  12.05.26 ATP System LZB  19.05.26 ETCS I')).toEqual(['Introduction to ATP, ATP Systems Indusi I60 and I60R', 'ATP System PZB 90', 'ATP System LZB', 'ETCS I'])
  })
  it('splits commas, semicolons, bullets and numbers', () => {
    expect(splitTopics('Limits, Derivatives, Integrals, Series')).toHaveLength(4)
    expect(splitTopics('Vectors; Matrices; Eigenvalues')).toHaveLength(3)
    expect(splitTopics('- Fractions\n- Decimals\n- Ratios')).toEqual(['Fractions', 'Decimals', 'Ratios'])
    expect(splitTopics('1. Atoms\n2) Bonds\n3. Reactions')).toEqual(['Atoms', 'Bonds', 'Reactions'])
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
