import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Item, ItemKind } from '../src/types.ts'
import { leaksAny, overlapsReference, sanitizeItem, SAFE_HINTS } from '../src/engine/leak.ts'
import { keepGrounded, needsRetry } from '../src/engine/grounded.ts'
import { copiesTeaching, instancesOf } from '../src/engine/copycheck.ts'
import { cleanFigure, figureText, figureRead, questionFigure } from '../src/engine/figure.ts'
import { isRoute, pathAnswer, sameRoute } from '../src/engine/schematic.ts'
import { screenRungs, vocabOf, hookUsesUntaught, type VocabCtx } from '../src/engine/vocab.ts'
import { addMotive, answerFromLesson, checkCalc, cleanWorked, rankItems, rungDefects, rungNotes, skillOf, type Defect } from './sealmore.ts'
import { CAPS } from './schemas.ts'
import { fmtNumber, gradeMcq, gradeNumber, isUndone, parseNumber, WORK_IT_OUT } from '../src/engine/grade.ts'
import { takeMarkers, copyDefects, finishSources, type Claim } from './citeseal.ts'
import type { Source } from './find/types.ts'

// Answer keys live here, not in the browser. A question leaves the server as prompt + options + hints; the key stays in this store
// (kept on disk so lessons saved on the device still grade after a restart). Grading and the "afterwards" text come back from /api/grade.
// Honest limit: this stops reading answers out of the page; the learner still owns the device, so stored progress can be edited locally.

export type { Defect }
export class KeyGone extends Error {}
const MAX_KEYS = 8000 // ~0.6 KB per entry today: about 5 MB on disk
const file = process.env.LEARNOS_KEYS_FILE || path.join(process.cwd(), '.learnos-keys.json') // tests point this at a temp file so they never touch real keys
let store: Map<string, Item> | null = null
const misses = new Map<string, number>()
const solved = new Set<string>() // answered right at least once since the server started

function load(): Map<string, Item> {
  if (!store) {
    const read = (p: string) => new Map(Object.entries(JSON.parse(fs.readFileSync(p, 'utf8'))) as [string, Item][])
    try { store = read(file) } catch (e: any) {
      store = new Map()
      if (e?.code !== 'ENOENT') { // a damaged file: use the last good copy and say so once
        try { store = read(file + '.bak'); console.log('[seal] key file damaged: restored from the backup copy') } catch { console.log('[seal] key file damaged and no usable backup: starting empty') }
      }
    }
  }
  return store
}
// Read-only look-ups for the diagnosis: the key never leaves the server, but the server may reason with it.
export const peekKey = (id: string): Item | undefined => load().get(id)
export const isSolved = (id: string) => solved.has(id) // the server graded it right at least once
export const isClosed = (id: string) => solved.has(id) || (misses.get(id) ?? 0) >= 2 // answer already shown to the learner
export function saveKeys() { save() }
function save(retry = true) {
  const s = load()
  const over = s.size - MAX_KEYS
  if (over > 0) console.log(`[seal] key store over cap: dropping ${over} oldest of ${s.size} (cap ${MAX_KEYS})`)
  while (s.size > MAX_KEYS) s.delete(s.keys().next().value!)
  try {
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(s)))
    try { const old = fs.readFileSync(file, 'utf8'); JSON.parse(old); fs.writeFileSync(file + '.bak', old) } catch { /* first save, or the current file is damaged: keep the older backup */ }
    fs.renameSync(tmp, file)
  } catch (e: any) { // e.g. Windows EPERM while another program holds the file: the old file stays as it was, keys stay in memory
    if (retry) { console.error('[seal] could not save the key file; trying once more'); setTimeout(() => save(false), 500).unref() }
    else console.error(`[seal] could not save the key file (${e?.code ?? 'error'}). Keys stay in memory until the next save.`)
  }
}

