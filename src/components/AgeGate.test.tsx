// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import axe from 'axe-core'
import { useState } from 'react'
import { AgeGate } from './Legal.tsx'

// Mirrors the gate in App.tsx (localStorage 'learnos.age13'): the app renders only after consent.
function Gated() {
  const [ok, setOk] = useState(() => localStorage.getItem('learnos.age13') === '1')
  if (!ok) return <AgeGate onYes={() => { localStorage.setItem('learnos.age13', '1'); setOk(true) }} />
  return <p>THE APP</p>
}
const store = new Map<string, string>()
beforeEach(() => { store.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) }, clear: () => store.clear() }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('13+ age gate', () => {
  it('blocks the app until consent, then enters and stores it', () => {
    render(<Gated />)
    expect(screen.queryByText('THE APP')).toBeNull()
    expect(localStorage.getItem('learnos.age13')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'I am 13 or older' }))
    expect(screen.getByText('THE APP')).toBeTruthy()
    expect(localStorage.getItem('learnos.age13')).toBe('1')
  })
  it('stays out when consent was stored earlier', () => {
    localStorage.setItem('learnos.age13', '1')
    render(<Gated />)
    expect(screen.getByText('THE APP')).toBeTruthy()
  })
  it('declining does not enter, stores nothing, and leaves the page', () => {
    const loc = { href: 'http://x/' }
    vi.stubGlobal('location', loc)
    const onYes = vi.fn()
    render(<AgeGate onYes={onYes} />)
    fireEvent.click(screen.getByRole('button', { name: 'I am younger than 13' }))
    expect(onYes).not.toHaveBeenCalled()
    expect(localStorage.getItem('learnos.age13')).toBeNull()
    expect(loc.href).toBe('about:blank')
  })
  it('explains who the app is for and that nothing is saved until they answer', () => {
    render(<AgeGate onYes={() => {}} />)
    expect(screen.getByText(/aged 13 or older/)).toBeTruthy()
    expect(screen.getByText(/under 13, please do not use/i)).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
  })
  it('is keyboard operable: both choices are real focusable buttons, Enter/click via button semantics', () => {
    render(<AgeGate onYes={() => {}} />)
    const btns = screen.getAllByRole('button') as HTMLButtonElement[]
    expect(btns).toHaveLength(2)
    for (const b of btns) { expect(b.tagName).toBe('BUTTON'); expect(b.tabIndex).toBeGreaterThanOrEqual(0); expect(b.disabled).toBe(false); b.focus(); expect(document.activeElement).toBe(b) }
  })
  it('passes axe (serious and critical)', async () => {
    const { container } = render(<AgeGate onYes={() => {}} />)
    const r = await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } }, resultTypes: ['violations'] })
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([])
  })
})
