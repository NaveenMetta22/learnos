// Re-plans a whole course with one plan request. Shared by "Rebuild this course" and by the questions panel (answers re-run the plan).
import type { Course, Evidence } from './types.ts'
import { db, listPacks, putCourse } from './db.ts'
import { getOutline } from './api.ts'
import { rungPassed } from './engine/depth.ts'
import { hasClearedFlag } from './engine/complete.ts'
import { remapOutline } from './engine/remap.ts'
import { answersOf, fillAssumed, toWire } from './engine/syllabusmap.ts'

// Ids the learner has progress in: passed (test-out, cleared flag or first-step pass) and started (evidence or a lesson).
export async function courseProgress(course: Course, evidence: Evidence[]) {
  const ids = course.concepts.map((k) => k.id)
  const [packs, tested] = await Promise.all([listPacks().catch(() => []), db.meta.bulkGet(ids.map((id) => `testout:${id}`)).catch(() => [])])
  const out = new Set(ids.filter((_, i) => (tested as any[])[i]?.value))
  const have = new Set(packs.map((p) => p.id))
  const passed = new Set(ids.filter((id) => out.has(id) || hasClearedFlag(id) || rungPassed(evidence, id, 0)))
  const started = (id: string) => have.has(id) || evidence.some((e) => e.conceptId === id)
  return { passed, started, have }
}

export async function replanCourse(course: Course, evidence: Evidence[], q: string, o: { cancelled?: () => boolean; answers?: Record<string, string> } = {}): Promise<{ course: Course } | { error: string } | { cancelled: true }> {
  const { passed, started } = await courseProgress(course, evidence)
  const status = (id: string) => (passed.has(id) ? 'passed' : started(id) ? 'started' : 'new') as 'passed' | 'started' | 'new'
  const answers = { ...answersOf(course.clarifications, 'outline'), ...(o.answers ?? {}) } // the learner's earlier answers go with every re-plan
  const out = await getOutline(q, course.depth, undefined, course.concepts.map((k) => ({ id: k.id, title: k.title, status: status(k.id) })), { courseId: course.id, ...(course.syllabus ? { syllabus: toWire(course.syllabus) } : {}), ...(Object.keys(answers).length ? { answers } : {}) })
  if (o.cancelled?.()) return { cancelled: true } // cancelled meanwhile: change nothing
  if (out.ok === false) return { error: out.clarify || 'Say a little more about what you want to learn.' }
  const { concepts } = remapOutline(course.concepts, out.concepts, { courseId: course.id, isPassed: (id) => passed.has(id) || started(id) }) // started work stays visible too
  if (!concepts.length) return { error: 'The new plan came back empty. Nothing was changed.' }
  const { stages: _s, ...keep } = course // stored stages would not fit the new list
  const now = Date.now()
  const syllabus = out.syllabus ? { ...out.syllabus, outcomes: out.syllabus.outcomes.map((x) => ({ ...x, conceptIds: concepts.filter((c) => c.outcomes?.includes(x.id)).map((c) => c.id) })) } : course.syllabus
  const clarifications = fillAssumed(course.clarifications, out.assumed)
  const next: Course = { ...keep, ...(clarifications ? { clarifications } : {}), query: q, title: out.title || course.title, intent: out.intent, concepts, ...(syllabus ? { syllabus } : {}), previous: { at: now, query: course.query, concepts: course.concepts, title: course.title, intent: course.intent }, rebuiltAt: now }
  await putCourse(next)
  return { course: next }
}
