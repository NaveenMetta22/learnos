// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import axe from 'axe-core'
import type { Course, Evidence } from '../types.ts'

let out: string[] = []
const putCourse = vi.fn(async (_c: Course) => {})
const getOutline = vi.fn()
vi.mock('../db.ts', () => ({ listPacks: async () => [], putCourse: (c: Course) => putCourse(c), db: { meta: { bulkGet: async (keys: string[]) => keys.map((k) => (out.includes(k.slice(8)) ? { value: true } : undefined)) } } }))
vi.mock('../api.ts', () => ({ getOutline: (...a: unknown[]) => getOutline(...a) }))
import RebuildPlan from './RebuildPlan.tsx'
import { rebuildLesson, staleLesson } from '../rebuild.ts'
import { forgetCleared, rememberCleared } from '../engine/complete.ts'
import Contents from './Contents.tsx'

const k = (id: string, title: string) => ({ id, title, oneLine: '', prereqs: [] as string[] })
const course = { id: 'c1', title: 'Old', subject: 'S', query: 'algebra', intent: { level: 'x' }, depth: 'basic', examDate: '2030-01-01', addedFromClass: {}, concepts: [k('c1.a', 'Alpha'), k('c1.b', 'Beta')] } as unknown as Course
const evidence: Evidence[] = []

beforeEach(() => { out = []; putCourse.mockClear(); getOutline.mockReset() })
afterEach(cleanup)
const openIt = () => fireEvent.click(screen.getByRole('button', { name: 'Rebuild this course' }))
const go = () => fireEvent.click(screen.getByRole('button', { name: 'Re-plan course' }))

describe('RebuildPlan', () => {
  it('shows the prefilled question and the explanation, and is accessible', async () => {
    render(<RebuildPlan course={course} evidence={[]} onChanged={() => {}} />)
    openIt()
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('algebra')
    const t = document.body.textContent!
    expect(t).toContain('Change anything: more maths, a different country, a new exam board.')
    expect(t).toContain('This re-plans the whole course with your AI key (1 plan request). Everything you have passed stays passed. Lessons are rewritten when you next open them; old versions stay under Versions. You can undo.')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect((await axe.run(document.body as HTMLElement)).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
  })
  it('a double submit sends one request', async () => {
    getOutline.mockImplementation(() => new Promise(() => {}))
    render(<RebuildPlan course={course} evidence={[]} onChanged={() => {}} />)
    openIt(); const f = screen.getByRole('textbox').closest('form')!; fireEvent.submit(f); fireEvent.submit(f)
    await waitFor(() => expect(getOutline).toHaveBeenCalled()); await new Promise((r) => setTimeout(r, 20)); expect(getOutline).toHaveBeenCalledTimes(1)
  })
  it('a clarify or an error changes nothing', async () => {
    const changed = vi.fn()
    render(<RebuildPlan course={course} evidence={[]} onChanged={changed} />)
    openIt()
    getOutline.mockResolvedValueOnce({ ok: false, clarify: 'Which exam board?', options: [], concepts: [], title: '' })
    go()
    expect((await screen.findByRole('alert')).textContent).toContain('Which exam board?')
    getOutline.mockRejectedValueOnce(Object.assign(new Error('Out of quota'), { code: 'RATE' }))
    go()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Out of quota'))
    expect(putCourse).not.toHaveBeenCalled(); expect(changed).not.toHaveBeenCalled()
  })
  it('success keeps matched ids, appends passed-but-dropped concepts as earlier, and writes once', async () => {
    const changed = vi.fn()
    out = ['c1.a']
    getOutline.mockResolvedValueOnce({ ok: true, clarify: null, options: [], title: 'New', intent: { level: 'y' }, concepts: [{ ...k('c1.z', 'Gamma'), was: 'c1.b' }] })
    render(<RebuildPlan course={course} evidence={evidence} onChanged={changed} />)
    openIt()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'algebra and more maths' } })
    go()
    await waitFor(() => expect(changed).toHaveBeenCalled())
    expect(getOutline.mock.calls[0][3]).toEqual([{ id: 'c1.a', title: 'Alpha', status: 'passed' }, { id: 'c1.b', title: 'Beta', status: 'new' }])
    expect(putCourse).toHaveBeenCalledTimes(1)
    const n = putCourse.mock.calls[0][0]
    expect(n.concepts.map((c) => [c.id, !!c.earlier])).toEqual([['c1.b', false], ['c1.a', true]])
    expect(n.query).toBe('algebra and more maths'); expect(n.title).toBe('New'); expect(n.examDate).toBe('2030-01-01'); expect(n.depth).toBe('basic')
    expect(n.previous?.query).toBe('algebra'); expect(n.previous?.concepts).toEqual(course.concepts); expect(n.rebuiltAt).toBeGreaterThan(0)
  })
  it('keeps a cleared-flag concept and a started one even when the new plan drops and renames everything', async () => {
    const changed = vi.fn()
    rememberCleared('c1.a')
    const ev = [{ id: 1, conceptId: 'c1.b', itemId: 'i', correct: false, source: 'lesson' }] as unknown as Evidence[]
    getOutline.mockResolvedValueOnce({ ok: true, clarify: null, options: [], title: 'New', intent: { level: 'y' }, concepts: [k('c1.z', 'Gamma')] })
    render(<RebuildPlan course={course} evidence={ev} onChanged={changed} />)
    openIt(); go()
    await waitFor(() => expect(changed).toHaveBeenCalled())
    forgetCleared('c1.a')
    expect(putCourse.mock.calls[0][0].concepts.map((c) => [c.id, !!c.earlier])).toEqual([['c1.r1z', false], ['c1.a', true], ['c1.b', true]])
  })
  it('Cancel while the request runs ignores its result and gives focus back', async () => {
    let res: (v: unknown) => void = () => {}
    getOutline.mockImplementation(() => new Promise((r) => { res = r }))
    const changed = vi.fn()
    render(<RebuildPlan course={course} evidence={[]} onChanged={changed} />)
    openIt(); go()
    await waitFor(() => expect(getOutline).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    res({ ok: true, clarify: null, options: [], title: 'New', intent: { level: 'y' }, concepts: [k('c1.z', 'Gamma')] })
    await new Promise((r) => setTimeout(r, 20))
    expect(putCourse).not.toHaveBeenCalled(); expect(changed).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rebuild this course' }))
  })
  it('undo restores title and level, and keeps started new-plan concepts as earlier', async () => {
    const changed = vi.fn()
    const re = { ...course, title: 'New', intent: { level: 'y' }, concepts: [k('c1.q', 'Q'), k('c1.r', 'R')], rebuiltAt: 5, previous: { at: 5, query: 'algebra', title: 'Old', intent: { level: 'x' }, concepts: course.concepts } } as unknown as Course
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<RebuildPlan course={re} evidence={[{ id: 1, conceptId: 'c1.q', itemId: 'i', correct: true, source: 'lesson' } as unknown as Evidence]} onChanged={changed} />)
    fireEvent.click(screen.getByRole('button', { name: 'Undo rebuild' }))
    await waitFor(() => expect(changed).toHaveBeenCalled())
    const n = putCourse.mock.calls[0][0]
    expect(n.title).toBe('Old'); expect(n.intent).toEqual({ level: 'x' })
    expect(n.concepts.map((c) => [c.id, !!c.earlier])).toEqual([['c1.a', false], ['c1.b', false], ['c1.q', true]])
  })
  it('undo restores the earlier plan and clears the marks', async () => {
    const changed = vi.fn()
    const re = { ...course, query: 'new', concepts: [k('c1.q', 'Q')], rebuiltAt: 5, previous: { at: 5, query: 'algebra', concepts: course.concepts } } as Course
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<RebuildPlan course={re} evidence={[]} onChanged={changed} />)
    fireEvent.click(screen.getByRole('button', { name: 'Undo rebuild' }))
    await waitFor(() => expect(changed).toHaveBeenCalled())
    const n = putCourse.mock.calls[0][0]
    expect(n.query).toBe('algebra'); expect(n.concepts).toEqual(course.concepts); expect(n.previous).toBeUndefined(); expect(n.rebuiltAt).toBeUndefined()
  })
})

