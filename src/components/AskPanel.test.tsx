// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import axe from 'axe-core'
import AskPanel, { type Ask } from './AskPanel.tsx'

afterEach(cleanup)
const items: Ask[] = [
  { id: 'lvl', question: 'Your level?', options: ['School', 'University'], why: 'Sets the depth.' },
  { id: 'goal', question: 'Your goal?', kind: 'text' },
]
const cont = () => screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement

describe('AskPanel', () => {
  it('renders items, why note, classes; Continue disabled until complete; exact answers + Other', () => {
    const done = vi.fn()
    const { container } = render(<AskPanel items={items} onDone={done} />)
    expect(screen.getByRole('group', { name: 'Your level?' })).toBeTruthy()
    expect(screen.getByText('Sets the depth.')).toBeTruthy()
    expect(container.querySelector('.opt input[type=radio]')).toBeTruthy()
    expect(container.querySelector('label.opt')).toBeTruthy()
    expect(cont().disabled).toBe(true)
    fireEvent.click(screen.getByLabelText('Other'))
    fireEvent.change(screen.getByLabelText('Your level? (your own words)'), { target: { value: ' Diploma ' } })
    fireEvent.change(screen.getByLabelText('Your goal?'), { target: { value: 'pass' } })
    expect(cont().disabled).toBe(false)
    fireEvent.click(cont())
    expect(done).toHaveBeenCalledWith({ lvl: 'Diploma', goal: 'pass' })
  })

  it('best judgement gives __best__ and shows the note; double submit is one call', () => {
    const done = vi.fn()
    render(<AskPanel items={items} onDone={done} />)
    fireEvent.click(screen.getAllByLabelText('Not sure, use your best judgement')[0])
    fireEvent.click(screen.getAllByLabelText('Not sure, use your best judgement')[1])
    expect(screen.getAllByText('We will choose and show it as an assumption.').length).toBe(2)
    fireEvent.click(cont())
    fireEvent.click(cont())
    expect(done).toHaveBeenCalledTimes(1)
    expect(done).toHaveBeenCalledWith({ lvl: '__best__', goal: '__best__' })
  })

  it('busy disables everything and sets aria-busy; cancel link works', () => {
    const cancel = vi.fn()
    const { container } = render(<AskPanel items={items} onDone={vi.fn()} busy onCancel={cancel} />)
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(screen.getByLabelText('School').matches(':disabled')).toBe(true)
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('keyboard flow: focus on mount, Enter in a field is swallowed, native radios and button are tabbable', () => {
    const done = vi.fn()
    render(<AskPanel items={[{ id: 'a', question: 'Name?', kind: 'text' }, { id: 'b', question: 'Pick', options: ['x', 'y'] }]} onDone={done} />)
    const name = screen.getByLabelText('Name?')
    expect(document.activeElement).toBe(name)
    fireEvent.change(name, { target: { value: 'Sam' } })
    fireEvent.keyDown(name, { key: 'Enter' })
    expect(done).not.toHaveBeenCalled()
    const radio = screen.getByLabelText('x') as HTMLInputElement
    expect(radio.tabIndex).toBe(0)
    fireEvent.click(radio)
    expect(cont().tabIndex).toBe(0)
    fireEvent.click(cont())
    expect(done).toHaveBeenCalledWith({ a: 'Sam', b: 'x' })
  })

  it('file item: reads text, calls onFile; failure shows an error', async () => {
    const onFile = vi.fn()
    const readFile = vi.fn().mockResolvedValueOnce('hello').mockRejectedValueOnce(new Error('Could not read it'))
    const done = vi.fn()
    render(<AskPanel items={[{ id: 'f', question: 'Notes?', kind: 'file' }]} onDone={done} onFile={onFile} readFile={readFile} />)
    const input = screen.getByLabelText(/Choose a/) as HTMLInputElement
    expect(input.accept).toBe('.pdf,.pptx,.txt,.md')
    const f = new File(['x'], 'a.txt')
    fireEvent.change(input, { target: { files: [f] } })
    await waitFor(() => expect(screen.getByText('Loaded: a.txt')).toBeTruthy())
    expect(onFile).toHaveBeenCalledWith('f', f)
    fireEvent.click(cont())
    expect(done).toHaveBeenCalledWith({ f: 'hello' })
    fireEvent.change(input, { target: { files: [new File(['x'], 'b.txt')] } })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Could not read it'))
  })

  it('passes axe', async () => {
    const { container } = render(<AskPanel title="A few questions" items={[...items, { id: 'd', question: 'When?', kind: 'date' }, { id: 'f', question: 'File?', kind: 'file' }]} onDone={vi.fn()} onCancel={vi.fn()} />)
    const r = await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } }, resultTypes: ['violations'] })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })
})
