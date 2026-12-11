import type { Item } from '../src/types.ts'
import { leaksAny } from '../src/engine/leak.ts'
import { clipWords, parseExplainBack, MAX_WORDS, type ExplainBack } from '../src/engine/explainback.ts'
import { peekKey, isClosed } from './seal.ts'
import { BRIDGE_SYSTEM, EXPLAINBACK_SYSTEM } from './prompts.ts'

// Two small learner-initiated calls. Both are leak-checked against the rung's still-open questions (looked up by id from the sealed store).
const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n)
type Ask = (system: string, user: string) => Promise<any>
type Fence = (text: string, tag: string) => string
export const BRIDGE_CAP = 600 // about 100 words of text plus the JSON frame
export const EXPLAINBACK_CAP = 1000
export const SAFE_BRIDGE = 'Keep your guess in mind; see where it fits.'
const NOTE = 'NOTE: your last text stated the answer to a question that is still open. Say it again without any answer, number or option from a practice question.'

const openOf = (b: any): Item[] => (Array.isArray(b?.openIds) ? b.openIds.slice(0, 40) : []).map((x: unknown) => clip(x, 60)).filter((id: string) => !isClosed(id)).map((id: string) => peekKey(id)).filter((x: Item | undefined): x is Item => !!x)
const head = (b: any, withPlace: (i: any) => any) => ({ intent: withPlace(b?.intent), concept: clip(b?.concept, 200), rung: clip(b?.rung, 40) })
const block = (fence: Fence, tag: string, text: string) => `\n<<<${tag}\n${fence(text, tag)}\n${tag}>>>`

export const cleanGuessText = (v: unknown) => clip(v, 300).replace(/\s+/g, ' ').trim()

export async function bridgeWith(b: any, ask: Ask, fence: Fence, withPlace: (i: any) => any = (i) => i): Promise<{ text: string }> {
  const guess = cleanGuessText(b?.guess)
  if (!guess) return { text: SAFE_BRIDGE }
  const open = openOf(b)
  const wrong = (Array.isArray(b?.wrongIdeas) ? b.wrongIdeas : []).slice(0, 3).map((x: unknown) => clip(x, 160)).filter(Boolean)
  const user = JSON.stringify({ ...head(b, withPlace), hook: clip(b?.hook, 300), commonWrongIdeas: wrong }) + block(fence, 'GUESS', guess)
  const get = async (note?: string) => clipWords(clip((await ask(BRIDGE_SYSTEM, user + (note ? '\n' + note : '')))?.text, 900), 120)
  let t = await get()
  if (t && leaksAny(t, open)) t = await get(NOTE)
  return { text: !t || leaksAny(t, open) ? SAFE_BRIDGE : t }
}

export async function explainBackWith(b: any, ask: Ask, fence: Fence, withPlace: (i: any) => any = (i) => i): Promise<ExplainBack> {
  const mine = clipWords(clip(b?.text, 1500), MAX_WORDS)
  const open = openOf(b)
  const user = JSON.stringify({ ...head(b, withPlace), lesson: clip(b?.lesson, 700) }) + block(fence, 'TEXT', mine)
  const bad = (r: ExplainBack) => leaksAny(`${r.comment} ${r.polished ?? ''} ${Object.values(r.parts).map((p) => p.note).join(' ')}`, open)
  let r = parseExplainBack(await ask(EXPLAINBACK_SYSTEM, user), mine)
  if (open.length && bad(r)) r = parseExplainBack(await ask(EXPLAINBACK_SYSTEM, user + '\n' + NOTE), mine)
  if (open.length && bad(r)) r = { parts: Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, { present: v.present, note: '' }])) as ExplainBack['parts'], polished: null, comment: '' }
  return r
}
