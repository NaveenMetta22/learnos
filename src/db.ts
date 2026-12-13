import Dexie, { type Table } from 'dexie'
import { forgetCleared, forgetTried, hasClearedFlag, rememberCleared, rememberRungs, rememberTestedOut, rememberTried, triedOf } from './engine/complete.ts'
import { conceptCleared } from './engine/depth.ts'
import { parseTeach, type Teach } from './engine/teachlog.ts'
import { syncNow } from './clock.ts'
import { isTombstone, pruneTombstones, type Tombstone } from './merge.ts'
import type { CardState, ConceptPack, Course, Evidence, Idea, Project } from './types.ts'

// Everything the learner owns lives in this browser (IndexedDB). Lessons are stored too, so
// coming back never costs a new model call.

interface PackRec { conceptId: string; courseId: string; pack: ConceptPack; fetchedAt: number }
interface ProgressRec { conceptId: string; courseId: string; state: CardState; updatedAt: number }
type EvRec = Evidence & { id?: number; courseId: string }
interface MetaRec { key: string; value: unknown; updatedAt?: number }

export const db = new Dexie('learnos') as Dexie & {
  courses: Table<Course, string>
  packs: Table<PackRec, string>
  progress: Table<ProgressRec, string>
  evidence: Table<EvRec, number>
  meta: Table<MetaRec, string>
  projects: Table<Project, string>
  tombstones: Table<Tombstone, [string, string]>
}
db.version(1).stores({
  courses: 'id, subject, lastActiveAt',
  packs: 'conceptId, courseId',
  progress: 'conceptId, courseId',
  evidence: '++id, conceptId, courseId, at',
  meta: 'key',
})

db.version(2).stores({ projects: 'id, courseId, updatedAt' })

// Version 4: a deleted course leaves a tombstone, so a device that still has it cannot bring it back when they sync (see merge.ts).
db.version(4).stores({ tombstones: '[kind+id]' })

// Version 3: courses get an updatedAt, so two devices that both changed can be merged row by row (see merge.ts). No index change.
db.version(3).stores({}).upgrade((tx) => tx.table('courses').toCollection().modify((c: { updatedAt?: number; lastActiveAt?: number; createdAt?: number }) => { if (c.updatedAt === undefined) c.updatedAt = c.lastActiveAt ?? c.createdAt ?? 0 }))

// Every write to courses and meta stamps updatedAt, so no call site has to remember. Rows brought in by an import or merge keep the stamp they came with.
let stamping = true
const stampOn = (t: 'courses' | 'meta') => {
  db.table(t).hook('creating', (_k, obj: { updatedAt?: number }) => { if (stamping && obj.updatedAt === undefined) obj.updatedAt = syncNow() })
  db.table(t).hook('updating', (mods: object) => (stamping && !('updatedAt' in mods) ? { updatedAt: syncNow() } : undefined))
}
stampOn('courses')
stampOn('meta')

// Dexie schema changes: add db.version(N).stores({...}).upgrade(tx => ...) below; version 2 needed no upgrade step.

// ---- Backup file: export, strict validation, stepwise upgrade, import ----
export const SCHEMA = 2 // version of the backup file format (not the IndexedDB version)
export const TABLES = ['courses', 'evidence', 'meta', 'packs', 'progress', 'projects', 'tombstones'] as const
const KEY: Record<string, string> = { courses: 'id', packs: 'conceptId', progress: 'conceptId', meta: 'key', projects: 'id', tombstones: 'id' }
const MAX_BYTES = 50 * 1024 * 1024
type Rec = Record<string, unknown>
export interface Backup { app: 'learnos'; schema: number; exportedAt: string; tables: Record<string, Rec[]>; local: Record<string, string> }
const SECRET = 'learnos.keys' // the learner's model keys: never in a backup, never restored from one
const INTENT = ['place', 'region', 'level', 'subject', 'topic', 'goal', 'field']
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)

// UPGRADES[n] turns a schema-n file into schema n+1. Steps must tolerate missing fields.
export const UPGRADES: Record<number, (b: Rec) => Rec> = {
  1: (b) => ({ ...b, local: isObj(b.local) ? b.local : {} }), // v1 files had no local settings
}

