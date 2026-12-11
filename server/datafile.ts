import fs from 'node:fs'
import path from 'node:path'

// Local mode only: one snapshot of the learner's data (the same JSON as the in-app backup, no API keys) kept in a file on this computer.
export const DATA_MAX = 50 * 1024 * 1024
export const dataDir = () => path.resolve(process.env.LEARNOS_DATA_DIR || path.join(process.cwd(), 'data'))
export const dataFile = () => path.join(dataDir(), 'learnos-data.json')

// A passphrase-protected snapshot (src/protect.ts) is an opaque envelope: the server checks its shape only and never sees the passphrase.
export const isEnvelope = (v: any) => !!v && typeof v === 'object' && !Array.isArray(v) && v.app === 'learnos' && v.v === 1 && v.kdf === 'PBKDF2-SHA256' && Number.isInteger(v.iter) && v.iter >= 1 && v.iter <= 10_000_000 &&
  ['salt', 'rsalt', 'iv', 'ct'].every((k) => typeof v[k] === 'string') && [v.wrap, v.rwrap].every((w) => !!w && typeof w.iv === 'string' && typeof w.ct === 'string')
const isSnap = (v: any) => isEnvelope(v) || (!!v && typeof v === 'object' && !Array.isArray(v) && v.app === 'learnos' && typeof v.schema === 'number' && !!v.tables && typeof v.tables === 'object')

// Write to a temp file, keep the old copy as .bak, then rename into place, so a crash never leaves half a file.
// The snapshot carries `savedAt` and `savedBy` (a random id of the browser that saved it, from the client's `device`), so another device can tell its copy is older.
export const metaFile = () => path.join(dataDir(), 'learnos-data.meta.json')
export function saveSnapshot(snap: unknown): { savedAt: string; bytes: number } {
  if (!isSnap(snap)) throw Object.assign(new Error('Not a LearnOS snapshot.'), { status: 400, code: 'BAD_SNAPSHOT' })
  const savedAt = new Date().toISOString()
  const { device, allowPlain, ...rest } = snap as Record<string, unknown>
  // An encrypted copy is only ever replaced by plain content when the client says so (turning protection off).
  if (!isEnvelope(snap) && allowPlain !== true && isEnvelope(loadSnapshot()?.snapshot)) throw Object.assign(new Error('The saved copy is protected, so it was not replaced with an unprotected one. Unlock protection and save again.'), { status: 409, code: 'WOULD_UNPROTECT' })
  const savedBy = typeof device === 'string' ? device.replace(/[^\w-]/g, '').slice(0, 40) : ''
  const text = JSON.stringify({ ...rest, savedAt, ...(savedBy ? { savedBy } : {}) })
  const bytes = Buffer.byteLength(text)
  if (bytes > DATA_MAX) throw Object.assign(new Error('Snapshot too large.'), { status: 413, code: 'TOO_BIG' })
  const f = dataFile()
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const tmp = `${f}.${process.pid}.tmp`
  fs.writeFileSync(tmp, text)
  try { if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak') } catch { /* no backup copy this time */ }
  fs.renameSync(tmp, f)
  try { fs.writeFileSync(metaFile(), JSON.stringify({ savedAt, savedBy })) } catch { /* the full file still has both */ }
  return { savedAt, bytes }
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
  return null
}

// Who saved last and when, without reading the whole snapshot.
export function snapshotMeta(): { exists: boolean; savedAt?: string; savedBy?: string } {
  try { const m = JSON.parse(fs.readFileSync(metaFile(), 'utf8')); if (typeof m.savedAt === 'string' && fs.existsSync(dataFile())) return { exists: true, savedAt: m.savedAt, savedBy: m.savedBy || undefined } } catch { /* no sidecar yet */ }
  const d = loadSnapshot()
  return d ? { exists: true, savedAt: d.savedAt, savedBy: (d.snapshot as any).savedBy } : { exists: false }
}
