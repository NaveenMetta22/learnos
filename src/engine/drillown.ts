import { latexToCalc } from './texcalc.ts'
import { evalWith } from './calc.ts'

// A drill must exercise the lesson's own formula, not a trivial stand-in like "-a". Pure, subject-neutral.
const FUNCS = new Set(['sin', 'cos', 'tan', 'ln', 'log', 'exp', 'sqrt', 'abs', 'min', 'max', 'pi', 'frac', 'left', 'right', 'cdot', 'times', 'text', 'mathrm', 'sum', 'int'])

// Distinct single-letter variables an expression uses (case-insensitive, function names and `e` ignored).
export function varsOf(expr: string): Set<string> {
  const out = new Set<string>()
  for (const w of expr.match(/[A-Za-z]+/g) ?? []) if (w.length === 1 && w.toLowerCase() !== 'e' && !FUNCS.has(w.toLowerCase())) out.add(w.toLowerCase())
  return out
}

// Variables of the lesson's formula: its symbols, the LaTeX names, and the single letters of the plain formula.
export function formulaVars(p: { formula?: string; latex?: string; symbols?: { sym: string }[] }): Set<string> {
  const out = new Set<string>()
  for (const s of p.symbols ?? []) { const m = /[A-Za-z]/.exec(s.sym ?? ''); if (m) out.add(m[0].toLowerCase()) }
  const t = p.latex ? latexToCalc(p.latex) : null
  for (const n of t?.names ?? []) { const m = /[A-Za-z]/.exec(n); if (m) out.add(m[0].toLowerCase()) }
  for (const v of varsOf(p.formula ?? '')) out.add(v)
  return out
}

// A single variable that only gets negated or scaled by a constant (a, -a, 2*a, a/3): f(x)/x is the same at every probe point. 1/T or a^2 are not.
function isConstantMultiple(expr: string, sym: string): boolean {
  const q = [1.7, 3.1, 7.3].map((x) => { const y = evalWith(expr, { [sym]: x }); return y === null ? null : y / x })
  return q.every((v): v is number => v !== null && Number.isFinite(v)) && q.every((v) => Math.abs(v - q[0]) <= 1e-9 * Math.max(1, Math.abs(q[0])))
}

// True when the drill is worth keeping: it shares at least one variable with the lesson's formula (that test is skipped when the formula yields no
// variable names at all). A one-variable drill (f = 1/T, a^2) is fine, except a bare variable or its negation or constant multiple (-a, 2*a),
// which practises nothing, and only when the formula itself has 2 or more variables.
export function drillIsOwn(drill: { expr: string; vars: Record<string, unknown> }, p: { formula?: string; latex?: string; symbols?: { sym: string }[] }): boolean {
  const mine = varsOf(drill.expr)
  const keys = Object.keys(drill.vars).filter((k) => drill.expr.includes(k))
  for (const k of keys) mine.add(k.toLowerCase())
  if (mine.size < 1) return false
  const theirs = formulaVars(p)
  if (theirs.size > 0 && ![...mine].some((v) => theirs.has(v))) return false
  if (mine.size === 1 && theirs.size >= 2) { const sym = keys[0] ?? ''; if (sym && isConstantMultiple(drill.expr, sym)) return false }
  return true
}
