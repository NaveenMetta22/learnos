import { cleanWorkedSteps } from './engine/workedcarry.ts'
import { checkUnits } from './engine/units.ts'
import { calcMatches, drillSlots, evalWith, validRanges, drawVars } from './engine/calc.ts'
import { cleanFigure } from './engine/figure.ts'
import { cleanNumerical } from './engine/numerical.ts'
import { cleanLatex, plainMath } from './engine/latex.ts'
import { consistent } from './engine/texcalc.ts'
import { drillIsOwn } from './engine/drillown.ts'
import { parseExplainBack, clipWords, type ExplainBack } from './engine/explainback.ts'
import type { VarRange } from './engine/calc.ts'
import type { Profile } from './engine/profile.ts'
import { validTag } from './engine/errortags.ts'
import { LINK_KINDS, type ConceptLink, type EarlierLink } from './types.ts'
import { loadLearned } from './profile.ts'
import { courseIdOf } from './db.ts'
import type { LearnedTarget } from './engine/learned.ts'
import type { Story, Course, Idea, ProjectKind, Sources, ConceptPack, Intent, Item, ItemKind, Outline, OutlineConcept, Rung, Stage, Practical, Diag, Depth, Ask } from './types.ts'
import type { Syllabus as WireSyllabus } from './engine/intake.ts'
import { toStored } from './engine/syllabusmap.ts'
import { sanitizeItem } from './engine/leak.ts'
import { validMethod } from './engine/methods.ts'
import type { Taught } from './engine/taught.ts'
import { gradeMcq, gradeNumber, isUndone, WORK_IT_OUT } from './engine/grade.ts'
import { HOSTED, apiHeaders, hostedKeys } from './keys.ts'
import { cleanCites, cleanSources } from './engine/sourceclean.ts'
import { groundedOf } from './engine/grounding.ts'
import { localExtractsFor } from './engine/localextracts.ts'
import { splitParts } from './engine/cites.ts'
import type { PartCite, Source, Worked } from './types.ts'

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
export const OPEN_CONCEPT_EVENT = 'learnos:open-concept' // detail: { courseId, conceptId }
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
const T = 12000 // safety cap per teaching text field; real lessons are never cut
const tx = (v: unknown) => str(v).slice(0, T)
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : typeof v === 'string' && v ? [v] : [])

const STAGES: Stage[] = ['primary', 'middle', 'high', 'undergrad', 'postgrad', 'professional']
// Only the model's own stage counts; the app never guesses the learner's level.
export function normalizeStage(v: unknown): Stage | null {
  const s = str(v).toLowerCase().replace(/[^a-z]/g, '')
  return STAGES.find((x) => s === x) ?? null
}

// Notes from earlier courses, sent only when there are some and the switch is on; the key is omitted otherwise.
const learnedBody = async (t: LearnedTarget) => { const learned = await loadLearned(t); return learned.length ? { learned } : {} }
const ctl = (s: string, n: number) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n)
// Links to earlier courses: shape-checked, control characters stripped, at most 2.
export function cleanEarlier(v: unknown): EarlierLink[] {
  return (Array.isArray(v) ? v : []).map((l: any): EarlierLink | null => {
    const course = ctl(str(l?.course), 200), concept = ctl(str(l?.concept), 200), result = ctl(str(l?.result), 1000)
    if (!course || !concept || !result) return null
    return { course, concept, result, extends: ctl(str(l?.extends), 1000), assumes: strs(l?.assumes).slice(0, 4).map((a) => ctl(a, 600)).filter(Boolean) }
  }).filter((l): l is EarlierLink => !!l).slice(0, 2)
}

