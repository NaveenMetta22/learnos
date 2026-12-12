// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const getOutline = vi.fn(), findSyllabus = vi.fn(), readSyllabus = vi.fn()
vi.mock('../api.ts', async (orig) => ({ ...(await orig<typeof import('../api.ts')>()), getOutline: (...a: unknown[]) => getOutline(...a), findSyllabus: (...a: unknown[]) => findSyllabus(...a), readSyllabus: (...a: unknown[]) => readSyllabus(...a) }))
let release: () => void = () => {}
const mods = [{ code: 'ABC101', title: 'Signals', file: 'h.pdf', page: 1, line: 0, endPage: 2, endLine: 3 }, { code: 'ABC102', title: 'Circuits', file: 'h.pdf', page: 3, line: 0, endPage: 4, endLine: 3 }]
vi.mock('../engine/compact.ts', () => ({
  compactForPlan: async (_f: File[], o: { signal?: AbortSignal; onProgress?: (p: unknown) => void }) => {
    o.onProgress?.({ file: 'h.pdf', page: 340, pages: 9800, fileIndex: 2, files: 5 })
    await new Promise<void>((res, rej) => { release = res; o.signal?.addEventListener('abort', () => rej(new Error('aborted'))) })
    return { text: 'outline text', note: 'h.pdf: indexed first 2,000 of 9,800 pages.', modules: mods, full: { outline: { modules: mods, items: [], sections: [], files: [] }, docs: [] } }
  },
}))
const { default: AddLine } = await import('./AddLine.tsx')
const WIRE = { institution: '', code: '', name: '', topics: ['a'], subtopics: [], outcomes: [], examFormat: '', examDates: [], excerpt: '' }
beforeEach(() => { getOutline.mockReset(); findSyllabus.mockReset(); readSyllabus.mockReset().mockResolvedValue({ syllabus: WIRE, pages: [], read: true, level: '' }) })
afterEach(cleanup)
const start = () => { render(<AddLine courses={[]} onNewCourse={vi.fn()} onAddToCourse={vi.fn()} />); fireEvent.click(screen.getByText('This is for a course')); fireEvent.change(screen.getByLabelText('Add files'), { target: { files: [new File(['x'], 'h.pdf')] } }); fireEvent.click(screen.getByText('Read my course')) }

describe('big uploads in the intake', () => {
  it('shows reading progress, a Cancel that stops it, and nothing is sent', async () => {
    start()
    expect(await screen.findByText(/Reading file 2 of 5/)).toBeTruthy()
    expect(screen.getByText(/page 340 of 9,800/)).toBeTruthy()
    fireEvent.click(screen.getByText('Cancel reading'))
    await screen.findByText(/Reading stopped/)
    expect(readSyllabus).not.toHaveBeenCalled()
  })
  it('several modules and none named: asks which one, then plans with the honest note shown', async () => {
    start()
    await screen.findByText(/Reading file/)
    await act(async () => release())
    expect(await screen.findAllByText('Which module is yours?')).toBeTruthy()
    fireEvent.click(screen.getByText('ABC102 Circuits'))
    fireEvent.click(screen.getByText(/^(Continue|Done|Next|Plan it|Send|OK)/i))
    await waitFor(() => expect(readSyllabus).toHaveBeenCalled())
    await screen.findByText(/indexed first 2,000 of 9,800 pages/)
  })
})