export function validateBackup(raw: unknown): Backup {
  if (!isObj(raw) || raw.app !== 'learnos') throw new Error('This is not a LearnOS backup file.')
  let v = raw.schema
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new Error('This backup has no valid version.')
  if (v > SCHEMA) throw new Error('This backup was made by a newer version of LearnOS. Update the app first.')
  let b: Rec = raw
  for (; v < SCHEMA; v++) b = UPGRADES[v](b)
  if (!isObj(b.tables)) throw new Error('The backup has no data in it.')
  const tables: Record<string, Rec[]> = {}
  for (const t of TABLES) {
    const rows = b.tables[t] ?? []
    if (!Array.isArray(rows) || !rows.every(isObj)) throw new Error(`The "${t}" part of the backup is damaged.`)
    if (KEY[t] && !rows.every((r) => typeof r[KEY[t]] === 'string' && r[KEY[t]] !== '')) throw new Error(`The "${t}" part of the backup has a bad id.`)
    // evidence ids are auto-numbered by the database, so they are not carried over
    if (t === 'tombstones' && !rows.every(isTombstone)) throw new Error(`The "${t}" part of the backup is damaged.`)
    if (t === 'courses' && rows.some((c) => isObj(c.intent) && INTENT.some((f) => c.intent && (c.intent as Rec)[f] !== undefined && typeof (c.intent as Rec)[f] !== 'string'))) throw new Error(`The "${t}" part of the backup is damaged.`)
    tables[t] = t === 'evidence' ? rows.map(({ id: _id, ...r }) => r) : t === 'tombstones' ? pruneTombstones(rows as unknown as Tombstone[]) as unknown as Rec[] : rows
  }
  const local: Record<string, string> = {}
  if (b.local !== undefined) {
    if (!isObj(b.local)) throw new Error('The saved settings in the backup are damaged.')
    for (const [k, val] of Object.entries(b.local)) if (k.startsWith('learnos.') && k !== SECRET && typeof val === 'string') local[k] = val
  }
  return { app: 'learnos', schema: SCHEMA, exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : '', tables, local }
}

export function parseBackup(text: string): Backup {
  if (text.length > MAX_BYTES) throw new Error('This file is too large to be a LearnOS backup (limit 50 MB).')
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error('This file is not readable as a backup.') }
  return validateBackup(raw)
}

// Per-browser values that must never travel in a snapshot: a restored tablet would take the laptop's device id and never see newer copies.
const THIS_DEVICE = new Set(['learnos.device', 'learnos.diskSavedAt', 'learnos.dirty', 'learnos.debug', 'learnos.link'])

export async function exportAll(): Promise<Backup> {
  const tables: Record<string, Rec[]> = {}
  for (const t of TABLES) tables[t] = (await db.table(t).toArray()) as Rec[]
  const local: Record<string, string> = {}
  try {
    for (const k of Object.keys(localStorage)) {
      const val = localStorage.getItem(k)
      if (k.startsWith('learnos.') && k !== SECRET && !THIS_DEVICE.has(k) && val !== null) local[k] = val
    }
  } catch { /* no localStorage */ }
  return { app: 'learnos', schema: SCHEMA, exportedAt: new Date().toISOString(), tables, local }
}

// Replace mode only: the caller must have confirmed. One transaction, so a failure leaves data untouched.
// A restore by the learner (the default) re-stamps the rows with the current time: the disk copy and the other device may still hold tombstones for what the old
// backup brings back, and rows with their old stamps would be deleted again by the next merge. Sync (disk copy taken or merged) passes keepStamps.
export async function importAll(json: unknown, opts: { keepStamps?: boolean } = {}): Promise<void> {
  const b = validateBackup(json)
  const now = syncNow() // the corrected clock: restored rows must not be older than another device's tombstones
  const STAMPED = ['courses', 'packs', 'progress', 'meta', 'projects']
  stamping = false
  try {
    await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
      for (const t of TABLES) {
        await db.table(t).clear()
        await db.table(t).bulkAdd(!opts.keepStamps && STAMPED.includes(t) ? b.tables[t].map((r) => ({ ...r, updatedAt: now })) : b.tables[t])
      }
    })
  } finally { stamping = true }
  try {
    Object.keys(localStorage).filter((k) => k.startsWith('learnos.') && k !== SECRET && !THIS_DEVICE.has(k)).forEach((k) => localStorage.removeItem(k))
    for (const [k, val] of Object.entries(b.local)) if (!THIS_DEVICE.has(k)) localStorage.setItem(k, val)
  } catch { /* ignore */ }
}

export const courseIdOf = (conceptId: string) => conceptId.replace(/^f:/, '').split('.')[0] // a formula card id f:course.n:rung belongs to its course

