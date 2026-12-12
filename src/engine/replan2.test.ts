import { describe, expect, it } from 'vitest'
import { courseMetaKeys } from '../db.ts'
import { unmetPrereqs } from './depth.ts'
import { forgetCleared, rememberTestedOut } from './complete.ts'

describe('re-plan safety', () => {
  const course = { concepts: [{ id: 'a', prereqs: [] }, { id: 'n', prereqs: [] }, { id: 'b', prereqs: ['n'] }] }
  it('a test-out or cleared concept is never locked behind new unpassed prerequisites', () => {
    expect(unmetPrereqs([], course, 'b')).toEqual(['n'])
    rememberTestedOut('b')
    expect(unmetPrereqs([], course, 'b')).toEqual([])
    forgetCleared('b')
  })
  it('deleteCourse removes renewfail keys', () => {
    expect(courseMetaKeys(['renewfail:k.a', 'renewfail:z.q'], 'k', ['k.a'])).toEqual(['renewfail:k.a'])
  })
})