const str = (v: unknown, d = '') => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : d)
// Marks a model may put on the right option ("(correct)", "✓", "[right]", "← answer", "*"): taken off so the options never point at the key.
const MARK = '(?:correct(?: answer)?|right(?: answer)?|answer|true|ans)'
const stripMark = (o: string) => o
  .replace(new RegExp(`\\s*[\\(\\[\\{]\\s*${MARK}\\s*[\\)\\]\\}]\\s*`, 'gi'), ' ')
  .replace(new RegExp(`\\s*(?:[-–—:]|[←⬅⇐]|<-+|->|=>)\\s*${MARK}\\s*[.!]?\\s*$`, 'i'), '')
  .replace(new RegExp(`^\\s*(?:[←⬅⇐]|<-+)?\\s*${MARK}\\s*[:\\-–—]\\s+`, 'i'), '')
  .replace(/[✓✔✅☑☒❌✗✘]/g, '')
  .replace(/^[\s*]+|[\s*]+$/g, '').replace(/\s+/g, ' ').trim()
const strs = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : [])

// An option that depends on the others' order or letters must stay where the writer put it.
const pointsAtOthers = (o: string) => /\b(above|below|previous|following)\b|\b(both|all|none|neither)\s+of\b|\b(both|all)\s+(a|b|c|d)\b|\b(option|choice|answer)s?\s+[a-e]\b|\b[a-e]\s+(and|&|or)\s+[a-e]\b|^\s*[a-e][).:]\s/i.test(o)