export async function migrateOnce(): Promise<void> {
  if ((await db.meta.get('migrated-v1'))?.value) return
  try {
    const rawCourse = localStorage.getItem('learnos.course.v1')
    const rawEv = localStorage.getItem('learnos.evidence.v1')
    if (rawCourse) {
      const c = JSON.parse(rawCourse) as { query: string; outline: { title: string; intent: Course['intent']; concepts: Course['concepts'] } }
      const id = courseIdOf(c.outline.concepts[0].id)
      if (!(await db.courses.get(id))) {
        await db.courses.put({
          id,
          subject: c.outline.intent.subject || 'General',
          query: c.query,
          title: c.outline.title,
          intent: c.outline.intent,
          concepts: c.outline.concepts,
          addedFromClass: {},
          createdAt: Date.now(),
          lastActiveAt: Date.now(),
        })
      }
    }
    if (rawEv) {
      const evs = JSON.parse(rawEv) as Evidence[]
      await db.evidence.bulkAdd(evs.map((e) => ({ ...e, courseId: courseIdOf(e.conceptId) })))
    }
    await db.meta.put({ key: 'migrated-v1', value: true })
  } catch {
    /* try again next boot */
  }
}

export const listCourses = () => db.courses.orderBy('lastActiveAt').reverse().filter((c) => !c.archived).toArray()
export type ArchivedCourse = Course & { archivedAt?: number }
export const listArchived = () => db.courses.filter((c) => !!c.archived).toArray().then((a) => a.sort((x, y) => ((y as ArchivedCourse).archivedAt ?? y.lastActiveAt) - ((x as ArchivedCourse).archivedAt ?? x.lastActiveAt)) as ArchivedCourse[])

// Pure: which row ids belong to a course. A row belongs if its courseId matches or its concept id is one of the course's (or starts with "<course>.").
export function ownedKeys<T>(rows: T[], courseId: string, conceptIds: string[], keyOf: (r: T) => unknown, conceptOf: (r: T) => string, courseOf: (r: T) => string | undefined): unknown[] {
  const own = new Set(conceptIds)
  return rows.filter((r) => courseOf(r) === courseId || own.has(conceptOf(r)) || courseIdOf(conceptOf(r)) === courseId).map(keyOf)
}
// Pure: localStorage keys and 'learnos.recent' JSON with this course removed.
export function scrubLocal(keys: string[], recentJson: string | null, courseId: string): { remove: string[]; recent: string | null } {
  const remove = keys.filter((k) => k.startsWith('learnos.course:') && (k === `learnos.course:${courseId}` || k.startsWith(`learnos.course:${courseId}:`)))
  let recent: string | null = null
  try {
    const r = JSON.parse(recentJson ?? '[]')
    if (Array.isArray(r)) recent = JSON.stringify(r.filter((e) => e?.courseId !== courseId))
  } catch { /* unreadable: leave it */ }
  return { remove, recent }
}

// Pure: this course's per-concept meta keys (teach:/tried:/cleared:/testout:/testout-tried:), judged by the concept id inside the key.
const CONCEPT_META = ['teach:', 'tried:', 'cleared:', 'testout:', 'testout-tried:', 'renewfail:']
export function courseMetaKeys(keys: string[], courseId: string, conceptIds: string[]): string[] {
  const own = new Set(conceptIds)
  return keys.filter((k) => {
    const pre = CONCEPT_META.find((x) => k.startsWith(x))
    return !!pre && (own.has(k.slice(pre.length)) || courseIdOf(k.slice(pre.length)) === courseId)
  })
}

export async function deleteCourse(id: string): Promise<void> {
  await db.transaction('rw', [db.courses, db.evidence, db.packs, db.progress, db.projects, db.meta, db.tombstones], async () => {
    await db.tombstones.put({ kind: 'course', id, deletedAt: syncNow() })
    const c = await db.courses.get(id)
    const ids = c?.concepts.map((k) => k.id) ?? []
    const metaKeys = courseMetaKeys((await db.meta.toCollection().primaryKeys()) as string[], id, ids)
    await db.meta.bulkDelete(metaKeys)
    metaKeys.filter((k) => k.startsWith('cleared:') || k.startsWith('testout:')).forEach((k) => forgetCleared(k.slice(k.indexOf(':') + 1))) // erased data forgets what it cleared
    const ev = ownedKeys(await db.evidence.toArray(), id, ids, (r) => r.id, (r) => r.conceptId, (r) => r.courseId)
    await db.evidence.bulkDelete(ev as number[])
    await db.packs.bulkDelete(ownedKeys(await db.packs.toArray(), id, ids, (r) => r.conceptId, (r) => r.conceptId, (r) => r.courseId) as string[])
    await db.progress.bulkDelete(ownedKeys(await db.progress.toArray(), id, ids, (r) => r.conceptId, (r) => r.conceptId, (r) => r.courseId) as string[])
    await db.projects.where('courseId').equals(id).delete()
    await db.meta.delete(`ideas:${id}`)
    const cur = (await db.meta.get('cursor'))?.value as { courseId?: string } | undefined
    if (cur?.courseId === id) await db.meta.delete('cursor')
    await db.courses.delete(id)
  })
  try {
    const { remove, recent } = scrubLocal(Object.keys(localStorage), localStorage.getItem('learnos.recent'), id)
    remove.forEach((k) => localStorage.removeItem(k))
    if (recent !== null) localStorage.setItem('learnos.recent', recent)
  } catch { /* no localStorage */ }
}
export const putCourse = (c: Course) => db.courses.put(c) // updatedAt is stamped by the courses hook
export const touchCourse = (id: string, conceptId?: string) =>
  db.courses.update(id, { lastActiveAt: Date.now(), ...(conceptId ? { lastConceptId: conceptId } : {}) })

