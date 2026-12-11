import Dexie, { type Table } from 'dexie'
import { forgetTried, rememberRungs, rememberTestedOut, rememberTried, triedOf } from './engine/complete.ts'
import type { CardState, ConceptPack, Course, Evidence, Idea, Project } from './types.ts'

// Everything the learner owns lives in this browser (IndexedDB). Lessons are stored too, so
// coming back never costs a new model call.

interface PackRec { conceptId: string; courseId: string; pack: ConceptPack; fetchedAt: number }
interface ProgressRec { conceptId: string; courseId: string; state: CardState; updatedAt: number }
type EvRec = Evidence & { id?: number; courseId: string }
interface MetaRec { key: string; value: unknown }

export const db = new Dexie('learnos') as Dexie & {
  courses: Table<Course, string>
  packs: Table<PackRec, string>
  progress: Table<ProgressRec, string>
  evidence: Table<EvRec, number>
  meta: Table<MetaRec, string>
  projects: Table<Project, string>
}
db.version(1).stores({
  courses: 'id, subject, lastActiveAt',
  packs: 'conceptId, courseId',
  progress: 'conceptId, courseId',
  evidence: '++id, conceptId, courseId, at',
  meta: 'key',
})

db.version(2).stores({ projects: 'id, courseId, updatedAt' })

// Dexie schema changes: add db.version(N).stores({...}).upgrade(tx => ...) below; version 2 needed no upgrade step.

// ---- Backup file: export, strict validation, stepwise upgrade, import ----
export const SCHEMA = 2 // version of the backup file format (not the IndexedDB version)
export const TABLES = ['courses', 'evidence', 'meta', 'packs', 'progress', 'projects'] as const
const KEY: Record<string, string> = { courses: 'id', packs: 'conceptId', progress: 'conceptId', meta: 'key', projects: 'id' }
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
    if (t === 'courses' && rows.some((c) => isObj(c.intent) && INTENT.some((f) => c.intent && (c.intent as Rec)[f] !== undefined && typeof (c.intent as Rec)[f] !== 'string'))) throw new Error(`The "${t}" part of the backup is damaged.`)
    tables[t] = t === 'evidence' ? rows.map(({ id: _id, ...r }) => r) : rows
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
const THIS_DEVICE = new Set(['learnos.device', 'learnos.diskSavedAt', 'learnos.debug'])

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
export async function importAll(json: unknown): Promise<void> {
  const b = validateBackup(json)
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear()
      await db.table(t).bulkAdd(b.tables[t])
    }
  })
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

export async function deleteCourse(id: string): Promise<void> {
  await db.transaction('rw', [db.courses, db.evidence, db.packs, db.progress, db.projects, db.meta], async () => {
    const c = await db.courses.get(id)
    const ids = c?.concepts.map((k) => k.id) ?? []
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
export const putCourse = (c: Course) => db.courses.put(c)
export const touchCourse = (id: string, conceptId?: string) =>
  db.courses.update(id, { lastActiveAt: Date.now(), ...(conceptId ? { lastConceptId: conceptId } : {}) })

export async function loadAllEvidence(): Promise<Evidence[]> {
  return db.evidence.toArray()
}
export const addEvidence = (e: Evidence) => db.evidence.add({ ...e, courseId: courseIdOf(e.conceptId) }) // a formula card f:course.n:rung belongs to its course

const note = (p: ConceptPack) => rememberRungs(p.id, p.rungs.map((r) => r.rung)) // which steps this concept really has
export async function getPack(conceptId: string): Promise<ConceptPack | null> {
  const p = (await db.packs.get(conceptId))?.pack ?? null
  if (p) note(p)
  return p
}
export const listPacks = async () => (await db.packs.toArray()).map((r) => r.pack)
if (typeof indexedDB !== 'undefined') db.packs.toArray().then((rs) => rs.forEach((r) => note(r.pack))).catch(() => {}) // after a reload, earlier topics still know their steps
// Which steps were ever asked for, and which topics were tested out: kept in db.meta, mirrored into the engine (see complete.ts).
if (typeof indexedDB !== 'undefined') db.meta.toArray().then((rs) => rs.forEach((r) => {
  if (r.key.startsWith('tried:')) rememberTried(r.key.slice(6), r.value as number[])
  else if (r.key.startsWith('testout:')) rememberTestedOut(r.key.slice(8))
})).catch(() => {})
export const markTried = (conceptId: string, rungs: number[]) => { rememberTried(conceptId, rungs); return db.meta.put({ key: `tried:${conceptId}`, value: triedOf(conceptId) }).catch(() => {}) }
export const markTestedOut = (conceptId: string) => { rememberTestedOut(conceptId); return db.meta.put({ key: `testout:${conceptId}`, value: true }).catch(() => {}) }
export const dropPack = (conceptId: string) => { forgetTried(conceptId); db.meta.delete(`tried:${conceptId}`).catch(() => {}); return db.packs.delete(conceptId) }
export const putPack = (pack: ConceptPack) => { note(pack); return db.packs.put({ conceptId: pack.id, courseId: courseIdOf(pack.id), pack, fetchedAt: Date.now() }) }

export async function getProgress(conceptId: string): Promise<CardState | null> {
  return (await db.progress.get(conceptId))?.state ?? null
}
export const putProgress = (conceptId: string, state: CardState) =>
  db.progress.put({ conceptId, courseId: courseIdOf(conceptId), state, updatedAt: Date.now() })

export async function getCursor(): Promise<{ courseId: string; conceptId: string } | null> {
  return ((await db.meta.get('cursor'))?.value as { courseId: string; conceptId: string }) ?? null
}
export const setCursor = (courseId: string, conceptId: string) => db.meta.put({ key: 'cursor', value: { courseId, conceptId } })

export async function wipeEverything() {
  await db.delete()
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
export const putProject = (p: Project) => db.projects.put({ ...p, updatedAt: Date.now() })
export const deleteProject = (id: string) => db.projects.delete(id)
export async function getIdeas(courseId: string): Promise<Idea[]> {
  return ((await db.meta.get(`ideas:${courseId}`))?.value as Idea[]) ?? []
}
export const setIdeas = (courseId: string, ideas: Idea[]) => db.meta.put({ key: `ideas:${courseId}`, value: ideas })
