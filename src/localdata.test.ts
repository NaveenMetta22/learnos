import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./db.ts', () => ({ TABLES: ['courses'], db: { table: () => ({ count: async () => rows }) }, exportAll: async () => ({ app: 'learnos', tables: {} }), importAll: vi.fn(async () => {}) }))
let rows = 1
const store = new Map<string, string>()
const g = globalThis as any
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
g.sessionStorage = { getItem: () => null, setItem: () => {} }
g.location = { reload: () => {} }
g.window = { prompt: () => 'passphrase1', alert: () => {}, setTimeout, clearTimeout }

import { dev, onNewerOnDisk, onSaveError, restoreFromDisk, saveToDisk } from './localdata.ts'
import { protectionOn, sealObject, setup, turnOff } from './protect.ts'

beforeEach(() => { store.clear(); turnOff(); rows = 1; vi.unstubAllGlobals() })

describe('local data', () => {
  it('makes a device id without crypto.randomUUID (plain http) and keeps it', () => {
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => a.fill(7) })
    const d = dev()
    expect(d).toMatch(/^[0-9a-f]{32}$/)
    expect(dev()).toBe(d)
  })
  it('shows a failed save instead of swallowing it', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline') })
    const errs: string[] = []
    onSaveError((e) => errs.push(e))
    await saveToDisk()
    expect(errs.join()).toMatch(/failed/)
  })
  it('asks before overwriting a newer copy saved by another device, and does not post', async () => {
    const f = vi.fn(async () => ({ ok: true, json: async () => ({ exists: true, savedBy: 'other-device', savedAt: '2099-01-01T00:00:00Z' }) }))
    vi.stubGlobal('fetch', f)
    const seen: string[] = []
    onNewerOnDisk((n) => seen.push(n))
    await saveToDisk()
    expect(seen).toContain('2099-01-01T00:00:00Z')
    expect(f.mock.calls.every((c: any[]) => c[1]?.method !== 'POST')).toBe(true)
  })
  it('keeps protection on after restoring an encrypted disk copy', async () => {
    await setup('passphrase1', 1000)
    const env = JSON.parse(await sealObject({ app: 'learnos', schema: 2, tables: {}, local: {} }))
    turnOff() // a fresh browser: no protection, empty data
    rows = 0
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ exists: true, snapshot: env, savedAt: 'x' }) }))
    expect(protectionOn()).toBe(false)
    expect(await restoreFromDisk()).toBe(true)
    expect(protectionOn()).toBe(true)
  })
})
