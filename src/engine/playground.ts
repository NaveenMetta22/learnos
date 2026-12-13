import { evalCalc, evalWith, validRanges, type VarRange } from './calc.ts'
import { consistent } from './texcalc.ts'
import { substSteps, type NumStep } from './numerical.ts'
import type { Practical } from '../types.ts'

// Interactive formula playground. Every number comes from evalWith/evalCalc (the app's own parser, no eval); nothing is taken from the AI as a result.
export interface PlayParam { sym: string; min: number; max: number; step: number; start: number; unit: string; meaning: string }
export interface PlayModel { expr: string; params: PlayParam[] }
export const SLIDER_STEPS = 200
const MAX_PARAMS = 6

const snap = (v: number, r: VarRange) => Number((r.min + Math.round((v - r.min) / r.step) * r.step).toPrecision(6))

// Either a model, or the short reason none can be built (shown to the learner as a muted note).
export function modelOrReason(p: Practical): { model: PlayModel } | { reason: string } {
  const d = p.drill
  const nm = p.numerical?.steps.length && p.numerical.steps.every((s) => s.verified) && p.numerical.answer !== null ? p.numerical.model : undefined
  let expr: string, ranges: Record<string, VarRange>
  if (d) { expr = d.expr; ranges = d.vars }
  else if (nm) {
    expr = nm.expr; ranges = {}
    for (const v of nm.vars) {
      if (!Number.isFinite(v.value) || v.value === 0) return { reason: 'a starting value is zero, so there is no sensible range to move it in' }
      const a = v.value / 10, b = v.value * 10, min = Math.min(a, b)
      ranges[v.sym] = { min, max: Math.max(a, b), step: Math.abs(b - a) / 200 }
    }
  } else return { reason: 'the lesson gives no practice values to change' }
  const syms = Object.keys(ranges)
  if (syms.length > MAX_PARAMS) return { reason: 'it has too many inputs to show at once' }
  if (!validRanges(ranges)) return { reason: 'its inputs have no safe range of values' }
  if (p.latex && consistent(p.latex, expr, ranges) === 'disagree') return { reason: 'the practice version does not match the formula shown' }
  const params: PlayParam[] = syms.map((sym) => {
    const r = ranges[sym], mv = nm?.vars.find((v) => v.sym === sym)
    const start = mv && mv.value >= r.min && mv.value <= r.max ? mv.value : snap((r.min + r.max) / 2, r)
    const s = p.symbols.find((x) => x.sym === sym)
    return { sym, ...r, start, unit: d?.units?.[sym] ?? s?.unit ?? mv?.unit ?? '', meaning: s?.meaning ?? mv?.meaning ?? '' }
  })
  const model = { expr, params }
  return evaluate(model, startValues(model)) === null ? { reason: 'it is not defined at the starting values' } : { model }
}

export function buildModel(p: Practical): PlayModel | null {
  const r = modelOrReason(p)
  return 'model' in r ? r.model : null
}

export const startValues = (m: PlayModel): Record<string, number> => Object.fromEntries(m.params.map((q) => [q.sym, q.start]))

export function evaluate(m: PlayModel, values: Record<string, number>): number | null {
  const y = evalWith(m.expr, values)
  return y !== null && Number.isFinite(y) ? y : null
}

const logScale = (q: PlayParam) => q.min > 0 && q.max / q.min >= 100
const param = (m: PlayModel, sym: string) => m.params.find((q) => q.sym === sym)

export function sliderToValue(m: PlayModel, sym: string, pos: number): number {
  const q = param(m, sym)
  if (!q) return NaN
  const t = Math.min(1, Math.max(0, pos / SLIDER_STEPS))
  if (t === 0) return q.min
  if (t === 1) return q.max
  return logScale(q) ? q.min * (q.max / q.min) ** t : q.min + (q.max - q.min) * t
}
export function valueToSlider(m: PlayModel, sym: string, value: number): number {
  const q = param(m, sym)
  if (!q) return NaN
  const v = Math.min(q.max, Math.max(q.min, value))
  const t = logScale(q) ? Math.log(v / q.min) / Math.log(q.max / q.min) : (v - q.min) / (q.max - q.min)
  return Math.min(SLIDER_STEPS, Math.max(0, t * SLIDER_STEPS))
}

export function plotSeries(m: PlayModel, values: Record<string, number>, xSym: string, n = 50): { x: number; y: number }[] {
  const q = param(m, xSym)
  const k = Math.min(200, Math.floor(n))
  if (!q || !(k >= 2)) return []
  const out: { x: number; y: number }[] = []
  for (let i = 0; i < k; i++) {
    const x = i === k - 1 ? q.max : q.min + ((q.max - q.min) * i) / (k - 1)
    const y = evaluate(m, { ...values, [xSym]: x })
    if (y !== null) out.push({ x, y })
  }
  return out
}

export interface PropRow { step: number; before: number; after: number; deltaPct: number }
// Scale step k's result (0-based) by 1+factor and rerun later steps with the verifySteps substitution. 'not reused later' when no later step uses it.
export function propagate(steps: NumStep[], answer: number | null, k: number, factor: number): { rows: PropRow[]; final: PropRow } | 'not reused later' | null {
  if (answer === null || steps.length === 0 || !steps.every((s) => s.verified) || !Number.isInteger(k) || k < 0 || k >= steps.length || !Number.isFinite(factor)) return null
  // "before" is an exact recompute of the unchanged chain (not the model's rounded results), so only the changed step differs.
  const before: number[] = []
  const after: number[] = []
  const used = new Set([k])
  for (let i = 0; i < steps.length; i++) {
    const run = (vals: number[]) => { const { sub, ok } = substSteps(steps[i].expr, (j) => vals[j - 1] ?? null); return ok ? evalCalc(sub) : null }
    const b = run(before)
    if (b === null) return null
    before[i] = b
    if (i < k) { after[i] = b; continue }
    if (i === k) { after[i] = b * (1 + factor); continue }
    const v = run(after)
    if (v === null) return null
    if (steps[i].expr.match(/\bs(\d{1,2})\b/g)?.some((t) => used.has(Number(t.slice(1)) - 1))) used.add(i)
    after[i] = v
  }
  if (!used.has(steps.length - 1) || k === steps.length - 1) return 'not reused later'
  const rows: PropRow[] = []
  for (let i = k; i < steps.length; i++) {
    if (!used.has(i)) continue // only steps that depend (directly or through others) on step k
    const b = before[i]
    if (b === 0 && after[i] !== 0) return null
    rows.push({ step: i, before: b, after: after[i], deltaPct: b === 0 ? 0 : ((after[i] - b) / Math.abs(b)) * 100 })
  }
  return { rows, final: rows[rows.length - 1] }
}
