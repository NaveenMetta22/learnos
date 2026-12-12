// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Outline } from '../types.ts'

const getOutline = vi.fn(), findSyllabus = vi.fn(), readSyllabus = vi.fn()
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getOutline: (...a: unknown[]) => getOutline(...a), findSyllabus: (...a: unknown[]) => findSyllabus(...a), readSyllabus: (...a: unknown[]) => readSyllabus(...a) }))
vi.mock('../engine/compact.ts', () => ({ compactForPlan: async (files: File[]) => ({ text: `text of ${files.map((f) => f.name).join(',')}`, note: '' }) }))
const { default: AddLine } = await import('./AddLine.tsx')

const WIRE = { institution: 'Uni', code: 'X1', name: 'Signals', topics: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'], subtopics: [], outcomes: Array.from({ length: 12 }, (_, i) => ({ id: `LO${i + 1}`, text: `o${i}` })), examFormat: 'written exam', examDates: ['2027-02-14'], excerpt: '' }
const OUT = (over: Partial<Outline> = {}): Outline => ({ ok: true, clarify: null, options: [], title: 'T', intent: { level: 'l', stage: 'undergrad', subject: 'S', region: 'general', topic: 't', goal: 'g' }, concepts: [{ id: 'c.c1', title: 'A', oneLine: '', prereqs: [] }], ...over })
beforeEach(() => { getOutline.mockReset(); findSyllabus.mockReset().mockResolvedValue({ searched: false, candidates: [] }); readSyllabus.mockReset().mockResolvedValue({ syllabus: WIRE, pages: [], read: true, level: 'first year' }) })
afterEach(cleanup)
const open = () => { const onNewCourse = vi.fn(); render(<AddLine courses={[]} onNewCourse={onNewCourse} onAddToCourse={vi.fn()} />); fireEvent.click(screen.getByText('This is for a course')); return onNewCourse }

describe('course intake: one box', () => {
  it('shows one box, files and an optional exam date, and none of the old fields', () => {
    open()
    expect(screen.getByLabelText(/Course name, a link to the course page, or drop files/)).toBeTruthy()
    expect(screen.getByLabelText(/Exam date \(optional\)/)).toBeTruthy()
    for (const w of [/institution|university or school/i, /module code|course code/i, /learning outcomes/i, /topics and subtopics/i, /books/i]) expect(screen.queryByLabelText(w)).toBeNull()
  })
  it('a file is read, a compact review card shows what was found, and planning never asks for the topic list again', async () => {
    const onNew = open()
    fireEvent.change(screen.getByLabelText('Add files'), { target: { files: [new File(['x'], 'handbook.pdf', { type: 'application/pdf' })] } })
    fireEvent.change(screen.getByLabelText(/Exam date/), { target: { value: '2027-02-14' } })
    fireEvent.click(screen.getByText('Read my course'))
    await screen.findByText(/9 topics, 12 outcomes, written exam, exam 2027-02-14/)
    expect(findSyllabus).not.toHaveBeenCalled() // files given: no web search
    expect(readSyllabus.mock.calls[0][0].excerpt).toBe('text of handbook.pdf')
    expect(readSyllabus.mock.calls[0][0].examDates).toEqual(['2027-02-14'])
    expect(screen.queryByText(/topics, one per line/i)).toBeNull() // Edit is optional
    getOutline.mockResolvedValue(OUT({ syllabus: undefined }))
    fireEvent.click(screen.getByText('Plan it'))
    await waitFor(() => expect(onNew).toHaveBeenCalled())
    expect(getOutline.mock.calls[0][4].syllabus.topics).toHaveLength(9)
    expect(getOutline.mock.calls[0][0]).toContain('first year')
  })
  it('a link skips the web search and is the only page sent', async () => {
    open()
    fireEvent.change(screen.getByLabelText(/Course name, a link/), { target: { value: 'https://uni.example/course/x1' } })
    fireEvent.click(screen.getByText('Read my course'))
    await screen.findByText(/Found:/)
    expect(findSyllabus).not.toHaveBeenCalled()
    expect(readSyllabus.mock.calls[0][1]).toEqual(['https://uni.example/course/x1'])
  })
  it('a name only searches; pages found are never used unless ticked', async () => {
    findSyllabus.mockResolvedValue({ searched: true, candidates: [{ title: 'Page A', url: 'https://a.example/x', host: 'a.example', snippet: 's' }, { title: 'Page B', url: 'https://b.example/y', host: 'b.example', snippet: 's' }] })
    open()
    fireEvent.change(screen.getByLabelText(/Course name, a link/), { target: { value: 'Signals' } })
    fireEvent.click(screen.getByText('Read my course'))
    await screen.findByText('Are any of these your course?')
    fireEvent.click(screen.getByText('Continue without them'))
    await screen.findByText(/Found:/)
    expect(readSyllabus.mock.calls[0][1]).toEqual([]) // nothing ticked: nothing sent
    cleanup(); readSyllabus.mockClear()
    open()
    fireEvent.change(screen.getByLabelText(/Course name, a link/), { target: { value: 'Signals' } })
    fireEvent.click(screen.getByText('Read my course'))
    await screen.findByText('Are any of these your course?')
    fireEvent.click(screen.getByLabelText(/Page B/))
    fireEvent.click(screen.getByText('Use the ticked pages'))
    await screen.findByText(/Found:/)
    expect(readSyllabus.mock.calls[0][1]).toEqual(['https://b.example/y'])
  })
})

describe('ask instead of guess in the add line', () => {
  const ask = { id: 'which-module', ask: 'Which module?', why: 'The handbook lists two.', options: ['Module A', 'Module B'], freeText: false, step: 'outline' as const, source: 'model' as const, blocking: true }
  it('a blocking ask opens a dialog before the plan; "Not sure" re-plans with the answer fenced server-side and records an assumption', async () => {
    getOutline.mockResolvedValueOnce({ ...OUT({ concepts: [] }), ok: false, clarify: 'Which module?', asks: [ask] })
    getOutline.mockResolvedValueOnce(OUT({ assumed: [{ id: 'which-module', choice: 'Module A' }] }))
    const onNew = open()
    fireEvent.change(screen.getByLabelText(/Course name, a link/), { target: { value: 'https://uni.example/h' } })
    fireEvent.click(screen.getByText('Read my course'))
    fireEvent.click(await screen.findByText('Plan it'))
    await screen.findByText('Which module?')
    expect(onNew).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('Not sure, use your best judgement'))
    fireEvent.click(screen.getByText('Continue'))
    await waitFor(() => expect(onNew).toHaveBeenCalled())
    expect(getOutline.mock.calls[1][4].answers).toEqual({ 'which-module': '__best__' })
    const extra = onNew.mock.calls[0][3]
    expect(extra.clarifications[0]).toMatchObject({ askId: 'which-module', assumed: true, answer: 'Module A' })
  })
})

