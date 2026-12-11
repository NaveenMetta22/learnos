import { afterEach, expect, it, vi } from 'vitest'
import { getTransfer, OFFLINE_MSG } from './api.ts'

afterEach(() => vi.unstubAllGlobals())
it('turns a network failure while offline into the plain offline message', async () => {
  vi.stubGlobal('navigator', { onLine: false })
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
  await expect(getTransfer({ intent: { stage: 'high', level: 'x', region: 'g' } } as never, [], [])).rejects.toThrow(OFFLINE_MSG)
})
