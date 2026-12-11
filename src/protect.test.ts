import { beforeEach, describe, expect, it } from 'vitest'
import { isEnvelope, lock, NeedSecret, openText, sealObject, setup, unlock, changePassphrase, turnOff, WRONG } from './protect.ts'
import { parseBackup } from './db.ts'

const store = new Map<string, string>()
;(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
const snap = { app: 'learnos', schema: 2, exportedAt: 'x', tables: { courses: [{ id: 'c1-secret-title-text' }] }, local: {} }
const IT = 1000 // fast tests; production uses 600000
beforeEach(() => { store.clear(); turnOff() })

describe('protect', () => {
  it('round trips and writes the envelope shape', async () => {
    await setup('correct horse', IT)
    const text = await sealObject(snap)
    const env = JSON.parse(text)
    expect(isEnvelope(env)).toBe(true)
    expect(env).toMatchObject({ v: 1, kdf: 'PBKDF2-SHA256', iter: IT })
    expect(text).not.toContain('secret-title-text')
    expect(JSON.parse(await openText(text))).toEqual(snap) // session key
    lock()
    await expect(openText(text)).rejects.toBeInstanceOf(NeedSecret)
    expect(JSON.parse(await openText(text, 'correct horse'))).toEqual(snap)
    expect(parseBackup(await openText(text, 'correct horse')).tables.courses).toHaveLength(1)
  })
  it('rejects a wrong passphrase', async () => {
    await setup('correct horse', IT)
    const text = await sealObject(snap)
    await expect(openText(text, 'wrong one!')).rejects.toThrow(WRONG)
  })
  it('unlocks with the recovery code, any case and grouping', async () => {
    const code = await setup('correct horse', IT)
    expect(code).toMatch(/^([0-9A-F]{4}-){7}[0-9A-F]{4}$/)
    const text = await sealObject(snap)
    lock()
    expect(JSON.parse(await openText(text, code.toLowerCase().replace(/-/g, ' ')))).toEqual(snap)
    await unlock(code)
    expect(JSON.parse(await openText(text))).toEqual(snap)
  })
  it('rejects tampered ciphertext', async () => {
    await setup('correct horse', IT)
    const env = JSON.parse(await sealObject(snap))
    const b = Uint8Array.from(atob(env.ct), (c) => c.charCodeAt(0)); b[0] ^= 1
    env.ct = btoa(String.fromCharCode(...b))
    await expect(openText(JSON.stringify(env), 'correct horse')).rejects.toThrow(WRONG)
  })
  it('loads plain snapshots unchanged', async () => {
    const t = JSON.stringify(snap)
    expect(await openText(t)).toBe(t)
    expect(await sealObject(snap)).toBe(t) // protection off: plain
  })
  it('changing the passphrase rewraps; the old one stops working, the code still works', async () => {
    const code = await setup('first pass1', IT)
    const old = await sealObject(snap)
    await changePassphrase('first pass1', 'second pass2')
    const now = await sealObject(snap)
    expect(JSON.parse(await openText(now, 'second pass2'))).toEqual(snap)
    await expect(openText(now, 'first pass1')).rejects.toThrow(WRONG)
    expect(JSON.parse(await openText(now, code))).toEqual(snap)
    expect(JSON.parse(await openText(old))).toEqual(snap) // same data key, so this session still opens earlier copies
    expect(JSON.parse(await openText(old, code))).toEqual(snap)
  })
})
