import { describe, expect, it } from 'vitest'
import { addReport, type Report } from './reports.ts'

const mk = (i: number, text = 'x'): Report => ({ id: String(i), conceptId: 'c', courseTitle: 't', conceptTitle: 'k', part: 'Explanation', text, promptVersion: 'p2', model: 'm', at: i })

describe('addReport', () => {
  it('adds', () => { expect(addReport([], mk(1))).toHaveLength(1) })
  it('caps at 200, dropping the oldest', () => {
    let l: Report[] = []
    for (let i = 0; i < 205; i++) l = addReport(l, mk(i))
    expect(l).toHaveLength(200)
    expect(l[0].id).toBe('5')
  })
  it('clips text to 500', () => { expect(addReport([], mk(1, 'a'.repeat(900)))[0].text).toHaveLength(500) })
})
