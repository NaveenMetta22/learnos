// The concepts that make up the learner's course. "Beyond your course" concepts (extra: true) are optional
// and never count toward progress, mastery percentages, stage counts or "understood" totals.
type Has<T> = { concepts: T[] }
export function courseConcepts<T extends { extra?: boolean }>(course: Has<T>): T[] {
  return course.concepts.filter((k) => !k.extra)
}
export function beyondConcepts<T extends { extra?: boolean }>(course: Has<T>): T[] {
  return course.concepts.filter((k) => k.extra)
}
export function hasBeyond(course: Has<{ extra?: boolean }>): boolean {
  return course.concepts.some((k) => k.extra)
}
