import { describe, expect, it } from 'vitest'
import { courseQueries, findCoursePages } from './course.ts'
import { NOW } from './fx.ts'

const page = (title: string, text: string) => async (url: string) => ({ url, title, text })
describe('findCoursePages', () => {
  it('builds queries from institution/code and topic', () => {
    expect(courseQueries({ institution: 'Example University', code: 'PHYS201', title: 'Thermodynamics' })).toEqual(['Example University PHYS201 module handbook', 'Thermodynamics syllabus learning outcomes'])
    expect(courseQueries({ topic: 'Statistics' })).toEqual(['Statistics syllabus learning outcomes'])
  })
  it('returns unconfirmed candidates for pages that look like the course; skips others and failures', async () => {
    const seen: string[] = []
    const out = await findCoursePages({ institution: 'Example University', code: 'PHYS201', title: 'Thermodynamics' }, {
      now: () => NOW,
      search: async (q) => { seen.push(q); return [{ title: 'PHYS201', url: 'https://example.edu/phys201', snippet: '' }, { title: 'Other', url: 'https://example.edu/cooking', snippet: '' }, { title: 'http', url: 'http://example.edu/x', snippet: '' }, { title: 'bad', url: 'https://example.edu/fail', snippet: '' }] },
      read: async (u) => {
        if (u.endsWith('fail')) throw new Error('robots')
        return u.endsWith('phys201') ? page('PHYS201 Thermodynamics', 'Module handbook. Learning outcomes: explain entropy and heat engines in thermodynamics. Assessment by exam.')(u) : page('Cooking', 'Learning outcomes: bake bread.')(u)
      },
    })
    expect(seen).toHaveLength(2)
    expect(out).toHaveLength(1)
    expect(out[0].confirmed).toBe(false)
    expect(out[0].source).toMatchObject({ kind: 'course-page', provider: 'web', licence: { code: 'unknown' }, url: 'https://example.edu/phys201' })
    expect(out[0].source.extract).toContain('Learning outcomes')
  })
  it('search failure gives nothing, not a throw', async () => {
    expect(await findCoursePages({ title: 'X' }, { search: async () => { throw new Error('key') }, read: async () => { throw new Error() } })).toEqual([])
  })
})
