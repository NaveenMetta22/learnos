import { checkUnits } from './engine/units.ts'
import { calcMatches, evalWith, validRanges, drawVars } from './engine/calc.ts'
import { cleanNumerical } from './engine/numerical.ts'
import { cleanLatex } from './engine/latex.ts'
import { parseExplainBack, clipWords, type ExplainBack } from './engine/explainback.ts'
import type { VarRange } from './engine/calc.ts'
import type { Profile } from './engine/profile.ts'
import { validTag } from './engine/errortags.ts'
import { LINK_KINDS, type ConceptLink } from './types.ts'
import type { Story, Course, Idea, ProjectKind, Sources, ConceptPack, Intent, Item, ItemKind, Outline, OutlineConcept, Rung, Stage, Practical, Diag, Depth } from './types.ts'
import { sanitizeItem } from './engine/leak.ts'
import { gradeMcq, gradeNumber } from './engine/grade.ts'
import { missingTopics, splitTopics } from './engine/topics.ts'
import { HOSTED, apiHeaders, hostedKeys } from './keys.ts'

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export const OFFLINE_MSG = 'You are offline. Saved lessons still open; new lessons need a connection.'

export const UNREACHABLE_MSG = "Can't reach the learnos server. Is it still running? Start it with npm start."
export const UNREACHABLE_EVENT = 'learnos:unreachable'
export const announceUnreachable = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(UNREACHABLE_EVENT)) }

