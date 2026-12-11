import { db, courseIdOf } from './db.ts'
import { classify, pickProfile, type Profile } from './engine/profile.ts'
import { fieldOf } from './types.ts'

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