// Questions from the server, checked again here: short text, at most 3, ids that are safe to use as keys.
export function cleanAsks(v: unknown, step: Ask['step'] = 'outline'): Ask[] {
  const out: Ask[] = []
  for (const a of Array.isArray(v) ? v.slice(0, 6) : []) {
    const id = typeof a?.id === 'string' && /^[a-z0-9-]{1,40}$/.test(a.id) ? a.id : ''
    const ask = ctl(str(a?.ask), 140)
    if (!id || !ask || out.length >= 3 || out.some((x) => x.id === id)) continue
    const options = strs(a?.options).slice(0, 4).map((x) => ctl(x, 60)).filter(Boolean)
    out.push({ id, ask, why: ctl(str(a?.why), 120), ...(options.length ? { options } : {}), freeText: !options.length, step: a?.step === 'lesson' || a?.step === 'syllabus' ? a.step : step, source: a?.source === 'code' ? 'code' : 'model', blocking: a?.blocking === true, ...(typeof a?.conceptId === 'string' && a.conceptId ? { conceptId: a.conceptId.slice(0, 120) } : {}) })
  }
  return out
}
export interface OutlineOpts { courseId?: string; syllabus?: WireSyllabus; answers?: Record<string, string>; confirmed?: string[] }
export async function getOutline(query: string, depth?: string, material?: string, previous?: { id: string; title: string; status?: string }[], opts?: OutlineOpts): Promise<Outline> {
  const prev = previous?.slice(0, 64).map((p) => ({ id: p.id, title: p.title.slice(0, 200), status: p.status }))
  const sent = new Set(prev?.map((p) => p.id))
  const hasAnswers = !!opts?.answers && Object.keys(opts.answers).length > 0
  const o = await post<any>('outline', { query, depth: depth || 'auto', ...(material ? { material } : {}), ...(prev ? { previous: prev } : {}), ...(opts?.syllabus ? { syllabus: opts.syllabus } : {}), ...(hasAnswers ? { answers: opts!.answers } : {}), ...(await learnedBody({ query })) })
  if (o?.ok === false) {
    const asks = cleanAsks(o.asks)
    return { ok: false, clarify: str(o.clarify) || null, options: strs(o.options).slice(0, 3), intent: o.intent, title: '', concepts: [], ...(asks.length ? { asks } : {}) }
  }
  if (!Array.isArray(o?.concepts) || o.concepts.length === 0 || !o.intent) throw new ApiError('BAD_SHAPE', 'The plan came back incomplete. Try rephrasing.')
  // concept ids are scoped to this course so progress never leaks between topics
  const courseId = opts?.courseId ?? Date.now().toString(36)
  const used = new Set<string>()
  const level = str(o.intent.level, 'general')
  const stage = normalizeStage(o.intent.stage)
  if (!stage) return { ok: false, clarify: 'Tell me your level, for example a class, a year, or beginner.', options: [], intent: o.intent, title: '', concepts: [] }
  const concepts: OutlineConcept[] = o.concepts
    .filter((c: any) => c && str(c.title))
    .slice(0, 64)
    .map((c: any, i: number) => ({
      id: `${courseId}.${str(c.id, `c${i + 1}`).replace(/[^A-Za-z0-9_-]/g, '')}`,
      title: str(c.title),
      oneLine: str(c.oneLine),
      term: str(c.term).slice(0, 80) || undefined,
      prereqs: strs(c.prereqs).map((p) => `${courseId}.${p.replace(/[^A-Za-z0-9_-]/g, '')}`),
      links: cleanLinks(c.links, courseId),
      ...(typeof c.linked === 'string' && ctl(c.linked, 300) ? { linked: ctl(c.linked, 300) } : {}),
      ...(typeof c.motive?.from === 'string' && ctl(str(c.motive.limit), 160) ? { motive: { from: `${courseId}.${c.motive.from.replace(/[^A-Za-z0-9_-]/g, '')}`, limit: ctl(str(c.motive.limit), 160) } } : {}),
      ...(() => { const w = typeof c.was === 'string' ? ctl(c.was, 60) : ''; if (!w || !sent.has(w) || used.has(w)) return {}; used.add(w); return { was: w } })(),
      ...(c.extra === true ? { extra: true as const } : {}),
      ...(opts?.syllabus && strs(c.outcomes).length ? { outcomes: strs(c.outcomes).filter((x) => opts.syllabus!.outcomes.some((y) => y.id === x)).slice(0, 12) } : {}),
      ...(opts?.syllabus && c.prep === true ? { prep: true as const } : {}),
      ...(str(c.stage).trim() ? { stage: str(c.stage).trim().slice(0, 60) } : {}),
      ...(['curve', 'waveform', 'schematic'].includes(c.visual) ? { visual: c.visual as 'curve' | 'waveform' | 'schematic' } : {}),
    }))
  const have = new Set(concepts.map((c) => c.id))
  for (const c of concepts) { c.links = (c.links ?? []).filter((l) => have.has(l.to) && l.to !== c.id).slice(0, 2); if (!c.links.length) delete c.links }
  if (concepts.length === 0) throw new ApiError('BAD_SHAPE', 'The plan had no usable concepts. Try rephrasing.')
  // The learner's own topics are filed inside their modules by the server (server/outline.ts); nothing is appended here.
  const syl = opts?.syllabus && o.syllabus ? toStored(opts.syllabus, concepts, opts.confirmed) : undefined
  const asks = cleanAsks(o.asks)
  const assumed = (Array.isArray(o.assumed) ? o.assumed : []).slice(0, 12).filter((x: any) => typeof x?.id === 'string' && ctl(str(x?.choice), 200)).map((x: any) => ({ id: x.id.slice(0, 40), choice: ctl(str(x.choice), 200) }))
  return {
    ok: true,
    clarify: null,
    options: [],
    ...(syl ? { syllabus: syl } : {}),
    ...(syl && typeof o.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.examDate) ? { examDate: o.examDate } : {}),
    ...(asks.length ? { asks } : {}),
    ...(assumed.length ? { assumed } : {}),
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
  const used = drillSlots(question)
  if (used.length === 0 || !used.every((u) => u in vars) || !Object.keys(vars).every((k) => used.includes(k) && expr.includes(k))) return undefined
  for (let i = 0; i < 5; i++) { const r = evalWith(expr, drawVars(vars)); if (r === null || Math.abs(r) > 1e9) return undefined }
  const unit = str(d.unit).slice(0, 30)
  const units: Record<string, string> = {}
  for (const k of Object.keys(vars)) if (typeof d.units?.[k] === 'string') units[k] = d.units[k].slice(0, 30)
  const unitCheck = checkUnits(expr, units, unit)
  if (unitCheck === 'mismatch') return undefined // the formula and its units disagree: better no drill than a wrong one
  return { question, expr, vars, unit, units, unitCheck }
}