// Same checks the browser used to do on a model-written item, then the leak filter on hints, then the key is taken out.
export function sealItem(raw: any): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  const k = str(raw.kind).toLowerCase()
  const kind: ItemKind = k === 'transfer' ? 'transfer' : k === 'why' || k === 'explain' ? 'why' : 'core'
  const prompt = str(raw.prompt)
  if (!prompt) return null
  const t = str(raw.type).toLowerCase()
  let fig = cleanFigure(raw.figure) // unknown extras dropped; null when invalid
  const needsFig = /\b(?:the|this|above|following)\s+(?:graph|figure|curve|diagram|chart|plot)\b|\bshown above\b/i.test(prompt)
  if (needsFig && !fig) return null // the stem points at a picture we do not have
  const keyId = crypto.randomUUID()
  const base = { id: keyId, kind, prompt, referenceAnswer: str(raw.referenceAnswer), hints: strs(raw.hints).slice(0, 3), afterwards: str(raw.afterwards) }
  let item: Item
  let calcOk = false
  if (t === 'mcq') {
    const given = strs(raw.options), options0 = given.map(stripMark)
    const uniq = (a: string[]) => new Set(a.map((o) => o.toLowerCase())).size
    if (options0.some((o) => !o) || uniq(options0) < uniq(given)) return null // a label was all that told two options apart
    const ci0 = Number(raw.correctIndex)
    if (options0.length < 2 || options0.length > CAPS.options || !Number.isInteger(ci0) || ci0 < 0 || ci0 >= options0.length) return null
    const why0 = Array.isArray(raw.optionWhy) ? raw.optionWhy.map((x: unknown) => str(x).slice(0, 140)) : []
    // Exact duplicate options (case and spacing ignored) are dropped; the key index and the per-option notes follow the kept ones.
    const nk = (o: string) => o.toLowerCase().replace(/\s+/g, ' ').trim()
    const keep: number[] = [], seen = new Set<string>()
    options0.forEach((o, i) => { if (!seen.has(nk(o))) { seen.add(nk(o)); keep.push(i) } })
    if (keep.length < 2) return null
    const options = keep.map((i) => options0[i])
    const ci = options.findIndex((o) => nk(o) === nk(options0[ci0]))
    const why = why0.length === options0.length ? keep.map((i) => why0[i]) : []
    const hasCorrectDup = options0.some((o, i) => i !== ci0 && nk(o) === nk(options0[ci0]))
    if (hasCorrectDup) return null // the correct option was written twice: which one was meant is ambiguous
    // The AI writes the right answer first almost every time, so the choices are mixed here and the key moves with them.
    // Picture questions (letters or routes) and options that point at each other ("all of the above", "A and B") keep their order.
    // LEARNOS_KEEP_ORDER=1 turns the mixing off (tests that read the key by position).
    const order = options.map((_, i) => i)
    if (process.env.LEARNOS_KEEP_ORDER !== '1' && !fig && raw.trace == null && !options.some(pointsAtOthers)) for (let i = order.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [order[i], order[j]] = [order[j], order[i]] }
    item = { ...base, type: 'mcq', options: order.map((i) => options[i]), correctIndex: order.indexOf(ci), ...(why.length === options.length ? { optionWhy: order.map((i) => why[i]) } : {}) } // key store only; the public projection below never lists it
  } else if (t === 'number') {
    const n = Number(raw.answerNumber)
    if (raw.answerNumber === null || raw.answerNumber === '' || !Number.isFinite(n)) return null
    item = { ...base, type: 'number', answerNumber: n, answerUnit: str(raw.answerUnit) || null }
  } else {
    if (!base.referenceAnswer) return null
    item = { ...base, type: 'text' }
  }
  if (item.type === 'number') { // a calculation behind the answer is recomputed here: a wrong one drops the item, a close one sets the exact value
    const c = checkCalc(raw, item.answerNumber!)
    if (c === null) return null
    if (typeof c === 'number') { item = { ...item, answerNumber: c }; calcOk = true }
  }
  item = sanitizeItem(item).item
  if (item.type === 'number' && fig?.kind === 'svg') { if (needsFig) return null; fig = null } // an AI-drawn picture never backs a number question, with or without a `read` field
  if (fig && leaksAny(figureText(questionFigure(fig).fig), [item])) { if (needsFig) return null; fig = null }
  const rd = raw.read // optional {curve, x or y}: the stated answer must match the drawn curve (x gives y; y gives x) or a data line
  const readable = fig?.kind === 'function' || (fig?.kind === 'data' && fig.chart === 'line')
  if (rd !== undefined && rd !== null && !readable) return null // a read-the-value item needs a function or line figure; svg or none cannot back it
  if (readable && item.type === 'number') { // a number question on a graph must read the graph: recomputed here, else the item is dropped
    if (!rd || typeof rd !== 'object') return null
    const v = figureRead(fig!, { curve: Number(rd.curve), x: rd.x == null ? NaN : Number(rd.x), y: rd.y == null ? NaN : Number(rd.y) })
    if (v === null || Math.abs(v - item.answerNumber!) > Math.max(0.01 * Math.abs(item.answerNumber!), 1e-9)) return null
  }
  const tr = raw.trace // route question: the correct option must spell the path's own part labels, and every wrong option must be a connected route too
  if (tr !== undefined && tr !== null) {
    if (item.type !== 'mcq' || fig?.kind !== 'schematic' || !tr || typeof tr !== 'object' || !Number.isInteger(tr.path)) return null
    const want = pathAnswer(fig, tr.path)
    if (!want || !sameRoute(want, item.options![item.correctIndex!]) || !item.options!.every((o) => isRoute(fig!, o))) return null
    item.trace = { path: tr.path }
  }
  const sk = skillOf(raw, { read: !!rd && readable, trace: !!item.trace, calc: calcOk })
  if (sk) item.skill = sk
  const shown = fig ? questionFigure(fig) : null // the learner sees region letters and no routes; the real labels stay in the key
  if (shown?.regionLabels) item.regionLabels = shown.regionLabels
  { // the question's own words must not hold what its picture hides: the correct route chain, or the real label of the correct region
    const secrets: string[] = []
    if (item.trace && fig?.kind === 'schematic') { const w = pathAnswer(fig, item.trace.path); if (w) secrets.push(w) }
    if (item.regionLabels?.length && item.type === 'mcq' && item.options) {
      const k = String(item.options[item.correctIndex!] ?? '').trim().toUpperCase().charCodeAt(0) - 65
      if (k >= 0 && k < item.regionLabels.length && item.regionLabels[k]) secrets.push(item.regionLabels[k])
    }
    const said = (t: string) => secrets.some((x) => (x.includes('→') ? sameChain(t, x) : wholeWord(t.toLowerCase(), x)))
    if (said(prompt)) return null
    item = { ...item, hints: item.hints.filter((h) => !said(h)) }
  }
  if (item.type === 'mcq' && item.options) { // the correct option's own words never sit in the question or a hint (short options like "yes" or "4" are exempt)
    const nt = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim()
    const right = nt(String(item.options[item.correctIndex!] ?? ''))
    if (right.length >= 8 || right.split(' ').filter(Boolean).length >= 2) {
      const np = nt(prompt)
      const others = item.options.filter((_, i) => i !== item.correctIndex).map((o) => nt(String(o))).filter((o) => o && o !== right)
      const listsChoices = others.some((o) => wholeWord(np, o)) // an either/or stem names the choices, it does not give one away
      if (!listsChoices && wholeWord(np, right)) return null
      item = { ...item, hints: item.hints.filter((h) => !wholeWord(nt(h), right)) }
    }
  }
  load().set(keyId, item)
  return { keyId, kind, type: item.type, prompt, ...(shown ? { figure: shown.fig } : {}), hints: item.hints, ...(item.options ? { options: item.options } : {}), ...(item.type === 'number' ? { answerUnit: item.answerUnit ?? null } : {}) }
}

