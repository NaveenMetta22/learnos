import { beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isEnvelope, openText, sealObject, setup, turnOff } from '../src/protect.ts'
import { loadSnapshot, saveSnapshot } from './datafile.ts'

const store = new Map<string, string>()
;(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
const snap = { app: 'learnos', schema: 2, exportedAt: 'x', tables: { courses: [{ id: 'c1' }] }, local: {} }
beforeEach(() => { store.clear(); turnOff() })

describe('datafile with a protected snapshot', () => {
  it('the server accepts the envelope, keeps device outside it, and stores it opaque', async () => {
    await setup('correct horse', 1000)
    const text = await sealObject({ ...snap, device: 'dev-1' })
    expect(JSON.parse(text).device).toBe('dev-1')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-enc-'))
    process.env.LEARNOS_DATA_DIR = dir
    try {
      saveSnapshot(JSON.parse(text))
      const got = loadSnapshot()!.snapshot as any
      expect(isEnvelope(got)).toBe(true)
      expect(got.savedBy).toBe('dev-1')
      expect(JSON.parse(await openText(JSON.stringify(got), 'correct horse'))).toEqual(snap)
      expect(() => saveSnapshot({ app: 'learnos', v: 1, ct: 5 })).toThrow()
    } finally { delete process.env.LEARNOS_DATA_DIR; fs.rmSync(dir, { recursive: true, force: true }) }
  })
})
