// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import AskPanel, { takePickedFile } from './AskPanel.tsx'
import { NO_SOURCE_ASK_ID, NO_SOURCE_FILE, NO_SOURCE_LINK, NO_SOURCE_SKIP } from '../engine/nosourceAsk.ts'

afterEach(cleanup)
const items = [{ id: NO_SOURCE_ASK_ID, question: 'Do you have a textbook, page or notes for it?', options: [NO_SOURCE_LINK, NO_SOURCE_FILE, NO_SOURCE_SKIP] }]
const cont = () => screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement

describe('"no source" question', () => {
  it('paste a link opens a URL box; Continue waits for a valid link', () => {
    const done = vi.fn()
    render(<AskPanel items={items} onDone={done} />)
    fireEvent.click(screen.getByLabelText('I will paste a link'))
    expect(cont().disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Link to the page'), { target: { value: 'not a link' } })
    expect(cont().disabled).toBe(true)
    const url = 'https://example.org/book?' + 'a=1&'.repeat(100)
    fireEvent.change(screen.getByLabelText('Link to the page'), { target: { value: url } })
    fireEvent.click(cont())
    expect(done).toHaveBeenCalledWith({ nosource: 'Link: ' + url })
  })
  it('upload a file opens a picker and hands the file over', () => {
    const done = vi.fn()
    render(<AskPanel items={items} onDone={done} />)
    fireEvent.click(screen.getByLabelText('I will upload a file'))
    expect(cont().disabled).toBe(true)
    const f = new File(['x'], 'book.pdf')
    fireEvent.change(screen.getByLabelText(/Choose a \.pdf/), { target: { files: [f] } })
    fireEvent.click(cont())
    expect(done).toHaveBeenCalledWith({ nosource: 'File: book.pdf' })
    expect(takePickedFile('nosource')).toBe(f)
  })
  it('Continue without answers with the plain option and opens no input', () => {
    const done = vi.fn()
    render(<AskPanel items={items} onDone={done} />)
    fireEvent.click(screen.getByLabelText('Continue without'))
    expect(screen.queryByLabelText('Link to the page')).toBeNull()
    fireEvent.click(cont())
    expect(done).toHaveBeenCalledWith({ nosource: 'Continue without' })
  })
})
