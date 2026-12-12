import type { Item } from '../src/types.ts'
import { leaksAny } from '../src/engine/leak.ts'
import { fmtNumber, gradeNumber, parseNumber } from '../src/engine/grade.ts'
import { isClosed, isSolved, peekKey } from './seal.ts'
import { validTag } from '../src/engine/errortags.ts'
import { validMethod } from '../src/engine/methods.ts'
import { DIAGNOSE_SYSTEM } from './prompts.ts'

// "Where did it go wrong": the pattern across a learner's wrong answers and a new explanation aimed at it.
// Answer keys are looked up here by id; nothing the browser says about the right answer is used. The leak check against every still-open
// question runs in code, whatever the model wrote.
const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n)
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
type Ask = (system: string, user: string) => Promise<any>
type Fence = (text: string, tag: string) => string
export const FALLBACK_PATTERN = 'Look again at the steps you used on the questions you missed, and compare each step with the idea.'

const keyText = (it: Item) => (it.type === 'mcq' ? it.options?.[it.correctIndex ?? -1] ?? '' : it.type === 'number' ? `${typeof it.answerNumber === 'number' ? fmtNumber(it.answerNumber) : it.answerNumber}${it.answerUnit ? ' ' + it.answerUnit : ''}` : it.referenceAnswer)

// The attempts as the server will trust them: clipped, at most 8, and for choice and number questions marked right or wrong from the sealed key.
export function cleanAttempts(v: unknown) {
  return (Array.isArray(v) ? v : []).slice(-8).map((a: any) => {
    const itemId = clip(a?.itemId, 60)
    const learnerAnswer = clip(a?.learnerAnswer, 400)
    const it = peekKey(itemId)
    let correct = a?.correct === true
    if (it?.type === 'text') correct = isSolved(itemId) // free text is judged by a model: only the server's own verdict counts
    else if (!learnerAnswer.trim()) { /* old evidence without the typed answer: keep the client flag for choice/number, it unlocks nothing */ }
    else if (it?.type === 'mcq') correct = norm(learnerAnswer) === norm(keyText(it))
    else if (it?.type === 'number') correct = parseNumber(learnerAnswer) !== null && gradeNumber(it, learnerAnswer)
    const hints = Math.min(3, Math.max(0, Math.round(Number(a?.hints)) || 0))
    // The belief behind the chosen wrong option comes from the sealed key; only wrong answers get one, so it cannot point at the right option.
    const at = !correct && it?.type === 'mcq' ? it.options?.findIndex((o) => norm(o) === norm(learnerAnswer)) ?? -1 : -1
    const belief = at >= 0 ? clip(it?.optionWhy?.[at], 140).trim() : ''
    const sure = typeof a?.sure === 'boolean' ? a.sure : typeof a?.sure === 'number' || typeof a?.sure === 'string' ? clip(a.sure, 20) : undefined
    return { itemId, prompt: clip(a?.prompt, 300), learnerAnswer, correct, hints, ...(belief ? { belief } : {}), ...(sure !== undefined ? { sure } : {}), it }
  })
}

const list = (v: unknown, n: number, len: number) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => clip(x, len).trim()).filter(Boolean)
// The methods already used and the beliefs found before, as the server will pass them on (valid method keys only).
export const usedOf = (v: unknown) => [...new Set(list(v, 12, 40).map((x) => validMethod(x)).filter((x): x is string => !!x))].slice(0, 8)
// The reteach input of the concept route: at most 5 methods, 3 beliefs x 140 chars, 5 wrong x 140 chars; undefined when empty.
export function cleanReteach(v: any): { avoidMethods: string[]; beliefs: string[]; wrong: string[] } | undefined {
  if (!v || typeof v !== 'object') return undefined
  const r = { avoidMethods: usedOf(v.avoidMethods).slice(0, 5), beliefs: list(v.beliefs, 3, 140), wrong: list(v.wrong, 5, 140) }
  return r.avoidMethods.length || r.beliefs.length || r.wrong.length ? r : undefined
}
// One retry when the model reuses a method; a second repeat is accepted but flagged.
export async function methodChecked(used: string[], run: (note?: string) => Promise<any>, methodOf: (r: any) => string | undefined): Promise<{ r: any; repeated: boolean }> {
  const r = await run()
  const m = methodOf(r)
  if (!m || !used.includes(m)) return { r, repeated: false }
  const r2 = await run(`NOTE: that method was already used: ${used.join(', ')}. Choose a method that is not in this list.`)
  const m2 = methodOf(r2)
  return { r: r2, repeated: !!m2 && used.includes(m2) }
}

