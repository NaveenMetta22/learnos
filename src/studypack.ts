import type { ConceptPack, Course, Intent, LinkKind, OutlineConcept, Practical, Stage } from './types.ts'
import { LINK_KINDS } from './types.ts'

// A study pack is a plain JSON file one learner hands to another. It carries the course outline and the lessons
// that were already written. It never carries questions, answers, answer keys, evidence, mastery, names or keys.
export const PACK_APP = 'learnos-pack'
export const PACK_VERSION = 1
export const PACK_MAX_BYTES = 5 * 1024 * 1024
const MAX_CONCEPTS = 200
const STAGES: Stage[] = ['primary', 'middle', 'high', 'undergrad', 'postgrad', 'professional']

type Rec = Record<string, unknown>
export interface PackRung { rung: number; label: string; predict: string; why?: string; explanation: string; example: string; practical?: Omit<Practical, 'drill'> }
export interface PackLesson {
  context: string; needsFirst: string[]; buildsOn?: string[]; rungs: PackRung[]; misconceptions: { wrong: string; fix: string }[]
  meetAgain?: string[]; wonder: string; readNext: string[]; grounding?: { title: string; url: string }[]; web?: { title: string; url: string; fetched: string }[]
}
export interface StudyPack {
  app: typeof PACK_APP; version: number; createdAt: string; title: string
  intent: { level: string; stage: Stage; subject: string; field?: string; region: string; place?: string; topic: string; goal: string }
  basis?: { title: string; url: string }[]
  concepts: OutlineConcept[]
  lessons: Record<string, PackLesson>
  notes?: Record<string, string>
}
export interface PackOptions { includeNotes: boolean; includePlace: boolean }

// Text from outside is data: no tags, no control characters, bounded.
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return ''
  return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, '').replace(/<\/?[a-zA-Z!?][^>]*>/g, '').trim().slice(0, max)
}
export function cleanUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 500) return null
  try {
    const u = new URL(v.trim())
    if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return null
    return u.href
  } catch { return null }
}

// ---- export ----
const links = (a?: { title: string; url: string }[]) => (a ?? []).filter((x) => cleanUrl(x.url)).map((x) => ({ title: x.title, url: x.url }))

export function buildPack(course: Course, packs: Record<string, ConceptPack | undefined>, notes: Record<string, string | undefined>, opt: PackOptions): StudyPack {
  const i = course.intent
  const intent: StudyPack['intent'] = { level: i.level, stage: i.stage, subject: i.subject, region: i.region, topic: i.topic, goal: i.goal }
  if (i.field) intent.field = i.field
  if (opt.includePlace && i.place) intent.place = i.place
  const lessons: Record<string, PackLesson> = {}
  for (const k of course.concepts) {
    const p = packs[k.id]
    if (!p) continue
    lessons[k.id] = {
      context: p.context, needsFirst: p.needsFirst ?? [], ...(p.buildsOn ? { buildsOn: p.buildsOn } : {}),
      rungs: p.rungs.map((r) => {
        const out: PackRung = { rung: r.rung, label: r.label, predict: r.predict, explanation: r.explanation, example: r.example }
        if (r.why) out.why = r.why
        if (r.practical) { const { drill: _drill, ...rest } = r.practical; out.practical = rest }
        return out // items, hints, answers and afterwards-text are deliberately left out
      }),
      misconceptions: p.misconceptions ?? [], ...(p.meetAgain ? { meetAgain: p.meetAgain } : {}), wonder: p.wonder, readNext: p.readNext ?? [],
      ...(p.grounding ? { grounding: links(p.grounding) } : {}), ...(p.web ? { web: p.web.filter((w) => cleanUrl(w.url)).map((w) => ({ title: w.title, url: w.url, fetched: w.fetched })) } : {}),
    }
  }
  const pack: StudyPack = {
    app: PACK_APP, version: PACK_VERSION, createdAt: new Date().toISOString().slice(0, 10), title: course.title, intent,
    ...(course.basis ? { basis: links(course.basis) } : {}),
    concepts: course.concepts.map((k) => ({ id: k.id, title: k.title, oneLine: k.oneLine, ...(k.term ? { term: k.term } : {}), prereqs: k.prereqs, ...(k.links ? { links: k.links } : {}) })),
    lessons,
  }
  if (opt.includeNotes) {
    const n: Record<string, string> = {}
    for (const k of course.concepts) if (notes[k.id]?.trim()) n[k.id] = notes[k.id]!
    if (Object.keys(n).length) pack.notes = n
  }
  const text = JSON.stringify(pack)
  if (text.length > PACK_MAX_BYTES) throw new Error('This course is too large for one study pack (limit 5 MB).')
  return pack
}

