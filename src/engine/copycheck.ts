import type { Item } from '../types.ts'

// Teach fully, test on NEW instances. Teaching is never cut to hide an answer; instead a QUESTION that copies a teaching instance is dropped.
// An item copies a teaching instance when (a) it has the same answer and shares 2+ given numbers, (b) its wording overlaps an instance by 5-grams,
// or (c) its picture equals a teaching figure and the asked value is stated in the teaching.

export interface Instance {
  ref: string // where it lives, e.g. "rung 3 worked 0"
  text: string // problem or sentence
  answers: number[] // numbers that are the instance's answer (a sentence counts every number it holds)
  numbers: number[] // every number in the instance
  figure?: string // normalised teaching figure
  stated?: string // the rung's teaching text, for rule (c)
}

const NUM = /-?\d+(?:\.\d+)?/g
export const numbersIn = (t: string): number[] => (t.replace(/(\d),(?=\d{3}\b)/g, '$1').match(NUM) ?? []).map(Number).filter(Number.isFinite)
const words = (t: string) => t.toLowerCase().replace(/\$[^$]*\$/g, ' ').match(/[a-z0-9.]+/g) ?? []
const grams = (t: string, n = 5): string[] => { const w = words(t); const out: string[] = []; for (let i = 0; i + n <= w.length; i++) out.push(w.slice(i, i + n).join(' ')); return out }
export const normFigure = (f: unknown): string => {
  if (!f || typeof f !== 'object') return ''
  const { at: _a, title: _t, caption: _c, ...rest } = f as Record<string, unknown>
  return JSON.stringify(rest)
}
const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 + 1e-6 * Math.max(Math.abs(a), Math.abs(b))

// Every instance a rung teaches: worked solutions, the practical example and numerical, teaching figures, explanation sentences that hold numbers.
export function instancesOf(r: any, rungNo = r?.rung): Instance[] {
  if (!r || typeof r !== 'object') return []
  const out: Instance[] = []
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  const stated = [s(r.explanation), s(r.example), JSON.stringify(r.worked ?? ''), JSON.stringify(r.practical?.example ?? ''), JSON.stringify(r.practical?.numerical ?? '')].join(' ')
  ;(Array.isArray(r.worked) ? r.worked : []).forEach((w: any, i: number) => {
    if (!w || typeof w !== 'object') return
    const text = [s(w.problem), ...(Array.isArray(w.steps) ? w.steps.map((x: any) => `${s(x?.do)} ${s(x?.why)}`) : []), s(w.answer), s(w.writeAs)].join(' ')
    const ans = numbersIn(s(w.answer) || String(w.answer ?? ''))
    out.push({ ref: `rung ${rungNo} worked ${i}`, text: s(w.problem), answers: ans, numbers: numbersIn(text) })
    if (w.figure) out.push({ ref: `rung ${rungNo} worked ${i} figure`, text: '', answers: [], numbers: [], figure: normFigure(w.figure), stated })
  })
  const ex = r.practical?.example
  if (ex && typeof ex === 'object') out.push({ ref: `rung ${rungNo} practical example`, text: s(ex.problem), answers: typeof ex.answer === 'number' ? [ex.answer] : numbersIn(s(ex.answer)), numbers: numbersIn(`${s(ex.problem)} ${JSON.stringify(ex.steps ?? '')}`) })
  const nu = r.practical?.numerical
  if (nu && typeof nu === 'object') out.push({ ref: `rung ${rungNo} numerical`, text: s(nu.problem), answers: typeof nu.answer === 'number' ? [nu.answer] : [], numbers: numbersIn(`${s(nu.problem)} ${JSON.stringify(nu.steps ?? '')}`) })
  if (s(r.example)) out.push({ ref: `rung ${rungNo} example`, text: s(r.example), answers: numbersIn(s(r.example)), numbers: numbersIn(s(r.example)) })
  for (const [i, f] of [r.figure, ...(Array.isArray(r.figures) ? r.figures : [])].entries()) if (f && typeof f === 'object') out.push({ ref: `rung ${rungNo} figure ${i}`, text: '', answers: [], numbers: [], figure: normFigure(f), stated })
  s(r.explanation).split(/(?<=[.!?])\s+/).forEach((sent, i) => { const n = numbersIn(sent); if (n.length) out.push({ ref: `rung ${rungNo} explanation sentence ${i}`, text: sent, answers: n, numbers: n }) })
  return out
}

const answerOf = (it: Item): number[] => it.type === 'number' ? (it.answerNumber != null ? [it.answerNumber] : []) : it.type === 'mcq' ? numbersIn(String(it.options?.[it.correctIndex ?? -1] ?? '')) : numbersIn(it.referenceAnswer ?? '')

// The instance the item copies, or null. `itemFigure` is the figure the learner sees with the question (the key store does not hold it).
export function copiesTeaching(item: Item, instances: Instance[], itemFigure?: unknown): Instance | null {
  const given = numbersIn(item.prompt)
  const ans = answerOf(item)
  const mine = grams(item.prompt)
  const fig = normFigure(itemFigure ?? item.figure)
  for (const ins of instances) {
    if (ins.figure !== undefined) {
      if (fig && fig === ins.figure && ans.length && ans.some((a) => numbersIn(ins.stated ?? '').some((n) => same(n, a)))) return ins
      continue
    }
    const sameAnswer = ans.length > 0 && ans.some((a) => ins.answers.some((b) => same(a, b)))
    const shared = new Set(given.filter((g) => ins.numbers.some((n) => same(n, g))).map(String))
    if (sameAnswer && shared.size >= 2) return ins
    if (mine.length && ins.text) { const theirs = new Set(grams(ins.text)); if (mine.filter((g) => theirs.has(g)).length / mine.length >= 0.6) return ins }
  }
  return null
}