// Questions whose answer the learner has not yet earned: sent as ids of the rung's questions, minus those answered right or already released.
function openItems(b: any, att: ReturnType<typeof cleanAttempts>): Item[] {
  const ids = new Set<string>([...(Array.isArray(b?.openIds) ? b.openIds.slice(0, 40).map((x: unknown) => clip(x, 60)) : []), ...att.filter((a) => !a.correct).map((a) => a.itemId)])
  for (const a of att) if (a.correct) ids.delete(a.itemId)
  return [...ids].filter((id) => !isClosed(id)).map((id) => peekKey(id)).filter((x): x is Item => !!x)
}

// The re-explainer's leak check: the client names the questions still open (ids); the keys are looked up here. One retry, then a safe fallback.
export const SAFE_REEXPLAIN = 'Try it from the other direction: say the idea in your own words, then test it on a tiny example of your own.'
export async function reexplainChecked(b: any, run: (note?: string) => Promise<any>): Promise<any> {
  const open = (Array.isArray(b?.openIds) ? b.openIds.slice(0, 40) : []).map((x: unknown) => clip(x, 60)).filter((id: string) => !isClosed(id)).map((id: string) => peekKey(id)).filter((x: Item | undefined): x is Item => !!x)
  const r = await run()
  if (!open.length || !leaksAny(String(r?.text ?? ''), open)) return r
  const r2 = await run('NOTE: your last text stated the answer to a question that is still open. Explain with other numbers and examples and never state any open question\'s answer.')
  const through = open.filter((i: Item) => leaksAny(String(r2?.text ?? ''), [i])).map((i: Item) => i.id)
  return through.length ? { ...r2, taughtThrough: through } : r2 // kept: the explanation is never thrown away; the questions it answered are closed by the client
}

// The learner profile the client sends (titles of what they understand, what is hard, mistakes found before), clipped again here. Lean = saver mode.
export interface Profile { known?: string[]; struggling?: string[]; patterns?: string[] }
export function profileOf(b: any, lean = false): Profile {
  const list = (v: unknown, n: number, len: number) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => clip(x, len).trim()).filter(Boolean)
  const known = list(b?.known, lean ? 12 : 20, 80)
  const struggling = list(b?.struggling, lean ? 3 : 5, 80)
  const patterns = list(b?.patterns, lean ? 3 : 5, 160)
  return { ...(known.length ? { known } : {}), ...(struggling.length ? { struggling } : {}), ...(patterns.length ? { patterns } : {}) }
}
// The lesson's own "buildsOn": only titles that were really sent in KNOWN (exact match), at most 3.
export const keepBuildsOn = (v: unknown, sent: string[] | undefined): string[] => (Array.isArray(v) && sent?.length ? [...new Set(v.map((x) => String(x ?? '').trim()).filter((x) => sent.includes(x)))].slice(0, 3) : [])