// ---- import ----
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const arr = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : [])
const strs = (v: unknown, n: number, len: number) => arr(v, n).map((s) => cleanText(s, len)).filter(Boolean)
const linkList = (v: unknown, n = 20) => arr(v, n).flatMap((x) => {
  if (!isObj(x)) return []
  const url = cleanUrl(x.url)
  return url ? [{ title: cleanText(x.title, 200) || url, url }] : []
})
const bad = (m: string): never => { throw new Error(`This is not a usable study pack: ${m}`) }

export function parsePack(text: string): StudyPack {
  if (text.length > PACK_MAX_BYTES) throw new Error('This file is too large to be a study pack (limit 5 MB).')
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error('This file is not readable as a study pack.') }
  return validatePack(raw)
}

export function validatePack(raw: unknown): StudyPack {
  if (!isObj(raw) || raw.app !== PACK_APP) return bad('wrong file type.')
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) return bad('no valid version.')
  if (raw.version > PACK_VERSION) throw new Error('This study pack was made by a newer version of LearnOS. Update the app first.')
  const title = cleanText(raw.title, 200)
  if (!title) return bad('no title.')
  if (!isObj(raw.intent)) return bad('no subject information.')
  const it = raw.intent
  const subject = cleanText(it.subject, 120)
  if (!subject) return bad('no subject.')
  if (!STAGES.includes(it.stage as Stage)) return bad('no valid learner stage, so the pack cannot guess one.') // never default silently
  const intent: StudyPack['intent'] = {
    level: cleanText(it.level, 120), stage: it.stage as Stage, subject,
    region: cleanText(it.region, 80), topic: cleanText(it.topic, 200) || title, goal: cleanText(it.goal, 300),
  }
  const field = cleanText(it.field, 120); if (field) intent.field = field
  const place = cleanText(it.place, 200); if (place) intent.place = place
  if (!Array.isArray(raw.concepts) || raw.concepts.length === 0) return bad('no concepts.')
  if (raw.concepts.length > MAX_CONCEPTS) return bad(`more than ${MAX_CONCEPTS} concepts.`)
  const ids = new Set<string>()
  const concepts: OutlineConcept[] = []
  for (const c of raw.concepts) {
    if (!isObj(c)) return bad('a concept is damaged.')
    const id = cleanText(c.id, 80)
    const t = cleanText(c.title, 200)
    if (!id || !t) return bad('a concept has no id or title.')
    if (ids.has(id)) return bad('two concepts share an id.')
    ids.add(id)
    concepts.push({ id, title: t, oneLine: cleanText(c.oneLine, 400), ...(cleanText(c.term, 120) ? { term: cleanText(c.term, 120) } : {}), prereqs: strs(c.prereqs, 20, 80) })
    const ln = arr(c.links, 20).flatMap((l) => (isObj(l) && LINK_KINDS.includes(l.kind as LinkKind) ? [{ to: cleanText(l.to, 80), kind: l.kind as LinkKind }] : []))
    if (ln.length) concepts[concepts.length - 1].links = ln
  }
  for (const c of concepts) {
    c.prereqs = c.prereqs.filter((p) => ids.has(p) && p !== c.id)
    if (c.links) { c.links = c.links.filter((l) => ids.has(l.to) && l.to !== c.id); if (!c.links.length) delete c.links }
  }
  const lessons: Record<string, PackLesson> = {}
  if (raw.lessons !== undefined && !isObj(raw.lessons)) return bad('the lessons are damaged.')
  for (const [id, l] of Object.entries((raw.lessons as Rec | undefined) ?? {})) {
    if (!ids.has(id)) continue
    if (!isObj(l)) return bad('a lesson is damaged.')
    const rungs: PackRung[] = []
    for (const r of arr(l.rungs, 8)) {
      if (!isObj(r)) return bad('a lesson step is damaged.')
      const explanation = cleanText(r.explanation, 8000)
      if (!explanation || typeof r.rung !== 'number' || !Number.isInteger(r.rung) || r.rung < 0 || r.rung > 20) return bad('a lesson step is incomplete.')
      const out: PackRung = { rung: r.rung, label: cleanText(r.label, 120), predict: cleanText(r.predict, 1000), explanation, example: cleanText(r.example, 4000) }
      const why = cleanText(r.why, 1000); if (why) out.why = why
      if (isObj(r.practical)) {
        const p = r.practical
        out.practical = {
          formula: cleanText(p.formula, 400), why: cleanText(p.why, 1000), derivation: strs(p.derivation, 20, 600),
          symbols: arr(p.symbols, 30).flatMap((s) => (isObj(s) ? [{ sym: cleanText(s.sym, 40), meaning: cleanText(s.meaning, 200), unit: cleanText(s.unit, 40) }] : [])),
          factors: arr(p.factors, 20).flatMap((s) => (isObj(s) ? [{ name: cleanText(s.name, 120), effect: cleanText(s.effect, 400) }] : [])),
        }
      }
      rungs.push(out)
    }
    lessons[id] = {
      context: cleanText(l.context, 2000), needsFirst: strs(l.needsFirst, 20, 200), ...(l.buildsOn ? { buildsOn: strs(l.buildsOn, 20, 200) } : {}), rungs,
      misconceptions: arr(l.misconceptions, 20).flatMap((m) => (isObj(m) ? [{ wrong: cleanText(m.wrong, 600), fix: cleanText(m.fix, 800) }] : [])),
      ...(l.meetAgain ? { meetAgain: strs(l.meetAgain, 20, 200) } : {}), wonder: cleanText(l.wonder, 800), readNext: strs(l.readNext, 20, 200),
      grounding: linkList(l.grounding),
      web: arr(l.web, 20).flatMap((w) => { const u = isObj(w) ? cleanUrl(w.url) : null; return isObj(w) && u ? [{ title: cleanText(w.title, 200) || u, url: u, fetched: /^\d{4}-\d{2}-\d{2}$/.test(String(w.fetched)) ? String(w.fetched) : '' }] : [] }),
    }
  }
  const notes: Record<string, string> = {}
  if (isObj(raw.notes)) for (const [id, n] of Object.entries(raw.notes)) if (ids.has(id) && cleanText(n, 20000)) notes[id] = cleanText(n, 20000)
  return { app: PACK_APP, version: PACK_VERSION, createdAt: cleanText(raw.createdAt, 20), title, intent, basis: linkList(raw.basis), concepts, lessons, ...(Object.keys(notes).length ? { notes } : {}) }
}

