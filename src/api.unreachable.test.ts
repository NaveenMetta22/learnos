import { afterEach, expect, it, vi } from 'vitest'
import { getTransfer, UNREACHABLE_EVENT, UNREACHABLE_MSG } from './api.ts'

afterEach(() => vi.unstubAllGlobals())
it('raises the server-unreachable error and event when online but fetch fails', async () => {
  const seen = vi.fn()
  vi.stubGlobal('window', { dispatchEvent: (e: Event) => seen(e.type) })
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
  await expect(getTransfer({ intent: { stage: 'high', level: 'x', region: 'g' } } as never, [], [])).rejects.toThrow(UNREACHABLE_MSG)
  expect(seen).toHaveBeenCalledWith(UNREACHABLE_EVENT)
})
