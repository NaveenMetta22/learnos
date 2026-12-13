import fs from 'node:fs'
import path from 'node:path'
import { applyTombstones, isTombstone, pruneTombstones, stampOf } from '../src/merge.ts'

// Local mode only: one snapshot of the learner's data (the same JSON as the in-app backup, no API keys) kept in a file on this computer.
export const DATA_MAX = 50 * 1024 * 1024
export const dataDir = () => path.resolve(process.env.LEARNOS_DATA_DIR || path.join(process.cwd(), 'data'))
export const dataFile = () => path.join(dataDir(), 'learnos-data.json')

// A passphrase-protected snapshot (src/protect.ts) is an opaque envelope: the server checks its shape only and never sees the passphrase.
export const isEnvelope = (v: any) => !!v && typeof v === 'object' && !Array.isArray(v) && v.app === 'learnos' && v.v === 1 && v.kdf === 'PBKDF2-SHA256' && Number.isInteger(v.iter) && v.iter >= 1 && v.iter <= 10_000_000 &&
  ['salt', 'rsalt', 'iv', 'ct'].every((k) => typeof v[k] === 'string') && [v.wrap, v.rwrap].every((w) => !!w && typeof w.iv === 'string' && typeof w.ct === 'string')
const isSnap = (v: any) => isEnvelope(v) || (!!v && typeof v === 'object' && !Array.isArray(v) && v.app === 'learnos' && typeof v.schema === 'number' && !!v.tables && typeof v.tables === 'object')

// Write to a temp file, keep the old copy as .bak (and a rotating set of timestamped copies in data/backups), then rename into place, so a crash never leaves half a file.
// The snapshot carries `savedAt` and `savedBy` (a random id of the browser that saved it, from the client's `device`), so another device can tell its copy is older.
export const metaFile = () => path.join(dataDir(), 'learnos-data.meta.json')
export const backupDir = () => path.join(dataDir(), 'backups')
export const BACKUPS_KEPT = 10
const BACKUP_GAP_MS = 10 * 60_000 // a timestamped copy at most every 10 minutes, so ten of them reach back a good while
const err = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), { status, code, ...extra })

function rotateBackups(f: string, gapMs: number) {
  if (!fs.existsSync(f)) return
  const dir = backupDir()
  fs.mkdirSync(dir, { recursive: true })
  const names = fs.readdirSync(dir).filter((n) => /^learnos-data-.*\.json$/.test(n)).sort()
  const last = names.length ? fs.statSync(path.join(dir, names[names.length - 1])).mtimeMs : 0
  if (gapMs > 0 && Date.now() - last < gapMs) return
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  fs.copyFileSync(f, path.join(dir, `learnos-data-${stamp}.json`))
  const all = fs.readdirSync(dir).filter((n) => /^learnos-data-.*\.json$/.test(n)).sort()
  for (const old of all.slice(0, Math.max(0, all.length - BACKUPS_KEPT))) try { fs.unlinkSync(path.join(dir, old)) } catch { /* leave it */ }
}

