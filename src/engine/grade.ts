import type { Item } from '../types.ts'
import { convert, dimOf, isDifference, leadingUnit } from './units.ts'

// Deterministic grading for mcq and number items. Free text is graded by the server.

export function gradeMcq(item: Item, chosen: number): boolean {
  return typeof item.correctIndex === 'number' && chosen === item.correctIndex
}

const SCALE: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 }
const SCALE_RE = /^\s*(thousand|million|billion|trillion)\b/i
const MAX_TYPED = 200 // a typed answer is never longer than this; anything past it is cut before parsing (linear time, no matter what is pasted)
export const WORK_IT_OUT = 'Work it out: type the final value, not a calculation still to be done (a fraction in lowest terms, a root that does not simplify, or a plain number is fine).'

export type Typed = { value: number; scale: number; rest: string; undone: boolean } // value as typed, a scale word's multiplier, the text after (the unit), and whether it is a calculation left undone

// ---- a tiny recursive-descent reader: + - * / ^ √ sqrt \sqrt \frac \dfrac π and parentheses. No eval. ----
// Each node carries its value and a "form": whether it is a finished answer (a plain number, a fraction in lowest terms, a root that does not simplify,
// a multiple of π) or work still to do (2^6, 128/2, √16, 3+4). Only finished forms are graded as right.
type F = { k: 'int' } | { k: 'dec' } | { k: 'rat'; p: number; q: number } | { k: 'surd'; p: number; q: number; n: number } | { k: 'pi'; p: number; q: number } | { k: 'work' }
type N = { v: number; f: F }
const WORK: F = { k: 'work' }
const gcd = (a: number, b: number): number => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a }
const isInt = (n: number) => Number.isInteger(n)
const isSquare = (n: number) => { const r = Math.round(Math.sqrt(n)); return r * r === n }
const lit = (v: number): N => ({ v, f: isInt(v) ? { k: 'int' } : { k: 'dec' } })
// rational coefficient of a form: [p, q] with p NaN for a decimal coefficient
const coef = (n: N): [number, number] | null => n.f.k === 'int' ? [n.v, 1] : n.f.k === 'dec' ? [NaN, 1] : n.f.k === 'rat' || n.f.k === 'surd' || n.f.k === 'pi' ? [n.f.p, n.f.q] : null
const rationalBase = (f: F) => f.k === 'int' || f.k === 'rat' || f.k === 'dec'
const lowest = (p: number, q: number) => Number.isNaN(p) || (q >= 1 && gcd(p, q) === 1)
const withBase = (base: F, p: number, q: number): F => base.k === 'surd' ? { k: 'surd', p, q, n: base.n } : base.k === 'pi' ? { k: 'pi', p, q } : WORK
function neg(n: N): N { const f = n.f; return { v: -n.v, f: f.k === 'rat' || f.k === 'surd' || f.k === 'pi' ? { ...f, p: -f.p } : f } }
function mul(a: N, b: N): N {
  const v = a.v * b.v
  const ca = coef(a), cb = coef(b)
  if (!ca || !cb) return { v, f: WORK }
  const ra = rationalBase(a.f), rb = rationalBase(b.f)
  if (ra === rb) return { v, f: WORK } // number x number (2*3) is work; so is root x root
  const [x, y] = ra ? [a, b] : [b, a]
  const cx = coef(x)!, cy = coef(y)!
  const p = cx[0] * cy[0], q = cx[1] * cy[1]
  return { v, f: lowest(p, q) ? withBase(y.f, p, q) : WORK }
}
function div(a: N, b: N): N {
  const v = a.v / b.v
  if (a.f.k === 'work' || b.f.k === 'work') return { v, f: WORK }
  if (a.f.k === 'int' && b.f.k === 'int') return { v, f: Math.abs(b.v) > 1 && gcd(a.v, b.v) === 1 ? { k: 'rat', p: a.v * Math.sign(b.v), q: Math.abs(b.v) } : WORK }
  if (b.f.k === 'int' && (a.f.k === 'surd' || a.f.k === 'pi')) { const q = a.f.q * Math.abs(b.v), p = a.f.p * Math.sign(b.v); return { v, f: Math.abs(b.v) > 1 && lowest(p, q) ? withBase(a.f, p, q) : WORK } }
  if (a.f.k === 'int' && b.f.k === 'surd' && b.f.p === 1 && b.f.q === 1) { const p = a.v, q = b.f.n; return { v, f: gcd(p, q) === 1 ? { k: 'surd', p, q, n: b.f.n } : WORK } } // 1/√2
  if (a.f.k === 'int' && b.f.k === 'pi' && b.f.p === 1 && b.f.q === 1) return { v, f: { k: 'pi', p: NaN, q: 1 } } // 1/π
  return { v, f: WORK }
}

