// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import Contents from './components/Contents.tsx'
import { Assumptions } from './components/CheckThese.tsx'
import { cleanAsks } from './api.ts'
import { pendingAsksOf } from './resume.ts'
import { unmetPrereqs, DEFAULT_CONFIG, DEMO_CONFIG } from './engine/depth.ts'
import { outcomeRows } from './engine/outcomes.ts'
import { toClarifications, answersOf, toStored, toWire } from './engine/syllabusmap.ts'
import { apiHeaders, keyHeaders, saveRoutePrefs } from './keys.ts'
import type { Course, Evidence } from './types.ts'

const mem = new Map<string, string>()
beforeEach(() => {
  mem.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  window.matchMedia = ((() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as any)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const k = (id: string, extra: Partial<Course['concepts'][0]> = {}) => ({ id, title: `T ${id}`, oneLine: `about ${id}`, prereqs: [] as string[], ...extra })
const course = (over: Partial<Course> = {}): Course => ({ id: 'c', subject: 'S', query: 'q', title: 'My course', intent: { level: 'l', stage: 'undergrad', subject: 'S', region: 'general', topic: 't', goal: 'g' }, addedFromClass: {}, createdAt: 0, lastActiveAt: 0,
  syllabus: { name: 'X', topics: [{ title: 'a' }], outcomes: [{ id: 'LO1', text: 'Explain a', conceptIds: [] }, { id: 'LO2', text: 'Explain b', conceptIds: [] }], books: [], sources: [] },
  concepts: [k('c.1', { outcomes: ['LO1'] }), k('c.2', { prereqs: ['c.1'], outcomes: ['LO2'], prep: true }), k('c.x', { extra: true, oneLine: 'Related because it shares the maths', prereqs: ['c.1'] })], ...over })
const ev = (id: string): Evidence[] => [0, 1, 2].map((i) => ({ itemId: `${id}.${i}`, conceptId: id, rung: 0, kind: (['core', 'transfer', 'why'] as const)[i], correct: true, hintsUsed: 0, session: 's' + i, at: i * 1e9 }))
const show = (c: Course, evidence: Evidence[] = []) => render(<Contents course={c} evidence={evidence} demo current={undefined} onOpen={() => {}} onCourse={() => {}} onBook={() => {}} />)

describe('Beyond your course', () => {
  it('is listed under its own heading with the why-related line, apart from the course concepts', () => {
    show(course())
    expect(screen.getByRole('heading', { name: 'Beyond your course' })).toBeTruthy()
    const list = screen.getByRole('list', { name: 'Beyond your course' })
    expect(list.textContent).toContain('T c.x')
    expect(list.textContent).toContain('Related because it shares the maths')
    expect(screen.getByRole('navigation').querySelector('.track')!.textContent).not.toContain('T c.x')
  })
  it('does not lock course concepts and is not counted in progress', () => {
    const c = course()
    const without = { ...c, concepts: c.concepts.filter((x) => !x.extra) }
    for (const id of ['c.1', 'c.2']) expect(unmetPrereqs([], c, id, DEFAULT_CONFIG)).toEqual(unmetPrereqs([], without, id, DEFAULT_CONFIG))
    show(c, [...ev('c.1'), ...ev('c.2')])
    expect(screen.getByText('2 of 2 covered')).toBeTruthy() // not "2 of 3"
  })
  it('outcomes are covered from the course concepts only', () => {
    const rows = outcomeRows(course(), ev('c.1'), DEMO_CONFIG)
    expect(rows.map((r) => [r.id, r.covered])).toEqual([['LO1', true], ['LO2', false]])
  })
  it('a course with extras but no description still separates them and does not count them', () => {
    show(course({ syllabus: undefined }))
    expect(screen.getByRole('heading', { name: 'Beyond your course' })).toBeTruthy()
    expect(screen.getByText('0 of 2 covered')).toBeTruthy()
  })
})

describe('assumptions and pending questions', () => {
  it('"Not sure" shows a muted Assumption line with Change; a changed answer is passed on', () => {
    const cl = toClarifications([{ id: 'unit', ask: 'Which unit system?', why: '', freeText: true, step: 'lesson', source: 'model', blocking: false }], { unit: '__best__' }, [{ id: 'unit', choice: 'SI' }])
    expect(cl[0]).toMatchObject({ assumed: true, answer: 'SI' })
    const onChange = vi.fn()
    render(<Assumptions items={cl} notes={['plain tables']} onChange={onChange} />)
    expect(screen.getByText(/Assumption: Which unit system\? SI\./)).toBeTruthy()
    expect(screen.getByText('Assumption: plain tables')).toBeTruthy()
    fireEvent.click(screen.getByText('Change'))
    fireEvent.change(screen.getByLabelText('Which unit system?'), { target: { value: 'imperial' } })
    fireEvent.click(screen.getByText('Save'))
    expect(onChange).toHaveBeenCalledWith(cl[0], 'imperial')
  })
  it('answers go back as ANSWERS: assumptions that were not filled stay "__best__"', () => {
    const cl = toClarifications([{ id: 'a', ask: 'x', why: '', freeText: true, step: 'outline', source: 'model', blocking: false }, { id: 'b', ask: 'y', why: '', freeText: true, step: 'outline', source: 'model', blocking: false }], { a: '__best__', b: 'ten' })
    expect(answersOf(cl)).toEqual({ a: '__best__', b: 'ten' })
  })
  it('pendingAsks survive a reload: they are part of the saved course, and a lesson sees only its own', () => {
    const ask = (id: string, step: 'outline' | 'lesson', conceptId?: string) => ({ id, ask: id, why: '', freeText: true, step, source: 'model' as const, blocking: false, ...(conceptId ? { conceptId } : {}) })
    const saved = JSON.parse(JSON.stringify(course({ pendingAsks: [ask('o1', 'outline'), ask('l1', 'lesson', 'c.1'), ask('l2', 'lesson', 'c.2')] })))
    expect(pendingAsksOf(saved).map((a: any) => a.id)).toEqual(['o1'])
    expect(pendingAsksOf(saved, 'c.1').map((a: any) => a.id)).toEqual(['l1'])
  })
  it('cleanAsks keeps at most 3, safe ids, short text', () => {
    const raw = Array.from({ length: 6 }, (_, i) => ({ id: `q${i}`, ask: 'Q?'.repeat(200), why: 'w', options: ['a', 'b', 'c', 'd', 'e'] }))
    const out = cleanAsks([...raw, { id: 'BAD ID', ask: 'x' }])
    expect(out).toHaveLength(3)
    expect(out[0].ask.length).toBeLessThanOrEqual(140)
    expect(out[0].options).toHaveLength(4)
  })
  it('description round trip keeps topics, outcomes and exam; outcomes map to concepts', () => {
    const w = { institution: 'U', code: 'C1', name: 'N', topics: ['t1'], subtopics: ['s1'], outcomes: [{ id: 'LO1', text: 'o' }], examFormat: 'written', examDates: ['2027-02-14'], excerpt: 'big raw text' }
    const s = toStored(w, [{ id: 'c.1', outcomes: ['LO1'] }], ['https://x.example/p'])
    expect(s.outcomes[0].conceptIds).toEqual(['c.1'])
    expect(s.assessment).toEqual({ format: 'written', date: '2027-02-14' })
    expect(JSON.stringify(s)).not.toContain('big raw text')
    expect(toWire(s)).toMatchObject({ topics: ['t1'], subtopics: ['s1'], examDates: ['2027-02-14'], excerpt: '' })
  })
})

describe('writer / worker headers', () => {
  it('sent only when set (local and hosted key headers)', () => {
    expect(apiHeaders()['x-learnos-writer-provider']).toBeUndefined()
    expect(apiHeaders()['x-learnos-worker-provider']).toBeUndefined()
    saveRoutePrefs({ writer: 'openrouter', worker: '' })
    expect(apiHeaders()['x-learnos-writer-provider']).toBe('openrouter')
    expect(apiHeaders()['x-learnos-worker-provider']).toBeUndefined()
    saveRoutePrefs({ writer: '', worker: 'nvidia' })
    expect(apiHeaders()['x-learnos-writer-provider']).toBeUndefined()
    expect(keyHeaders({ gemini: [], openrouter: null, nvidia: null, custom: null, search: null })['x-learnos-worker-provider']).toBe('nvidia')
  })
})
