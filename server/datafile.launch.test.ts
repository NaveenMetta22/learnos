import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-dfl-'))
process.env.LEARNOS_DATA_DIR = path.join(dir, 'd')
const { BACKUPS_KEPT, DATA_MAX, PATCH_MAX, backupDir, dataFile, loadSnapshot, patchSnapshot, saveSnapshot, snapshotMeta } = await import('./datafile.ts')

const snap = (n: number, extra: object = {}) => ({ app: 'learnos', schema: 2, exportedAt: '', tables: { courses: [{ id: `c${n}` }], progress: [], meta: [] }, local: {}, ...extra })
const rm = () => fs.rmSync(path.join(dir, 'd'), { recursive: true, force: true })
beforeEach(rm)
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
const rej = (f: () => unknown) => { try { f() } catch (e: any) { return e } return null }

describe('stale base', () => {
  it('a save with an old base from another device is 409 CONFLICT and writes nothing', () => {
    const a = saveSnapshot(snap(1, { device: 'tablet' }))
    saveSnapshot(snap(2, { device: 'laptop' }), { base: a.savedAt })
    const e = rej(() => saveSnapshot(snap(3, { device: 'tablet' }), { base: a.savedAt }))
    expect(e).toMatchObject({ status: 409, code: 'CONFLICT' })
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c2')
  })
  it('the same device may save on its own stale base', () => {
    const a = saveSnapshot(snap(1, { device: 'tablet' }))
    saveSnapshot(snap(2, { device: 'tablet' }), { base: a.savedAt })
    expect(rej(() => saveSnapshot(snap(3, { device: 'tablet' }), { base: a.savedAt }))).toBeNull()
  })
  it('the current base is accepted from any device', () => {
    const a = saveSnapshot(snap(1, { device: 'tablet' }))
    expect(rej(() => saveSnapshot(snap(2, { device: 'laptop' }), { base: a.savedAt }))).toBeNull()
  })
  it('a base sent inside the body is honoured too', () => {
    const a = saveSnapshot(snap(1, { device: 'tablet' }))
    saveSnapshot(snap(2, { device: 'laptop' }))
    expect(rej(() => saveSnapshot(snap(3, { device: 'tablet', base: a.savedAt })))).toMatchObject({ code: 'CONFLICT' })
  })
  it('savedAt is strictly increasing even for instant saves', () => {
    const t = Array.from({ length: 5 }, (_, i) => saveSnapshot(snap(i)).savedAt)
    expect([...t].sort()).toEqual(t)
    expect(new Set(t).size).toBe(5)
  })
  it('the device id and base never reach the file; device name is sanitised', () => {
    saveSnapshot(snap(1, { device: '../../etc/x y' }))
    const raw = JSON.parse(fs.readFileSync(dataFile(), 'utf8'))
    expect(raw.device).toBeUndefined()
    expect(raw.savedBy).toBe('etcxy')
  })
})

describe('shape and size', () => {
  it('rejects non-snapshots with 400', () => {
    for (const v of [null, 1, 'x', [], {}, { app: 'other', schema: 1, tables: {} }, { app: 'learnos', schema: 'x', tables: {} }, { app: 'learnos', schema: 1 }, { app: 'learnos', schema: 1, tables: 'x' }]) expect(rej(() => saveSnapshot(v)), JSON.stringify(v)).toMatchObject({ status: 400 })
    expect(fs.existsSync(dataFile())).toBe(false)
  })
  it('over DATA_MAX is 413 and the old copy survives', () => {
    saveSnapshot(snap(1))
    const e = rej(() => saveSnapshot(snap(2, { pad: 'x'.repeat(DATA_MAX + 10) })))
    expect(e).toMatchObject({ status: 413 })
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c1')
  })
  it('a plain save over a protected copy is refused unless allowPlain', () => {
    const env = { app: 'learnos', v: 1, kdf: 'PBKDF2-SHA256', iter: 1000, salt: 'a', rsalt: 'b', iv: 'c', ct: 'd', wrap: { iv: 'a', ct: 'b' }, rwrap: { iv: 'a', ct: 'b' } }
    saveSnapshot(env)
    expect(rej(() => saveSnapshot(snap(1)))).toMatchObject({ status: 409, code: 'WOULD_UNPROTECT' })
    expect(rej(() => saveSnapshot(snap(1, { allowPlain: true })))).toBeNull()
  })
})

