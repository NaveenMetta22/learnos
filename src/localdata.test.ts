import { beforeEach, describe, expect, it, vi } from 'vitest'

let mine: any = { app: 'learnos', schema: 2, tables: {}, local: {} }
const importAll = vi.fn(async (_b: unknown) => {})
vi.mock('./db.ts', () => ({ TABLES: ['courses'], db: { table: () => ({ count: async () => rows }) }, exportAll: async () => mine, importAll: (b: unknown) => importAll(b), validateBackup: (b: unknown) => b }))
let rows = 1
const store = new Map<string, string>()
const g = globalThis as any
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
g.sessionStorage = { getItem: () => null, setItem: () => {} }
const reloads = vi.fn()
g.location = { reload: () => reloads() }
g.window = { prompt: () => 'passphrase1', alert: () => {}, setTimeout, clearTimeout }

import { dev, onNewerOnDisk, onSaveError, onSyncNotice, restoreFromDisk, saveToDisk, syncNow } from './localdata.ts'
import { protectionOn, sealObject, setup, turnOff } from './protect.ts'

beforeEach(() => { importAll.mockClear(); reloads.mockClear(); mine = { app: 'learnos', schema: 2, tables: {}, local: {} }; store.clear(); turnOff(); rows = 1; vi.unstubAllGlobals() })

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

  const disk = (tables: any, savedAt = '2099-01-01T00:00:00Z') => ({ app: 'learnos', schema: 2, tables, local: {}, savedAt, savedBy: 'other-device' })
  const diskFetch = (snap: any, post?: (body: any, h: any) => any) => vi.fn(async (u: string, init?: any) => {
    if (init?.method === 'POST') return post ? post(JSON.parse(init.body), init.headers) : { ok: true, json: async () => ({ savedAt: '2099-02-01T00:00:00Z' }) }
    if (String(u).includes('meta=1')) return { ok: true, json: async () => ({ exists: true, savedBy: snap.savedBy, savedAt: snap.savedAt }) }
    return { ok: true, json: async () => ({ exists: true, snapshot: snap, savedAt: snap.savedAt }) }
  })
  it('takes the newer disk copy on its own when this device has no unsynced changes, says so, and reloads', async () => {
    const snap = disk({ courses: [{ id: 'c1' }] })
    vi.stubGlobal('fetch', diskFetch(snap))
    const msgs: string[] = []
    onSyncNotice((m) => msgs.push(m))
    expect(await syncNow()).toBe(true)
    expect(importAll).toHaveBeenCalledTimes(1)
    expect((importAll.mock.calls[0][0] as any).tables.courses[0].id).toBe('c1')
    expect(store.get('learnos.diskSavedAt')).toBe('2099-01-01T00:00:00Z')
    expect(msgs.join()).toMatch(/Synced with the copy/)
    expect(reloads).toHaveBeenCalled()
    expect(store.get('learnos.dirty')).toBeUndefined()
  })
  it('merges row by row when both devices changed, pushes the result with the base it saw, and never skips silently', async () => {
    store.set('learnos.dirty', '1')
    mine = { app: 'learnos', schema: 2, local: {}, tables: { progress: [{ conceptId: 'a', state: 'mine', updatedAt: 9 }], courses: [{ id: 'mine-only' }] } }
    const posted: any[] = []; const heads: any[] = []
    vi.stubGlobal('fetch', diskFetch(disk({ progress: [{ conceptId: 'a', state: 'theirs', updatedAt: 5 }, { conceptId: 'b', state: 'theirs-b', updatedAt: 5 }] }), (b, h) => { posted.push(b); heads.push(h); return { ok: true, json: async () => ({ savedAt: '2099-03-01T00:00:00Z' }) } }))
    const msgs: string[] = []
    onSyncNotice((m) => msgs.push(m))
    await syncNow()
    const merged = importAll.mock.calls[0][0] as any
    expect(merged.tables.progress.find((r: any) => r.conceptId === 'a').state).toBe('mine') // newer updatedAt wins
    expect(merged.tables.progress.find((r: any) => r.conceptId === 'b').state).toBe('theirs-b')
    expect(merged.tables.courses[0].id).toBe('mine-only')
    expect(posted).toHaveLength(1)
    expect(heads[0]['x-learnos-base']).toBe('2099-01-01T00:00:00Z')
    expect(msgs.join()).toMatch(/Combined/)
    expect(store.get('learnos.dirty')).toBeUndefined()
  })
  it('on a server CONFLICT it pulls, merges and sends once more', async () => {
    store.set('learnos.diskSavedAt', '2098-01-01T00:00:00Z')
    store.set('learnos.dirty', '1')
    let metaCalls = 0, posts = 0
    vi.stubGlobal('fetch', vi.fn(async (u: string, init?: any) => {
      if (init?.method === 'POST') return ++posts === 1 ? { ok: false, status: 409, json: async () => ({ code: 'CONFLICT', error: 'x' }) } : { ok: true, json: async () => ({ savedAt: '2099-05-01T00:00:00Z' }) }
      if (String(u).includes('meta=1')) return { ok: true, json: async () => (++metaCalls === 1 ? { exists: true, savedBy: dev(), savedAt: '2098-01-01T00:00:00Z' } : { exists: true, savedBy: 'other-device', savedAt: '2099-04-01T00:00:00Z' }) }
      return { ok: true, json: async () => ({ exists: true, snapshot: disk({}, '2099-04-01T00:00:00Z'), savedAt: '2099-04-01T00:00:00Z' }) }
    }))
    await saveToDisk()
    expect(posts).toBe(2)
    expect(importAll).toHaveBeenCalledTimes(1)
  })
  it('saves again when a change arrives while a save is running', async () => {
    let posts = 0, release = () => {}
    const gate = new Promise<void>((r) => { release = r })
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: any) => {
      if (init?.method === 'POST') { if (++posts === 1) await gate; return { ok: true, json: async () => ({ savedAt: 'z' + posts }) } }
      return { ok: true, json: async () => ({ exists: false }) }
    }))
    const first = saveToDisk()
    await new Promise((r) => setTimeout(r, 5))
    await saveToDisk() // arrives while the first is in flight
    release()
    await first
    await new Promise((r) => setTimeout(r, 20))
    expect(posts).toBe(2)
  })
})
