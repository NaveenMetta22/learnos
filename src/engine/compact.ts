// What the planner receives from the learner's files. Files are read here, in the browser, by the document engine (docstore.ts): the AI only ever
// gets the compact outline text (topics, key terms, short gist). The full text and the search index stay on this device, keyed by course.
import { compactForPlan as compactDocs, defaultStore, type Compact, type DocStore } from './docstore.ts'
import type { ReadProgress } from './docread.ts'
import type { ModuleInfo } from './docoutline.ts'

export interface Packed {
  text: string // the compact plan text (what leaves the page)
  note: string // honest notes, plain words
  modules: ModuleInfo[]
  full?: Compact // outline, docs and index (local only)
}
export interface PackOpts { courseId?: string; signal?: AbortSignal; onProgress?: (p: ReadProgress & { fileIndex: number; files: number }) => void; store?: DocStore }

// Plain-words notes from the read stats: what was skipped, cut or scanned.
export function notesOf(c: Compact): string {
  const n: string[] = []
  for (const s of c.stats.skipped) n.push(`${s.name.slice(0, 40)}: ${s.reason}`)
  const nf = (v: string) => Number(v).toLocaleString('en-US')
  for (const x of c.stats.notes) n.push(x.replace(/indexed first (\d+) of (\d+) pages/, (_m, a, b) => `indexed first ${nf(a)} of ${nf(b)} pages.`))
  for (const s of c.stats.scanned) n.push(`${s.slice(0, 40)}: no text found, it may be a scan.`)
  return n.join(' ')
}

export async function compactForPlan(files: File[], opts: PackOpts = {}): Promise<Packed> {
  const names = files.map((f) => f.name)
  try {
    const c = await compactDocs(files, {
      courseId: opts.courseId, store: opts.courseId ? (opts.store ?? defaultStore()) : null, maxTokens: 3000, signal: opts.signal,
      onProgress: opts.onProgress ? (p) => opts.onProgress!({ ...p, fileIndex: Math.max(1, names.indexOf(p.file) + 1), files: files.length }) : undefined,
    })
    return { text: c.planText, note: notesOf(c), modules: c.outline.modules, full: c }
  } catch (e) {
    if (opts.signal?.aborted) throw e
    return { text: '', note: 'Those files could not be read.', modules: [] }
  }
}
