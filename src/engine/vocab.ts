import { norm, outsideMath, wordsOf } from './grounded.ts'

// Teach before asking. V is the course's technical vocabulary: the terms of this concept's rungs, its own term and the titles/terms of LATER concepts.
// A V-term counts as taught at rung r only when a rung <= r lists it with a plain definition of 4+ words AND uses it in that rung's explanation,
// or an explanation sentence in a rung <= r defines it ("<term> is/are/means/refers to ...", 4+ words after), or the concept's own term has been used in 2+ explanation sentences of rung 0,
// or an earlier concept listed it (`earlierTerms`), or the learner already learned it (LEARNED text). An item that uses an untaught V-term is dropped.
// Words outside V keep the older "appears in the text so far" check (grounded.ts).
const NAMING = /\b(?:called|named|name of|term for|known as)\b/i
const sent = (t: string) => outsideMath(t).split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim())
const toks = (t: string) => wordsOf(outsideMath(t)).map(norm)
// Whole-word phrase match on normalised words (so plurals match and "ode" never matches inside "diode").
export function usesTerm(text: string, term: string): boolean {
  const need = toks(term)
  if (!need.length || need.join('').length < 3) return false
  const have = toks(text)
  for (let i = 0; i + need.length <= have.length; i++) if (need.every((w, j) => have[i + j] === w)) return true
  return false
}
export interface VocabCtx { later?: string[]; earlierTerms?: string[]; seed?: string; taught?: string }
interface RungLike { rung?: number; explanation?: unknown; terms?: unknown; items?: unknown }
export interface RungScreen { drop: Set<unknown>; bad: string[]; before: string[] } // before = V-terms known when this rung starts (what its hook may use)

const own = (r: RungLike) => (Array.isArray(r.terms) ? r.terms : []).map((t: any) => ({ term: typeof t?.term === 'string' ? t.term.trim() : '', plain: typeof t?.plain === 'string' ? t.plain.trim() : '' })).filter((t) => t.term)
const asText = (v: unknown) => (typeof v === 'string' ? v : '')

// Later concepts' titles join V only when they are real vocabulary: a multi-word title, or a single word of 7+ letters that is not an everyday word.
// A short one-word title ("Force", "Work", "Cells") is just a word learners already know and must not drop earlier questions.
const EVERYDAY = new Set(['general', 'overview', 'summary', 'history', 'example', 'examples', 'problem', 'problems', 'methods', 'results', 'section', 'chapter', 'systems', 'changes', 'science', 'nature', 'objects', 'balance', 'pattern', 'patterns', 'process', 'quantity', 'measure', 'working', 'between', 'general', 'another', 'support', 'control', 'service', 'company', 'society'])
const realVocab = (t: string) => { const w = toks(t); return w.length >= 2 || (w.length === 1 && w[0].length >= 7 && !EVERYDAY.has(w[0])) }
const DEFINES = /\b(?:is|are|means|mean|refers? to)\b/i
// "<term> is/are/means/refers to <4+ words>": the sentence itself teaches the term.
export function definesTerm(explanation: string, term: string): boolean {
  return sent(explanation).some((x) => {
    if (!usesTerm(x, term)) return false
    const m = x.match(DEFINES)
    return !!m && x.slice((m.index ?? 0) + m[0].length).split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length >= 4 && usesTerm(x.slice(0, m.index ?? 0), term)
  })
}

export function vocabOf(rungs: RungLike[], concept: { title?: string; term?: string } = {}, ctx: VocabCtx = {}): string[] {
  const all = [...rungs.flatMap((r) => own(r).map((t) => t.term)), concept.term ?? '', ...(ctx.later ?? []).filter(realVocab)]
  const seen = new Set<string>()
  return all.map((t) => t.trim()).filter((t) => t.length >= 3 && t.length <= 60 && !seen.has(t.toLowerCase()) && !!seen.add(t.toLowerCase()))
}

// One pass over the rungs in order. Returns, per rung object, the items to drop and the terms to teach on a retry.
export function screenRungs(rungs: RungLike[], concept: { title?: string; term?: string } = {}, ctx: VocabCtx = {}): Map<RungLike, RungScreen> {
  const V = vocabOf(rungs, concept, ctx)
  const known = new Set<string>() // taught V-terms (lower case)
  const fromBefore = (t: string) => (ctx.earlierTerms ?? []).some((e) => usesTerm(e, t) && usesTerm(t, e)) || (!!ctx.seed && usesTerm(ctx.seed, t))
  for (const t of V) if (fromBefore(t)) known.add(t.toLowerCase())
  const out = new Map<RungLike, RungScreen>()
  let read = ctx.taught ?? '' // explanation of rungs so far (More questions: the lesson the learner read)
  for (const r of rungs) {
    if (!r || typeof r !== 'object') continue
    const before = [...known]
    const ex = asText(r.explanation)
    read += ' ' + ex
    for (const t of own(r)) if (t.plain.split(/\s+/).filter(Boolean).length >= 4 && usesTerm(ex, t.term)) known.add(t.term.toLowerCase())
    for (const t of V) if (definesTerm(ex, t)) known.add(t.toLowerCase())
    if (concept.term && (r.rung === 0 || r.rung === undefined) && sent(ex).filter((x) => usesTerm(x, concept.term!)).length >= 2) known.add(concept.term.trim().toLowerCase()) // its own name, used again and again in the opening explanation
    const isTaught = (t: string) => known.has(t.toLowerCase()) || (ctx.taught !== undefined && usesTerm(ctx.taught, t))
    const items = Array.isArray(r.items) ? (r.items as any[]) : []
    const drop = new Set<unknown>(), bad = new Set<string>()
    const early = typeof r.rung === 'number' && r.rung <= 1
    for (const it of items) {
      if (!it || typeof it !== 'object') continue
      const opts: string[] = Array.isArray(it.options) ? it.options.map((o: unknown) => String(o ?? '')) : []
      const prompt = asText(it.prompt)
      const miss = V.filter((t) => !isTaught(t) && [prompt, ...opts].some((x) => usesTerm(x, t)))
      let naming = false
      if (NAMING.test(outsideMath(prompt))) {
        const ci = Number(it.correctIndex)
        const right = it.type === 'mcq' && Number.isInteger(ci) ? opts[ci] ?? '' : ''
        // asking for a name: never in the first two rungs; later only when the name was met in 2+ sentences
        naming = early || (!!right && sent(read).filter((s) => usesTerm(s, right)).length < 2)
        if (naming && right) bad.add(right.slice(0, 60))
      }
      if (miss.length || naming) { drop.add(it); miss.forEach((m) => bad.add(m)) }
    }
    out.set(r, { drop, bad: [...bad], before })
  }
  return out
}

// Hook and guess situation: a V-term that no earlier concept (or LEARNED) taught must not appear. The concept's own name is allowed in the hook.
export function hookUsesUntaught(text: string, V: string[], before: string[], concept: { title?: string; term?: string }, allowOwn: boolean): boolean {
  return V.some((t) => {
    if (allowOwn && [concept.term, concept.title].some((c) => c && usesTerm(c, t) && usesTerm(t, c))) return false
    return usesTerm(text, t) && !before.includes(t.toLowerCase())
  })
}
