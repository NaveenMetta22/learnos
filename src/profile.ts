import { db, courseIdOf } from './db.ts'
import { classify, pickProfile, type Profile } from './engine/profile.ts'
import { fieldOf, type ConceptPack } from './types.ts'
import { buildLearned, type LearnedEntry, type LearnedTarget } from './engine/learned.ts'

// What the learner completed in other courses, for linking a new course to it. Off when localStorage `learnos.link` is '0'. Never throws.
export async function loadLearned(target: LearnedTarget): Promise<LearnedEntry[]> {
  try {
    if (localStorage.getItem('learnos.link') === '0') return []
    const [courses, evidence, packs, meta] = await Promise.all([db.courses.toArray(), db.evidence.toArray(), db.packs.toArray(), db.meta.toArray()])
    return buildLearned({
      courses, evidence,
      packs: new Map(packs.map((r) => [r.conceptId, r.pack as ConceptPack])),
      testedOut: new Set(meta.filter((m) => m.key.startsWith('testout:') && m.value).map((m) => m.key.slice(8))),
    }, target)
  } catch { return [] }
}

// The learner profile for one concept, read from this device: all courses (archived too), all evidence, the saved "where it went wrong" notes.
// Never throws: a missing profile only means the lesson is written without it.
export async function loadProfile(conceptId: string): Promise<Profile | undefined> {
  try {
    const [courses, evidence, progress] = await Promise.all([db.courses.toArray(), db.evidence.toArray(), db.progress.toArray()])
    const course = courses.find((c) => c.id === courseIdOf(conceptId))
    const k = course?.concepts.find((x) => x.id === conceptId)
    if (!course || !k) return undefined
    const p = pickProfile(classify(courses, evidence), progress.map((r) => ({ conceptId: r.conceptId, updatedAt: r.updatedAt, state: { diag: r.state?.diag } })), { conceptId, title: k.title, oneLine: k.oneLine, subject: course.subject, field: fieldOf(course) })
    return p.known.length || p.struggling.length || p.patterns.length ? p : undefined
  } catch { return undefined }
}
