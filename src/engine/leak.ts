import type { Item } from '../types.ts'

// Zero-reveal guard: text shown to the learner before they succeed must never contain the final answer.
// Deterministic code, not a prompt. Numbers are compared as numbers; words on word boundaries.

// Disguises are undone first: compatibility forms (full-width, maths digits), accents, zero-width and bidi controls, digits of other scripts, look-alike Cyrillic/Greek letters.
const ZERO_BASES = [0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0, 0xf20, 0x1040, 0x17e0, 0x1810]
const HOMOGLYPH: Record<string, string> = { 'а': 'a', 'в': 'b', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'х': 'x', 'у': 'y', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'к': 'k', 'м': 'm', 'н': 'h', 'т': 't', 'ο': 'o', 'α': 'a', 'ε': 'e', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'ɡ': 'g', 'ӏ': 'l' }
function fold(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u200b-\u200f\u2060-\u2064\u202a-\u202e\u2066-\u2069\ufeff\u00ad\u180e\u034f]|[\u{E0000}-\u{E007F}]/gu, '')
    .replace(/\p{M}/gu, '')
    .replace(/\p{Nd}/gu, (c) => { const cp = c.codePointAt(0)!; const b = ZERO_BASES.find((z) => cp >= z && cp <= z + 9); return b === undefined ? c : String(cp - b) })
    .toLowerCase()
    .replace(/[\u0400-\u04ff\u0370-\u03ff\u0250-\u02af]/g, (c) => HOMOGLYPH[c] ?? c)
}

// Notations that carry the same number: \frac{a}{b}, a x 10^n, 0x0c.
function prep(s: string): string {
  return fold(s)
    .replace(/\\[dt]?frac\s*\{\s*(-?[\d.]+)\s*\}\s*\{\s*([\d.]+)\s*\}/g, ' $1/$2 ')
    .replace(/(\d(?:\.\d+)?)\s*(?:[x×*·]|\\times|\\cdot)\s*10\s*\^\s*\{?\(?\s*([-−]?\d+)\s*\)?\}?/g, (_m, a, e) => ` ${a}e${String(e).replace('−', '-')} `)
    .replace(/\b0x([0-9a-f]{1,8})\b/g, (_m, h) => ` ${parseInt(h, 16)} `)
}

const clean = (s: string) =>
  prep(s)
    .replace(/[−–—]/g, '-')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[^a-z0-9.\-+/ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const WORD_NUM: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, half: 0.5,
}
// "twenty-five", "one hundred and seven", "three thousand two hundred": read a run of number words as one number.
function compoundWords(t: string): number[] {
  const out: number[] = []
  let total = 0, cur = 0, run = 0
  const flush = () => { if (run > 1) out.push(total + cur); total = cur = run = 0 }
  for (const w0 of t.split(/[ -]/)) {
    const w = stripEdge(w0)
    if (w === 'and' && run) continue
    if (w === 'thousand' && run) { total += (cur || 1) * 1000; cur = 0; run++ }
    else if (w === 'hundred' && run) { cur = (cur || 1) * 100; run++ }
    else if (w in WORD_NUM && w !== 'half') { cur += WORD_NUM[w]; run++ }
    else flush()
  }
  flush()
  return out
}

// "1 2", "1-2": digits spread out one by one (or in groups of three) read as one number, any contiguous stretch of them.
function spacedDigits(t: string): number[] {
  const out: number[] = []
  for (const m of t.matchAll(/(?<![\d.])\d(?:[ -]\d){1,11}(?![\d])/g)) {
    const d = m[0].replace(/[ -]/g, '')
    for (let i = 0; i < d.length; i++) for (let j = i + 2; j <= d.length; j++) out.push(Number(d.slice(i, j)))
  }
  for (const m of t.matchAll(/(?<![\d.])\d{1,3}(?: \d{3})+(?![\d])/g)) out.push(Number(m[0].replace(/ /g, '')))
  return out
}

const stripEdge = (w: string) => w.replace(/^[.+/-]+|[.+/-]+$/g, '')

function numbersIn(text: string): number[] {
  const t = clean(text)
  const out: number[] = []
  for (const m of t.matchAll(/(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g)) out.push(Number(m[1]) / Number(m[2]))
  for (const m of t.matchAll(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)) out.push(Number(m[0]))
  for (const m of prep(text).matchAll(/(-?\d+(?:\.\d+)?)\s*(?:%|percent)/g)) out.push(Number(m[1]) / 100)
  for (const w of t.split(' ')) if (stripEdge(w) in WORD_NUM) out.push(WORD_NUM[stripEdge(w)])
  out.push(...compoundWords(t), ...spacedDigits(t))
  return out.filter((n) => Number.isFinite(n))
}

// Base64 look-alike tokens that decode to plain printable text.
function decodedTokens(text: string): string[] {
  const out: string[] = []
  for (const m of text.replace(/[\u200b-\u200f\u2060\ufeff]/g, '').matchAll(/[A-Za-z0-9+/]{2,}={1,2}|[A-Za-z0-9+/]{4,}/g)) {
    try {
      const raw = m[0].replace(/=+$/, '')
      const d = atob(raw + '='.repeat((4 - (raw.length % 4)) % 4))
      if (d.length >= 1 && /^[\x20-\x7e\n]+$/.test(d)) out.push(d)
    } catch { /* not base64 */ }
  }
  return out
}

const wordRe = (phrase: string) => new RegExp(`(^|[^a-z0-9])${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`)

const optionCore = (opt: string) => opt.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:(?:a|an|the) )+/, '').replace(/(?<=[a-z]{3})(?:es|s)$/, '')