export async function loadAllEvidence(): Promise<Evidence[]> {
  return db.evidence.toArray()
}
// Only the first answer to an item is ever evidence: a second tab (or a replay) answering the same item writes nothing. Formula cards (f: ids) are
// asked again on purpose, so each review of one is kept.
export async function addEvidence(e: Evidence): Promise<number | undefined> {
  const rec = { ...e, courseId: courseIdOf(e.conceptId) } // a formula card f:course.n:rung belongs to its course
  const isFormula = e.conceptId.startsWith('f:')
  const id = await db.transaction('rw', db.evidence, async () => {
    if (!isFormula && (await db.evidence.where('conceptId').equals(e.conceptId).filter((x) => x.itemId === e.itemId).count()) > 0) return undefined
    return db.evidence.add(rec)
  })
  if (id !== undefined && !isFormula && !hasClearedFlag(e.conceptId)) {
    // Cleared is remembered the first time it is true, so later misses never lock again what it opened.
    const mine = await db.evidence.where('conceptId').equals(e.conceptId).toArray()
    if (conceptCleared(mine, e.conceptId)) await markCleared(e.conceptId)
  }
  return id
}
export const markCleared = (conceptId: string) => { rememberCleared(conceptId); return db.meta.put({ key: `cleared:${conceptId}`, value: true }).catch(() => {}) }
// A test-out is marked tried BEFORE the first question shows, so leaving or reloading mid-check cannot be used to see questions for free.
// (The old marker lived in localStorage; it is still honoured.)
export const markTestOutTried = (conceptId: string) => db.meta.put({ key: `testout-tried:${conceptId}`, value: true })
export async function testOutTried(conceptId: string): Promise<boolean> {
  try { if (localStorage.getItem(`learnos.testout.${conceptId}`) === '1') return true } catch { /* no localStorage */ }
  return !!(await db.meta.get(`testout-tried:${conceptId}`).catch(() => undefined))?.value
}

const note = (p: ConceptPack) => rememberRungs(p.id, p.rungs.map((r) => r.rung)) // which steps this concept really has
export async function getPack(conceptId: string): Promise<ConceptPack | null> {
  const p = (await db.packs.get(conceptId))?.pack ?? null
  if (p) note(p)
  return p
}
export const listPacks = async () => (await db.packs.toArray()).map((r) => r.pack)
// Which steps were ever asked for, which topics were tested out or cleared: kept in db.meta, mirrored into the engine (see complete.ts).
// The app waits for this before it draws locks (see App boot), so a lock never flashes from a half-loaded engine.
export const loadEngineState = async (): Promise<void> => {
  if (typeof indexedDB === 'undefined') return
  try {
    const [packs, meta] = await Promise.all([db.packs.toArray(), db.meta.toArray()])
    packs.forEach((r) => note(r.pack)) // after a reload, earlier topics still know their steps
    meta.forEach((r) => {
      if (r.key.startsWith('tried:')) rememberTried(r.key.slice(6), r.value as number[])
      else if (r.key.startsWith('testout:')) rememberTestedOut(r.key.slice(8))
      else if (r.key.startsWith('cleared:')) rememberCleared(r.key.slice(8))
    })
  } catch { /* the lessons still open; locks fall back to the live evidence */ }
}
const engineLoaded = loadEngineState()
export const engineReady = () => engineLoaded
export const markTried = (conceptId: string, rungs: number[]) => { rememberTried(conceptId, rungs); return db.meta.put({ key: `tried:${conceptId}`, value: triedOf(conceptId) }).catch(() => {}) }
export const getTeach = async (conceptId: string): Promise<Teach> => parseTeach((await db.meta.get(`teach:${conceptId}`).catch(() => undefined))?.value)
export const putTeach = (conceptId: string, t: Teach) => db.meta.put({ key: `teach:${conceptId}`, value: t }).catch(() => {})
export const markTestedOut = (conceptId: string) => { rememberTestedOut(conceptId); return Promise.all([db.meta.put({ key: `testout:${conceptId}`, value: true }), db.meta.put({ key: `cleared:${conceptId}`, value: true })]).catch(() => {}) }
export const dropPack = (conceptId: string) => { forgetTried(conceptId); db.meta.delete(`tried:${conceptId}`).catch(() => {}); return db.packs.delete(conceptId) }
export const putPack = (pack: ConceptPack) => { note(pack); return db.packs.put({ conceptId: pack.id, courseId: courseIdOf(pack.id), pack, fetchedAt: Date.now() }) }

