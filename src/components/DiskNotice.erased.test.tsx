// @vitest-environment jsdom
import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ fire: (_e: boolean) => {}, erase: vi.fn(async () => {}), keep: vi.fn(async () => {}) }))
vi.mock('../localdata.ts', () => ({
  clearSyncNotice: () => {}, keepThisDevice: () => {}, takeDiskCopy: async () => {},
  onNewerOnDisk: () => () => {}, onSaveError: () => () => {}, onSyncNotice: () => () => {},
  onErasedElsewhere: (f: (e: boolean) => void) => { h.fire = f; return () => {} },
  eraseThisDevice: h.erase, keepAndReupload: h.keep,
}))
const { default: DiskNotice } = await import('./DiskNotice.tsx')

describe('copy erased from another device', () => {
  it('asks before anything is uploaded again, and both choices work', () => {
    render(<DiskNotice />)
    expect(screen.queryByRole('alert')).toBeNull()
    act(() => h.fire(true))
    expect(screen.getByRole('alert').textContent).toMatch(/erased from another device/)
    fireEvent.click(screen.getByText('Keep and save again'))
    expect(h.keep).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByText('Erase this device too'))
    expect(h.erase).toHaveBeenCalledOnce()
  })
})
