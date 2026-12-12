import { syncNow } from './clock.ts'
import { db, putCourse, putPack, getPack, getCourseProgress } from './db.ts'
import type { CardState, ConceptPack, Course } from './types.ts'
import { buildPack, instantiatePack, parsePack, type PackOptions } from './studypack.ts'

export async function exportStudyPack(course: Course, opt: PackOptions): Promise<string> {
  const packs: Record<string, ConceptPack | undefined> = {}
  for (const k of course.concepts) packs[k.id] = (await getPack(k.id)) ?? undefined
  const prog = opt.includeNotes ? await getCourseProgress(course.id) : {}
  const notes = Object.fromEntries(Object.entries(prog).map(([k, v]) => [k, v.note]))
  return JSON.stringify(buildPack(course, packs, notes, opt), null, 1)
}

// Always a new course with new ids; nothing existing is touched.
export async function importStudyPack(text: string): Promise<Course> {
  const { course, packs, notes } = instantiatePack(parsePack(text))
  await putCourse(course)
  for (const p of packs) await putPack(p)
  for (const [id, note] of Object.entries(notes)) {
    const state: CardState = { rung: null, phase: 'predict', guess: '', explainShown: null, tried: [], idx: 0, batchStart: 0, hints: 0, answerDraft: '', choice: null, result: null, wrongs: 0, dismissed: [], note }
    await db.progress.put({ conceptId: id, courseId: course.id, state, updatedAt: syncNow() })
  }
  return course
}