// What the learner truly completed in OTHER courses (client-sent, untrusted): whitelisted fields, control characters removed, <= 8 entries, <= 2000 chars of JSON.
export interface Learned { course: string; concept: string; depth: string; results: string[]; assumes: string[]; testedOut?: true }
export function cleanLearned(v: unknown): Learned[] {
  const s = (x: unknown, n: number) => (typeof x === 'string' ? x : '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)
  const strs = (x: unknown, n: number, m: number) => (Array.isArray(x) ? x.slice(0, n).map((y) => s(y, m)).filter(Boolean) : [])
  const out: Learned[] = []
  for (const e of (Array.isArray(v) ? v : []).slice(0, 8)) {
    const o = { course: s(e?.course, 80), concept: s(e?.concept, 80), depth: s(e?.depth, 20), results: strs(e?.results, 4, 200), assumes: strs(e?.assumes, 4, 120), ...(e?.testedOut === true ? { testedOut: true as const } : {}) }
    if (!o.course || !o.concept) continue
    if (JSON.stringify([...out, o]).length > 2000) break
    out.push(o)
  }
  return out
}
export const learnedBlock = (l: Learned[], fence: Fence) => (l.length ? `\n<<<LEARNED\n${fence(JSON.stringify(l), 'LEARNED')}\nLEARNED>>>` : '')
// The learner's earlier plan for this course on a re-plan (client-sent, untrusted): id, title and a status word only, <= 64 items.
export interface Previous { id: string; title: string; status: 'passed' | 'started' | 'new' }
export function cleanPrevious(v: unknown): Previous[] {
  const out: Previous[] = []
  const seen = new Set<string>()
  for (const e of (Array.isArray(v) ? v : []).slice(0, 64)) {
    const id = typeof e?.id === 'string' ? e.id : ''
    const title = (typeof e?.title === 'string' ? e.title : '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!/^[A-Za-z0-9._-]{1,60}$/.test(id) || !title || seen.has(id)) continue
    seen.add(id)
    out.push({ id, title, status: e.status === 'passed' || e.status === 'started' ? e.status : 'new' })
  }
  return out
}
export const previousBlock = (p: Previous[], fence: Fence) => (p.length ? `\n<<<PREVIOUS\n${fence(JSON.stringify(p), 'PREVIOUS')}\nPREVIOUS>>>` : '')
// "was" survives only when it names an id really sent, and only on its first use.
export function keepWas(concepts: any[], sent: Previous[]): void {
  const ids = new Set(sent.map((p) => p.id)), used = new Set<string>()
  for (const c of concepts) if (c && typeof c === 'object') {
    if (typeof c.was === 'string' && ids.has(c.was) && !used.has(c.was)) used.add(c.was)
    else delete c.was
  }
}
// Text that counts as taught for the term check: what the learner already knows from other courses.
export const learnedSeed = (l: Learned[]) => l.map((e) => `${e.concept} ${e.results.join(' ')} ${e.assumes.join(' ')}`).join(' ')
const keyOf = (l: Learned[]) => new Set(l.map((e) => `${e.course}\n${e.concept}`))
// The lesson's own links: only to entries really sent (exact course AND concept), at most 2, text clipped. Invented ones are dropped.
export function keepLinks(v: unknown, sent: Learned[]) {
  const ok = keyOf(sent)
  const t = (x: unknown, n: number) => clip(typeof x === 'string' ? x : '', n).replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  return (Array.isArray(v) ? v : []).filter((x: any) => x && ok.has(`${t(x.course, 80)}\n${t(x.concept, 80)}`)).slice(0, 2)
    .map((x: any) => ({ course: t(x.course, 80), concept: t(x.concept, 80), result: t(x.result, 300), extends: t(x.extends, 300), assumes: (Array.isArray(x.assumes) ? x.assumes : []).slice(0, 4).map((a: unknown) => t(a, 120)).filter(Boolean) }))
}
// An outline concept's "linked": "Course > Concept", kept only when it names a sent entry.
export const keepLinked = (v: unknown, sent: Learned[]): string | undefined => (typeof v === 'string' ? sent.map((e) => `${e.course} > ${e.concept}`).find((k) => k === v.trim()) : undefined)

export async function diagnoseWith(b: any, ask: Ask, fence: Fence, withPlace: (i: any) => any = (i) => i, lean = false) {
  const att = cleanAttempts(b?.attempts)
  const open = openItems(b, att)
  const shown = (Array.isArray(b?.shown) ? b.shown : []).slice(-6).map((x: unknown) => clip(x, 600))
  const head = { intent: withPlace(b?.intent), concept: clip(b?.concept, 200), rung: Number.isFinite(Number(b?.rung)) ? Number(b.rung) : 0, keys: att.filter((a) => a.it && (!a.correct || isClosed(a.itemId))).map((a) => ({ itemId: a.itemId, answer: keyText(a.it!) })) }
  const block = (tag: string, text: string) => `\n<<<${tag}\n${fence(text, tag)}\n${tag}>>>`
  const used = usedOf(b?.usedMethods)
  const user = JSON.stringify(head) + block('LEARNER', JSON.stringify({ attempts: att.map(({ it: _i, ...a }) => a), ...(clip(b?.guess, 300).trim() ? { guess: clip(b.guess, 300).trim() } : {}), usedMethods: used, beliefs: list(b?.beliefs, 3, 140), ...profileOf(b, lean) })) + block('SHOWN', JSON.stringify(shown))
  const parse = (r: any) => ({ pattern: clip(r?.pattern, 300).trim(), reteach: clip(r?.reteach, 1100).trim(), focus: (Array.isArray(r?.focus) ? r.focus : []).slice(0, 3).map((x: unknown) => clip(x, 60).trim()).filter(Boolean), ...(validTag(r?.tag) ? { tag: validTag(r?.tag) } : {}), ...(list(r?.beliefs, 3, 140).length ? { beliefs: list(r?.beliefs, 3, 140) } : {}), ...(clip(r?.breaks, 160).trim() ? { breaks: clip(r?.breaks, 160).trim() } : {}), ...(validMethod(r?.method) ? { method: validMethod(r?.method) } : {}) })
  const bad = (d: ReturnType<typeof parse>) => leaksAny(`${d.pattern} ${d.reteach} ${d.focus.join(' ')} ${d.beliefs?.join(' ') ?? ''} ${d.breaks ?? ''}`, open)
  const { r: first, repeated } = await methodChecked(used, (note) => ask(DIAGNOSE_SYSTEM, note ? user + '\n' + note : user), (r) => validMethod(r?.method))
  let d = parse(first)
  if (!d.pattern && !d.reteach) d = parse(await ask(DIAGNOSE_SYSTEM, user))
  if (bad(d)) d = parse(await ask(DIAGNOSE_SYSTEM, user + '\nNOTE: your last text stated the answer to a question that is still open. Teach the idea with other numbers and other examples, and never state any open question\'s answer.'))
  const flag = repeated && d.method && used.includes(d.method) ? { methodRepeated: true } : {}
  // Teach fully: a reteach that explains an open question's answer is KEPT. Those questions are reported as taught-through (the client closes them, no credit, and asks for fresh instances).
  const through = open.filter((i) => leaksAny(d.reteach, [i])).map((i) => i.id)
  if (bad(d)) {
    const clean = (t: string) => !leaksAny(t, open)
    return { ...d, pattern: clean(d.pattern) && d.pattern ? d.pattern : FALLBACK_PATTERN, focus: d.focus.filter(clean), beliefs: d.beliefs?.filter(clean), breaks: d.breaks && clean(d.breaks) ? d.breaks : undefined, ...(through.length ? { taughtThrough: through } : {}), ...flag }
  }
  return { ...(d.pattern ? d : { ...d, pattern: FALLBACK_PATTERN }), ...flag }
}

// What "More questions" tells the question writer: the skills to practise and the wrong answers, as fenced data.
export function weakBlock(b: any, fence: Fence, profile: Profile = {}, lean = false): string {
  const focus = (Array.isArray(b?.focus) ? b.focus : []).slice(0, 3).map((x: unknown) => clip(x, 60))
  const wrong = (Array.isArray(b?.wrong) ? b.wrong : []).slice(lean ? -4 : -6).map((w: any) => ({ prompt: clip(w?.prompt, lean ? 160 : 240), learnerAnswer: clip(w?.learnerAnswer, lean ? 120 : 200) })).filter((w: any) => w.prompt)
  return focus.length || wrong.length || Object.keys(profile).length ? `\n<<<LEARNER\n${fence(JSON.stringify({ ...(focus.length || wrong.length ? { focus, wrong } : {}), ...profile }), 'LEARNER')}\nLEARNER>>>` : ''
}
