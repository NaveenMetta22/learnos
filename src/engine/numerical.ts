import { evalCalc, calcMatches } from './calc.ts'

// Advanced and Ultra numericals: every step of a multi-step worked problem is recomputed in code, and a "what if X doubles" table is computed
// from the model's own expression. A number is shown as verified only when the code got the same result.
export interface NumStep { text: string; expr: string; result: number; unit: string; verified: boolean }
export interface Sens { sym: string; meaning: string; factor: number; text: string }
export interface Numerical { problem: string; steps: NumStep[]; answer: number | null; unit: string; model?: { expr: string; vars: { sym: string; value: number; meaning: string; unit: string }[] }; sensitivity: Sens[] }

const str = (v: unknown, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : typeof v === 'number' ? String(v) : '')
const fmt = (n: number) => (Math.abs(n) >= 1e6 || (Math.abs(n) < 1e-3 && n !== 0) ? n.toExponential(3) : String(Number(n.toPrecision(5))))

// Steps may use earlier results as s1, s2, ... (the result of step 1, 2, ...). A step is verified only if its expression evaluates to its stated result
// and every earlier result it uses was itself verified.
// Replaces s1, s2, ... with the parenthesised result pick(k) returns; a null pick marks the step unusable (ok false, '0' left in).
export function substSteps(expr: string, pick: (k: number) => number | null, ok = true): { sub: string; ok: boolean } {
  if (!ok) return { sub: '', ok: false }
  let good = true
  const sub = expr.replace(/\bs(\d{1,2})\b/g, (_m, k) => { const v = pick(Number(k)); if (v === null || v === undefined) { good = false; return '0' } return `(${v})` })
  return { sub, ok: good }
}

export function verifySteps(raw: unknown): NumStep[] {
  const list = Array.isArray(raw) ? raw.slice(0, 10) : []
  const done: (NumStep | null)[] = []
  for (const x of list as any[]) {
    const text = str(x?.text, 240)
    if (!text) { done.push(null); continue }
    const result = Number(x?.result)
    const expr = str(x?.expr, 120)
    const { sub, ok } = substSteps(expr, (k) => (done[k - 1]?.verified ? done[k - 1]!.result : null), !!expr && Number.isFinite(result))
    done.push({ text, expr, result: Number.isFinite(result) ? result : 0, unit: str(x?.unit, 30), verified: ok && calcMatches(sub, result) })
  }
  return done.filter((s): s is NumStep => !!s)
}

// Substitute named values into an expression of single lowercase letters (never e), numbers and + - * / ^ ( ).
export function evalNamed(expr: string, vals: Record<string, number>): number | null {
  const names = Object.keys(vals)
  if (names.length === 0 || names.length > 8 || !names.every((n) => /^[a-df-z]$/.test(n) && Number.isFinite(vals[n]))) return null
  if (/[a-z]{2}/i.test(expr) || /[\d)][a-z]|[a-z][\d(]/i.test(expr)) return null // no implicit products
  if (!(expr.match(/[a-z]/gi) ?? []).every((l) => names.includes(l))) return null
  return evalCalc(expr.replace(/[a-df-z]/g, (l) => `(${vals[l]})`))
}

export function describeChange(sym: string, r: number): string {
  if (!Number.isFinite(r)) return ''
  if (Math.abs(r - 1) < 0.005) return `If ${sym} doubles, the result barely changes.`
  const pct = Math.round(Math.abs(r - 1) * 100)
  return r > 1 ? `If ${sym} doubles, the result grows by about ${pct}% (to ${Number(r.toPrecision(3))} times).` : `If ${sym} doubles, the result falls by about ${pct}% (to ${Number(r.toPrecision(3))} times).`
}

// "If X doubles": recomputed from the model's expression. Dropped as a whole when the expression does not reproduce the stated final answer.
export function sensitivityOf(model: unknown, answer: number | null): { model: Numerical['model']; rows: Sens[] } {
  const m: any = model
  const expr = str(m?.expr, 120)
  const vars = (Array.isArray(m?.vars) ? m.vars : []).slice(0, 8).map((v: any) => ({ sym: str(v?.sym, 2), value: Number(v?.value), meaning: str(v?.meaning, 80), unit: str(v?.unit, 30) })).filter((v: any) => v.sym && Number.isFinite(v.value))
  if (!expr || vars.length === 0 || answer === null) return { model: undefined, rows: [] }
  const vals = Object.fromEntries(vars.map((v: any) => [v.sym, v.value]))
  const base = evalNamed(expr, vals)
  if (base === null || !calcMatches(String(base), answer)) return { model: undefined, rows: [] }
  const rows: Sens[] = []
  for (const v of vars) {
    if (v.value === 0) continue
    const r2 = evalNamed(expr, { ...vals, [v.sym]: v.value * 2 })
    if (r2 === null || base === 0) continue
    const factor = r2 / base
    const text = describeChange(v.sym, factor)
    if (text) rows.push({ sym: v.sym, meaning: v.meaning, factor, text })
  }
  return { model: { expr, vars }, rows }
}

// The whole worked numerical, or undefined when nothing in it can be trusted. Unverified steps are kept but flagged (the number is not shown as checked).
export function cleanNumerical(n: unknown): Numerical | undefined {
  const x: any = n
  const problem = str(x?.problem, 500)
  const steps = verifySteps(x?.steps)
  if (!problem || steps.length < 2) return undefined
  // A final answer is shown only when the LAST step verified: an earlier step's value with the final unit would be a wrong claim.
  const last = steps[steps.length - 1]
  const lastOk = last.verified ? last : undefined
  const a = Number(x?.answer)
  const answer = lastOk ? (Number.isFinite(a) && calcMatches(String(lastOk.result), a) ? a : lastOk.result) : null
  const { model, rows } = sensitivityOf(x?.model, answer)
  return { problem, steps, answer, unit: answer === null ? '' : str(x?.unit, 30) || lastOk?.unit || '', ...(model ? { model } : {}), sensitivity: rows }
}

export { fmt as formatNumber }
