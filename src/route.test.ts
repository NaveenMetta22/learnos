import { expect, it } from 'vitest'
import { pageNotFound, resolveView, resumeTarget, unknownHash, unknownPath } from './route.ts'
import { friendly, reportText } from './crash.ts'

const courses = [{ id: 'c1', subject: 'Maths', concepts: [{ id: 'k1' }] }, { id: 'c2', subject: 'Art', field: 'Design', concepts: [] }]

it('knows which paths and hashes belong to the app', () => {
  expect(unknownPath('/')).toBe(false)
  expect(unknownPath('/index.html')).toBe(false)
  expect(unknownPath('/nope')).toBe(true)
  for (const h of ['', '#', '#/', '#/log', '#/privacy', '#/shared', '#top']) expect(unknownHash(h)).toBe(false)
  expect(unknownHash('#/whatever')).toBe(true)
  expect(pageNotFound('/', '#/log')).toBe(false)
  expect(pageNotFound('/x', '')).toBe(true)
  expect(pageNotFound('/', '#/x')).toBe(true)
})
it('resolves views against the courses that exist', () => {
  expect(resolveView({ name: 'home' }, courses)).toEqual({ ok: true })
  expect(resolveView({ name: 'card', courseId: 'c1', conceptId: 'k1' }, courses)).toEqual({ ok: true })
  expect(resolveView({ name: 'card', courseId: 'c1', conceptId: 'gone' }, courses)).toEqual({ ok: false, courseId: 'c1' })
  expect(resolveView({ name: 'course', courseId: 'zz' }, courses)).toEqual({ ok: false })
  expect(resolveView({ name: 'field', field: 'Design' }, courses)).toEqual({ ok: true })
  expect(resolveView({ name: 'field', field: 'Nope' }, courses)).toEqual({ ok: false })
})
it('resume falls back to null for stale entries', () => {
  expect(resumeTarget(undefined, courses)).toBeNull()
  expect(resumeTarget({ courseId: 'zz' }, courses)).toBeNull()
  expect(resumeTarget({ courseId: 'c1', conceptId: 'k1' }, courses)).toEqual({ name: 'card', courseId: 'c1', conceptId: 'k1' })
})
it('bug report text has only message, version, view and browser', () => {
  const t = reportText(new Error('boom'), 'card', 'UA/1', '1.2.3')
  expect(t).toBe('learnos bug report\nError: boom\nVersion: 1.2.3\nView: card\nBrowser: UA/1')
  expect(reportText('x'.repeat(1000), 'home', 'u', 'v').length).toBeLessThan(400)
})
it('shows a raw error only when it is a coded ApiError-style message', () => {
  expect(friendly(new Error('TypeError: x is undefined at App.tsx:12'))).not.toMatch(/undefined/)
  expect(friendly(Object.assign(new Error('You are offline.'), { code: 'OFFLINE' }))).toBe('You are offline.')
})
