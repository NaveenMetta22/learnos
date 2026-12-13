// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import ReadAloud from './ReadAloud.tsx'

const spoken: { text: string; voice?: unknown }[] = []
const cancel = vi.fn()
function mock(voices: object[] | null) {
  if (voices === null) { Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true }); return }
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: { getVoices: () => voices, speak: (u: { text: string; voice?: unknown }) => spoken.push(u), cancel, addEventListener: vi.fn(), removeEventListener: vi.fn() },
  })
}

beforeEach(() => {
  spoken.length = 0
  cancel.mockClear()
  vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; voice?: unknown; lang = ''; constructor(t: string) { this.text = t } })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('ReadAloud', () => {
  it('renders nothing when unsupported', () => {
    mock(null)
    const { container } = render(<ReadAloud text="hi" />)
    expect(container.innerHTML).toBe('')
  })
  it('renders nothing with only cloud voices', () => {
    mock([{ localService: false, lang: 'en-US' }])
    const { container } = render(<ReadAloud text="hi" />)
    expect(container.innerHTML).toBe('')
  })
  it('speaks cleaned text with a local voice, and Stop cancels', () => {
    const local = { localService: true, lang: 'en-GB' }
    mock([{ localService: false, lang: 'en-US' }, local])
    render(<ReadAloud text={'Force is $F=ma$ **here** [S1] see https://x.org now \\(a^2\\).'} />)
    fireEvent.click(screen.getByText('Listen'))
    expect(spoken[0].text).toBe('Force is here see now .')
    expect(spoken[0].voice).toBe(local)
    cancel.mockClear()
    fireEvent.click(screen.getByText('Stop'))
    expect(cancel).toHaveBeenCalled()
    expect(screen.getByText('Listen')).toBeTruthy()
  })
  it('ConceptCard passes only the explanation prose', () => {
    const src = readFileSync('src/components/ConceptCard.tsx', 'utf8')
    const mounts = src.match(/<ReadAloud [^>]*>/g) ?? []
    expect(mounts).toEqual(['<ReadAloud text={useHist && newest ? newest.text : shownExplain} />'])
  })
})