const STOP = new Set('the a an and or of to in on at is are was were be been it its this that these those with for as by from into than then so such not no can will would should could may might have has had do does did there their they them which who whom what when where why how also more most very'.split(' '))
const contentWords = (t: string) => clean(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)).map((w) => w.replace(/(?<=[a-z]{3})(?:es|s)$/, ''))
// True when `text` repeats a free-text reference answer: at least 60% of its content words, or a run of 8 words in a row.
export function overlapsReference(text: string, reference: string): boolean {
  const ref = contentWords(reference)
  if (ref.length) {
    const have = new Set(contentWords(text))
    const uniq = [...new Set(ref)]
    if (uniq.length >= 2 && uniq.filter((w) => have.has(w)).length / uniq.length >= 0.6) return true
  }
  const rw = clean(reference).split(' ').filter(Boolean), tt = ' ' + clean(text) + ' '
  for (let i = 0; i + 8 <= rw.length; i++) if (tt.includes(' ' + rw.slice(i, i + 8).join(' ') + ' ')) return true
  return false
}

export function leaks(hint: string, item: Item, depth = 0): boolean {
  if (depth === 0 && decodedTokens(hint).some((d) => leaks(d, item, 1))) return true
  const h = clean(hint)
  if (item.type === 'number' && item.answerNumber != null) {
    const want = item.answerNumber
    const wants = [want]
    for (const sf of [2, 3]) { const r = Number(want.toPrecision(sf)); if (r !== 0 && r !== want && Math.abs(want) >= 10) wants.push(r) } // the answer rounded to 2 or 3 significant figures
    if (numbersIn(hint).some((n) => wants.some((w, i) => (i === 0 ? Math.abs(n - w) <= Math.abs(w) * 1e-9 + 1e-12 : n === w)))) return true
  }
  if (item.type === 'mcq' && item.options && typeof item.correctIndex === 'number') {
    const opt = clean(item.options[item.correctIndex] ?? '')
    if (opt.length >= 3 && wordRe(opt).test(h)) return true
    const core = optionCore(opt) // the option without its article or plural: "A catalyst" is also given away by "the catalysts"
    if (core && (core.length >= 4 || core.split(' ').length >= 2) && new RegExp(`(^|[^a-z0-9])${core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|es)?($|[^a-z0-9])`).test(h)) return true
    const letter = String.fromCharCode(97 + item.correctIndex)
    if (new RegExp(`(option|choice|answer)\\s*\\(?${letter}\\)?(\\s|$|[.,;:!?])`).test(h)) return true
    if (new RegExp(`(option|choice|answer|number|no\\.?|#)\\s*\\(?${item.correctIndex + 1}\\)?($|\\.(?!\\d)|[^0-9.])`).test(h)) return true
    const ordinal = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][item.correctIndex]
    if (ordinal && new RegExp(`${ordinal} (option|choice|one)`).test(h)) return true
    if (new RegExp(`${item.correctIndex + 1}(st|nd|rd|th) (option|choice|one)`).test(h)) return true
    if (item.correctIndex === item.options.length - 1 && /last (option|choice|one)/.test(h)) return true
  }
  const ref = clean(item.referenceAnswer || '')
  if (item.type !== 'text' && ref.length >= 3 && ref.length <= 60 && wordRe(ref).test(h)) return true
  return false
}

export const SAFE_HINTS = [
  'Re-read the question slowly. What is it really asking you to find?',
  'Think about what you already know about this idea. Which part of it applies here?',
  'Try one small step first, then check whether it makes sense.',
]

export function sanitizeItem(item: Item): { item: Item; replaced: number } {
  let replaced = 0
  const genericHints: boolean[] = []
  const hints = [0, 1, 2].map((i) => {
    const h = item.hints?.[i]
    genericHints[i] = !h || leaks(h, item)
    if (genericHints[i]) {
      replaced++
      return SAFE_HINTS[i]
    }
    return h
  })
  return { item: { ...item, hints, genericHints }, replaced }
}

// For free text (feedback, re-explanations): true if it would give away any item's answer.
export function leaksAny(text: string, items: Item[]): boolean {
  return items.some((it) => leaks(text, it))
}