function commit(rest: Record<string, unknown>, savedBy: string, backupGapMs: number): { savedAt: string; bytes: number } {
  let savedAt = new Date().toISOString()
  const prev = snapshotMeta().savedAt
  if (prev && savedAt <= prev) savedAt = new Date(Date.parse(prev) + 1).toISOString() // strictly increasing, even within one millisecond
  const text = JSON.stringify({ ...rest, savedAt, ...(savedBy ? { savedBy } : {}) })
  const bytes = Buffer.byteLength(text)
  if (bytes > DATA_MAX) throw err(413, 'TOO_BIG', 'Snapshot too large.')
  const f = dataFile()
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const tmp = `${f}.${process.pid}.tmp`
  fs.writeFileSync(tmp, text)
  try { if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak') } catch { /* no backup copy this time */ }
  try { rotateBackups(f, backupGapMs) } catch { /* the .bak still exists */ }
  fs.renameSync(tmp, f)
  try { fs.writeFileSync(metaFile(), JSON.stringify({ savedAt, savedBy })) } catch { /* the full file still has both */ }
  return { savedAt, bytes }
}

// Erase marker: "Erase all my data" leaves learnos-data.erased.json ({ erasedAt }) so another device cannot bring the erased data back.
// A plain snapshot or patch whose rows are all older than erasedAt is refused (409 ERASED) unless the client says it keeps them on purpose (keepErased).
export const erasedFile = () => path.join(dataDir(), 'learnos-data.erased.json')
export function erasedAt(): number { try { const n = JSON.parse(fs.readFileSync(erasedFile(), 'utf8')).erasedAt; return typeof n === 'number' && Number.isFinite(n) ? n : 0 } catch { return 0 } }
const ERASED_MSG = 'This computer\'s copy was erased from another device.'
function newestStamp(tables: unknown): number | null { // null when there are no rows at all (nothing to bring back)
  if (!tables || typeof tables !== 'object') return null
  let max: number | null = null
  for (const list of Object.values(tables as Record<string, unknown>)) if (Array.isArray(list)) for (const r of list) {
    if (!r || typeof r !== 'object') continue
    const v = Math.max(stampOf(r as any), Number((r as any).deletedAt) || 0)
    max = max === null ? v : Math.max(max, v)
  }
  return max
}
function checkErased(newest: number | null): void {
  const at = erasedAt()
  if (at && newest !== null && newest < at) throw err(409, 'ERASED', ERASED_MSG, { erasedAt: at })
}

// A row or tombstone stamped later than server now + SKEW_MS (a fast device clock) is clamped to server now, so it cannot beat later honest edits. Plain snapshots only.
export const SKEW_MS = 60_000
function clampStamps(tables: unknown): void {
  if (!isObj(tables)) return
  const now = Date.now()
  for (const list of Object.values(tables)) {
    if (!Array.isArray(list)) continue
    for (const r of list) {
      if (!isObj(r)) continue
      for (const k of ['updatedAt', 'deletedAt']) if (typeof r[k] === 'number' && r[k] > now + SKEW_MS) r[k] = now
    }
  }
}

// `base` is the savedAt the client last saw. If the copy on disk was saved since, by another device, nothing is written (409 CONFLICT): the client pulls, merges and tries again.
export function saveSnapshot(snap: unknown, opts: { base?: string; backupGapMs?: number } = {}): { savedAt: string; bytes: number } {
  if (!isSnap(snap)) throw err(400, 'BAD_SNAPSHOT', 'Not a LearnOS snapshot.')
  const { device, allowPlain, keepErased, base: bodyBase, ...rest } = snap as Record<string, unknown>
  // Tombstones (deleted courses) of a plain snapshot: shape-checked, then capped (newest 5000, nothing older than a year). A snapshot without any is fine.
  const tb = !isEnvelope(snap) ? (rest.tables as Record<string, unknown>).tombstones : undefined
  if (tb !== undefined) {
    if (!Array.isArray(tb) || !tb.every(isTombstone)) throw err(400, 'BAD_SNAPSHOT', 'The deleted-course list is damaged.')
    rest.tables = { ...(rest.tables as object), tombstones: pruneTombstones(tb) }
  }
  if (!isEnvelope(snap)) { clampStamps(rest.tables); if (keepErased !== true) checkErased(newestStamp(rest.tables)); else try { fs.rmSync(erasedFile(), { force: true }) } catch { /* ignore */ } }
  // An encrypted copy is only ever replaced by plain content when the client says so (turning protection off).
  if (!isEnvelope(snap) && allowPlain !== true && isEnvelope(loadSnapshot()?.snapshot)) throw err(409, 'WOULD_UNPROTECT', 'The saved copy is protected, so it was not replaced with an unprotected one. Unlock protection and save again.')
  const savedBy = typeof device === 'string' ? device.replace(/[^\w-]/g, '').slice(0, 40) : ''
  const base = opts.base ?? (typeof bodyBase === 'string' ? bodyBase : undefined)
  if (base !== undefined) {
    const m = snapshotMeta()
    if (m.exists && m.savedAt !== base && m.savedBy !== savedBy) throw err(409, 'CONFLICT', 'Another device saved newer progress. Merge it and save again.', { savedAt: m.savedAt })
  }
  return commit(rest, savedBy, opts.backupGapMs ?? BACKUP_GAP_MS)
}

// A small progress-only update sent while the page closes: the current position (db.meta "resume") and the progress rows that changed.
// It is merged into the plain snapshot by updatedAt, never replacing anything newer. An encrypted copy cannot be merged here (409), the normal save covers it.
export const PATCH_MAX = 60_000
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const VIEWS = new Set(['home', 'book', 'mixed', 'field', 'course', 'concept'])
export function patchSnapshot(patch: unknown, opts: { backupGapMs?: number } = {}): { savedAt: string; bytes: number; synced?: boolean } {
  if (!isObj(patch) || Buffer.byteLength(JSON.stringify(patch)) > PATCH_MAX) throw err(413, 'TOO_BIG', 'Update too large.')
  checkErased(newestStamp({ a: [...(Array.isArray(patch.progress) ? patch.progress : []), ...(isObj(patch.resume) ? [patch.resume] : []), ...(Array.isArray(patch.tombstones) ? patch.tombstones : [])] }))
  const cur = loadSnapshot()
  if (!cur) throw err(409, 'NO_SNAPSHOT', 'There is no saved copy to update yet.')
  if (isEnvelope(cur.snapshot)) throw err(409, 'PROTECTED', 'The saved copy is protected; it is updated by the normal save.')
  const snap = JSON.parse(JSON.stringify(cur.snapshot)) as Record<string, any>
  const { savedAt: _a, savedBy: _b, ...rest } = snap
  const tables = (rest.tables = isObj(rest.tables) ? rest.tables : {})
  const rows = (t: string): any[] => (Array.isArray(tables[t]) ? tables[t] : (tables[t] = []))
  let changed = false
  const upsert = (t: string, key: string, row: Record<string, any>) => {
    const list = rows(t)
    const i = list.findIndex((r) => r?.[key] === row[key])
    if (i >= 0 && (list[i].updatedAt ?? 0) >= row.updatedAt) return
    if (i >= 0) list[i] = row; else list.push(row)
    changed = true
  }
  for (const r of Array.isArray(patch.progress) ? patch.progress.slice(0, 50) : []) {
    if (isObj(r) && typeof r.conceptId === 'string' && r.conceptId && r.conceptId.length < 200 && isObj(r.state) && typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt))
      upsert('progress', 'conceptId', { conceptId: r.conceptId, courseId: typeof r.courseId === 'string' ? r.courseId : r.conceptId.replace(/^f:/, '').split('.')[0], state: r.state, updatedAt: r.updatedAt })
  }
  // Deleted courses/projects reported by the closing device (at most 20): recorded, and the rows they cover are removed. Progress rows of an already deleted course are not brought back.
  const incoming = (Array.isArray(patch.tombstones) ? patch.tombstones.slice(0, 20) : []).filter(isTombstone)
  if (incoming.length) {
    tables.tombstones = pruneTombstones([...(Array.isArray(tables.tombstones) ? tables.tombstones.filter(isTombstone) : []), ...incoming])
    changed = true
  }
  if (Array.isArray(tables.tombstones) && tables.tombstones.length) {
    const size = () => Object.values(tables).reduce((n: number, v: any) => n + (Array.isArray(v) ? v.length : 0), 0)
    const n = size()
    applyTombstones(tables)
    if (size() !== n) changed = true
  }
  const rs = patch.resume
  if (isObj(rs) && rs.key === 'resume' && isObj(rs.value) && typeof rs.updatedAt === 'number' && Number.isFinite(rs.updatedAt)) {
    const v = rs.value
    const str = (x: unknown) => (typeof x === 'string' && x.length < 200 ? x : undefined)
    upsert('meta', 'key', { key: 'resume', value: { courseId: str(v.courseId), conceptId: str(v.conceptId), field: str(v.field), ...(typeof v.view === 'string' && VIEWS.has(v.view) ? { view: v.view } : {}), ...(typeof v.tab === 'string' && v.tab.length <= 20 && /^[a-z]+$/.test(v.tab) ? { tab: v.tab } : {}), ...(typeof v.settings === 'boolean' ? { settings: v.settings } : {}), at: typeof v.at === 'number' ? v.at : rs.updatedAt }, updatedAt: rs.updatedAt })
  }
  clampStamps(tables)
  if (!changed) return { savedAt: cur.savedAt, bytes: 0 }
  const device = typeof patch.device === 'string' ? patch.device.replace(/[^\w-]/g, '').slice(0, 40) : ''
  // Only a device that had seen the latest copy becomes its author. If another device saved in between, the author is left blank, so both devices pull and merge next time.
  const m = snapshotMeta()
  const inSync = (typeof patch.base === 'string' && patch.base === m.savedAt) || (!!device && m.savedBy === device)
  return { ...commit(rest, inSync ? device : '', opts.backupGapMs ?? BACKUP_GAP_MS), synced: inSync }
}