// Turns a validated pack into a brand-new course with new ids. Lessons carry no questions: the receiver's own model writes those on demand.
export function instantiatePack(p: StudyPack, now = Date.now()): { course: Course; packs: ConceptPack[]; notes: Record<string, string> } {
  const cid = `p${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const map = new Map(p.concepts.map((k, i) => [k.id, `${cid}.${i + 1}`]))
  const concepts: OutlineConcept[] = p.concepts.map((k) => ({
    id: map.get(k.id)!, title: k.title, oneLine: k.oneLine, ...(k.term ? { term: k.term } : {}), prereqs: k.prereqs.map((x) => map.get(x)!),
    ...(k.links ? { links: k.links.map((l) => ({ to: map.get(l.to)!, kind: l.kind })) } : {}),
  }))
  const intent: Intent = { ...p.intent }
  const course: Course = { id: cid, subject: p.intent.subject, ...(p.intent.field ? { field: p.intent.field } : {}), query: p.title, title: p.title, intent, concepts, addedFromClass: {}, createdAt: now, lastActiveAt: now, ...(p.basis?.length ? { basis: p.basis } : {}) }
  const packs: ConceptPack[] = []
  const notes: Record<string, string> = {}
  for (const k of p.concepts) {
    const l = p.lessons[k.id]
    const id = map.get(k.id)!
    if (l) packs.push({ id, title: k.title, context: l.context, needsFirst: l.needsFirst, ...(l.buildsOn ? { buildsOn: l.buildsOn } : {}), rungs: l.rungs.map((r) => ({ ...r, items: [] })), misconceptions: l.misconceptions, ...(l.meetAgain ? { meetAgain: l.meetAgain } : {}), wonder: l.wonder, readNext: l.readNext, ...(l.grounding?.length ? { grounding: l.grounding } : {}), ...(l.web?.length ? { web: l.web } : {}), meta: { promptVersion: 'imported-pack', at: now } })
    if (p.notes?.[k.id]) notes[id] = p.notes[k.id]
  }
  return { course, packs, notes }
}