const list = (v: unknown, n: number) => strs(v).slice(0, n).map((x) => x.slice(0, T))

// The worked example survives only if its arithmetic is right (checked in code, not trusted).
function cleanPractical(p: any): Practical | undefined {
  if (!p || typeof p !== 'object') return undefined
  // Display formulas may be long (aligned steps). If LaTeX is still rejected, the practical stays with a plain-text formula line.
  const latex = cleanLatex(p.latex, 1500), formula = str(p.formula) || plainMath(latex || (typeof p.latex === 'string' ? p.latex.replace(/^\s*\$+|\$+\s*$/g, '') : ''))
  if (!formula) return undefined
  const ex = p.example
  const answer = Number(ex?.answer)
  const example = ex && str(ex.problem) && Number.isFinite(answer) && calcMatches(str(ex.calc), answer)
    ? { problem: tx(ex.problem), steps: strs(ex.steps).slice(0, 40).map((x) => x.slice(0, T)), answer, unit: str(ex.unit), calc: str(ex.calc) }
    : undefined
  const drill0 = cleanDrill(p.drill)
  const drill = drill0 && drillIsOwn(drill0, { formula, latex, symbols: Array.isArray(p.symbols) ? p.symbols.map((x: any) => ({ sym: str(x?.sym) })) : [] }) ? drill0 : undefined // a trivial drill that is not the lesson's own formula is dropped: the playground falls back as with no drill
  return {
    formula: formula.slice(0, latex ? 160 : 400),
    ...(latex ? { latex } : {}),
    symbols: (Array.isArray(p.symbols) ? p.symbols : []).slice(0, 12).map((x: any) => ({ sym: str(x?.sym).slice(0, 20), meaning: str(x?.meaning).slice(0, 1000), unit: str(x?.unit).slice(0, 30) })).filter((x: any) => x.sym && x.meaning),
    why: tx(p.why),
    derivation: strs(p.derivation).slice(0, 40).map((x) => x.slice(0, T)),
    factors: (Array.isArray(p.factors) ? p.factors : []).slice(0, 20).map((x: any) => ({ name: str(x?.name).slice(0, 300), effect: str(x?.effect).slice(0, T) })).filter((x: any) => x.name && x.effect),
    example,
    drill: drill && latex && consistent(latex, drill.expr, drill.vars) === 'disagree' ? undefined : drill, // LaTeX is the truth: a drill that disagrees is dropped, the lesson stays
    ...(list(p.assumptions, 20).length ? { assumptions: list(p.assumptions, 20) } : {}),
    ...(list(p.limits, 20).length ? { limits: list(p.limits, 20) } : {}),
    ...(list(p.consider, 20).length ? { consider: list(p.consider, 20) } : {}),
    ...(cleanNumerical(p.numerical) ? { numerical: cleanNumerical(p.numerical) } : {}),
  }
}