// The saved snapshot, or the .bak if the main file is unreadable; null when there is none.
export function loadSnapshot(): { snapshot: unknown; savedAt: string } | null {
  const f = dataFile()
  for (const p of [f, f + '.bak']) {
    try {
      const snap = JSON.parse(fs.readFileSync(p, 'utf8'))
      if (isSnap(snap)) return { snapshot: snap, savedAt: typeof snap.savedAt === 'string' ? snap.savedAt : fs.statSync(p).mtime.toISOString() }
    } catch { /* try the next one */ }
  }
  try { // both unreadable: the timestamped copies, newest first. Nothing is deleted or renamed.
    const dir = backupDir()
    for (const n of fs.readdirSync(dir).filter((n) => /^learnos-data-.*\.json$/.test(n)).sort().reverse()) {
      try {
        const p = path.join(dir, n)
        const snap = JSON.parse(fs.readFileSync(p, 'utf8'))
        if (isSnap(snap)) { console.warn(`learnos: the saved copy is unreadable; restored from backup ${n}`); return { snapshot: snap, savedAt: typeof snap.savedAt === 'string' ? snap.savedAt : fs.statSync(p).mtime.toISOString() } }
      } catch { /* try an older one */ }
    }
  } catch { /* no backups folder */ }
  return null
}

