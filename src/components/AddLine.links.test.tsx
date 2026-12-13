// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Course } from '../types.ts'

const readUrl = vi.fn()
const getOutline = vi.fn(), findSyllabus = vi.fn(), readSyllabus = vi.fn()
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getOutline: (...a: unknown[]) => getOutline(...a), findSyllabus: (...a: unknown[]) => findSyllabus(...a), readSyllabus: (...a: unknown[]) => readSyllabus(...a), readUrl: (...a: unknown[]) => readUrl(...a) }))
vi.mock('../engine/compact.ts', () => ({ compactForPlan: async (files: File[]) => ({ text: `text of ${files.map((f) => f.name).join(',')}`, note: '', modules: [] }) }))
const { default: AddLine } = await import('./AddLine.tsx')
const WIRE = { institution: '', code: '', name: 'X', topics: ['a'], subtopics: [], outcomes: [], examFormat: '', examDates: [], excerpt: '' }
beforeEach(() => { getOutline.mockReset(); findSyllabus.mockReset(); readSyllabus.mockReset().mockResolvedValue({ syllabus: WIRE, pages: [], read: true, level: '' }) })
afterEach(cleanup)
const course = { id: 'c1', title: 'Signals', subject: 'Signals', concepts: [] } as unknown as Course
const LONG = 'https://example.org/course/' + 'a'.repeat(900)

describe('links and files', () => {
  it('a long link is kept whole (up to 2000 characters) in the course-link flow', async () => {
    render(<AddLine courses={[]} onNewCourse={vi.fn()} onAddToCourse={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('What do you want to learn?'), { target: { value: LONG } })
    fireEvent.click(screen.getByText('Start'))
    await waitFor(() => expect(readSyllabus).toHaveBeenCalled())
    expect(readSyllabus.mock.calls[0][0].link).toBe(LONG)
    expect(readSyllabus.mock.calls[0][1]).toEqual([LONG])
  })
  it('inside a course a pasted link is a source (course-link flow), not a topic title', async () => {
    const onAdd = vi.fn()
    render(<AddLine courses={[]} target={course} onNewCourse={vi.fn()} onAddToCourse={onAdd} />)
    fireEvent.change(screen.getByLabelText('What did you learn today?'), { target: { value: LONG } })
    fireEvent.click(screen.getByText('Add to course'))
    await waitFor(() => expect(readSyllabus).toHaveBeenCalled())
    expect(onAdd).not.toHaveBeenCalled()
  })
  it('inside a course a dropped file is not opened by the browser: it goes to the file flow', async () => {
    const onAdd = vi.fn()
    const { container } = render(<AddLine courses={[]} target={course} onNewCourse={vi.fn()} onAddToCourse={onAdd} />)
    const form = container.querySelector('form')!
    const over = createEvent.dragOver(form, { dataTransfer: { types: ['Files'] } })
    fireEvent(form, over)
    expect(over.defaultPrevented).toBe(true)
    const drop = createEvent.drop(form, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'h.pdf')] } })
    fireEvent(form, drop)
    expect(drop.defaultPrevented).toBe(true)
    await waitFor(() => expect(readSyllabus).toHaveBeenCalled())
    expect(onAdd).not.toHaveBeenCalled()
  })
  it('in a course with compare wired, a link is read and opened in compare, no second course', async () => {
    readUrl.mockReset().mockResolvedValue({ text: 'Week 1 Fourier\nWeek 2 Laplace' })
    const onCmp = vi.fn()
    render(<AddLine courses={[]} target={course} onNewCourse={vi.fn()} onAddToCourse={vi.fn()} onCompareText={onCmp} />)
    fireEvent.change(screen.getByLabelText('What did you learn today?'), { target: { value: LONG } })
    fireEvent.click(screen.getByText('Add to course'))
    await waitFor(() => expect(onCmp).toHaveBeenCalledWith(course, 'Week 1 Fourier\nWeek 2 Laplace'))
    expect(readUrl).toHaveBeenCalledWith(LONG)
    expect(readSyllabus).not.toHaveBeenCalled()
  })
  it('in a course a dropped file opens compare with its outline text', async () => {
    const onCmp = vi.fn()
    const { container } = render(<AddLine courses={[]} target={course} onNewCourse={vi.fn()} onAddToCourse={vi.fn()} onCompareText={onCmp} />)
    fireEvent(container.querySelector('form')!, createEvent.drop(container.querySelector('form')!, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'h.pdf')] } }))
    await waitFor(() => expect(onCmp).toHaveBeenCalledWith(course, 'text of h.pdf'))
    expect(readSyllabus).not.toHaveBeenCalled()
  })
  it('in a course a failed link read shows a short error', async () => {
    readUrl.mockReset().mockRejectedValue(new Error('Could not read that page.'))
    const onCmp = vi.fn()
    render(<AddLine courses={[]} target={course} onNewCourse={vi.fn()} onAddToCourse={vi.fn()} onCompareText={onCmp} />)
    fireEvent.change(screen.getByLabelText('What did you learn today?'), { target: { value: LONG } })
    fireEvent.click(screen.getByText('Add to course'))
    expect(await screen.findByText('Could not read that page.')).toBeTruthy()
    expect(onCmp).not.toHaveBeenCalled()
  })
})