describe('course intake: the main box', () => {
  const main = () => { const onNewCourse = vi.fn(); render(<AddLine courses={[]} onNewCourse={onNewCourse} onAddToCourse={vi.fn()} starters />); return onNewCourse }
  it('a link typed in the main box goes to the course-link flow, not the topic planner', async () => {
    main()
    fireEvent.change(screen.getByLabelText('What do you want to learn?'), { target: { value: 'https://uni.example/course/x1' } })
    fireEvent.click(screen.getByText('Start'))
    await screen.findByText(/Found:/)
    expect(readSyllabus.mock.calls[0][1]).toEqual(['https://uni.example/course/x1'])
    expect(getOutline).not.toHaveBeenCalled()
  })
  it('files attached to the main box are read as a course', async () => {
    main()
    fireEvent.change(screen.getByLabelText('Attach course files'), { target: { files: [new File(['x'], 'handbook.pdf', { type: 'application/pdf' })] } })
    await screen.findByText(/Found:/)
    expect(readSyllabus.mock.calls[0][0].excerpt).toBe('text of handbook.pdf')
    expect(findSyllabus).not.toHaveBeenCalled()
  })
  it('typed text stays the topic flow', async () => {
    const onNew = main()
    getOutline.mockResolvedValue(OUT())
    fireEvent.change(screen.getByLabelText('What do you want to learn?'), { target: { value: 'photosynthesis in leaves' } })
    fireEvent.click(screen.getByText('Start'))
    await waitFor(() => expect(onNew).toHaveBeenCalled())
    expect(readSyllabus).not.toHaveBeenCalled()
  })
})

describe('typed line asks', () => {
  const type = (v: string) => fireEvent.change(document.getElementById('addq')!, { target: { value: v } })
  const go = async (v: string) => { getOutline.mockResolvedValue(OUT()); const onNew = vi.fn(); render(<AddLine courses={[]} onNewCourse={onNew} onAddToCourse={vi.fn()} />); type(v); fireEvent.keyDown(document.getElementById('addq')!, { key: 'Enter' }); await waitFor(() => expect(onNew).toHaveBeenCalled()); return (onNew.mock.calls[0][1].asks ?? []).map((a: { id: string }) => a.id) }
  it('asks the level for a plain line when unknown, not when known', async () => {
    expect(await go('calculus')).toEqual(['which-level']); cleanup()
    expect(await go('calculus, first year')).toEqual([])
  })
  it('exam mode with no date also asks the date', async () => {
    getOutline.mockResolvedValue(OUT()); const onNew = vi.fn()
    render(<AddLine courses={[]} onNewCourse={onNew} onAddToCourse={vi.fn()} starters />)
    fireEvent.click(screen.getByText('Prepare for an exam')); type('physics final')
    fireEvent.keyDown(document.getElementById('addq')!, { key: 'Enter' })
    await waitFor(() => expect(onNew).toHaveBeenCalled())
    expect(onNew.mock.calls[0][1].asks.map((a: { id: string }) => a.id)).toEqual(['which-level', 'exam-date'])
  })
})
