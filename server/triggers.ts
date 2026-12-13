// W3: glue between the model's questions, code triggers and the wire format (Q0 `Ask`). Pure; never throws.
import { validateAsk, BEST } from './ask.ts'
import { uncoveredModules, type PlanConcept } from './outline.ts'
import { unmappedOutcomes, type Outcome, type Syllabus } from './syllabus.ts'

export type AskStep = 'outline' | 'syllabus' | 'lesson'
export interface WireAsk { id: string; ask: string; why: string; options?: string[]; freeText: boolean; step: AskStep; source: 'model' | 'code'; blocking: boolean; conceptId?: string }
export const MAX_ASKS = 3
export const MAX_CODE_ASKS = 2 // per lesson; order: nosource, definitions, notation
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

// Model questions arrive as {id, ask, why, options?, freeText} (ASK_RULE). ask.ts validates {question}; accept either name, then map back to the Q0 shape.
export function modelAsks(raw: unknown, answered: Record<string, string>, round: number, step: AskStep, blocking: boolean, conceptId?: string): WireAsk[] {
  try {
    const list = (Array.isArray(raw) ? raw : []).map((e) => (isObj(e) ? { ...e, question: typeof e.question === 'string' ? e.question : e.ask } : e))
    return validateAsk(list, answered, round).map((a) => ({
      id: a.id, ask: a.question, why: a.why, ...(a.options?.length ? { options: a.options } : {}), freeText: !a.options?.length,
      step, source: 'model' as const, blocking, ...(conceptId ? { conceptId } : {}),
    }))
  } catch { return [] }
}

// Code first, then the model's; no repeated id; at most three.
export function mergeAsks(code: WireAsk[], model: WireAsk[]): WireAsk[] {
  const out: WireAsk[] = []
  for (const a of [...code, ...model]) if (out.length < MAX_ASKS && !out.some((x) => x.id === a.id)) out.push(a)
  return out
}

const stems = (t: string) => new Set((t.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((w) => w.slice(0, 5)))
export const CONFLICT_ID = 'syllabus-subject'

// The typed line and the course description share no word at all: the learner may have pasted the wrong course. Blocking, asked before any plan is made.
export function syllabusConflict(query: string, sy: Syllabus | null, answered: Record<string, string>): WireAsk | null {
  try {
    if (!sy || Object.hasOwn(answered, CONFLICT_ID)) return null
    const q = stems(query), name = sy.name.trim()
    if (!q.size || !name) return null
    const theirs = stems([name, sy.code, ...sy.topics.slice(0, 30), ...sy.outcomes.slice(0, 10).map((o) => o.text)].join(' '))
    if (!theirs.size || [...q].some((w) => theirs.has(w))) return null
    const typed = query.replace(/\s+/g, ' ').trim().slice(0, 60)
    return { id: CONFLICT_ID, ask: `You typed "${typed}", but the course description is for "${name.slice(0, 60)}". Which should the plan follow?`, why: 'They look like different subjects.', options: [name.slice(0, 60), typed], freeText: false, step: 'outline', source: 'code', blocking: true }
  } catch { return null }
}
const slug = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 30)
const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const clipS = (t: unknown, n: number) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, n) : '')
const sharesWord = (a: string, b: string) => { const x = stems(a), y = stems(b); return a.trim().toLowerCase() === b.trim().toLowerCase() || [...x].some((w) => y.has(w)) }
export const FIELD_ID = 'which-field'
// A short typed line that could belong to clearly different fields (the model lists them in intent.alsoFields): ask which one. Never with a syllabus or file.
export function fieldAsk(query: string, intent: unknown, answers: Record<string, string>, hasMaterial: boolean): WireAsk | null {
  try {
    if (hasMaterial || !isObj(intent) || Object.hasOwn(answers, FIELD_ID)) return null
    if ((query.trim().match(/\S+/g) ?? []).length > 4 || !Array.isArray(intent.alsoFields)) return null
    const field = clipS(intent.field, 40) || clipS(intent.subject, 40)
    if (!field) return null
    const kept: string[] = []
    for (const raw of intent.alsoFields) {
      const alt = clipS(raw, 40)
      if (alt && !sharesWord(alt, field) && !kept.some((k) => sharesWord(alt, k))) kept.push(alt)
    }
    if (!kept.length) return null
    return { id: FIELD_ID, ask: `"${clipS(query, 60)}" could mean different things. Which field do you mean?`, why: 'The same word is used in more than one field.', options: [field, ...kept.slice(0, 3)], freeText: false, step: 'outline', source: 'code', blocking: false }
  } catch { return null }
}