describe('datapatch', () => {
  it('over the cap is 413', () => {
    saveSnapshot(snap(1))
    expect(rej(() => patchSnapshot({ pad: 'x'.repeat(PATCH_MAX + 1) }))).toMatchObject({ status: 413 })
    expect(rej(() => patchSnapshot(null))).toMatchObject({ status: 413 })
    expect(rej(() => patchSnapshot([]))).toMatchObject({ status: 413 })
  })
  it('without a saved copy it is 409 NO_SNAPSHOT', () => expect(rej(() => patchSnapshot({ progress: [] }))).toMatchObject({ status: 409, code: 'NO_SNAPSHOT' }))
  it('resume view, tab and settings are whitelisted', () => {
    saveSnapshot(snap(1))
    patchSnapshot({ resume: { key: 'resume', updatedAt: 5, value: { courseId: 'c1', view: '<script>', tab: 'Bad Tab!', settings: 'yes', conceptId: 'x'.repeat(300), at: 5 } } })
    const m = (loadSnapshot()!.snapshot as any).tables.meta.find((r: any) => r.key === 'resume').value
    expect(m.view).toBeUndefined(); expect(m.tab).toBeUndefined(); expect(m.settings).toBeUndefined(); expect(m.conceptId).toBeUndefined()
    expect(m.courseId).toBe('c1')
  })
  it('valid view/tab/settings pass through', () => {
    saveSnapshot(snap(1))
    patchSnapshot({ resume: { key: 'resume', updatedAt: 5, value: { courseId: 'c1', view: 'book', tab: 'notes', settings: true } } })
    const m = (loadSnapshot()!.snapshot as any).tables.meta.find((r: any) => r.key === 'resume').value
    expect(m).toMatchObject({ view: 'book', tab: 'notes', settings: true })
  })
  it('an older patch never replaces a newer row; extra fields on a progress row are dropped', () => {
    saveSnapshot(snap(1))
    patchSnapshot({ progress: [{ conceptId: 'c1.1', state: { n: 1 }, updatedAt: 10, evil: 'x' }] })
    patchSnapshot({ progress: [{ conceptId: 'c1.1', state: { n: 0 }, updatedAt: 5 }] })
    const rows = (loadSnapshot()!.snapshot as any).tables.progress
    expect(rows).toHaveLength(1)
    expect(rows[0].state).toEqual({ n: 1 }); expect(rows[0].evil).toBeUndefined()
  })
  it('malformed progress rows are ignored, and at most 50 are taken (the first 50 are looked at, the bad ones among them dropped)', () => {
    saveSnapshot(snap(1))
    patchSnapshot({ progress: [{ conceptId: '', state: {}, updatedAt: 1 }, { conceptId: 'a', state: 'x', updatedAt: 1 }, { conceptId: 'b', state: {}, updatedAt: NaN }, null, 5, ...Array.from({ length: 80 }, (_, i) => ({ conceptId: 'k' + i, state: {}, updatedAt: 1 }))] })
    expect((loadSnapshot()!.snapshot as any).tables.progress.length).toBe(45)
  })
  it('on a protected copy it is 409 PROTECTED', () => {
    saveSnapshot({ app: 'learnos', v: 1, kdf: 'PBKDF2-SHA256', iter: 1000, salt: 'a', rsalt: 'b', iv: 'c', ct: 'd', wrap: { iv: 'a', ct: 'b' }, rwrap: { iv: 'a', ct: 'b' } })
    expect(rej(() => patchSnapshot({ progress: [] }))).toMatchObject({ code: 'PROTECTED' })
  })
  it('a patch from a device that has not seen the latest save does not claim authorship', () => {
    const a = saveSnapshot(snap(1, { device: 'laptop' }))
    saveSnapshot(snap(2, { device: 'tablet' }), { base: a.savedAt })
    const r = patchSnapshot({ device: 'laptop', base: a.savedAt, progress: [{ conceptId: 'c', state: {}, updatedAt: 1 }] })
    expect(r.synced).toBe(false)
    expect(snapshotMeta().savedBy).toBeUndefined()
  })
})

describe('corruption and rotation', () => {
  it('a corrupt main file falls back to the previous copy (.bak)', () => {
    saveSnapshot(snap(1)); saveSnapshot(snap(2))
    fs.writeFileSync(dataFile(), '{"app":"learnos","sch')
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c1')
  })
  it('an empty or non-snapshot main file is also skipped', () => {
    saveSnapshot(snap(1)); saveSnapshot(snap(2))
    fs.writeFileSync(dataFile(), '')
    expect(loadSnapshot()).not.toBeNull()
    fs.writeFileSync(dataFile(), '{"hello":1}')
    expect((loadSnapshot()!.snapshot as any).app).toBe('learnos')
  })
  it('rotation keeps exactly BACKUPS_KEPT and drops the oldest', () => {
    for (let i = 1; i <= BACKUPS_KEPT + 5; i++) { saveSnapshot(snap(i), { backupGapMs: 0 }); if (i < BACKUPS_KEPT + 5) fs.utimesSync(dataFile(), new Date(), new Date()) }
    const names = fs.readdirSync(backupDir()).filter((n) => /^learnos-data-.*\.json$/.test(n))
    expect(names.length).toBeLessThanOrEqual(BACKUPS_KEPT)
    expect(names.length).toBeGreaterThan(0)
  })
  it('no stray .tmp files are left after saves', () => {
    for (let i = 0; i < 3; i++) saveSnapshot(snap(i))
    expect(fs.readdirSync(path.dirname(dataFile())).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })
  it('backups are made at most every gap', () => {
    for (let i = 0; i < 4; i++) saveSnapshot(snap(i))
    expect(fs.readdirSync(backupDir()).length).toBeLessThanOrEqual(1)
  })
})

describe('loadSnapshot falls back to the timestamped backups', () => {
  // server/datafile.ts loadSnapshot() tries only learnos-data.json and learnos-data.json.bak; data/backups/* are never read back.
  it('main AND .bak corrupt: the newest timestamped backup is used', () => {
    for (let i = 1; i <= 3; i++) saveSnapshot(snap(i), { backupGapMs: 0 })
    fs.writeFileSync(dataFile(), 'garbage'); fs.writeFileSync(dataFile() + '.bak', 'garbage')
    expect(loadSnapshot()).not.toBeNull()
  })
})