async function post<T>(name: string, body: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch(`/api/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...apiHeaders() },
      body: JSON.stringify(body),
    })
  } catch (e) {
    if (e instanceof TypeError && typeof navigator !== 'undefined' && !navigator.onLine) throw new ApiError('OFFLINE', OFFLINE_MSG)
    if (e instanceof TypeError && typeof navigator !== 'undefined' && navigator.onLine) { announceUnreachable(); throw new ApiError('UNREACHABLE', UNREACHABLE_MSG) }
    throw e
  }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new ApiError(j.code ?? 'ERR', j.error ?? `Request failed (${r.status})`)
  return j as T
}

export interface Tally { calls: number; tin: number; tout: number; est: number }
export interface TokenView { day: string; byProvider: Record<string, Tally>; byType: Record<string, Tally>; limit: number; saver: boolean; total: number }
export interface Status { configured: boolean; provider: string | null; model: string | null; models?: string[]; lastModel?: string; tokens?: TokenView }
export const getStatus = () =>
  fetch('/api/status', { headers: apiHeaders() }).catch((e) => { if (e instanceof TypeError && typeof navigator !== 'undefined' && navigator.onLine) announceUnreachable(); throw e }).then(async (r) => {
    const j = await r.json().catch(() => null)
    if (!r.ok || !j || typeof j.configured !== 'boolean') throw new Error('Status unavailable') // a failed reply is never taken for "not set up"
    return j as Status
  })

export const saveKey = async (key: string, provider: 'gemini' | 'openrouter', model?: string) => {
  if (HOSTED) { hostedKeys({ action: 'add', key, provider, model }); return { ok: true as const } } // hosted: the key stays in this browser
  return post<{ ok: true }>('config', { key, provider, model })
}

// ---- defensive coercion: the model's JSON is untrusted and must never crash the UI ----
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : d)
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : typeof v === 'string' && v ? [v] : [])

const STAGES: Stage[] = ['primary', 'middle', 'high', 'undergrad', 'postgrad', 'professional']
// Only the model's own stage counts; the app never guesses the learner's level.
export function normalizeStage(v: unknown): Stage | null {
  const s = str(v).toLowerCase().replace(/[^a-z]/g, '')
  return STAGES.find((x) => s === x) ?? null
}

export async function getOutline(query: string, depth?: string, material?: string): Promise<Outline> {
  const o = await post<any>('outline', { query, depth: depth || 'auto', ...(material ? { material } : {}) })
  if (o?.ok === false) {
    return { ok: false, clarify: str(o.clarify) || null, options: strs(o.options).slice(0, 3), intent: o.intent, title: '', concepts: [] }
  }
  if (!Array.isArray(o?.concepts) || o.concepts.length === 0 || !o.intent) throw new ApiError('BAD_SHAPE', 'The plan came back incomplete. Try rephrasing.')
  // concept ids are scoped to this course so progress never leaks between topics
  const courseId = Date.now().toString(36)
  const level = str(o.intent.level, 'general')
  const stage = normalizeStage(o.intent.stage)
  if (!stage) return { ok: false, clarify: 'Tell me your level, for example a class, a year, or beginner.', options: [], intent: o.intent, title: '', concepts: [] }
  const concepts: OutlineConcept[] = o.concepts
    .filter((c: any) => c && str(c.title))
    .slice(0, 48)
    .map((c: any, i: number) => ({
      id: `${courseId}.${str(c.id, `c${i + 1}`).replace(/[^A-Za-z0-9_-]/g, '')}`,
      title: str(c.title),
      oneLine: str(c.oneLine),
      term: str(c.term).slice(0, 80) || undefined,
      prereqs: strs(c.prereqs).map((p) => `${courseId}.${p.replace(/[^A-Za-z0-9_-]/g, '')}`),
      links: cleanLinks(c.links, courseId),
    }))
  const have = new Set(concepts.map((c) => c.id))
  for (const c of concepts) { c.links = (c.links ?? []).filter((l) => have.has(l.to) && l.to !== c.id).slice(0, 2); if (!c.links.length) delete c.links }
  if (concepts.length === 0) throw new ApiError('BAD_SHAPE', 'The plan had no usable concepts. Try rephrasing.')
  // The learner listed topics: whatever the plan skipped is added in code, so no listed topic is ever lost to the model.
  if (material) missingTopics(concepts.map((c) => c.title), splitTopics(material)).slice(0, 40).forEach((t, i) => concepts.push({ id: `${courseId}.l${i}`, title: t, oneLine: 'From your list', prereqs: [] }))
  return {
    ok: true,
    clarify: null,
    options: [],
    title: str(o.title, str(o.intent.topic, 'Your course')),
    intent: {
      level,
      stage,
      subject: str(o.intent.subject, 'General'),
      field: str(o.intent.field, '').slice(0, 40) || undefined,
      region: str(o.intent.region, 'general'),
      place: (typeof o.intent.place === 'string' ? str(o.intent.place).slice(0, 80) : '') || undefined,
      topic: str(o.intent.topic, query),
      goal: str(o.intent.goal, 'understand'),
    },
    concepts,
    basis: (Array.isArray(o.basis) ? o.basis : []).slice(0, 6).map((b: any) => ({ title: str(b?.title).slice(0, 120), url: str(b?.url).slice(0, 600) })).filter((b: any) => { try { return new URL(b.url).protocol === 'https:' } catch { return false } }),
  }
}

// A drill is kept only if its template is well formed and gives finite numbers on 5 random draws.
function cleanDrill(d: any): Practical['drill'] {
  if (!d || typeof d !== 'object') return undefined
  const question = str(d.question).slice(0, 300), expr = str(d.expr).slice(0, 80)
  const vars: Record<string, VarRange> = {}
  for (const [k, v] of Object.entries(d.vars && typeof d.vars === 'object' ? d.vars : {}).slice(0, 4)) vars[k] = { min: Number((v as any)?.min), max: Number((v as any)?.max), step: Number((v as any)?.step) }
  if (!question || !expr || !validRanges(vars)) return undefined
  const used = [...question.matchAll(/\{([a-z])\}/g)].map((m) => m[1])
  if (used.length === 0 || !used.every((u) => u in vars) || !Object.keys(vars).every((k) => used.includes(k) && expr.includes(k))) return undefined
  if (question.replace(/\{[a-z]\}/g, '').includes('{')) return undefined
  for (let i = 0; i < 5; i++) { const r = evalWith(expr, drawVars(vars)); if (r === null || Math.abs(r) > 1e9) return undefined }
  const unit = str(d.unit).slice(0, 30)
  const units: Record<string, string> = {}
  for (const k of Object.keys(vars)) if (typeof d.units?.[k] === 'string') units[k] = d.units[k].slice(0, 30)
  const unitCheck = checkUnits(expr, units, unit)
  if (unitCheck === 'mismatch') return undefined // the formula and its units disagree: better no drill than a wrong one
  return { question, expr, vars, unit, units, unitCheck }
}

const list = (v: unknown, n: number) => strs(v).slice(0, n).map((x) => x.slice(0, 240))

// The worked example survives only if its arithmetic is right (checked in code, not trusted).
function cleanPractical(p: any): Practical | undefined {
  if (!p || typeof p !== 'object' || !str(p.formula)) return undefined
  const ex = p.example
  const answer = Number(ex?.answer)
  const example = ex && str(ex.problem) && Number.isFinite(answer) && calcMatches(str(ex.calc), answer)
    ? { problem: str(ex.problem), steps: strs(ex.steps).slice(0, 8), answer, unit: str(ex.unit), calc: str(ex.calc) }
    : undefined
  return {
    formula: str(p.formula).slice(0, 160),
    ...(cleanLatex(p.latex) ? { latex: cleanLatex(p.latex) } : {}),
    symbols: (Array.isArray(p.symbols) ? p.symbols : []).slice(0, 12).map((x: any) => ({ sym: str(x?.sym).slice(0, 20), meaning: str(x?.meaning).slice(0, 120), unit: str(x?.unit).slice(0, 30) })).filter((x: any) => x.sym && x.meaning),
    why: str(p.why).slice(0, 500),
    derivation: strs(p.derivation).slice(0, 10),
    factors: (Array.isArray(p.factors) ? p.factors : []).slice(0, 5).map((x: any) => ({ name: str(x?.name).slice(0, 80), effect: str(x?.effect).slice(0, 200) })).filter((x: any) => x.name && x.effect),
    example,
    drill: cleanDrill(p.drill),
    ...(list(p.assumptions, 5).length ? { assumptions: list(p.assumptions, 5) } : {}),
    ...(list(p.limits, 4).length ? { limits: list(p.limits, 4) } : {}),
    ...(list(p.consider, 6).length ? { consider: list(p.consider, 6) } : {}),
    ...(cleanNumerical(p.numerical) ? { numerical: cleanNumerical(p.numerical) } : {}),
  }
}

function cleanItem(raw: any, id: string): Item | null {
  if (!raw || typeof raw !== 'object') return null
  if (typeof raw.keyId === 'string' && raw.keyId) {
    // sealed by the server: no answer here, only the question
    const kr = str(raw.kind).toLowerCase(), prompt = str(raw.prompt), type = str(raw.type)
    const options = strs(raw.options)
    if (!prompt || !['mcq', 'number', 'text'].includes(type) || (type === 'mcq' && options.length < 2)) return null
    return { id, keyId: raw.keyId, kind: kr === 'transfer' ? 'transfer' : kr === 'why' ? 'why' : 'core', type: type as Item['type'], prompt, ...(type === 'mcq' ? { options } : {}), ...(type === 'number' ? { answerUnit: str(raw.answerUnit) || null } : {}), referenceAnswer: '', hints: strs(raw.hints).slice(0, 3), afterwards: '' }
  }
  const kindRaw = str(raw.kind).toLowerCase()
  const kind: ItemKind = kindRaw === 'transfer' ? 'transfer' : kindRaw === 'why' || kindRaw === 'explain' ? 'why' : 'core'
  const typeRaw = str(raw.type).toLowerCase()
  const prompt = str(raw.prompt)
  if (!prompt) return null
  const base = { id, kind, prompt, referenceAnswer: str(raw.referenceAnswer), hints: strs(raw.hints).slice(0, 3), afterwards: str(raw.afterwards) }
  if (typeRaw === 'mcq') {
    const options = strs(raw.options)
    const ci = Number(raw.correctIndex)
    if (options.length < 2 || !Number.isInteger(ci) || ci < 0 || ci >= options.length) return null
    return { ...base, type: 'mcq', options, correctIndex: ci }
  }
  if (typeRaw === 'number') {
    const n = Number(raw.answerNumber)
    if (raw.answerNumber === null || raw.answerNumber === '' || !Number.isFinite(n)) return null
    return { ...base, type: 'number', answerNumber: n, answerUnit: str(raw.answerUnit) || null }
  }
  if (!base.referenceAnswer) return null
  return { ...base, type: 'text' }
}

export interface Weak { focus: string[]; wrong: { prompt: string; learnerAnswer: string }[] }
export interface Attempt { itemId: string; prompt: string; learnerAnswer: string; correct: boolean; hints: number }
export async function getConcept(intent: Intent, title: string, concept: OutlineConcept, earlier: OutlineConcept[], rungs: number[], alreadyAsked: string[] = [], itemCount?: number, weak?: Weak, profile?: Profile, depth?: Depth): Promise<ConceptPack> {
  const nonce = Date.now().toString(36)
  const p = await post<any>('concept', {
    intent,
    title,
    concept: { id: concept.id, title: concept.title, oneLine: concept.oneLine, term: concept.term },
    earlier: earlier.map((c) => c.title),
    rungs,
    alreadyAsked: alreadyAsked.slice(-60),
    ...(weak && (weak.focus.length || weak.wrong.length) ? { weak } : {}),
    ...(itemCount ? { itemCount } : {}),
    ...(depth ? { depth } : {}),
    ...(profile ?? {}),
  })
  if (!p || !Array.isArray(p.rungs)) throw new ApiError('BAD_SHAPE', 'The lesson came back empty. Try again.')
  const out: Rung[] = []
  for (const r of p.rungs) {
    const no = Number(r?.rung)
    if (!Number.isInteger(no) || no < 0 || !rungs.includes(no)) continue
    const items = (Array.isArray(r.items) ? r.items : [])
      .map((it: unknown, i: number) => cleanItem(it, `${concept.id}.${no}.${nonce}.${i}`))
      .filter((x: Item | null): x is Item => !!x)
      .map((it: Item) => sanitizeItem(it).item)
    if (items.length === 0 || !str(r.explanation)) continue
    out.push({ rung: no, label: str(r.label, `Level ${no + 1}`), predict: str(r.predict, 'What do you think is going on here?'), why: str(r.why).slice(0, 220), explanation: str(r.explanation), ...(Array.isArray(r.terms) && r.terms.length ? { terms: r.terms.filter((t: any) => str(t?.term) && str(t?.plain)).slice(0, 6).map((t: any) => ({ term: str(t.term), plain: str(t.plain) })) } : {}), example: str(r.example), items, ...(no >= 3 ? { practical: cleanPractical(r.practical) } : {}) })
  }
  if (out.length === 0) throw new ApiError('BAD_SHAPE', 'No usable lesson came back. Try again.')
  return {
    id: concept.id,
    title: str(p.title, concept.title),
    context: str(p.context),
    needsFirst: strs(p.needsFirst),
    buildsOn: strs(p.buildsOn).slice(0, 3).map((x) => x.slice(0, 80)),
    rungs: out,
    misconceptions: (Array.isArray(p.misconceptions) ? p.misconceptions : []).map((m: any) => ({ wrong: str(m?.wrong), fix: str(m?.fix) })),
    meetAgain: strs(p.meetAgain).slice(0, 3).map((x) => x.slice(0, 160)),
    wonder: str(p.wonder),
    readNext: strs(p.readNext).slice(0, 3),
    grounding: (Array.isArray(p.grounding) ? p.grounding : []).slice(0, 4).map((g: any) => ({ title: str(g?.title).slice(0, 120), url: str(g?.url).slice(0, 500) })).filter((g: any) => /^https:\/\//i.test(g.url)),
    web: (Array.isArray(p.web) ? p.web : []).slice(0, 3).map((g: any) => ({ title: str(g?.title).slice(0, 120), url: str(g?.url).slice(0, 500), fetched: str(g?.fetched).slice(0, 10) })).filter((g: any) => /^https:\/\//i.test(g.url) && /^\d{4}-\d{2}-\d{2}$/.test(g.fetched)),
    meta: { ...(typeof p.promptVersion === 'string' ? { promptVersion: p.promptVersion.slice(0, 60) } : {}), ...(typeof p.model === 'string' ? { model: p.model.slice(0, 60) } : {}), at: Date.now() },
  }
}

export const checkText = async (question: string, referenceAnswer: string, learnerAnswer: string) => {
  const r = await post<any>('check', { question, referenceAnswer, learnerAnswer })
  const verdict = r?.verdict === 'correct' || r?.verdict === 'partly' ? r.verdict : 'incorrect'
  return { verdict: verdict as 'correct' | 'partly' | 'incorrect', feedback: str(r?.feedback) }
}

// Grades one question. Sealed items are graded on the server; older saved lessons still carry their key and are graded here.
export async function gradeItem(item: Item, a: { choice?: number | null; answer?: string }): Promise<{ ok: boolean; feedback: string; afterwards: string }> {
  if (item.keyId) {
    const r = await post<any>('grade', { keyId: item.keyId, choice: a.choice ?? null, answer: a.answer ?? '' })
    return { ok: r?.ok === true, feedback: str(r?.feedback), afterwards: str(r?.afterwards) }
  }
  if (item.type === 'mcq') return { ok: gradeMcq(item, a.choice ?? -1), feedback: '', afterwards: '' }
  if (item.type === 'number') return { ok: gradeNumber(item, a.answer ?? ''), feedback: '', afterwards: '' }
  const r = await checkText(item.prompt, item.referenceAnswer, a.answer ?? '')
  return { ok: r.verdict === 'correct', feedback: r.feedback, afterwards: '' }
}

export const reexplain = async (intent: Intent, concept: string, failed: string, failedStyle: string, learnerSaid: string, alreadyShown: string[] = [], requests = 0, wrong?: { wrongAttempts: Weak['wrong']; lastDiagnosis: string }, openIds: string[] = [], profile?: Profile) => {
  const r = await post<any>('reexplain', { intent, concept, failed, failedStyle, learnerSaid, alreadyShown: alreadyShown.slice(-6), requests, ...(wrong ?? {}), openIds: openIds.slice(0, 40), ...(profile ?? {}) })
  const text = str(r?.text)
  if (!text) throw new ApiError('BAD_SHAPE', 'No new explanation came back. Try again.')
  return { style: str(r?.style, 'another way'), text }
}

export const diagnose = async (intent: Intent, concept: string, rung: number, shown: string[], attempts: Attempt[], openIds: string[], profile?: Profile, guess?: string): Promise<Diag> => {
  const r = await post<any>('diagnose', { intent, concept, rung, shown: shown.slice(-6), attempts: attempts.slice(-8), openIds: openIds.slice(0, 40), ...(guess?.trim() ? { guess: guess.trim().slice(0, 300) } : {}), ...(profile ?? {}) })
  const pattern = str(r?.pattern)
  if (!pattern) throw new ApiError('BAD_SHAPE', 'No review came back. Try again.')
  return { pattern, reteach: str(r?.reteach), focus: strs(r?.focus).slice(0, 3), ...(validTag(r?.tag) ? { tag: validTag(r?.tag) } : {}) }
}

export const getSources = (query: string, depth: string) => post<Sources>('sources', { query, depth })
export interface ConceptImage { thumbUrl: string; pageUrl: string; title: string; author: string; licence: string; licenceUrl: string }
export const getImages = (query: string, concept: { title: string; term?: string }, course: { courseTitle?: string; subject?: string; field?: string; level?: string }) =>
  post<{ images: ConceptImage[] }>('images', { query, concept, course }).then((r) => (Array.isArray(r.images) ? r.images.slice(0, 2) : []))
export const glossSource = (level: string, concept: string, title: string, abstract: string) =>
  post<{ text: string }>('gloss', { level, concept, title, abstract }).then((r) => String(r.text ?? ''))

export async function getIdeas(i: { stage: string; level: string; region: string; place?: string; course: string; known: { id: string; title: string }[]; learning: { id: string; title: string }[]; existing: string[] }): Promise<Idea[]> {
  const r: any = await post('ideas', i)
  const knownIds = new Set(i.known.map((k) => k.id))
  const list: any[] = Array.isArray(r?.ideas) ? r.ideas : []
  const out = list
    .filter((x) => x && str(x.title) && str(x.pitch))
    .slice(0, 4)
    .map((x, n): Idea => ({
      id: `idea${Date.now().toString(36)}${n}`,
      title: str(x.title).slice(0, 120),
      kind: (str(x.kind).toLowerCase() === 'technical' ? 'technical' : 'conceptual') as ProjectKind,
      pitch: str(x.pitch).slice(0, 400),
      uses: strs(x.uses).filter((id) => knownIds.has(id)),
      needsToLearn: strs(x.needsToLearn).slice(0, 2).map((s) => s.slice(0, 80)),
      steps: strs(x.steps).slice(0, 6).map((s) => s.slice(0, 200)),
      deliverable: str(x.deliverable).slice(0, 240),
    }))
  if (out.length === 0) throw new ApiError('BAD_SHAPE', 'No usable ideas came back. Try again.')
  return out
}

export async function extendOutline(course: Course, depth: string): Promise<OutlineConcept[]> {
  const r: any = await post('extend', { stage: course.intent.stage, level: course.intent.level, region: course.intent.region, place: course.intent.place, depth, course: course.title, existing: course.concepts.map((c) => ({ id: c.id, title: c.title })) })
  const courseId = course.id
  const have = new Set(course.concepts.map((c) => c.id))
  const stamp = Date.now().toString(36)
  const raw: any[] = Array.isArray(r?.concepts) ? r.concepts.filter((c: any) => c && str(c.title)).slice(0, 4) : []
  const idOf = new Map<string, string>()
  raw.forEach((c, i) => idOf.set(str(c.id, `x${i + 1}`), `${courseId}.x${stamp}${i}`))
  const known = new Set([...have, ...idOf.values()])
  const titles = new Set(course.concepts.map((c) => c.title.toLowerCase()))
  return raw
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !titles.has(str(c.title).toLowerCase()))
    .map(({ c, i }) => ({
      id: idOf.get(str(c.id, `x${i + 1}`))!,
      title: str(c.title).slice(0, 120),
      oneLine: str(c.oneLine),
      term: str(c.term).slice(0, 80) || undefined,
      prereqs: strs(c.prereqs).map((p) => (have.has(p) ? p : idOf.get(p) ?? '')).filter((p) => known.has(p)),
    }))
}

// Typed links from the planner: valid kinds only, ids prefixed like the rest of the plan (existence is checked once all concepts are known).
function cleanLinks(v: unknown, courseId: string): ConceptLink[] {
  return (Array.isArray(v) ? v : []).map((l: any) => ({ to: `${courseId}.${String(l?.to ?? '').replace(/[^A-Za-z0-9_-]/g, '')}`, kind: l?.kind })).filter((l): l is ConceptLink => (LINK_KINDS as string[]).includes(l.kind))
}

export async function getStory(term: string, depth: string, level: string): Promise<Story> {
  const r: any = await post('story', { term, depth, level })
  return {
    title: str(r.title, term), url: str(r.url), note: str(r.note),
    milestones: (Array.isArray(r.milestones) ? r.milestones : []).map((m: any) => ({ year: str(m?.year), text: str(m?.text) })).filter((m: any) => m.year && m.text),
    thread: str(r.thread), historyText: str(r.historyText), now: Array.isArray(r.now) ? r.now : [], problems: strs(r.problems),
  }
}

export interface CiteInfo { verified: boolean; reason: string; title: string; authors: string[]; year: number | null; venue: string; citedBy: number; references: number; citing: { title: string; year: number | null; url: string }[]; bibtex: string }
export const citePaper = (doi: string, title: string) => post<CiteInfo>('cite', { doi, title })
export interface PageInfo { url: string; host: string; title: string; excerpt: string; text: string; note: string; quality: 'reference' | 'ok' | 'junk' | 'unchecked'; reason: string; blocked: boolean; forced: boolean }
export const readUrl = (url: string, force = false) => post<PageInfo>('read', { url, force })

export interface Missing { title: string; oneLine: string; term?: string; prereqs: string[]; afterId: string }
export interface Comparison { covered: { theirs: string; ours: string }[]; missing: Missing[] }
// The pasted outline is untrusted. Whatever comes back is checked here: ids must exist, prerequisites may only point at or before the
// insertion point (so the order stays a valid learning order and no cycle can form), and text is clipped and stripped of markup.
export async function compareCourse(course: Course, outline: string): Promise<Comparison> {
  const r: any = await post('compare', { stage: course.intent.stage, level: course.intent.level, course: course.title, outline, existing: course.concepts.map((c) => ({ id: c.id, title: c.title })) })
  const idx = new Map(course.concepts.map((c, i) => [c.id, i] as const))
  const clean = (v: unknown, n: number) => str(v).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, n)
  const covered = (Array.isArray(r?.covered) ? r.covered : []).slice(0, 40).map((c: any) => ({ theirs: clean(c?.theirs, 120), ours: str(c?.ours) })).filter((c: any) => c.theirs && idx.has(c.ours))
  const seen = new Set(course.concepts.map((c) => c.title.toLowerCase()))
  const missing: Missing[] = []
  for (const m of (Array.isArray(r?.missing) ? r.missing : []).slice(0, 25)) {
    const title = clean(m?.title, 80)
    if (!title || seen.has(title.toLowerCase())) continue
    seen.add(title.toLowerCase())
    const after = idx.has(str(m?.after)) ? str(m.after) : course.concepts[course.concepts.length - 1].id
    const at = idx.get(after)!
    missing.push({ title, oneLine: clean(m?.oneLine, 200), term: clean(m?.term, 60) || undefined, afterId: after, prereqs: strs(m?.prereqs).filter((p) => idx.has(p) && idx.get(p)! <= at).slice(0, 3) })
  }
  return { covered, missing }
}

export interface Challenge { id: string; scenario: string; task: string; hints: string[]; item: Item }
export async function getTransfer(course: Course, concepts: { title: string; oneLine: string }[], previous: string[]): Promise<Challenge> {
  const r: any = await post('transfer', { stage: course.intent.stage, level: course.intent.level, region: course.intent.region, place: course.intent.place, concepts, previous })
  const scenario = str(r?.scenario).slice(0, 700), task = str(r?.task).slice(0, 400), keyId = str(r?.keyId)
  if (!scenario || !task || !keyId) throw new ApiError('BAD_SHAPE', 'The challenge came back incomplete. Try again.')
  const hints = strs(r?.hints).slice(0, 2).map((h) => h.slice(0, 250)) // already screened against the answer key on the server
  // the answer key never leaves the server: this item only carries the question and the id to grade against
  const item: Item = { id: `tr${Date.now().toString(36)}`, keyId, kind: 'transfer', type: 'text', prompt: `${scenario} ${task}`, referenceAnswer: '', hints, afterwards: '' }
  return { id: item.id, scenario, task, hints, item }
}

export interface Trace {
  title: string; question: string
  contrast: { label: string; detail: string }[]
  options: { text: string; isTrue: boolean; why: string }[]
  stages: { label: string; q: string; story: string; jobs: { name: string; does: string; uses: string }[]; learn: string }[]
  summary: string; checks: Item[]; next: string[]
}
export async function getTrace(thing: string, level: string, region: string, place?: string): Promise<Trace | { clarify: string }> {
  const r: any = await post('trace', { thing, level, region, place })
  if (r?.ok === false) return { clarify: 'That is hard to trace. Try any everyday thing you can name.' }
  const c = (v: unknown, n: number) => str(v).replace(/<[^>]*>/g, '').slice(0, n)
  const stages = (Array.isArray(r?.stages) ? r.stages : []).slice(0, 9).map((s: any) => ({
    label: c(s?.label, 40), q: c(s?.q, 140), story: c(s?.story, 500), learn: c(s?.learn, 60),
    jobs: (Array.isArray(s?.jobs) ? s.jobs : []).slice(0, 3).map((j: any) => ({ name: c(j?.name, 60), does: c(j?.does, 220), uses: c(j?.uses, 120) })).filter((j: any) => j.name && j.does),
  })).filter((s: any) => s.label && s.story)
  const options = (Array.isArray(r?.options) ? r.options : []).slice(0, 6).map((o: any) => ({ text: c(o?.text, 80), isTrue: o?.true === true, why: c(o?.why, 240) })).filter((o: any) => o.text)
  if (stages.length < 3 || options.length < 3 || !str(r?.question)) throw new ApiError('BAD_SHAPE', 'The trace came back incomplete. Try again.')
  const nonce = Date.now().toString(36)
  return {
    title: c(r.title, 80) || thing, question: c(r.question, 200),
    contrast: (Array.isArray(r?.contrast) ? r.contrast : []).slice(0, 2).map((x: any) => ({ label: c(x?.label, 40), detail: c(x?.detail, 120) })).filter((x: any) => x.label),
    options, stages, summary: c(r?.summary, 600),
    checks: (Array.isArray(r?.checks) ? r.checks : []).slice(0, 3).map((x: unknown, i: number) => cleanItem(x, `trace.${nonce}.${i}`)).filter((x: Item | null): x is Item => !!x && !!x.keyId),
    next: strs(r?.next).slice(0, 3).map((x) => x.slice(0, 60)),
  }
}

export interface Combined { title: string; idea: string; uses: { field: string; concept: string }[]; boosts: { topic: string; why: string }[]; steps: string[] }
export async function getCombined(fields: { field: string; concepts: string[] }[], level: string, region: string, place?: string): Promise<Combined[]> {
  const r: any = await post('combine', { fields, level, region, place })
  const known = new Set(fields.map((f) => f.field))
  const c = (v: unknown, n: number) => str(v).replace(/<[^>]*>/g, '').slice(0, n)
  return (Array.isArray(r?.projects) ? r.projects : []).slice(0, 3).map((p: any) => ({
    title: c(p?.title, 90), idea: c(p?.idea, 500),
    uses: (Array.isArray(p?.uses) ? p.uses : []).slice(0, 5).map((u: any) => ({ field: c(u?.field, 60), concept: c(u?.concept, 80) })).filter((u: any) => known.has(u.field) && u.concept),
    boosts: (Array.isArray(p?.boosts) ? p.boosts : []).slice(0, 3).map((b: any) => ({ topic: c(b?.topic, 60), why: c(b?.why, 200) })).filter((b: any) => b.topic),
    steps: strs(p?.steps).slice(0, 5).map((s) => s.slice(0, 200)),
  })).filter((p: Combined) => p.title && p.idea && new Set(p.uses.map((u) => u.field)).size >= 2) // a project must really combine two fields
}

// "From your guess": one short call, only when no stored misconception matched and saver mode is off. Never throws: the caller shows its one-line fallback.
export async function getBridge(i: { intent: Intent; concept: string; rung: string; hook: string; guess: string; wrongIdeas: string[]; openIds: string[] }): Promise<string> {
  const r = await post<any>('bridge', { intent: i.intent, concept: i.concept, rung: i.rung, hook: i.hook.slice(0, 300), guess: i.guess.slice(0, 300), wrongIdeas: i.wrongIdeas.slice(0, 3), openIds: i.openIds.slice(0, 40) })
  return str(r?.text).slice(0, 900)
}

// "Explain it to a friend": at most 120 words. No mastery credit.
export async function explainBack(i: { intent: Intent; concept: string; rung: string; lesson: string; text: string; openIds: string[] }): Promise<ExplainBack> {
  const text = clipWords(i.text)
  const r = await post<any>('explainback', { intent: i.intent, concept: i.concept, rung: i.rung, lesson: i.lesson.slice(0, 700), text, openIds: i.openIds.slice(0, 40) })
  return parseExplainBack(r, text)
}
