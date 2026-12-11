import { describe, expect, it } from 'vitest'
import { provenanceOf, unlocksOf, whyInCourse } from './about.ts'

const cs = [{ id: 'a', title: 'Speed', prereqs: [] }, { id: 'b', title: 'Acceleration', prereqs: ['a'] }, { id: 'c', title: 'Force', prereqs: ['a', 'b'] }, { id: 'd', title: 'Energy', prereqs: ['a'] }, { id: 'e', title: 'Power', prereqs: ['a'] }]
describe('why it is in this course', () => {
  it('lists what it unlocks, from the graph', () => {
    expect(unlocksOf('a', cs)).toEqual(['Acceleration', 'Force', 'Energy', 'Power'])
    expect(whyInCourse('b', cs)).toBe('It unlocks Force.')
    expect(whyInCourse('a', cs, 'pass the exam')).toContain('and 1 more')
    expect(whyInCourse('a', cs, 'pass the exam')).toContain('pass the exam')
  })
  it('falls back to the goal, then to what it builds on', () => {
    expect(whyInCourse('c', cs, 'build a robot')).toBe('It is part of your goal: build a robot.')
    expect(whyInCourse('c', cs, 'understand')).toContain('builds on Speed and Acceleration')
    expect(whyInCourse('zz', [], undefined)).toBe('It is part of the course path.')
  })
})
describe('where it came from', () => {
  it('names pages, web pages with dates, or the AI', () => {
    expect(provenanceOf({}).kind).toBe('ai')
    expect(provenanceOf({ grounding: [{ title: 't', url: 'https://x' }] }).text).toBe('Wikipedia pages')
    const w = provenanceOf({ web: [{ title: 't', url: 'https://x', fetched: '2026-01-02' }] })
    expect(w.kind).toBe('web')
    expect(w.links[0].fetched).toBe('2026-01-02')
  })
})