// The same symbol with two unrelated meanings in the lesson's formulas: ask which one the course uses.
export function notationAsk(rungs: unknown, answers: Record<string, string> = {}, conceptId?: string): WireAsk | null {
  try {
    const seen = new Map<string, string[]>()
    for (const r of Array.isArray(rungs) ? rungs : []) {
      const syms = isObj(r) && isObj(r.practical) && Array.isArray(r.practical.symbols) ? r.practical.symbols : []
      for (const s of syms) {
        const sym = isObj(s) ? clipS(s.sym, 20) : '', meaning = isObj(s) ? clipS(s.meaning, 80) : ''
        if (sym && meaning) seen.set(sym, [...(seen.get(sym) ?? []), meaning])
      }
    }
    for (const [sym, ms] of seen) {
      const id = `sym-${slug(sym)}`
      if (id === 'sym-' || Object.hasOwn(answers, id)) continue
      const a = ms[0], b = ms.find((m) => !sharesWord(m, a))
      if (!b) continue
      return { id, ask: `The symbol ${sym} can mean "${a}" or "${b}". Which does your course use?`, why: 'The same symbol has different meanings in different books.', options: [a, b], freeText: false, step: 'lesson', source: 'code', blocking: false, ...(conceptId ? { conceptId } : {}) }
    }
    return null
  } catch { return null }
}

export interface DefClaim { term: string; a: string; aSays: string; b: string; bSays: string }
export function cleanDefs(raw: unknown): DefClaim[] {
  try {
    return (Array.isArray(raw) ? raw : []).slice(0, 2).flatMap((d) => isObj(d) ? [{ term: clipS(d.term, 60), a: clipS(d.a, 20), aSays: clipS(d.aSays, 300), b: clipS(d.b, 20), bSays: clipS(d.bSays, 300) }] : [])
  } catch { return [] }
}
// Two sources define a term differently: each quote (6+ words) must really stand in its source extract and name the term, and the quotes must differ (word overlap < 0.5).
export function defConflictAsk(raw: unknown, sources: { id: string; title?: string; extract?: string }[], answers: Record<string, string> = {}, conceptId?: string): WireAsk[] {
  try {
    const flat = (t: string) => words(t).join(' ')
    const out: WireAsk[] = []
    for (const d of cleanDefs(raw)) {
      const sa = sources.find((s) => s.id === d.a), sb = sources.find((s) => s.id === d.b)
      const id = `def-${slug(d.term)}`
      if (!d.term || id === 'def-' || d.a === d.b || !sa?.extract || !sb?.extract || Object.hasOwn(answers, id) || out.some((x) => x.id === id)) continue
      if (words(d.aSays).length < 6 || words(d.bSays).length < 6) continue
      if (!flat(sa.extract).includes(flat(d.aSays)) || !flat(sb.extract).includes(flat(d.bSays))) continue
      const t = flat(d.term)
      if (!flat(d.aSays).includes(t) || !flat(d.bSays).includes(t)) continue
      const A = new Set(words(d.aSays)), B = new Set(words(d.bSays))
      if ([...A].filter((w) => B.has(w)).length / new Set([...A, ...B]).size >= 0.5) continue
      const opt = (s: { title?: string }, q: string) => `${clipS(s.title, 30) || 'Source'}: ${q.slice(0, 80)}`
      out.push({ id, ask: `Your sources define "${d.term}" differently. Which one should the lessons follow?`, why: 'Two sources disagree on this term.', options: [opt(sa, d.aSays), opt(sb, d.bSays)], freeText: false, step: 'lesson', source: 'code', blocking: false, ...(conceptId ? { conceptId } : {}) })
    }
    return out
  } catch { return [] }
}
// Code asks of one lesson in their fixed order (given by the caller), already-answered ids removed, at most two.
export const capCodeAsks = (list: (WireAsk | null)[], answers: Record<string, string>): WireAsk[] =>
  list.filter((a): a is WireAsk => !!a && !Object.hasOwn(answers, a.id)).slice(0, MAX_CODE_ASKS)