class Reader {
  i = 0
  hard = false // a division by zero or an overflow: the text is unreadable, not just a different start
  t: string
  constructor(t: string) { this.t = t }
  ws() { while (this.t[this.i] === ' ') this.i++ }
  eat(s: string | RegExp): RegExpExecArray | string | null {
    this.ws()
    if (typeof s === 'string') { if (this.t.startsWith(s, this.i)) { this.i += s.length; return s } return null }
    const r = new RegExp(s.source, 'iy'); r.lastIndex = this.i
    const m = r.exec(this.t)
    if (m) this.i += m[0].length
    return m
  }
  try<T>(f: () => T | null): T | null { const s = this.i; const r = f(); if (r === null) this.i = s; return r }
  expr(): N | null {
    let l = this.term()
    while (l) {
      const r = this.try(() => { const o = this.eat('+') ?? this.eat('-'); if (!o) return null; const x = this.term(); return x && { o, x } })
      if (!r) break
      const v = r.o === '+' ? l.v + r.x.v : l.v - r.x.v
      l = { v, f: WORK } // adding is work
    }
    return l
  }
  term(): N | null {
    let l = this.unary()
    while (l) {
      const left: N = l
      const r = this.try(() => {
        const o = this.eat(/[*×·÷\/]|\\times|\\cdot/)
        if (o) { const x = this.unary(); return x && { o: (Array.isArray(o) ? o[0] : o) as string, x } }
        this.ws()
        if (/^(?:√|\\sqrt|sqrt\b|π|\\pi|pi\b|\\d?frac)/i.test(this.t.slice(this.i, this.i + 6))) { const x = this.unary(); return x && { o: '*', x } } // 2√3, 3π
        return null
      })
      if (!r) break
      const div_ = r.o === '/' || r.o === '÷'
      if (div_ && r.x.v === 0) { this.hard = true; return null }
      l = div_ ? div(left, r.x) : mul(left, r.x)
      if (!Number.isFinite(l.v)) { this.hard = true; return null }
    }
    return l
  }
  unary(): N | null {
    if (this.eat('-')) { const x = this.unary(); return x && neg(x) }
    if (this.eat('+')) return this.unary()
    return this.pow()
  }
  pow(): N | null {
    const b = this.atom()
    if (!b) return null
    const e = this.try(() => {
      if (!this.eat('^')) return null
      if (this.eat('{')) { const x = this.expr(); return x && this.eat('}') ? x : null }
      const sg = this.eat('-') ? -1 : (this.eat('+'), 1)
      const x = this.atom()
      return x && { v: sg * x.v, f: x.f }
    })
    if (!e) return b
    const v = b.v ** e.v
    if (!Number.isFinite(v)) { this.hard = true; return null }
    return { v, f: b.v === 10 && isInt(e.v) && e.f.k !== 'work' ? lit(v).f : WORK } // 10^8 is scientific notation; any other power is work
  }
  atom(): N | null {
    this.ws()
    let m: RegExpExecArray | string | null
    if ((m = this.eat(/(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+)(?![\d.]))?/))) {
      const mm = m as RegExpExecArray
      let v = Number(mm[0])
      const plainInt = isInt(Number(mm[1])) && !/[.e]/i.test(mm[0])
      if (!mm[2]) { // scientific notation: 1.2 x 10^-3, 3×10^8, 3 \times 10^{8}
        const sci = this.try(() => this.eat(/\s*(?:[x×*·]|\\times|\\cdot)\s*10\s*\^\s*\{?\s*([+-]?\s*\d+)\s*\}?/))
        if (sci) { v = Number(mm[1] + 'e' + (sci as RegExpExecArray)[1].replace(/\s/g, '')); if (Number.isFinite(v)) return lit(v); this.hard = true; return null }
        if (plainInt) { // a mixed number: 2 1/2
          const mix = this.t[this.i] === ' ' ? this.try(() => this.eat(/(\d+)\s*\/\s*(\d+)(?![\d.^])/) as RegExpExecArray | null) : null
          if (mix) {
            const a = Number(mix[1]), b = Number(mix[2]), w = Number(mm[1])
            if (b === 0) return null
            return { v: w + a / b, f: a < b && gcd(a, b) === 1 && a > 0 ? { k: 'rat', p: w * b + a, q: b } : WORK }
          }
        }
      }
      if (Number.isFinite(v)) return lit(v)
      this.hard = true
      return null
    }
    if (this.eat('(')) { const x = this.expr(); return x && this.eat(')') ? x : null }
    if ((m = this.eat(/\\d?frac/))) {
      const grp = () => { if (!this.eat('{')) return null; const x = this.expr(); return x && this.eat('}') ? x : null }
      const a = grp(), b = a && grp()
      if (!a || !b || b.v === 0) return null
      return div(a, b)
    }
    if (this.eat(/√|\\sqrt|sqrt\b/)) {
      let x: N | null
      if (this.eat('{')) { x = this.expr(); if (!x || !this.eat('}')) return null }
      else if (this.eat('(')) { x = this.expr(); if (!x || !this.eat(')')) return null }
      else { const mm = this.eat(/\d+(?:\.\d*)?|\.\d+/); if (!mm) return null; x = lit(Number((mm as RegExpExecArray)[0])) }
      if (x.v < 0) return null
      return { v: Math.sqrt(x.v), f: x.f.k === 'int' && x.v > 1 && !isSquare(x.v) ? { k: 'surd', p: 1, q: 1, n: x.v } : WORK }
    }
    if (this.eat(/\\pi|π|pi\b/)) return { v: Math.PI, f: { k: 'pi', p: 1, q: 1 } }
    return null
  }
}

