// Checks a worked example's arithmetic in code instead of trusting the model. Only digits, + - * / ^ ( ) . and exponent notation are allowed.
export function evalCalc(expr: string): number | null {
  const e = expr.replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,/g, '').trim()
  if (!e || e.length > 120 || !/^[0-9+\-*/^().\seE]+$/.test(e) || /[eE]/.test(e.replace(/\d(?:\.\d+)?[eE][+-]?\d+/g, ''))) return null
  try {
    // -2^2 means -(2^2): JavaScript rejects a bare minus before **, so write it as -1*2**2; strict mode also rejects leading zeros like 05
    const js = e.replace(/\^/g, '**').replace(/(^|[(*+/-])\s*-\s*(\d+(?:\.\d+)?)\s*\*\*/g, '$1-1*$2**').replace(/(?<![\d.])0+(?=\d)/g, '')
    const v = Function(`"use strict"; return (${js})`)()
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  } catch {
    return null
  }
}

// True when the expression evaluates to the stated answer, within 1% of the larger of the two (so tiny numbers are not waved through).
export function calcMatches(expr: string, answer: number): boolean {
  const v = evalCalc(expr)
  if (v === null) return false
  if (answer === 0) return Math.abs(v) < 1e-9
  return Math.abs(v - answer) <= 0.01 * Math.max(Math.abs(answer), Math.abs(v))
}

// A drill is a template: a formula over single-letter variables with allowed ranges. The letter `e` is never a variable (exponent notation).
export type VarRange = { min: number; max: number; step: number }
const VAR = /^[a-df-z]$/
export function evalWith(expr: string, vals: Record<string, number>): number | null {
  const names = Object.keys(vals)
  if (names.length > 4 || !names.every((n) => VAR.test(n) && Number.isFinite(vals[n]))) return null
  if (/[a-z]{2}/i.test(expr) || /[\d)][a-z]|[a-z][\d(]/i.test(expr)) return null // no implicit multiplication: 2a would read as 25
  const letters = expr.match(/[a-z]/gi) ?? []
  if (!letters.every((l) => names.includes(l))) return null // an undeclared letter, or a function name
  return evalCalc(expr.replace(/[a-df-z]/g, (l) => (vals[l] < 0 ? `(${vals[l]})` : String(vals[l]))))
}
export function validRanges(vars: Record<string, VarRange>): boolean {
  const ks = Object.keys(vars)
  return ks.length >= 1 && ks.length <= 4 && ks.every((k) => { const r = vars[k]; return VAR.test(k) && [r?.min, r?.max, r?.step].every(Number.isFinite) && Math.abs(r.min) <= 1e6 && Math.abs(r.max) <= 1e6 && r.step > 0 && r.max > r.min && (r.max - r.min) / r.step <= 1000 })
}
// Random values on each variable's grid, rounded to 3 significant figures so the learner sees exactly what the code computes with.
export function drawVars(vars: Record<string, VarRange>, rnd: () => number = Math.random): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, r] of Object.entries(vars)) out[k] = Number((r.min + Math.floor(rnd() * (Math.floor((r.max - r.min) / r.step) + 1)) * r.step).toPrecision(3))
  return out
}

// Seeded from the text, so the same pair always gets the same 5 draws and the same answer.
function seeded(text: string): () => number {
  let h = 2166136261
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

// Two formulas are the same when they agree (within 1%) on 5 sets of values. Anything that does not evaluate is different.
export function sameExpr(a: string, b: string, vars: Record<string, VarRange>, rnd: () => number = seeded(a + '|' + b)): boolean {
  for (let i = 0; i < 5; i++) {
    const v = drawVars(vars, rnd), x = evalWith(a, v), y = evalWith(b, v)
    if (x === null || y === null || Math.abs(x - y) > 0.01 * Math.max(Math.abs(x), Math.abs(y))) return false
  }
  return true
}

// Grades what a learner typed against a drill formula. Strips a leading "v=", reads 2a as 2*a, and matches variable names ignoring case
// (declared names are lowercase, so that is never ambiguous). Anything still unreadable is 'unreadable': the caller must record nothing.
export function gradeTyped(text: string, expr: string, vars: Record<string, VarRange>): 'right' | 'wrong' | 'unreadable' {
  const t = text.trim().replace(/^[A-Za-z]\s*=(?!=)/, '').replace(/[A-Za-z]/g, (l) => (vars[l.toLowerCase()] ? l.toLowerCase() : l)).replace(/(\d)\s*(?=[a-df-z])/g, '$1*')
  const v = drawVars(vars, seeded(t))
  if (evalWith(t, v) === null && evalWith(expr, v) !== null) return 'unreadable'
  return sameExpr(t, expr, vars) ? 'right' : 'wrong'
}