export async function getProgress(conceptId: string): Promise<CardState | null> {
  return (await db.progress.get(conceptId))?.state ?? null
}
export const putProgress = (conceptId: string, state: CardState): Promise<ProgressRec> => {
  const rec = { conceptId, courseId: courseIdOf(conceptId), state, updatedAt: syncNow() }
  return db.progress.put(rec).then(() => rec)
}

// Where the learner is, kept in the database (not only localStorage) so it travels in the saved copy to the other device. updatedAt is stamped by the meta hook.
export interface Resume { courseId?: string; conceptId?: string; field?: string; view?: 'home' | 'book' | 'mixed'; tab?: string; settings?: boolean; at: number }
export async function getResume(): Promise<Resume | undefined> {
  const v = (await db.meta.get('resume').catch(() => undefined))?.value as Resume | undefined
  return v && typeof v === 'object' && typeof v.at === 'number' ? v : undefined
}
export async function putResume(e: Omit<Resume, 'at'>): Promise<MetaRec> {
  const old = await db.meta.get('resume').catch(() => undefined)
  const o = old?.value as Resume | undefined
  if (old && o && o.courseId === e.courseId && o.conceptId === e.conceptId && o.field === e.field && o.view === e.view && o.tab === e.tab && !!o.settings === !!e.settings) return old // the same place: no write, so nothing to sync
  const rec: MetaRec = { key: 'resume', value: { ...e, at: Date.now() }, updatedAt: syncNow() }
  await db.meta.put(rec)
  return rec
}

export async function getCursor(): Promise<{ courseId: string; conceptId: string } | null> {
  return ((await db.meta.get('cursor'))?.value as { courseId: string; conceptId: string }) ?? null
}
export const setCursor = (courseId: string, conceptId: string) => db.meta.put({ key: 'cursor', value: { courseId, conceptId } })

export async function wipeEverything() {
  // Order matters: stop the autosave first (a save after the delete would recreate the copy on this computer), delete the browser data, then erase the copy.
  try { (await import('./localdata.ts')).haltSaving() } catch { /* not running in the app */ }
  await db.delete()
  // Offline or hosted: nothing to erase there.
  try { await fetch('/api/dataerase', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'erase' }) }) } catch { /* no local server */ }
  try {
    // every setting and name this app keeps in the browser, not only the old course keys
    Object.keys(localStorage).filter((k) => k.startsWith('learnos.')).forEach((k) => localStorage.removeItem(k))
  } catch {
    /* ignore */
  }
  location.reload()
}

export async function askPersist() {
  try {
    await navigator.storage?.persist?.()
  } catch {
    /* not available */
  }
}

export async function getCourseProgress(courseId: string): Promise<Record<string, CardState>> {
  const rows = await db.progress.where('courseId').equals(courseId).toArray()
  return Object.fromEntries(rows.map((r) => [r.conceptId, r.state]))
}

export const listProjects = (courseId: string) => db.projects.where('courseId').equals(courseId).reverse().sortBy('updatedAt')
export const putProject = (p: Project) => db.projects.put({ ...p, updatedAt: syncNow() })
export const deleteProject = (id: string) => db.transaction('rw', [db.projects, db.tombstones], async () => {
  await db.tombstones.put({ kind: 'project', id, deletedAt: syncNow() })
  await db.projects.delete(id)
})
export async function getIdeas(courseId: string): Promise<Idea[]> {
  return ((await db.meta.get(`ideas:${courseId}`))?.value as Idea[]) ?? []
}
export const setIdeas = (courseId: string, ideas: Idea[]) => db.meta.put({ key: `ideas:${courseId}`, value: ideas })
