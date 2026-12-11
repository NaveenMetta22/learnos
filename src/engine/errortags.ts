import type { Course } from '../types.ts'

// General reasoning-error types that apply to any subject. One list, shared by the diagnose prompt, the server's validation and the lookup below.
export const ERROR_TAGS: Record<string, string> = {
  'unit-scale': 'unit or scale slip',
  'sign-direction': 'sign or direction slip',
  'related-quantities': 'two related quantities confused',
  'missing-condition': 'a condition or boundary missed',
  'cause-effect-order': 'cause and effect in the wrong order',
  'over-generalising': 'a rule stretched too far',
  'misread-question': 'the question misread',
  'arithmetic-slip': 'an arithmetic or copying slip',
  'definition-mixed-up': 'a definition mixed up',
}
export const validTag = (v: unknown): string | undefined => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(ERROR_TAGS, v.trim()) ? v.trim() : undefined)

// Pure lookup: the most recent diagnosis with the same tag in a DIFFERENT course (from the saved card states), or null.
export function earlierTrap(tag: string | undefined, courseId: string, courses: Pick<Course, 'id' | 'title'>[], progress: { conceptId: string; updatedAt: number; state?: { diag?: { tag?: string; pattern?: string } | null } }[]): { course: string; pattern: string } | null {
  if (!tag) return null
  const title = new Map(courses.map((c) => [c.id, c.title]))
  const hit = progress
    .filter((r) => r.state?.diag?.tag === tag && r.state.diag.pattern && r.conceptId.split('.')[0] !== courseId && title.has(r.conceptId.split('.')[0]))
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]
  return hit ? { course: title.get(hit.conceptId.split('.')[0])!, pattern: hit.state!.diag!.pattern! } : null
}
