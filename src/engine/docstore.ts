// Persistent store for extracted documents, in its own IndexedDB database ('learnos-docs'), keyed by course id and file hash (SHA-256 of the bytes).
// Re-uploading the same file is instant: nothing is read again.
// PRIVACY: this database is never part of the server snapshot or any sync. Uploaded files and their text stay on the device that read them.
import Dexie, { type Table } from 'dexie'
import { readDocs, type ReadDoc, type ReadOpts, type ReadResult } from './docread'
import { buildOutline, toPlanText, type Outline } from './docoutline'
import { DocIndex, type IndexJSON } from './docindex'

export interface DocRow { id: string; courseId: string; hash: string; name: string; bytes: number; at: number; doc: ReadDoc }
export interface CourseRow { courseId: string; sig: string; outline: Outline; index: IndexJSON; bytes: number; at: number }

export interface DocStore {
  getDoc(courseId: string, hash: string): Promise<ReadDoc | undefined>
  putDoc(courseId: string, doc: ReadDoc): Promise<void>
  getCourse(courseId: string): Promise<CourseRow | undefined>
  putCourse(row: CourseRow): Promise<void>
  deleteCourse(courseId: string): Promise<void>
  usage(courseId?: string): Promise<{ files: number; bytes: number }>
}

const textBytes = (d: ReadDoc) => d.pageTexts.reduce((n, t) => n + t.length * 2, 0) + d.headings.length * 80 + d.bookmarks.length * 80

class DexieDocs extends Dexie {
  docs!: Table<DocRow, string>
  courses!: Table<CourseRow, string>
  constructor() {
    super('learnos-docs')
    this.version(1).stores({ docs: 'id, courseId, hash', courses: 'courseId' })
  }
}

export function dexieStore(): DocStore {
  const db = new DexieDocs()
  return {
    async getDoc(courseId, hash) { return (await db.docs.get(`${courseId}:${hash}`))?.doc },
    async putDoc(courseId, doc) { await db.docs.put({ id: `${courseId}:${doc.hash}`, courseId, hash: doc.hash, name: doc.name, bytes: textBytes(doc), at: Date.now(), doc }) },
    getCourse: (courseId) => db.courses.get(courseId),
    async putCourse(row) { await db.courses.put(row) },
    async deleteCourse(courseId) { await db.transaction('rw', db.docs, db.courses, async () => { await db.docs.where('courseId').equals(courseId).delete(); await db.courses.delete(courseId) }) },
    async usage(courseId) {
      const rows = courseId ? await db.docs.where('courseId').equals(courseId).toArray() : await db.docs.toArray()
      const cs = courseId ? [await db.courses.get(courseId)] : await db.courses.toArray()
      return { files: rows.length, bytes: rows.reduce((n, r) => n + r.bytes, 0) + cs.reduce((n, c) => n + (c?.bytes ?? 0), 0) }
    },
  }
}

// In-memory store: used by tests and when IndexedDB is unavailable (private mode); nothing persists then.
export function memoryStore(): DocStore {
  const docs = new Map<string, DocRow>(), courses = new Map<string, CourseRow>()
  return {
    async getDoc(c, h) { return docs.get(`${c}:${h}`)?.doc },
    async putDoc(c, doc) { docs.set(`${c}:${doc.hash}`, { id: `${c}:${doc.hash}`, courseId: c, hash: doc.hash, name: doc.name, bytes: textBytes(doc), at: Date.now(), doc }) },
    async getCourse(c) { return courses.get(c) },
    async putCourse(r) { courses.set(r.courseId, r) },
    async deleteCourse(c) { for (const [k, v] of docs) if (v.courseId === c) docs.delete(k); courses.delete(c) },
    async usage(c) {
      const rows = [...docs.values()].filter((r) => !c || r.courseId === c)
      const cs = [...courses.values()].filter((r) => !c || r.courseId === c)
      return { files: rows.length, bytes: rows.reduce((n, r) => n + r.bytes, 0) + cs.reduce((n, r) => n + r.bytes, 0) }
    },
  }
}

let shared: DocStore | null = null
export function defaultStore(): DocStore {
  if (!shared) shared = typeof indexedDB !== 'undefined' ? dexieStore() : memoryStore()
  return shared
}

export const deleteCourseDocs = (courseId: string, store: DocStore = defaultStore()) => store.deleteCourse(courseId)
export const docUsage = (courseId?: string, store: DocStore = defaultStore()) => store.usage(courseId)

export interface PlanStats {
  files: number; pages: number; indexedPages: number; chars: number
  cached: number; skipped: { name: string; reason: string }[]
  scanned: string[]; notes: string[]; planChars: number; planTokens: number
}
export interface Compact { planText: string; outline: Outline; stats: PlanStats; docs: ReadDoc[]; index: DocIndex }
export type CompactOpts = ReadOpts & { courseId?: string; store?: DocStore | null; maxTokens?: number }

// One call for the app: read locally (cache aware), outline, index, and the compact text the AI may see.
export async function compactForPlan(files: File[], opts: CompactOpts = {}): Promise<Compact> {
  const { courseId, maxTokens = 3000 } = opts
  const store = courseId ? (opts.store === undefined ? defaultStore() : opts.store) : null
  const res: ReadResult = await readDocs(files, {
    ...opts,
    lookup: store && courseId ? (h) => store.getDoc(courseId, h) : opts.lookup,
    onDoc: store && courseId ? (d) => store.putDoc(courseId, d) : opts.onDoc,
  })
  const docs = res.docs
  const sig = docs.map((d) => d.hash).sort().join(',')
  let outline: Outline, index: DocIndex
  const rec = store && courseId ? await store.getCourse(courseId) : undefined
  if (rec && rec.sig === sig) { outline = rec.outline; index = DocIndex.fromJSON(rec.index, docs) }
  else {
    outline = buildOutline(docs)
    index = DocIndex.build(docs)
    if (store && courseId && docs.length) {
      const json = index.toJSON()
      await store.putCourse({ courseId, sig, outline, index: json, bytes: JSON.stringify(json.post).length * 2 + JSON.stringify(outline).length * 2, at: Date.now() })
    }
  }
  const planText = toPlanText(outline, maxTokens)
  const notes = docs.flatMap((d) => d.notes.filter((n) => /^indexed first/.test(n)).map((n) => `${d.name}: ${n}`))
  return {
    planText, outline, docs, index,
    stats: {
      files: docs.length, pages: docs.reduce((n, d) => n + d.pages, 0), indexedPages: docs.reduce((n, d) => n + d.indexedPages, 0),
      chars: docs.reduce((n, d) => n + d.pageTexts.reduce((m, t) => m + t.length, 0), 0), cached: res.cached, skipped: res.skipped,
      scanned: docs.filter((d) => d.scanned).map((d) => d.name), notes, planChars: planText.length, planTokens: Math.ceil(planText.length / 4),
    },
  }
}