// "1,5" is 1.5 only when that is the one comma and no '.' is used; thousands groups ("1,000") are dropped first; any other comma between digits is unreadable.
function normalize(s: string): string | null {
  let t = s.slice(0, MAX_TYPED).replace(/[−–—]/g, '-').replace(/\s+/g, ' ').replace(/(?<=\d),(?=\d{3}(?!\d))/g, '')
  const commas = t.match(/\d,\d/g)
  if (commas) { if (commas.length === 1 && !t.includes('.')) t = t.replace(/(\d),(\d)/, '$1.$2'); else return null }
  return t
}
// What may follow the number: nothing, punctuation, or a unit / word. A second number, an operator or a bracket is unreadable.
const REST_OK = /^(?:[A-Za-zµΩ°%$€£℃_]|\/\s*[A-Za-zµΩ°℃])/

export function readTyped(s: string): Typed | null {
  const t = normalize(s)
  if (t === null) return null
  for (let i = 0; i < t.length; i++) {
    if (!/[\d.\-+√\\(πsp]/.test(t[i])) continue
    if (i > 0 && /[\d.]/.test(t[i]) && /[\d.eE]/.test(t[i - 1])) continue // never start inside a number
    if (i > 0 && t[i] === t[i - 1] && /[(+\-]/.test(t[i])) continue // a run of brackets or signs is tried once, from its first character
    const r = new Reader(t); r.i = i
    const n = r.expr()
    if (r.hard) return null
    if (!n || !Number.isFinite(n.v)) continue
    let rest = t.slice(r.i), scale = 1
    const sm = SCALE_RE.exec(rest)
    if (sm) { scale = SCALE[sm[1].toLowerCase()]; rest = rest.slice(sm[0].length) }
    const tail = rest.trim().replace(/^[.,;:!?)\]\s]+/, '')
    if (tail && !REST_OK.test(tail)) return null
    if (tail && (/^[x×*·]\s*[\d.]/.test(tail) || /(?:^|[^A-Za-zµΩ°\d^\/+\-.])[\d.]*\d/.test(tail))) return null // "4 or 5", "2 x 3": a second number makes it unreadable (a unit exponent like m^2, m2, kg/m3 is fine)
    return Number.isFinite(n.v * scale) ? { value: n.v, scale, rest, undone: n.f.k === 'work' } : null
  }
  return null
}

