// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import Settings from './Settings.tsx'

const noop = () => {}
const keys = (extra: object = {}) => vi.fn(async () => new Response(JSON.stringify({ gemini: ['…1234'], openrouter: null, nvidia: null, custom: null, search: null, ...extra })))
beforeEach(() => {
  if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const ui = () => render(<Settings open={true} onClose={noop} demo={false} onDemo={noop} name="" onName={noop} aiLine="" onKeysChanged={noop} />)

describe('Settings model roles', () => {
  it('shows the relabelled fields, the switch (on) and the one-model note', async () => {
    vi.stubGlobal('fetch', keys())
    ui()
    fireEvent.change(screen.getByLabelText('Add a key'), { target: { value: 'nvidia' } })
    fireEvent.change(screen.getByLabelText('Models'), { target: { value: 'choose' } })
    expect(screen.getByLabelText('Questions and checks model (optional)')).toBeTruthy()
    expect(screen.getByLabelText('Lessons and diagnosis model (optional)')).toBeTruthy()
    expect((screen.getByLabelText('Use the best model for lessons') as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText(/Uses more of your quota/)).toBeTruthy()
    await waitFor(() => expect(screen.getByText('You set one model; it does both jobs.')).toBeTruthy())
    expect(screen.getByText(/Google Gemini key …1234/)).toBeTruthy()
  })
  it('Auto is the default for OpenRouter: note shown, no model field, stores "auto", key stays masked', async () => {
    const bodies: string[] = []
    const f = async (_u: unknown, init?: RequestInit) => { bodies.push(String(init?.body ?? '')); return new Response(JSON.stringify({ gemini: ['…1234'], openrouter: { key: '…wxyz', model: 'auto' }, nvidia: null, custom: null, search: null })) }
    vi.stubGlobal('fetch', f)
    ui()
    fireEvent.change(screen.getByLabelText('Add a key'), { target: { value: 'openrouter' } })
    expect(screen.getByText(/Free models can be slower, have daily limits/)).toBeTruthy()
    expect(screen.queryByLabelText('Questions and checks model')).toBeNull()
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'sk-or-v1-abcdefghijklmnop' } })
    fireEvent.click(screen.getAllByText('Add key')[0])
    await waitFor(() => expect(bodies.some((b) => b.includes('"model":"auto"'))).toBe(true))
    await waitFor(() => expect(screen.getByText(/OpenRouter key …wxyz · auto/)).toBeTruthy())
    expect(screen.queryByText(/sk-or-v1-abcdefghijklmnop/)).toBeNull()
  })
  it('I choose shows the model field and hides the Auto note', () => {
    vi.stubGlobal('fetch', keys())
    ui()
    fireEvent.change(screen.getByLabelText('Add a key'), { target: { value: 'openrouter' } })
    fireEvent.change(screen.getByLabelText('Models'), { target: { value: 'choose' } })
    expect(screen.getByLabelText('Questions and checks model')).toBeTruthy()
    expect(screen.queryByText(/Free models can be slower/)).toBeNull()
  })
  it('hides the one-model note when a lessons model is set', async () => {
    vi.stubGlobal('fetch', keys({ geminiStrong: 'gemini-pro-latest' }))
    ui()
    await waitFor(() => expect(screen.getByText(/lessons: gemini-pro-latest/)).toBeTruthy())
    expect(screen.queryByText('You set one model; it does both jobs.')).toBeNull()
  })
})

describe('Settings tiers', () => {
  const tiersFetch = (t: object) => vi.fn(async (u: unknown) => new Response(JSON.stringify(String(u).includes('/api/tier') ? { tiers: [t] } : { gemini: ['…1234'], openrouter: null, nvidia: null, custom: null, search: null })))
  it('shows the free Gemini data-use note, source label and the billing switch', async () => {
    vi.stubGlobal('fetch', tiersFetch({ index: 0, provider: 'gemini', paid: false, source: 'unknown', label: 'Treated as free', billing: false, today: { calls: 2, q429: 0, refused: [] } }))
    ui()
    await waitFor(() => expect(screen.getByText(/Google may use what you send and receive/)).toBeTruthy())
    expect(screen.getByLabelText(/Billing is on for this key/)).toBeTruthy()
    expect(screen.getByText(/Today: 2 calls/)).toBeTruthy()
  })
  it('shows the paid note when billing is on and has a cost cap field', async () => {
    vi.stubGlobal('fetch', tiersFetch({ index: 0, provider: 'gemini', paid: true, source: 'user', label: 'Paid (billing on)', billing: true, today: { calls: 0, q429: 0, refused: [] } }))
    ui()
    await waitFor(() => expect(screen.getByText(/Not used to improve Google/)).toBeTruthy())
    expect(screen.getByLabelText(/Spending cap per day/)).toBeTruthy()
  })
})
