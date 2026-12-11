import type { ConceptPack, OutlineConcept } from '../types.ts'

// "About this lesson": why the concept is in this course, computed from the course graph (no model call).
export function unlocksOf(id: string, concepts: Pick<OutlineConcept, 'id' | 'title' | 'prereqs'>[]): string[] {
  return concepts.filter((c) => c.id !== id && c.prereqs.includes(id)).map((c) => c.title).filter(Boolean)
}
export function whyInCourse(id: string, concepts: Pick<OutlineConcept, 'id' | 'title' | 'prereqs'>[], goal?: string): string {
  const next = unlocksOf(id, concepts)
  const g = (goal ?? '').trim()
  const goalOk = g && g.toLowerCase() !== 'understand'
  if (next.length) return `It unlocks ${next.slice(0, 3).join(', ')}${next.length > 3 ? ` and ${next.length - 3} more` : ''}${goalOk ? `, on the way to your goal: ${g}.` : '.'}`
  const mine = concepts.find((c) => c.id === id)
  const needs = mine ? mine.prereqs.map((p) => concepts.find((c) => c.id === p)?.title).filter(Boolean) : []
  if (goalOk) return `It is part of your goal: ${g}.`
  return needs.length ? `It builds on ${needs.slice(0, 2).join(' and ')} and finishes this part of the course.` : 'It is part of the course path.'
}

export interface Provenance { kind: 'pages' | 'web' | 'ai'; text: string; links: { title: string; url: string; fetched?: string }[] }
// Where the lesson came from, from the same data as "Where this comes from".
export function provenanceOf(pack: Pick<ConceptPack, 'grounding' | 'web'>): Provenance {
  const g = pack.grounding ?? [], w = pack.web ?? []
  if (g.length || w.length) return { kind: g.length ? 'pages' : 'web', text: g.length && w.length ? 'Wikipedia pages and web pages' : g.length ? 'Wikipedia pages' : 'Web pages', links: [...g.map((x) => ({ title: x.title, url: x.url })), ...w.map((x) => ({ title: x.title, url: x.url, fetched: x.fetched }))] }
  return { kind: 'ai', text: 'The AI’s general knowledge (no page was found to ground it)', links: [] }
}
