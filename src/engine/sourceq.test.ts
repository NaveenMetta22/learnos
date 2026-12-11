import { describe, expect, it } from 'vitest'
import { buildSourceQuery, pickTopics, subjectWords } from './sourceq.ts'

describe('source query', () => {
  it('adds the subject to the concept term', () => {
    expect(buildSourceQuery('Introduction to Variables', 'Class 7 Algebra', 'Mathematics')).toBe('Introduction to Variables algebra mathematics')
    expect(buildSourceQuery('Algebra', 'Class 7 Algebra')).toBe('Algebra')
  })
  it('drops a page from another field', () => {
    const w = subjectWords('Class 7 Algebra', 'Mathematics')
    const t = [{ title: 'Environment variable', extract: 'In computing, an environment variable is a dynamic value.' }, { title: 'Variable (mathematics)', extract: 'In mathematics, a variable is a symbol.' }]
    expect(pickTopics(t, w).map((x) => x.title)).toEqual(['Variable (mathematics)'])
    expect(pickTopics(t, [])).toHaveLength(2)
  })
})
