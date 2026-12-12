// Maps between the wire shape of a course description (intake.ts / server/syllabus.ts) and the stored one (types.ts Syllabus), and between
// clarifications and the {id: answer} object sent as <<<ANSWERS. Pure; never throws.
import type { Ask, Clarification, OutlineConcept, Syllabus } from '../types.ts'
import type { Syllabus as Wire } from './intake.ts'

export const BEST = '__best__'
const clip = (s: unknown, n: number) => (typeof s === 'string' ? s : '').replace(/\s+/g, ' ').trim().slice(0, n)

export function toStored(w: Wire, concepts: Pick<OutlineConcept, 'id' | 'outcomes'>[] = [], confirmed: string[] = []): Syllabus {
  const urls = [...new Set([...(w.link ? [w.link] : []), ...confirmed])].slice(0, 10)
  return {
    ...(w.institution ? { institution: w.institution } : {}), ...(w.code ? { code: w.code } : {}), ...(w.name ? { name: w.name } : {}),
    topics: [...w.topics.map((title) => ({ title })), ...w.subtopics.map((title) => ({ title, sub: true as const }))],
    outcomes: w.outcomes.map((o) => ({ id: o.id, text: o.text, conceptIds: concepts.filter((c) => c.outcomes?.includes(o.id)).map((c) => c.id) })),
    ...(w.examFormat || w.examDates[0] ? { assessment: { ...(w.examFormat ? { format: w.examFormat } : {}), ...(w.examDates[0] ? { date: w.examDates[0] } : {}) } } : {}),
    books: [],
    sources: urls.map((url) => ({ url, confirmed: true })),
  }
}

// Back to the wire shape for a re-plan. The pasted text is not kept on the course, so only the structure goes back.
export function toWire(s: Syllabus): Wire {
  return {
    institution: s.institution ?? '', code: s.code ?? '', name: s.name ?? '',
    ...(s.sources.find((x) => x.url && x.confirmed)?.url ? { link: s.sources.find((x) => x.url && x.confirmed)!.url } : {}),
    topics: s.topics.filter((t) => !t.sub).map((t) => t.title), subtopics: s.topics.filter((t) => t.sub).map((t) => t.title),
    outcomes: s.outcomes.map((o) => ({ id: o.id, text: o.text })),
    examFormat: s.assessment?.format ?? '', examDates: s.assessment?.date ? [s.assessment.date] : [], excerpt: '',
  }
}

// What the planner and the lesson writer get as <<<ANSWERS: one line per answered question; an assumption stays "__best__" so the model reports its choice.
export function answersOf(cl: Clarification[] | undefined, step?: Ask['step']): Record<string, string> {
  const out: Record<string, string> = {}
  for (const c of cl ?? []) {
    if (step && c.step !== step) continue
    if (c.assumed) { if (c.answer === null) out[c.askId] = BEST; else out[c.askId] = c.answer; continue }
    if (c.answer) out[c.askId] = c.answer
  }
  return out
}

// Answered questions become clarifications. "Not sure" is an assumption: its answer is what the model said it chose (filled in later), or null.
export function toClarifications(asks: Ask[], answers: Record<string, string>, assumed: { id: string; choice: string }[] = [], at = Date.now()): Clarification[] {
  return asks.filter((a) => Object.hasOwn(answers, a.id) && answers[a.id]).map((a) => {
    const best = answers[a.id] === BEST
    const choice = best ? assumed.find((x) => x.id === a.id)?.choice : undefined
    return { askId: a.id, step: a.step, ask: clip(a.ask, 140), answer: best ? (choice ? clip(choice, 200) : null) : clip(answers[a.id], 500), assumed: best, at, ...(a.conceptId ? { conceptId: a.conceptId } : {}) }
  })
}

// The planner reported what it chose for "not sure" answers: keep it with the assumption so it can be shown and changed.
export function fillAssumed(cl: Clarification[] | undefined, assumed: { id: string; choice: string }[] | undefined): Clarification[] | undefined {
  if (!cl || !assumed?.length) return cl
  return cl.map((c) => (c.assumed && c.answer === null && assumed.some((a) => a.id === c.askId) ? { ...c, answer: clip(assumed.find((a) => a.id === c.askId)!.choice, 200) } : c))
}

// The newest clarification per question wins.
export function mergeClarifications(old: Clarification[] | undefined, next: Clarification[]): Clarification[] {
  const by = new Map<string, Clarification>()
  for (const c of [...(old ?? []), ...next]) by.set(c.askId, c)
  return [...by.values()].slice(-40)
}