export const REGION_ID = 'region'
// School stage with no known country or curriculum: ask once (free text, nothing hardcoded, never blocks). Round 1 (any answer given) never asks again.
export function regionAsk(intent: unknown, answers: Record<string, string>): WireAsk | null {
  try {
    if (!isObj(intent) || Object.keys(answers).length) return null
    const region = typeof intent.region === 'string' ? intent.region.trim().toLowerCase() : ''
    if (region && region !== 'general') return null
    if (!['primary', 'middle', 'high'].includes(String(intent.stage))) return null
    return { id: REGION_ID, ask: 'Which country or curriculum is this for?', why: 'Syllabi and terms differ by country.', freeText: true, step: 'outline', source: 'code', blocking: false }
  } catch { return null }
}
// True when the learner chose their typed line over the description.
export const droppedSyllabus = (answers: Record<string, string>, query: string): boolean => {
  const a = answers[CONFLICT_ID]
  return !!a && a !== BEST && a === query.replace(/\s+/g, ' ').trim().slice(0, 60)
}

// Code, not hope: every syllabus topic and outcome ends up in some concept. Missing ones are appended (after the plan, before extras), each needing the concept before it.
export function mapSyllabus<T extends PlanConcept>(plan: T[], sy: Syllabus): T[] {
  try {
    const known = new Set(sy.outcomes.map((o) => o.id))
    const list = plan.map((c) => {
      const ids = Array.isArray(c.outcomes) ? (c.outcomes as unknown[]).filter((x): x is string => typeof x === 'string' && known.has(x)).slice(0, 12) : []
      const { outcomes: _o, prep: _p, ...rest } = c as Record<string, unknown>
      return { ...rest, ...(ids.length ? { outcomes: ids } : {}), ...(c.prep === true ? { prep: true } : {}) } as unknown as T
    })
    const add: PlanConcept[] = []
    const base = list.filter((c) => !c.extra)
    const stampId = (n: number) => { let i = list.length + n + 1; while (list.some((c) => c.id === `s${i}`)) i++; return `s${i}` }
    const gone = uncoveredModules(sy.topics.map((t) => ({ name: t, outcome: '' })), list).map((m) => m.name)
    for (const t of gone) add.push({ id: stampId(add.length), title: t.slice(0, 120), oneLine: 'A topic of your course description', prereqs: [], outcomes: [] })
    const missing: Outcome[] = unmappedOutcomes(sy.outcomes, [...list, ...add].map((c) => ({ id: c.id, title: c.title, outcomes: (c.outcomes as string[] | undefined) ?? [] })))
    for (const o of missing) {
      const t = add.find((c) => c.title === o.text.slice(0, 120))
      if (t) { (t.outcomes as string[]).push(o.id); continue }
      add.push({ id: stampId(add.length), title: o.text.slice(0, 120), oneLine: `Learning outcome ${o.id} of your course description`, prereqs: [], outcomes: [o.id] })
    }
    if (!add.length) return list
    let prev = base.length ? base[base.length - 1].id : list.length ? list[list.length - 1].id : ''
    for (const c of add) { if (prev) c.prereqs = [prev]; prev = c.id; if (!(c.outcomes as string[]).length) delete c.outcomes }
    const extras = list.filter((c) => c.extra)
    return [...base, ...(add as T[]), ...extras]
  } catch { return plan }
}

// Intake triggers made from the local outline (which module, what level) live in src/engine/intakeasks.ts so the page can run them before anything is sent.
export { moduleAsk, moduleOfAnswer, levelAsk, MODULE_ASK_ID, LEVEL_ASK_ID } from '../src/engine/intakeasks.ts'