// Reads the first number in typed text. Handles unicode minus, leading-dot decimals, thousands commas, e-notation, "1.2 x 10^-3", fractions (3/2, \frac{1}{2}),
// square roots (√10, sqrt(10), \sqrt{10}), powers (10^8), mixed numbers (2 1/2) and scale words ("0.1 trillion" is 1e11).
export function parseNumber(s: string): number | null {
  const r = readTyped(s)
  return r ? r.value * r.scale : null
}

// True when the typed text is a calculation left undone (128/2, 2^6, √16, 3+4): it is read, but not credited.
export const isUndone = (s: string): boolean => readTyped(s)?.undone === true

// A number for display with floating-point noise removed: 12 significant digits, trailing zeros trimmed (30.000000000000004 -> "30").
export function fmtNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n)
  const r = String(Number(n.toPrecision(12)))
  return /\.\d{8,}/.test(r) ? String(Number(n.toPrecision(7))) : r // an endless decimal (a root, a ratio) is shown to 7 significant digits
}

// "billion dollars" -> scale 1e9, unit "dollars"
function splitUnit(u: string): { scale: number; unit: string } {
  const m = /^\s*(thousand|million|billion|trillion)\b\s*/i.exec(u)
  return m ? { scale: SCALE[m[1].toLowerCase()], unit: u.slice(m[0].length).trim() } : { scale: 1, unit: u.trim() }
}

export function gradeNumber(item: Item, typed: string): boolean {
  const want = item.answerNumber
  const r = readTyped(typed)
  if (want == null || r == null || r.undone) return false
  const unitText = item.answerUnit ?? ''
  const diff = isDifference(unitText) // a temperature difference: °C and K are the same size, no offset
  const au = splitUnit(unitText.replace(/[Δ∆]|\(?\b(?:difference|change)\b\)?/gi, ' ').replace(/\s+/g, ' '))
  const tu = r.rest.replace(/^[\s$€£¥]+|[\s.,;:!?)]+$/g, '').trim()
  const lu = tu ? leadingUnit(tu) : null // the longest readable unit at the front: "64 mm long" is mm
  const pct = lu !== null && /^(%|percent)$/i.test(lu) && !au.unit // "25%" for an item with no unit: 25 or 0.25
  let cands = [r.scale === 1 ? r.value : (r.value * r.scale) / au.scale] // a bare number is already in the item's unit; a scale word is divided by the unit's own (billion dollars)
  if (r.scale === 1 && au.scale !== 1) cands.push(r.value / au.scale) // "5000000000" for "5 billion dollars"
  if (pct) cands = Math.abs(cands[0]) >= 1 ? [cands[0], cands[0] / 100] : [cands[0] / 100] // "25%" is 25 or 0.25; "0.25%" is only 0.0025
  if (lu && au.unit && !pct) {
    const c = cands.map((g) => convert(g, lu, au.unit, diff)) // the typed unit to the answer unit
    if (c.every((x) => x !== null)) cands = c as number[]
    else if (dimOf(lu) && dimOf(au.unit)) return false // both readable and unlike (s for m, mol for g): wrong
  }
  return cands.some((got) => (want === 0 ? Math.abs(got) < 1e-9 : Math.abs(got - want) / Math.abs(want) <= 0.01))
}
