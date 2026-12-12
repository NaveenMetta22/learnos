// Lesson-time lookups in the learner's own files. Everything here reads the on-device store (never sent anywhere by itself): the caller sends only the
// returned few short extracts with a concept request.
import { DocIndex } from './docindex.ts'
import { defaultStore, type DocStore } from './docstore.ts'
import { moduleSection } from './docoutline.ts'

export interface LocalExtract { file: string; page: number; text: string }
const courseOf = (conceptId: string) => conceptId.replace(/^f:/, '').split('.')[0]

// At most two extracts of at most 700 characters, from different pages, each with file and page. [] when the course has no stored files.
export async function localExtractsFor(courseId: string, query: string, store: DocStore = defaultStore()): Promise<LocalExtract[]> {
  try {
    const row = await store.getCourse(courseOf(courseId))
    if (!row || !query.trim()) return []
    const docs = (await Promise.all(row.sig.split(',').filter(Boolean).map((h) => store.getDoc(courseOf(courseId), h)))).filter((d): d is NonNullable<typeof d> => !!d)
    if (!docs.length) return []
    return DocIndex.fromJSON(row.index, docs).extracts(query, 2, 700).map((h) => ({ file: h.file, page: h.page, text: h.text.slice(0, 700) }))
  } catch { return [] }
}

// Moves what was read before the course existed to the real course id (the id is known only once the plan is made), then drops the temporary copy.
export async function adoptDocs(fromId: string, toId: string, store: DocStore = defaultStore()): Promise<void> {
  try {
    if (fromId === toId) return
    const row = await store.getCourse(fromId)
    if (!row) return
    for (const h of row.sig.split(',').filter(Boolean)) { const d = await store.getDoc(fromId, h); if (d) await store.putDoc(toId, d) }
    await store.putCourse({ ...row, courseId: toId })
    await store.deleteCourse(fromId)
  } catch { /* the course still works; only the local lookups are missing */ }
}

// The text of one module (module handbooks), cut again from the stored files. '' when not found.
export async function moduleTextFor(courseId: string, module: string, store: DocStore = defaultStore()): Promise<string> {
  try {
    const row = await store.getCourse(courseId)
    if (!row) return ''
    const docs = (await Promise.all(row.sig.split(',').filter(Boolean).map((h) => store.getDoc(courseId, h)))).filter((d): d is NonNullable<typeof d> => !!d)
    return moduleSection(row.outline, docs, module)
  } catch { return '' }
}
