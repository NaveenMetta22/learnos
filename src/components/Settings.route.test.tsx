// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import Settings from './Settings.tsx'
import { apiHeaders, loadRoutePrefs } from '../keys.ts'

const keysBody = JSON.stringify({ gemini: ['…1234'], openrouter: { key: '…wxyz', model: 'auto' }, nvidia: null, custom: null, search: null })
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(keysBody)))
  if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const ui = () => render(<Settings open={true} onClose={() => {}} demo={false} onDemo={() => {}} name="" onName={() => {}} aiLine="" onKeysChanged={() => {}} />)

describe('Settings: Lessons and plans / Quick checks', () => {
  it('disables providers without a key, persists the choice and sends it as headers', async () => {
    ui()
    const writer = (await screen.findByLabelText('Lessons and plans')) as HTMLSelectElement
    const worker = screen.getByLabelText('Quick checks') as HTMLSelectElement
    const dis = (s: HTMLSelectElement) => [...s.options].filter((o) => o.disabled).map((o) => o.textContent)
    expect(dis(writer)).toEqual(['NVIDIA', 'Custom'])
    expect(dis(worker)).toEqual(['NVIDIA', 'Custom'])
    expect(writer.value).toBe('')
    fireEvent.change(writer, { target: { value: 'openrouter' } })
    fireEvent.change(worker, { target: { value: 'gemini' } })
    await waitFor(() => expect(loadRoutePrefs()).toEqual({ writer: 'openrouter', worker: 'gemini' }))
    expect(JSON.parse(localStorage.getItem('learnos.route')!)).toEqual({ writer: 'openrouter', worker: 'gemini' })
    const h = apiHeaders()
    expect(h['x-learnos-writer-provider']).toBe('openrouter')
    expect(h['x-learnos-worker-provider']).toBe('gemini')
    fireEvent.change(writer, { target: { value: '' } })
    expect(apiHeaders()['x-learnos-writer-provider']).toBeUndefined() // Automatic sends nothing
  })
  it('a stored choice whose key is gone shows Automatic', async () => {
    localStorage.setItem('learnos.route', JSON.stringify({ writer: 'nvidia', worker: '' }))
    ui()
    expect(((await screen.findByLabelText('Lessons and plans')) as HTMLSelectElement).value).toBe('')
  })
})
