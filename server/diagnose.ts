import type { Item } from '../src/types.ts'
import { leaksAny } from '../src/engine/leak.ts'
import { gradeNumber, parseNumber } from '../src/engine/grade.ts'
import { isClosed, isSolved, peekKey } from './seal.ts'
import { validTag } from '../src/engine/errortags.ts'
import { DIAGNOSE_SYSTEM } from './prompts.ts'

// "Where did it go wrong": the pattern across a learner's wrong answers and a new explanation aimed at it.
// Answer keys are looked up here by id; nothing the browser says about the right answer is used. The leak check against every still-open
// question runs in code, whatever the model wrote.
const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n)
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
type Ask = (system: string, user: string) => Promise<any>
type Fence = (text: string, tag: string) => string
export const FALLBACK_PATTERN = 'Look again at the steps you used on the questions you missed, and compare each step with the idea.'

const keyText = (it: Item) => (it.type === 'mcq' ? it.options?.[it.correctIndex ?? -1] ?? '' : it.type === 'number' ? `${it.answerNumber}${it.answerUnit ? ' ' + it.answerUnit : ''}` : it.referenceAnswer)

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
    return { itemId, prompt: clip(a?.prompt, 300), learnerAnswer, correct, hints, it }
  })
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
  return leaksAny(String(r2?.text ?? ''), open) ? { ...r2, text: SAFE_REEXPLAIN } : r2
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

export async function diagnoseWith(b: any, ask: Ask, fence: Fence, withPlace: (i: any) => any = (i) => i, lean = false) {
  const att = cleanAttempts(b?.attempts)
  const open = openItems(b, att)
  const shown = (Array.isArray(b?.shown) ? b.shown : []).slice(-6).map((x: unknown) => clip(x, 600))
  const head = { intent: withPlace(b?.intent), concept: clip(b?.concept, 200), rung: Number.isFinite(Number(b?.rung)) ? Number(b.rung) : 0, keys: att.filter((a) => a.it && (!a.correct || isClosed(a.itemId))).map((a) => ({ itemId: a.itemId, answer: keyText(a.it!) })) }
  const block = (tag: string, text: string) => `\n<<<${tag}\n${fence(text, tag)}\n${tag}>>>`
  const user = JSON.stringify(head) + block('LEARNER', JSON.stringify({ attempts: att.map(({ it: _i, ...a }) => a), ...(clip(b?.guess, 300).trim() ? { guess: clip(b.guess, 300).trim() } : {}), ...profileOf(b, lean) })) + block('SHOWN', JSON.stringify(shown))
  const parse = (r: any) => ({ pattern: clip(r?.pattern, 300).trim(), reteach: clip(r?.reteach, 1100).trim(), focus: (Array.isArray(r?.focus) ? r.focus : []).slice(0, 3).map((x: unknown) => clip(x, 60).trim()).filter(Boolean), ...(validTag(r?.tag) ? { tag: validTag(r?.tag) } : {}) })
  const bad = (d: ReturnType<typeof parse>) => leaksAny(`${d.pattern} ${d.reteach} ${d.focus.join(' ')}`, open)
  let d = parse(await ask(DIAGNOSE_SYSTEM, user))
  if (!d.pattern && !d.reteach) d = parse(await ask(DIAGNOSE_SYSTEM, user))
  if (bad(d)) d = parse(await ask(DIAGNOSE_SYSTEM, user + '\nNOTE: your last text stated the answer to a question that is still open. Teach the idea with other numbers and other examples, and never state any open question\'s answer.'))
  if (bad(d)) return { pattern: leaksAny(d.pattern, open) || !d.pattern ? FALLBACK_PATTERN : d.pattern, reteach: '', focus: [] as string[], ...(d.tag ? { tag: d.tag } : {}) }
  return d.pattern ? d : { ...d, pattern: FALLBACK_PATTERN }
}

// What "More questions" tells the question writer: the skills to practise and the wrong answers, as fenced data.
export function weakBlock(b: any, fence: Fence, profile: Profile = {}, lean = false): string {
  const focus = (Array.isArray(b?.focus) ? b.focus : []).slice(0, 3).map((x: unknown) => clip(x, 60))
  const wrong = (Array.isArray(b?.wrong) ? b.wrong : []).slice(lean ? -4 : -6).map((w: any) => ({ prompt: clip(w?.prompt, lean ? 160 : 240), learnerAnswer: clip(w?.learnerAnswer, lean ? 120 : 200) })).filter((w: any) => w.prompt)
  return focus.length || wrong.length || Object.keys(profile).length ? `\n<<<LEARNER\n${fence(JSON.stringify({ ...(focus.length || wrong.length ? { focus, wrong } : {}), ...profile }), 'LEARNER')}\nLEARNER>>>` : ''
}
