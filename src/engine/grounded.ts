import { splitMath } from './latex.ts'
// A question should test what the rung's explanation taught. Cheap check: its key words (5+ letters) appear in the lesson text.
// Transfer items use a new setting on purpose, so only their `basedOn` is required. Numbers are not checked (practice numbers are new by design).
const STOP = new Set('which would should could about after again being between because during their there these those where while what when does your with from that this have into than then them they will whole each other'.split(' '))
const stem = (w: string) => w.slice(0, 5)

export const keyStems = (t: string): string[] => [...new Set((t.toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((w) => !STOP.has(w)).map(stem))]

export function groundedShare(prompt: string, lesson: string): number {
  const words = [...new Set((prompt.toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((w) => !STOP.has(w)).map(stem))]
  if (!words.length) return 1
  const have = new Set((lesson.toLowerCase().match(/[a-z]{5,}/g) ?? []).map(stem))
  return words.filter((w) => have.has(w)).length / words.length
}

// Ordinary capitalised English that is not a taught term (small on purpose; anything else capitalised mid-sentence must have been taught).
const COMMON = new Set('i a an the english which what when where why how who whom whose if in on at of to is it this that these those and or but not no yes true false none all both neither either always never some any each every other another monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december'.split(' '))
// One stem for singular and plural: increase/increases, diode/diodes, process/processes.
export const norm = (w: string) => {
  w = w.toLowerCase()
  if (w.length > 4 && /(s|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2)
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1)
  return w.length > 3 && w.endsWith('e') ? w.slice(0, -1) : w
}
export const wordsOf = (t: string) => t.match(/[A-Za-z][A-Za-z0-9]*/g) ?? []
export const outsideMath = (t: string) => splitMath(t).filter((g) => !g.math).map((g) => g.s).join(' ')

// Terms the lesson never taught: acronyms (2+ capitals), capitalised mid-sentence words that are also an option or a term, a single-word
// option only when it is an acronym, has a digit, is in `terms`, or sits beside an acronym option (a list of names); the item's own `terms`. Maths segments ($...$) are not scanned.
// shortcut: a lowercase technical word in a stem cannot be told from ordinary English without a lexicon, so it is not checked.
export function undefinedTerms(item: { prompt?: unknown; options?: unknown; terms?: unknown }, taught: string): string[] {
  const have = new Set(wordsOf(taught).map(norm))
  const found = new Set<string>()
  const opts = (Array.isArray(item.options) ? item.options : []).map((o) => outsideMath(String(o ?? '')))
  const termNames = (Array.isArray(item.terms) ? item.terms : []).map((t) => (typeof t === 'string' ? t : typeof (t as any)?.term === 'string' ? (t as any).term : ''))
  const listed = new Set([...opts.filter((o) => wordsOf(o).length > 1), ...termNames].flatMap(wordsOf).map(norm))
  const nameList = opts.some((o) => wordsOf(o).length === 1 && (o.match(/[A-Z]/g) ?? []).length >= 2)
  const scan = (text: string, isOption: boolean) => {
    const re = /[A-Za-z][A-Za-z0-9]*/g
    let m: RegExpExecArray | null
    const single = isOption && wordsOf(text).length === 1
    while ((m = re.exec(text))) {
      const w = m[0]
      const before = text.slice(0, m.index).trimEnd().replace(/["'(\[]+$/, '')
      const start = !before || /[.!?]$/.test(before)
      const acronym = (w.match(/[A-Z]/g) ?? []).length >= 2
      const cap = /^[A-Z][a-z]+$/.test(w)
      // A name-like word is flagged when it is a listed term, in a multi-word option, a long coined word in a stem (names are short),
      // or one of a list of names (a single-word option beside an acronym option).
      const named = cap && (single ? nameList : !start && (isOption || listed.has(norm(w)) || w.length >= 8))
      const digits = single && /\d/.test(w)
      if ((acronym || named || digits) && !COMMON.has(w.toLowerCase())) found.add(w)
    }
  }
  scan(outsideMath(String(item.prompt ?? '')), false)
  for (const o of opts) scan(o, true)
  const out = [...found].filter((w) => !have.has(norm(w)))
  for (const name of termNames) if (wordsOf(name).some((w) => !have.has(norm(w))) && !out.includes(name)) out.push(name)
  return out
}

// Drops items with no `basedOn`, or (core and why items) with too few words from the lesson, but only while more than `min` items remain.
// With `taught`, an item using a term never taught is dropped outright, even below `min`. A rung left with under 2 items should be asked again.
export function keepGrounded<T extends { prompt?: unknown; basedOn?: unknown; kind?: unknown; options?: unknown; terms?: unknown }>(items: T[], lesson: string, min = 3, share = 0.34, taught?: string): T[] {
  let out = taught === undefined ? items : items.filter((it) => !undefinedTerms(it, taught).length)
  for (const it of [...out]) {
    const bad = !(typeof it.basedOn === 'string' && it.basedOn.trim()) || (it.kind !== 'transfer' && groundedShare(String(it.prompt ?? ''), lesson) < share)
    if (bad && out.length > min) out = out.filter((x) => x !== it)
  }
  return out
}
export const needsRetry = (kept: unknown[]) => kept.length < 2