// "Erase all my data": the saved copy, its .bak, the sidecar and every timestamped backup. Without this the next start restores everything.
export function eraseSnapshot(): { erased: number } {
  let erased = 0
  const rm = (p: string) => { try { fs.rmSync(p, { force: true }); erased++ } catch { /* already gone */ } }
  for (const p of [dataFile(), dataFile() + '.bak', metaFile()]) if (fs.existsSync(p)) rm(p)
  try { for (const n of fs.readdirSync(backupDir())) if (/^learnos-data-.*\.json$/.test(n)) rm(path.join(backupDir(), n)) } catch { /* no backups folder */ }
  try { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(erasedFile(), JSON.stringify({ erasedAt: Date.now() })) } catch { /* the erase itself still happened */ }
  return { erased }
}

// Who saved last and when, without reading the whole snapshot.
export function snapshotMeta(): { exists: boolean; savedAt?: string; savedBy?: string } {
  try { const m = JSON.parse(fs.readFileSync(metaFile(), 'utf8')); if (typeof m.savedAt === 'string' && fs.existsSync(dataFile())) return { exists: true, savedAt: m.savedAt, savedBy: m.savedBy || undefined } } catch { /* no sidecar yet */ }
  const d = loadSnapshot()
  return d ? { exists: true, savedAt: d.savedAt, savedBy: (d.snapshot as any).savedBy } : { exists: false }
}
