import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Item, ItemKind } from '../src/types.ts'
import { leaksAny, sanitizeItem, SAFE_HINTS } from '../src/engine/leak.ts'
import { keepGrounded } from '../src/engine/grounded.ts'
import { leaksLong } from '../src/engine/leakLong.ts'
import { gradeMcq, gradeNumber, parseNumber } from '../src/engine/grade.ts'

// Answer keys live here, not in the browser. A question leaves the server as prompt + options + hints; the key stays in this store
// (kept on disk so lessons saved on the device still grade after a restart). Grading and the "afterwards" text come back from /api/grade.
// Honest limit: this stops reading answers out of the page; the learner still owns the device, so stored progress can be edited locally.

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
const strs = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : [])

// Same checks the browser used to do on a model-written item, then the leak filter on hints, then the key is taken out.
export function sealItem(raw: any): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  const k = str(raw.kind).toLowerCase()
  const kind: ItemKind = k === 'transfer' ? 'transfer' : k === 'why' || k === 'explain' ? 'why' : 'core'
  const prompt = str(raw.prompt)
  if (!prompt) return null
  const t = str(raw.type).toLowerCase()
  const keyId = crypto.randomUUID()
  const base = { id: keyId, kind, prompt, referenceAnswer: str(raw.referenceAnswer), hints: strs(raw.hints).slice(0, 3), afterwards: str(raw.afterwards) }
  let item: Item
  if (t === 'mcq') {
    const options = strs(raw.options)
    const ci = Number(raw.correctIndex)
    if (options.length < 2 || !Number.isInteger(ci) || ci < 0 || ci >= options.length) return null
    item = { ...base, type: 'mcq', options, correctIndex: ci }
  } else if (t === 'number') {
    const n = Number(raw.answerNumber)
    if (raw.answerNumber === null || raw.answerNumber === '' || !Number.isFinite(n)) return null
    item = { ...base, type: 'number', answerNumber: n, answerUnit: str(raw.answerUnit) || null }
  } else {
    if (!base.referenceAnswer) return null
    item = { ...base, type: 'text' }
  }
  item = sanitizeItem(item).item
  load().set(keyId, item)
  return { keyId, kind, type: item.type, prompt, hints: item.hints, ...(item.options ? { options: item.options } : {}), ...(item.type === 'number' ? { answerUnit: item.answerUnit ?? null } : {}) }
}

const wholeWord = (text: string, w: string) => !!w.trim() && new RegExp(`(^|[^a-z0-9])${w.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(text)

export function sealConcept(result: any): any {
  if (!result || !Array.isArray(result.rungs)) return result
  const all: Item[] = []
  const mine = new Map<any, Item[]>() // each rung's own items
  const sayings = (v: unknown) => (typeof v === 'string' ? v : '')
  for (const r of result.rungs) {
    if (!r || !Array.isArray(r.items)) continue
    r.items = keepGrounded(r.items, [r.explanation, r.predict, r.why, r.example].filter((x) => typeof x === 'string').join(' ')) // questions must test what was taught
    const sealed = r.items.map(sealItem).filter(Boolean) as { keyId: string }[]
    const kept = sealed.map((s) => load().get(s.keyId)!)
    all.push(...kept)
    mine.set(r, kept)
    // hook and "why" are shown before any question: they must not give an answer away
    for (const k of ['predict', 'why']) if (leaksAny(sayings(r[k]), kept)) delete r[k]
    r.items = sealed
  }
  // Lesson text shown before the questions must not hold any of this concept's answers either: drop the field (the UI hides an empty one).
  const text = (...v: unknown[]) => v.flat(3).map((x) => (x && typeof x === 'object' ? JSON.stringify(x) : sayings(x))).join(' ')
  for (const r of result.rungs) {
    if (!r || typeof r !== 'object') continue
    // The explanation is checked against THIS rung's answers only. A correct option that is just the topic's own word (title, label, hook) is no leak.
    const topic = [result.title, r.label, r.predict].map(sayings).join(' ').toLowerCase()
    const own = (mine.get(r) ?? []).filter((i) => !(i.type === 'mcq' && i.options && typeof i.correctIndex === 'number' && wholeWord(topic, String(i.options[i.correctIndex] ?? ''))))
    // long text: tiny numbers do not count. Only the sentences that leak are removed.
    if (typeof r.explanation === 'string' && leaksLong(r.explanation, own)) r.explanation = r.explanation.replace(/[\s\S]+?(?:[.!?](?=\s|$)|$)/g, (x: string) => (leaksLong(x, own) ? '' : x)).trim()
    if (leaksAny(sayings(r.example), all)) r.example = ''
    // terms must appear in the explanation (and give nothing away); anything else is dropped. Nothing is rejected.
    const ex = sayings(r.explanation).toLowerCase()
    r.terms = (Array.isArray(r.terms) ? r.terms : []).filter((t: any) => typeof t?.term === 'string' && typeof t?.plain === 'string' && t.term.trim() && t.plain.trim() && ex.includes(t.term.trim().toLowerCase()) && !leaksAny(`${t.term} ${t.plain}`, mine.get(r) ?? [])).slice(0, 6).map((t: any) => ({ term: t.term.trim().slice(0, 60), plain: t.plain.trim().slice(0, 200) }))
    if (!r.terms.length) delete r.terms
    const pr = r.practical
    if (pr && typeof pr === 'object') {
      if (pr.example && leaksAny(text(pr.example), all)) delete pr.example
      if (pr.numerical && leaksAny(text(pr.numerical.problem, pr.numerical.steps, pr.numerical.answer), all)) delete pr.numerical
    }
  }
  const clean = (x: unknown) => !leaksAny(sayings(x), all)
  if (Array.isArray(result.meetAgain)) result.meetAgain = result.meetAgain.filter(clean)
  if (Array.isArray(result.misconceptions)) result.misconceptions = result.misconceptions.filter((m: any) => clean(m?.wrong) && clean(m?.fix))
  save()
  return result
}

export interface Graded { ok: boolean; verdict: 'correct' | 'partly' | 'incorrect'; feedback: string; afterwards: string }

// `check` grades free text (the model); everything else is decided here. The explanation after the answer is released only on a right
// answer or after two misses counted here, so a learner cannot ask for it early.
export async function gradeSealed(keyId: string, choice: unknown, answer: unknown, check: (q: string, ref: string, ans: string) => Promise<any>): Promise<Graded> {
  const item = load().get(keyId)
  if (!item) throw new KeyGone('This question has expired. Reload the lesson to get a fresh one.')
  let verdict: Graded['verdict'] = 'incorrect'
  let feedback = ''
  if (item.type === 'mcq') verdict = Number.isInteger(choice) && gradeMcq(item, choice as number) ? 'correct' : 'incorrect'
  else if (item.type === 'number') verdict = parseNumber(str(answer)) !== null && gradeNumber(item, str(answer)) ? 'correct' : 'incorrect'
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
  return { ok, verdict, feedback, afterwards: ok || n >= 2 ? item.afterwards : '' }
}
