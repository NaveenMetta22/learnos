import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { handleApi } from './api.ts'
import { BACKUPS_KEPT, DATA_MAX, backupDir, dataFile, eraseSnapshot, erasedAt, loadSnapshot, patchSnapshot, saveSnapshot, snapshotMeta } from './datafile.ts'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-data-'))
process.env.LEARNOS_DATA_DIR = path.join(dir, 'nested')
const snap = (n: number) => ({ app: 'learnos', schema: 2, exportedAt: '', tables: { courses: [{ id: `c${n}` }] }, local: {} })
let local: http.Server, hosted: http.Server, lp = 0, hp = 0
const listen = (h: boolean) => new Promise<http.Server>((ok) => { const s = http.createServer((q, r) => { void handleApi(q, r, { hosted: h, allowed: ['localhost:8787'] }) }); s.listen(0, '127.0.0.1', () => ok(s)) })
const call = (port: number, method: string, body?: string, headers: Record<string, string> = {}) => new Promise<{ status: number; text: string }>((ok, no) => {
  const req = http.request({ agent: false, port, host: '127.0.0.1', method, path: '/data', headers: { host: 'localhost:8787', ...(body !== undefined ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) } : {}), ...headers } }, (r) => { let t = ''; r.on('data', (c) => (t += c)); r.on('end', () => ok({ status: r.statusCode ?? 0, text: t })) })
  req.on('error', no); req.end(body)
})
beforeAll(async () => { local = await listen(false); lp = (local.address() as AddressInfo).port; hosted = await listen(true); hp = (hosted.address() as AddressInfo).port })
afterAll(() => { local.close(); hosted.close(); fs.rmSync(dir, { recursive: true, force: true }) })