// figure + read pass through (validated); optionWhy is server-only and never kept.
function itemExtras(raw: any): { figure?: Item['figure']; read?: Item['read'] } {
  const figure = cleanFigure(raw.figure)
  const rd = raw.read, curve = Number(rd?.curve), x = Number(rd?.x)
  const read = rd && typeof rd === 'object' && Number.isInteger(curve) && curve >= 0 && Number.isFinite(x) ? { curve, x } : null
  return { ...(figure ? { figure } : {}), ...(read ? { read } : {}) }
}

function cleanItem(raw: any, id: string): Item | null {
  if (!raw || typeof raw !== 'object') return null
  if (typeof raw.keyId === 'string' && raw.keyId) {
    // sealed by the server: no answer here, only the question
    const kr = str(raw.kind).toLowerCase(), prompt = str(raw.prompt), type = str(raw.type)
    const options = strs(raw.options)
    if (!prompt || !['mcq', 'number', 'text'].includes(type) || (type === 'mcq' && options.length < 2)) return null
    return { id, keyId: raw.keyId, kind: kr === 'transfer' ? 'transfer' : kr === 'why' ? 'why' : 'core', type: type as Item['type'], prompt, ...(type === 'mcq' ? { options } : {}), ...(type === 'number' ? { answerUnit: str(raw.answerUnit) || null } : {}), ...itemExtras(raw), referenceAnswer: '', hints: strs(raw.hints).slice(0, 10).map((x) => x.slice(0, T)), afterwards: '' }
  }
  const kindRaw = str(raw.kind).toLowerCase()
  const kind: ItemKind = kindRaw === 'transfer' ? 'transfer' : kindRaw === 'why' || kindRaw === 'explain' ? 'why' : 'core'
  const typeRaw = str(raw.type).toLowerCase()
  const prompt = str(raw.prompt)
  if (!prompt) return null
  const base = { ...itemExtras(raw), id, kind, prompt, referenceAnswer: str(raw.referenceAnswer), hints: strs(raw.hints).slice(0, 10).map((x) => x.slice(0, T)), afterwards: tx(raw.afterwards) }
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
export interface Reteach { avoidMethods: string[]; beliefs: string[]; wrong: string[] }
// What was already taught on this concept (from the stored record), sent so a new explanation takes a new route.
export interface TeachCtx { usedMethods: string[]; alreadyShown: string[]; beliefs: string[] }
const ctxBody = (t?: TeachCtx) => (t ? { usedMethods: t.usedMethods.slice(0, 8), alreadyShown: t.alreadyShown.slice(0, 6).map((x) => x.slice(0, 600)), beliefs: t.beliefs.slice(0, 3) } : {})
// Fully worked solutions (the teaching of HOW to answer). Steps keep their numbers only when code recomputes them.
function cleanWorkedList(raw: unknown): { worked?: Worked[] } {
  const list = (Array.isArray(raw) ? raw : []).slice(0, 4).map((w: any): Worked | null => {
    if (!w || typeof w !== 'object') return null
    const steps = cleanWorkedSteps(w.steps)
    if (!steps.length) return null
    const fig = w.figure ? rungFigures({ figure: w.figure }).figure : undefined
    return { problem: tx(w.problem), steps, answer: str(w.answer), writeAs: str(w.writeAs), ...(fig ? { figure: fig } : {}), ...(str(w.unit) ? { unit: str(w.unit) } : {}), ...(str(w.calc) ? { calc: str(w.calc) } : {}) }
  }).filter((w): w is Worked => !!w)
  return list.length ? { worked: list } : {}
}
function rungFigures(r: any): { figure?: Rung['figure']; figures?: Rung['figures'] } {
  const figure = cleanFigure(r.figure)
  const figures = (Array.isArray(r.figures) ? r.figures : []).slice(0, 3).map((f: unknown) => cleanFigure(f)).filter((f: any): f is NonNullable<typeof f> => !!f)
  return { ...(figure ? { figure } : {}), ...(figures.length ? { figures } : {}) }
}
export async function getConcept(intent: Intent, title: string, concept: OutlineConcept, earlier: OutlineConcept[], rungs: number[], alreadyAsked: string[] = [], itemCount?: number, weak?: Weak, profile?: Profile, depth?: Depth, reteach?: Reteach, taught?: Taught, ctx?: { later?: string[]; earlierTerms?: string[]; outcomes?: string[]; answers?: Record<string, string>; localExtracts?: { file: string; page?: number; text: string }[] }): Promise<ConceptPack> {
  const nonce = Date.now().toString(36)
  const p = await post<any>('concept', {
    intent,
    title,
    concept: { id: concept.id, title: concept.title, oneLine: concept.oneLine, term: concept.term, ...(concept.motive?.limit ? { motive: { from: earlier.find((c) => c.id === concept.motive!.from)?.title ?? concept.motive.from, limit: concept.motive.limit } } : {}), ...(concept.visual ? { visual: concept.visual } : {}), ...(ctx?.outcomes?.length ? { outcomes: ctx.outcomes.slice(0, 6).map((x) => x.slice(0, 240)) } : {}) },
    ...(ctx?.answers && Object.keys(ctx.answers).length ? { answers: ctx.answers } : {}),
    ...await (async () => { const le = ctx?.localExtracts ?? (alreadyAsked.length ? [] : await localExtractsFor(courseIdOf(concept.id), concept.title).catch(() => [])); return le.length ? { localExtracts: le.slice(0, 2).map((e) => ({ file: e.file.slice(0, 120), ...(e.page ? { page: e.page } : {}), text: e.text.slice(0, 700) })) } : {} })(), // the learner's own file excerpts; the server fences them
    earlier: earlier.map((c) => c.title),
    ...(ctx?.later?.length ? { later: ctx.later.slice(0, 40) } : {}), // server-only (never sent on to the model): the teach-before-ask check
    ...(ctx?.earlierTerms?.length ? { earlierTerms: ctx.earlierTerms.slice(0, 40) } : {}),
    rungs,
    alreadyAsked: alreadyAsked.slice(-60),
    ...(weak && (weak.focus.length || weak.wrong.length) ? { weak } : {}),
    ...(itemCount ? { itemCount } : {}),
    ...(depth ? { depth } : {}),
    ...(reteach ? { reteach } : {}),
    ...(taught ? { taught } : {}),
    ...(profile ?? {}),
    ...(alreadyAsked.length ? {} : await learnedBody({ query: concept.title, field: intent.field, currentCourseId: courseIdOf(concept.id) })), // first lesson only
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
    if (!str(r.explanation)) continue // a rung whose questions were all dropped stays, marked thin, so the teaching is not lost
    out.push({ rung: no, label: str(r.label, `Level ${no + 1}`), predict: str(r.predict, 'What do you think is going on here?'), ...(str(r.situation) ? { situation: str(r.situation).slice(0, 240) } : {}), why: tx(r.why), explanation: tx(r.explanation), ...(Array.isArray(r.terms) && r.terms.length ? { terms: r.terms.filter((t: any) => str(t?.term) && str(t?.plain)).slice(0, 20).map((t: any) => ({ term: str(t.term).slice(0, 300), plain: tx(t.plain) })) } : {}), example: tx(r.example), ...rungFigures(r), ...(r.thin === true || items.length === 0 ? { thin: true } : {}), items, ...(no >= 3 ? { practical: cleanPractical(r.practical) } : {}), ...cleanWorkedList(r.worked) })
  }
  if (out.length === 0) throw new ApiError('BAD_SHAPE', 'No usable lesson came back. Try again.')
  const srcs = cleanSources(p.sources)
  const cites = cleanCites(p.cites, srcs).filter((c) => out.some((r) => c.part.startsWith(`r${r.rung}.`)))
  return {
    id: concept.id,
    title: str(p.title, concept.title),
    context: tx(p.context),
    needsFirst: strs(p.needsFirst),
    buildsOn: strs(p.buildsOn).slice(0, 3).map((x) => x.slice(0, 80)),
    ...(cleanEarlier(p.links).length ? { links: cleanEarlier(p.links) } : {}),
    rungs: out,
    misconceptions: (Array.isArray(p.misconceptions) ? p.misconceptions : []).slice(0, 20).map((m: any) => ({ wrong: tx(m?.wrong), fix: tx(m?.fix) })),
    meetAgain: strs(p.meetAgain).slice(0, 3).map((x) => x.slice(0, 160)),
    wonder: tx(p.wonder),
    readNext: strs(p.readNext).slice(0, 3),
    ...(strs(p.assumptions).length ? { assumptions: strs(p.assumptions).slice(0, 5).map((x) => ctl(x, 200)).filter(Boolean) } : {}),
    ...(cleanAsks(p.asks, 'lesson').length ? { asks: cleanAsks(p.asks, 'lesson').map((a) => ({ ...a, blocking: false, conceptId: concept.id })) } : {}),
    grounding: (Array.isArray(p.grounding) ? p.grounding : []).slice(0, 4).map((g: any) => ({ title: str(g?.title).slice(0, 120), url: str(g?.url).slice(0, 500) })).filter((g: any) => /^https:\/\//i.test(g.url)),
    web: (Array.isArray(p.web) ? p.web : []).slice(0, 3).map((g: any) => ({ title: str(g?.title).slice(0, 120), url: str(g?.url).slice(0, 500), fetched: str(g?.fetched).slice(0, 10) })).filter((g: any) => /^https:\/\//i.test(g.url) && /^\d{4}-\d{2}-\d{2}$/.test(g.fetched)),
    meta: { ...(typeof p.promptVersion === 'string' ? { promptVersion: p.promptVersion.slice(0, 60) } : {}), ...(typeof p.model === 'string' ? { model: p.model.slice(0, 60) } : {}), at: Date.now() },
    ...(p.grounded && typeof p.grounded === 'object' ? { sources: srcs, cites, grounded: groundedOf({ rungs: out, cites }) } : {}), // written with the finder: old lessons have none of these
  }
}

// Background step after a lesson shows: tie each teaching part to a real source. Returns null on any failure (the lesson is unchanged).
export async function matchSources(pack: ConceptPack, i: { intent: Intent; title: string; concept: { title: string; term?: string; oneLine?: string } }): Promise<{ cites: PartCite[]; sources: Source[]; grounded: { parts: number; cited: number } } | null> {
  const parts = pack.rungs.flatMap((r) => splitParts(r)).filter((x) => x.kind !== 'f').map((x) => ({ part: x.part, text: x.text.slice(0, 1500) })).slice(0, 80)
  try {
    const r = await post<any>('match', { parts, sources: pack.sources ?? [], cites: pack.cites ?? [], concept: i.concept, intent: { subject: i.intent.subject, field: i.intent.field, level: i.intent.level }, title: i.title })
    const sources = cleanSources(r?.sources)
    const cites = cleanCites(r?.cites, sources)
    return { cites, sources, grounded: groundedOf({ rungs: pack.rungs, cites }) }
  } catch { return null }
}

export const checkText = async (question: string, referenceAnswer: string, learnerAnswer: string) => {
  const r = await post<any>('check', { question, referenceAnswer, learnerAnswer })
  const verdict = r?.verdict === 'correct' || r?.verdict === 'partly' ? r.verdict : 'incorrect'
  return { verdict: verdict as 'correct' | 'partly' | 'incorrect', feedback: str(r?.feedback) }
}

// Grades one question. Sealed items are graded on the server; older saved lessons still carry their key and are graded here.
export async function gradeItem(item: Item, a: { choice?: number | null; answer?: string }): Promise<{ ok: boolean; feedback: string; afterwards: string; reference?: string }> {
  if (item.keyId) {
    const r = await post<any>('grade', { keyId: item.keyId, choice: a.choice ?? null, answer: a.answer ?? '' })
    return { ok: r?.ok === true, feedback: str(r?.feedback), afterwards: str(r?.afterwards), reference: str(r?.reference) }
  }
  if (item.type === 'mcq') return { ok: gradeMcq(item, a.choice ?? -1), feedback: '', afterwards: '' }
  if (item.type === 'number') { const ok = gradeNumber(item, a.answer ?? ''); return { ok, feedback: !ok && isUndone(a.answer ?? '') ? WORK_IT_OUT : '', afterwards: '' } } // same message as the server grader
  const r = await checkText(item.prompt, item.referenceAnswer, a.answer ?? '')
  return { ok: r.verdict === 'correct', feedback: r.feedback, afterwards: '' }
}

export const reexplain = async (intent: Intent, concept: string, failed: string, failedStyle: string, learnerSaid: string, alreadyShown: string[] = [], requests = 0, wrong?: { wrongAttempts: Weak['wrong']; lastDiagnosis: string }, openIds: string[] = [], profile?: Profile, teach?: TeachCtx) => {
  const r = await post<any>('reexplain', { intent, concept, failed, failedStyle, learnerSaid, alreadyShown: alreadyShown.slice(-6), requests, ...(wrong ?? {}), openIds: openIds.slice(0, 40), ...(profile ?? {}), ...ctxBody(teach) })
  const text = str(r?.text)
  if (!text) throw new ApiError('BAD_SHAPE', 'No new explanation came back. Try again.')
  return { style: str(r?.style, 'another way'), text, method: validMethod(r?.method) ?? '', beliefs: strs(r?.beliefs).slice(0, 3).map((b) => b.slice(0, 140)), breaks: str(r?.breaks).slice(0, 160) }
}

export const diagnose = async (intent: Intent, concept: string, rung: number, shown: string[], attempts: Attempt[], openIds: string[], profile?: Profile, guess?: string, teach?: TeachCtx): Promise<Diag> => {
  const r = await post<any>('diagnose', { intent, concept, rung, shown: shown.slice(-6), attempts: attempts.slice(-8), openIds: openIds.slice(0, 40), ...(guess?.trim() ? { guess: guess.trim().slice(0, 300) } : {}), ...(profile ?? {}), ...ctxBody(teach) })
  const pattern = str(r?.pattern)
  if (!pattern) throw new ApiError('BAD_SHAPE', 'No review came back. Try again.')
  const beliefs = strs(r?.beliefs).slice(0, 3).map((b) => b.slice(0, 140)), breaks = str(r?.breaks).slice(0, 160)
  return { pattern, reteach: str(r?.reteach), focus: strs(r?.focus).slice(0, 3), ...(validTag(r?.tag) ? { tag: validTag(r?.tag) } : {}), ...(beliefs.length ? { beliefs } : {}), ...(breaks ? { breaks } : {}), ...(validMethod(r?.method) ? { method: validMethod(r?.method) } : {}), ...(r?.methodRepeated === true ? { methodRepeated: true } : {}) }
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

export interface CiteInfo { verified: boolean; reason: string; title: string; authors: string[]; year: number | null; venue: string; citedBy: number; references: number; citing: { title: string; year: number | null; url: string }[]; bibtex: string; retracted?: boolean }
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

// Course linking: candidate pages (the learner must tick them) and the read of the learner's own description plus the ticked pages.
export interface Candidate { title: string; url: string; host: string; snippet: string }
export const findSyllabus = (a: { institution: string; code: string; name: string; level?: string }) => post<{ searched: boolean; candidates: Candidate[] }>('syllabusfind', a)
export const readSyllabus = (syllabus: WireSyllabus, urls: string[]) => post<{ syllabus: WireSyllabus; pages: { url: string; host: string }[]; read: boolean; level: string }>('syllabusread', { syllabus, urls })