const sameChain = (text: string, chain: string) => { const n = (x: string) => x.toLowerCase().replace(/\s*(?:->|→)\s*/g, ' → '); return n(text).includes(n(chain)) }
const wholeWord = (text: string, w: string) => !!w.trim() && new RegExp(`(^|[^a-z0-9])${w.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(text)

// `taught`: for More questions, the text the learner really read (api.ts cleans it). New items are grounded against it, not against the throwaway explanation.
// `seed`: text the learner already knows from other courses (LEARNED results); it counts as taught for the term check.
// `ctx` (server-only, never sent to the model): `later` = titles/terms of later concepts, `earlierTerms` = terms earlier concepts taught, `concept` = this concept's own title/term, `motive` = why this concept exists.
// `sources` = what the writer was given (ids S1..): [S1] markers are read, checked and removed; `claims` collects them across seal calls (retry, repair) so the final lesson can be cited once.
export interface SealCtx { later?: string[]; earlierTerms?: string[]; concept?: { title?: string; term?: string }; motive?: unknown; sources?: Source[]; claims?: Claim[] }
export function sealConcept(result: any, taught?: string, seed = '', ctx: SealCtx = {}): any {
  if (!result || !Array.isArray(result.rungs)) return result
  // Caps in code (schemas.ts CAPS): not every provider enforces a schema. A rung with no item list counts as an empty one, so it is flagged below, never passed on as is.
  result.rungs = result.rungs.filter((r: any) => r && typeof r === 'object' && !Array.isArray(r)).slice(0, CAPS.rungs)
  for (const o of [result, ...result.rungs]) for (const k of ['correctIndex', 'answerNumber', 'referenceAnswer', 'afterwards', 'optionWhy', 'basedOn', 'keyId']) delete o[k] // answer-key fields belong to sealed items only
  let budget: number = CAPS.totalItems
  for (const r of result.rungs) { r.items = (Array.isArray(r.items) ? r.items : []).slice(0, Math.min(CAPS.itemsPerRung, budget)); budget -= r.items.length }
  const srcs = ctx.sources ?? []
  const claims = takeMarkers(result, srcs) // [S#] markers: read once, removed from every text before any check below
  ctx.claims?.push(...claims)
  if (taught === undefined && ctx.motive) addMotive(result.rungs, ctx.motive)
  const vctx: VocabCtx = { later: ctx.later, earlierTerms: ctx.earlierTerms, seed, taught }
  const concept = { title: result.title, ...ctx.concept }
  const defects: Defect[] = []
  const screens = screenRungs(result.rungs, concept, vctx) // teach before asking: items using a term not yet taught are dropped
  const V = vocabOf(result.rungs, concept, vctx)
  const all: Item[] = []
  const mine = new Map<any, Item[]>() // each rung's own items
  const sayings = (v: unknown) => (typeof v === 'string' ? v : '')
  let earlier = seed // explanation + terms of every rung so far: a term taught in R1 may be used in R3
  const termText = (v: unknown) => (Array.isArray(v) ? v.map((t: any) => `${t?.term ?? ''} ${t?.plain ?? ''}`).join(' ') : '')
  for (const r of result.rungs) {
    if (!r || !Array.isArray(r.items)) continue
    if (taught === undefined) earlier += ` ${sayings(r.explanation)} ${termText(r.terms)}`
    const sc = screens.get(r)
    const lesson = taught ?? [r.explanation, r.predict, r.why, r.example].filter((x) => typeof x === 'string').join(' ') + (seed ? ` ${seed}` : '')
    r.items = rankItems(r.items.filter((it: any) => !sc?.drop.has(it))).filter((it: any) => answerFromLesson(it, taught ?? earlier))
    r.items = keepGrounded(r.items, lesson, 3, 0.34, taught ?? earlier) // questions must test what was taught
    if (needsRetry(r.items)) r.needsRetry = true // api.ts may ask this rung again once
    const sealed = r.items.map(sealItem).filter(Boolean) as { keyId: string }[]
    const kept = sealed.map((s) => load().get(s.keyId)!)
    all.push(...kept)
    mine.set(r, kept)
    // hook and "why" are shown before any question: they must not give an answer away
    for (const k of ['predict', 'why', 'situation']) if (leaksAny(sayings(r[k]), kept)) delete r[k]
    if (sc) { // the guess is a prediction about a situation: no term the learner has not met yet (the concept's own name is fine in the hook); the UI falls back to its generic prompt
      if (r.situation !== undefined && (typeof r.situation !== 'string' || !r.situation.includes('?') || r.situation.length > 240 || hookUsesUntaught(r.situation, V, sc.before, concept, false))) delete r.situation
      if (typeof r.predict === 'string' && hookUsesUntaught(r.predict, V, sc.before, concept, true)) delete r.predict
    }
    r.items = sealed
  }
  // Teach fully: nothing the learner reads as teaching is ever cut to hide an answer. The only teaching checks are shape checks (valid figures, computed worked answers);
  // a QUESTION that copies a teaching instance is dropped afterwards (copy pass below).
  for (const r of result.rungs) {
    if (!r || typeof r !== 'object') continue
    const rn = typeof r.rung === 'number' ? r.rung : 0
    if (Array.isArray(r.items)) {
      if (Array.isArray(r.figures)) { // placed figures: deduped, max 3, `at` clamped to the number of explanation parts; an invalid one is a defect
        const parts = Math.max(1, sayings(r.explanation).split(/\n\s*\n/).filter((p: string) => p.trim()).length)
        const seen = new Set<string>()
        let svgSeen = false
        const cleaned = r.figures.map(cleanFigure)
        cleaned.forEach((f: any, idx: number) => { if (!f) defects.push({ code: 'FIGURE_INVALID', rung: rn, idx }) })
        r.figures = cleaned.filter(Boolean).map((f: any) => (typeof f.at === 'number' ? { ...f, at: Math.min(f.at, parts - 1) } : f)).filter((f: any) => { const k = JSON.stringify({ ...f, at: 0 }); return seen.has(k) ? false : (seen.add(k), true) }).filter((f: any) => f.kind !== 'svg' || (svgSeen ? false : (svgSeen = true))).slice(0, 3) // one svg per rung: the first
        if (!r.figures.length) delete r.figures
      }
      if (r.figure !== undefined && r.figure !== null) { // old single figure: still read, never dropped for what it shows
        const f = cleanFigure(r.figure)
        if (f) r.figure = f; else { delete r.figure; defects.push({ code: 'FIGURE_INVALID', rung: rn, reason: 'single figure' }) }
      }
    }
    if (r.worked !== undefined) {
      const w = cleanWorked(r.worked, rn)
      defects.push(...w.defects)
      if (w.worked.length) r.worked = w.worked; else delete r.worked
    }
    // terms must appear in the explanation; anything else is dropped. Nothing is rejected for what it says.
    const ex = sayings(r.explanation).toLowerCase()
    r.terms = (Array.isArray(r.terms) ? r.terms : []).filter((t: any) => typeof t?.term === 'string' && typeof t?.plain === 'string' && t.term.trim() && t.plain.trim() && ex.includes(t.term.trim().toLowerCase())).slice(0, 6).map((t: any) => ({ term: t.term.trim().slice(0, 60), plain: t.plain.trim().slice(0, 200) }))
    if (!r.terms.length) delete r.terms
  }
  // Copy pass: a question that copies a teaching instance (worked solution, example, numerical, teaching figure, explanation sentence with numbers) is dropped. Teaching stays untouched.
  for (const r of result.rungs) {
    if (!r || !Array.isArray(r.items)) continue
    const rn = typeof r.rung === 'number' ? r.rung : 0
    const inst = instancesOf(r, rn)
    const keep: any[] = []
    for (const s of r.items) {
      const k = load().get(s.keyId)
      const hit = k ? copiesTeaching(k, inst, s.figure) : null
      if (hit) { load().delete(s.keyId); defects.push({ code: 'COPIES_TEACHING', rung: rn, itemId: s.keyId, ref: hit.ref }) } else keep.push(s)
    }
    r.items = keep
    const kept = keep.map((s) => load().get(s.keyId)!)
    mine.set(r, kept)
    if (taught === undefined) { // question strength: 2 skills per rung, and an exact figure needs a read or trace question (one retry, see retryThin)
      const exact = (f: any) => f && (f.kind === 'function' || f.kind === 'schematic')
      const notes = rungNotes(kept, [r.figure, ...(r.figures ?? []), ...(r.worked ?? []).map((w: any) => w.figure), ...keep.map((s: any) => s.figure)].some(exact))
      if (notes.length) { r.needsRetry = true; r.retryNotes = notes }
      defects.push(...rungDefects(rn, kept, { hasWorked: Array.isArray(r.worked) && r.worked.length > 0 }))
      const sc = screens.get(r)
      if (sc?.bad.length) defects.push({ code: 'UNTAUGHT_TERM', rung: rn, terms: sc.bad })
    } else if (keep.length < 2) defects.push({ code: 'TOO_FEW_ITEMS', rung: rn, have: keep.length, need: 2 })
    if (keep.length < 2 && !r.needsRetry && taught === undefined) r.needsRetry = true
  }
  if (srcs.length && taught === undefined) { // copy check against the sources; cites for this call's own result
    defects.push(...copyDefects(result, srcs))
    finishSources(result, srcs, ctx.claims ?? claims)
  }
  result.defects = defects
  save()
  return result
}

export interface Graded { ok: boolean; verdict: 'correct' | 'partly' | 'incorrect'; feedback: string; afterwards: string; reference: string }

// `check` grades free text (the model); everything else is decided here. The explanation after the answer is released only on a right
// answer or after two misses counted here, so a learner cannot ask for it early.
export async function gradeSealed(keyId: string, choice: unknown, answer: unknown, check: (q: string, ref: string, ans: string) => Promise<any>): Promise<Graded> {
  const item = load().get(keyId)
  if (!item) throw new KeyGone('This question has expired. Reload the lesson to get a fresh one.')
  let verdict: Graded['verdict'] = 'incorrect'
  let feedback = ''
  if (item.type === 'mcq') verdict = Number.isInteger(choice) && gradeMcq(item, choice as number) ? 'correct' : 'incorrect'
  else if (item.type === 'number') {
    const typed = str(answer).slice(0, 200) // a number never needs more; cut before any parsing
    verdict = parseNumber(typed) !== null && gradeNumber(item, typed) ? 'correct' : 'incorrect'
    if (verdict !== 'correct' && isUndone(typed)) feedback = WORK_IT_OUT // an undone calculation is never credited, right value or not, so this reveals nothing
  }
  else {
    const r = await check(item.prompt, item.referenceAnswer, str(answer).slice(0, 800))
    verdict = r?.verdict === 'correct' || r?.verdict === 'partly' ? r.verdict : 'incorrect'
    feedback = str(r?.feedback)
    if (verdict !== 'correct' && leaksAny(feedback, [item])) feedback = SAFE_HINTS[1]
  }
  const ok = verdict === 'correct'
  const n = ok ? 0 : (misses.get(keyId) ?? 0) + 1
  if (!ok) misses.set(keyId, n)
  else { solved.add(keyId); if (solved.size > 5000) solved.delete(solved.values().next().value!) }
  if (misses.size > 5000) misses.delete(misses.keys().next().value!)
  if (item.type === 'text' && !ok && n < 2 && feedback && overlapsReference(feedback, item.referenceAnswer)) feedback = SAFE_HINTS[1] // the grader quoted the reference before it is due
  const due = ok || n >= 2 // after a right answer or 2 misses the learner gets the full solution: the reference answer and the explanation
  const reference = !due ? '' : item.type === 'mcq' ? str(item.options?.[item.correctIndex ?? -1]) : item.type === 'number' ? `${fmtNumber(item.answerNumber as number)}${item.answerUnit ? ' ' + item.answerUnit : ''}` : item.referenceAnswer
  return { ok, verdict, feedback, afterwards: due ? item.afterwards : '', reference }
}