describe('stale lessons', () => {
  const pack = (at?: number) => ({ id: 'c1.a', title: 'A', context: '', needsFirst: [], rungs: [{ rung: 0, explanation: 'old', items: [] }], misconceptions: [], wonder: '', readNext: [], ...(at ? { meta: { at } } : {}) }) as any
  it('is stale when written before the rebuild or with no time, never for earlier concepts', () => {
    expect(staleLesson({ rebuiltAt: 10 }, {}, pack(5))).toBe(true)
    expect(staleLesson({ rebuiltAt: 10 }, {}, pack())).toBe(true)
    expect(staleLesson({ rebuiltAt: 10 }, {}, pack(11))).toBe(false)
    expect(staleLesson({}, {}, pack(5))).toBe(false)
    expect(staleLesson({ rebuiltAt: 10 }, { earlier: true }, pack(5))).toBe(false)
    expect(staleLesson({ rebuiltAt: 10 }, {}, pack(5), 10)).toBe(false) // already failed for this re-plan
    expect(staleLesson({ rebuiltAt: 10 }, {}, pack(5), 7)).toBe(true) // failed for an older re-plan
  })
  it('a failed rewrite puts the old lesson back and rethrows', async () => {
    const old = pack(5)
    const restore = vi.fn(async () => {})
    await expect(rebuildLesson({ id: 'c1.a', old, evidence: [], getTeach: async () => ({ versions: [], beliefs: [] }) as any, putTeach: () => {}, drop: async () => {}, write: async () => { throw new Error('down') }, restore, read: async () => null })).rejects.toThrow('down')
    expect(restore).toHaveBeenCalledWith(old)
  })
})

describe('Contents', () => {
  it('lists earlier concepts under their own heading after the main list', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} })
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as any
    const c = { ...course, concepts: [k('c1.b', 'Beta'), { ...k('c1.a', 'Alpha'), earlier: true }] } as Course
    render(<Contents course={c} evidence={[]} demo={false} onOpen={() => {}} onCourse={() => {}} onBook={() => {}} />)
    const h = screen.getByRole('heading', { name: 'From your earlier version' })
    expect(h).toBeTruthy()
    const list = screen.getByRole('list', { name: 'From your earlier version' })
    expect(list.textContent).toContain('Alpha')
    expect(document.querySelector('ol.track')!.textContent).not.toContain('Alpha')
  })
})
