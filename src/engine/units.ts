// Unit check for drills: dimensions (length, mass, time...) and scale (km vs m). A number in the formula may hide a constant with units
// (9.8 is m/s^2), so a result that disagrees only because of one is 'unchecked', not 'mismatch'. Anything it cannot read never gets guessed.
export type Dim = number[] // metre, kilogram, second, ampere, kelvin, mole, candela; internally an 8th slot holds log10 of the scale to SI
const D = (...v: number[]): Dim => [...v, 0, 0, 0, 0, 0, 0, 0, 0].slice(0, 8)
const ZERO = D()
const BASE: Record<string, Dim> = {
  m: D(1), g: D(0, 1), s: D(0, 0, 1), A: D(0, 0, 0, 1), K: D(0, 0, 0, 0, 1), mol: D(0, 0, 0, 0, 0, 1), cd: D(0, 0, 0, 0, 0, 0, 1),
  N: D(1, 1, -2), J: D(2, 1, -2), W: D(2, 1, -3), Pa: D(-1, 1, -2), Hz: D(0, 0, -1), V: D(2, 1, -3, -1), C: D(0, 0, 1, 1), ohm: D(2, 1, -3, -2), 'Ω': D(2, 1, -3, -2),
  min: D(0, 0, 1), h: D(0, 0, 1), L: D(3), '%': ZERO, rad: ZERO,
}
const LOG: Record<string, number> = { g: -3, min: Math.log10(60), h: Math.log10(3600), L: -3, '%': -2 } // log10 of the SI factor (kg is the SI mass)
const PRE: Record<string, number> = { k: 3, c: -2, m: -3, µ: -6 }
const add = (a: Dim, b: Dim, k = 1): Dim => a.map((x, i) => x + k * b[i])
const same = (a: Dim, b: Dim) => a.every((x, i) => Math.abs(x - b[i]) < 1e-9)

function symbol(s: string): Dim | null {
  if (BASE[s]) { const d = [...BASE[s]]; d[7] = LOG[s] ?? 0; return d }
  const b = s.slice(1)
  if (/^[kcmµ]/.test(s) && BASE[b]) { const d = [...BASE[b]]; d[7] = (LOG[b] ?? 0) + PRE[s[0]]; return d }
  return null
}

// Reads "kg*m/s^2", "m s-1", "m·s^-2", "(m/s)^2". Returns null when anything is unknown.
export const dimOf = (unit: string): Dim | null => unitOf(unit)?.slice(0, 7) ?? null // dimension only: km and m are the same
function unitOf(unit: string): Dim | null {
  const t = unit.trim()
  if (!t) return ZERO
  const toks = t.match(/[A-Za-zµΩ%]+|-?\d+|[*·/^()]|\s+/g)
  if (!toks || toks.join('') !== t) return null
  const q = toks
  let i = 0
  const ws = () => { while (i < q.length && /^\s+$/.test(q[i])) i++ }
  function power(d: Dim): Dim | null {
    ws()
    if (q[i] === '^') { i++; ws(); const n = Number(q[i]); if (!Number.isInteger(n)) return null; i++; return d.map((x) => x * n) }
    if (/^-?\d+$/.test(q[i] ?? '') && !/^\s/.test(q[i - 1] ?? ' ')) { const n = Number(q[i++]); return d.map((x) => x * n) } // s-1
    return d
  }
  function atom(): Dim | null {
    ws()
    const tk = q[i]
    if (tk === '(') { i++; const d = expr(); ws(); if (q[i] !== ')') return null; i++; return d && power(d) }
    if (!tk || !/^[A-Za-zµΩ%]+$/.test(tk)) return null
    i++
    const d = symbol(tk)
    return d && power(d)
  }
  function expr(): Dim | null {
    let d = atom()
    let den = false // after "/", a space or · keeps going in the denominator: J/kg K is J/(kg K)
    for (;;) {
      ws()
      const op = q[i]
      if (d === null || i >= q.length || op === ')') return d
      if (op === '/') den = true
      else if (op === '*') den = false
      if (op === '*' || op === '·' || op === '/') i++
      const r = atom() // a space alone also means multiply ("m s-1")
      if (r === null) return null
      d = add(d, r, den ? -1 : 1)
    }
  }
  const d = expr()
  ws()
  return i === q.length ? d : null
}

// 'ok' = dimensions and scale agree; 'mismatch' = the formula adds unlike things or gives the wrong kind of answer; 'unchecked' = a unit or the
// formula could not be read, or a number in it could be hiding the difference.
type V = { d: Dim | null; t: boolean } // d null = a bare number (any dimension); t = a number was multiplied in
export function checkUnits(expr: string, units: Record<string, string> | undefined, resultUnit: string): 'ok' | 'mismatch' | 'unchecked' {
  const want = unitOf(resultUnit ?? '')
  const src = expr.replace(/\s+/g, '')
  let i = 0
  let bad = false // an unreadable unit
  let clash: 'hard' | 'soft' | null = null // unlike things added; soft when a number could explain it
  const num = (): V | null => {
    const m = /^\d*\.?\d+(?:e[+-]?\d+)?/i.exec(src.slice(i))
    if (!m) return null
    i += m[0].length
    return { d: null, t: false }
  }
  function prim(): V | null {
    const c = src[i]
    let v: V | null
    if (c === '-' || c === '+') { i++; return prim() }
    if (c === '(') { i++; v = sum(); if (src[i] !== ')') return null; i++ }
    else if (/[a-z]/i.test(c ?? '')) {
      i++
      const u = units?.[c]
      let d = typeof u === 'string' ? unitOf(u) : null
      if (!d) { bad = true; d = D() }
      v = { d, t: false }
    } else v = num()
    if (v && src[i] === '^') {
      i++
      let j = i
      if (src[j] === '-' || src[j] === '+') j++
      const m = /^\d*\.?\d+/.exec(src.slice(j))
      if (!m) return null // exponent must be a plain number
      const n = Number(src.slice(i, j + m[0].length))
      i = j + m[0].length
      v = { d: v.d && v.d.map((x) => x * n), t: v.t }
    }
    return v
  }
  function prod(): V | null {
    let v = prim()
    while (v && (src[i] === '*' || src[i] === '/')) {
      const o = src[i++] === '/' ? -1 : 1
      const r = prim()
      if (!r) return null
      const t = v.t || r.t || (v.d === null) !== (r.d === null)
      // a bare number leaves the other side's units alone (it may hide a constant, so t is set)
      v = { d: v.d && r.d ? add(v.d, r.d, o) : r.d ? (o === -1 ? r.d.map((x) => -x) : r.d) : v.d, t }
    }
    return v
  }
  function sum(): V | null {
    let v = prod()
    while (v && (src[i] === '+' || src[i] === '-')) {
      i++
      const r = prod()
      if (!r) return null
      if (v.d && r.d && !same(v.d, r.d)) clash = clash === 'hard' || !(v.t || r.t) ? 'hard' : 'soft'
      v = { d: v.d ?? r.d, t: v.t || r.t } // a bare number added to something takes its units
    }
    return v
  }
  const got = sum()
  if (!got || i !== src.length) return 'unchecked'
  if (clash && !bad) return clash === 'hard' ? 'mismatch' : 'unchecked'
  if (bad || !want || !got.d) return 'unchecked'
  return same(got.d, want) ? 'ok' : got.t ? 'unchecked' : 'mismatch'
}