describe('local data snapshot', () => {
  it('round-trips over HTTP with a matching Origin', async () => {
    expect(JSON.parse((await call(lp, 'GET')).text).exists).toBe(false)
    expect((await call(lp, 'POST', JSON.stringify(snap(1)), { origin: 'http://localhost:8787' })).status).toBe(200)
    const j = JSON.parse((await call(lp, 'GET')).text)
    expect(j.exists).toBe(true)
    expect(j.snapshot.tables.courses[0].id).toBe('c1')
  })
  it('refuses a POST without Origin or with a foreign one, and changes nothing', async () => {
    expect((await call(lp, 'POST', JSON.stringify(snap(9)))).status).toBe(403)
    expect((await call(lp, 'POST', JSON.stringify(snap(9)), { origin: 'http://evil.test' })).status).toBe(403)
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c1')
  })
  it('keeps the previous copy as .bak and leaves no temp file', () => {
    saveSnapshot(snap(2))
    expect(JSON.parse(fs.readFileSync(dataFile() + '.bak', 'utf8')).tables.courses[0].id).toBe('c1')
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c2')
    expect(fs.readdirSync(path.dirname(dataFile())).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })
  it('falls back to .bak when the main file is damaged', () => {
    fs.writeFileSync(dataFile(), '{broken')
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c1')
  })
  it('rejects non-snapshots and oversize bodies', async () => {
    expect((await call(lp, 'POST', JSON.stringify({ hello: 1 }), { origin: 'http://localhost:8787' })).status).toBe(400)
    expect((await call(lp, 'POST', '{}', { origin: 'http://localhost:8787', 'content-length': String(DATA_MAX + 5000) })).status).toBe(413)
    expect(() => saveSnapshot({ ...snap(3), pad: 'x'.repeat(DATA_MAX) })).toThrow(/too large/)
  })
  it('is a 404 when hosted', async () => {
    expect((await call(hp, 'GET')).status).toBe(404)
    expect((await call(hp, 'POST', JSON.stringify(snap(5)), { origin: 'http://localhost:8787' })).status).toBe(404)
  })
})

describe('encrypted copy', () => {
  const env = { app: 'learnos', v: 1, kdf: 'PBKDF2-SHA256', iter: 1, salt: 's', rsalt: 'r', iv: 'i', ct: 'c', wrap: { iv: 'i', ct: 'c' }, rwrap: { iv: 'i', ct: 'c' } }
  it('is not replaced by plain content unless allowed', () => {
    saveSnapshot(env)
    expect(() => saveSnapshot(snap(7))).toThrow(/protected/)
    expect(() => saveSnapshot({ ...snap(7), allowPlain: true })).not.toThrow()
    expect(JSON.stringify(loadSnapshot()!.snapshot)).not.toContain('allowPlain')
  })
})

describe('backups, conflicts and the closing-page patch', () => {
  const fresh = () => { fs.rmSync(path.dirname(dataFile()), { recursive: true, force: true }) }
  const withDev = (n: number, device: string, extra: Record<string, unknown> = {}) => ({ ...snap(n), device, ...extra })
  it('keeps only the last 10 timestamped backups, oldest removed first', async () => {
    fresh()
    for (let i = 0; i < BACKUPS_KEPT + 4; i++) { saveSnapshot(snap(i), { backupGapMs: 0 }); await new Promise((r) => setTimeout(r, 3)) }
    const names = fs.readdirSync(backupDir()).sort()
    expect(names).toHaveLength(BACKUPS_KEPT)
    // the newest backup is the copy that was replaced last (save #n keeps save #n-1)
    expect(JSON.parse(fs.readFileSync(path.join(backupDir(), names[names.length - 1]), 'utf8')).tables.courses[0].id).toBe(`c${BACKUPS_KEPT + 2}`)
    expect(fs.existsSync(dataFile() + '.bak')).toBe(true)
  })
  it('does not make a timestamped backup on every save', () => {
    fresh()
    saveSnapshot(snap(1)); saveSnapshot(snap(2)); saveSnapshot(snap(3))
    expect((fs.existsSync(backupDir()) ? fs.readdirSync(backupDir()) : []).length).toBeLessThanOrEqual(1)
  })
  it('refuses a save from a device that has not seen the latest copy (409 CONFLICT) and writes nothing', () => {
    fresh()
    const first = saveSnapshot(withDev(1, 'laptop'))
    saveSnapshot(withDev(2, 'tablet'), { base: first.savedAt }) // the tablet had seen the laptop's copy: fine
    expect(() => saveSnapshot(withDev(3, 'laptop'), { base: first.savedAt })).toThrow(/Another device/) // the laptop has not seen the tablet's save
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c2')
    try { saveSnapshot(withDev(3, 'laptop'), { base: first.savedAt }) } catch (e: any) { expect(e.status).toBe(409); expect(e.code).toBe('CONFLICT') }
    expect(() => saveSnapshot(withDev(3, 'tablet'), { base: first.savedAt })).not.toThrow() // the same device may always continue
    expect(() => saveSnapshot(withDev(4, 'laptop'))).not.toThrow() // an older client that sends no base is not checked
  })
  it('reads the base from the x-learnos-base header over HTTP', async () => {
    fresh()
    const o = { origin: 'http://localhost:8787' }
    const a = JSON.parse((await call(lp, 'POST', JSON.stringify(withDev(1, 'laptop')), o)).text)
    await call(lp, 'POST', JSON.stringify(withDev(2, 'tablet')), { ...o, 'x-learnos-base': a.savedAt })
    const r = await call(lp, 'POST', JSON.stringify(withDev(3, 'laptop')), { ...o, 'x-learnos-base': a.savedAt })
    expect(r.status).toBe(409)
    expect(JSON.parse(r.text).code).toBe('CONFLICT')
  })
  it('a Home resume patch (view, tab, settings) round-trips', () => {
    fresh()
    const s0 = saveSnapshot({ ...snap(1), device: 'laptop', tables: { courses: [], progress: [], meta: [] } })
    patchSnapshot({ device: 'laptop', base: s0.savedAt, resume: { key: 'resume', value: { view: 'home', tab: 'apply', settings: true, evil: 'x' }, updatedAt: 300 } })
    expect((loadSnapshot()!.snapshot as any).tables.meta[0].value).toEqual({ courseId: undefined, conceptId: undefined, field: undefined, view: 'home', tab: 'apply', settings: true, at: 300 })
    patchSnapshot({ device: 'laptop', resume: { key: 'resume', value: { view: 'evil', tab: 'A b' }, updatedAt: 400 } })
    expect((loadSnapshot()!.snapshot as any).tables.meta[0].value.view).toBeUndefined()
  })
  it('merges a small progress patch by updatedAt, never over newer rows, and records who saved', () => {
    fresh()
    const s0 = saveSnapshot({ ...snap(1), device: 'laptop', tables: { courses: [{ id: 'c1' }], progress: [{ conceptId: 'c1.a', courseId: 'c1', state: { rung: 1 }, updatedAt: 100 }], meta: [] } })
    const out = patchSnapshot({ device: 'laptop', base: s0.savedAt, progress: [{ conceptId: 'c1.a', state: { rung: 2, guess: 'g' }, updatedAt: 200 }, { conceptId: 'c1.b', state: { rung: 0 }, updatedAt: 50 }, { conceptId: '', state: {}, updatedAt: 1 }, { nope: 1 }], resume: { key: 'resume', value: { courseId: 'c1', conceptId: 'c1.a', at: 200, evil: 'x' }, updatedAt: 200 } })
    expect(out.synced).toBe(true)
    const t = (loadSnapshot()!.snapshot as any).tables
    expect(t.progress.find((r: any) => r.conceptId === 'c1.a').state).toEqual({ rung: 2, guess: 'g' })
    expect(t.progress).toHaveLength(2)
    expect(t.meta[0].value).toEqual({ courseId: 'c1', conceptId: 'c1.a', field: undefined, at: 200 })
    patchSnapshot({ device: 'laptop', progress: [{ conceptId: 'c1.a', state: { rung: 0 }, updatedAt: 10 }] }) // older: ignored
    expect((loadSnapshot()!.snapshot as any).tables.progress.find((r: any) => r.conceptId === 'c1.a').state.rung).toBe(2)
    expect(snapshotMeta().savedBy).toBe('laptop')
  })
  it('a patch from a device that was behind leaves the author blank so everyone pulls and merges', () => {
    fresh()
    saveSnapshot(withDev(1, 'laptop'))
    saveSnapshot(withDev(2, 'tablet'))
    patchSnapshot({ device: 'laptop', base: 'stale', progress: [{ conceptId: 'c1.z', state: {}, updatedAt: 5 }] })
    expect(snapshotMeta().savedBy).toBeUndefined()
  })
  it('rejects oversize patches and cannot patch an encrypted copy', () => {
    fresh()
    saveSnapshot(withDev(1, 'laptop'))
    expect(() => patchSnapshot({ device: 'a', pad: 'x'.repeat(70_000) })).toThrow(/too large/)
    saveSnapshot({ app: 'learnos', v: 1, kdf: 'PBKDF2-SHA256', iter: 1, salt: 's', rsalt: 'r', iv: 'i', ct: 'c', wrap: { iv: 'i', ct: 'c' }, rwrap: { iv: 'i', ct: 'c' } })
    expect(() => patchSnapshot({ device: 'a', progress: [] })).toThrow(/protected/)
  })
})

describe('tombstones in the saved copy', () => {
  const withT = (t: unknown) => ({ ...snap(1), allowPlain: true, tables: { courses: [], tombstones: t } })
  it('stores valid ones, rejects malformed, caps and ages them, accepts old snapshots', () => {
    const now = Date.now()
    expect(() => saveSnapshot(withT([{ kind: 'course', id: 'c', deletedAt: 'x' }]))).toThrow(/damaged/)
    expect(() => saveSnapshot(withT({ id: 'c' }))).toThrow(/damaged/)
    expect(() => saveSnapshot(withT([{ kind: 'pack', id: 'c', deletedAt: now }]))).toThrow(/damaged/)
    saveSnapshot(withT([...Array.from({ length: 5100 }, (_, i) => ({ kind: 'course', id: `k${i}`, deletedAt: now - i })), { kind: 'course', id: 'old', deletedAt: now - 400 * 24 * 3600_000 }]))
    const t = (loadSnapshot()!.snapshot as any).tables.tombstones
    expect(t.length).toBe(5000); expect(t.some((x: any) => x.id === 'old')).toBe(false)
    expect(() => saveSnapshot({ ...snap(2), allowPlain: true })).not.toThrow()
  })
})

describe('patchSnapshot with tombstones', () => {
  it('a deleted project stays deleted; progress of a deleted course is not brought back', () => {
    const now = Date.now()
    saveSnapshot({ app: 'learnos', schema: 2, exportedAt: '', allowPlain: true, local: {}, tables: { projects: [{ id: 'p', courseId: 'c', updatedAt: now - 5000 }], progress: [{ conceptId: 'c.1', courseId: 'c', state: {}, updatedAt: now - 5000 }], courses: [] } })
    patchSnapshot({ tombstones: [{ kind: 'project', id: 'p', deletedAt: now - 1000 }, { kind: 'bad' }] })
    let t = (loadSnapshot()!.snapshot as any).tables
    expect(t.projects).toEqual([]); expect(t.tombstones.length).toBe(1)
    patchSnapshot({ tombstones: [{ kind: 'course', id: 'c', deletedAt: now - 1000 }] })
    patchSnapshot({ progress: [{ conceptId: 'c.2', courseId: 'c', state: {}, updatedAt: now - 3000 }] })
    t = (loadSnapshot()!.snapshot as any).tables
    expect(t.progress).toEqual([]); expect(t.tombstones.length).toBe(2)
  })
})

describe('clock-skewed stamps', () => {
  const day = 24 * 3600_000
  it('clamps a row updatedAt and a tombstone deletedAt later than now + 60 s on save, and patch', () => {
    const t0 = Date.now()
    saveSnapshot({ app: 'learnos', schema: 2, exportedAt: '', tables: { courses: [{ id: 'z', updatedAt: t0 + day }, { id: 'ok', updatedAt: t0 - day }], tombstones: [{ kind: 'course', id: 'gone', deletedAt: t0 + day }] }, local: {} })
    const a: any = loadSnapshot()!.snapshot
    expect(a.tables.courses[0].updatedAt).toBeLessThan(t0 + 5000)
    expect(a.tables.courses[0].updatedAt).toBeGreaterThanOrEqual(t0)
    expect(a.tables.courses[1].updatedAt).toBe(t0 - day)
    expect(a.tables.tombstones[0].deletedAt).toBeLessThan(t0 + 5000)
    patchSnapshot({ device: 'd', progress: [{ conceptId: 'k.1', state: {}, updatedAt: t0 + day }], tombstones: [{ kind: 'course', id: 'g2', deletedAt: t0 + day }] })
    const b: any = loadSnapshot()!.snapshot
    expect(b.tables.progress[0].updatedAt).toBeLessThan(t0 + 5000)
    expect(b.tables.tombstones.find((t: any) => t.id === 'g2').deletedAt).toBeLessThan(t0 + 5000)
  })
  it('loads an old snapshot without change', () => {
    saveSnapshot(snap(9))
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c9')
  })
})

describe('erase marker', () => {
  const old = (n: number) => ({ app: 'learnos', schema: 2, exportedAt: '', tables: { courses: [{ id: 'e', updatedAt: n }] }, local: {} })
  it('refuses old snapshots and patches after an erase, accepts newer ones and an explicit keep', () => {
    saveSnapshot(old(Date.now()))
    const before = Date.now() - 10_000
    eraseSnapshot()
    expect(erasedAt()).toBeGreaterThan(before)
    expect(() => saveSnapshot(old(before))).toThrow(expect.objectContaining({ status: 409, code: 'ERASED' }))
    expect(() => patchSnapshot({ device: 'd', progress: [{ conceptId: 'k.1', state: {}, updatedAt: before }] })).toThrow(expect.objectContaining({ code: 'ERASED' }))
    saveSnapshot(old(Date.now() + 5)) // new work after the erase
    eraseSnapshot()
    saveSnapshot({ ...old(before), keepErased: true })
    expect(erasedAt()).toBe(0)
    saveSnapshot(old(before))
  })
})
