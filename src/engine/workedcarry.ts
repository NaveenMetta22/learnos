import { propagate, type PropRow } from './playground.ts'
import { verifySteps, type NumStep } from './numerical.ts'
import type { Worked } from '../types.ts'

// Step-N carry-through for ordinary worked solutions. A step may carry expr (plain calculator syntax; s1, s2... = results of earlier steps), result and unit.
// Code recomputes each expr (verifySteps, the same check as the advanced numerical); a step whose expr disagrees loses expr, result and unit. The text stays.
type Step = Worked['steps'][number]
const s = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

export function cleanWorkedSteps(raw: unknown): Step[] {
  const base = (Array.isArray(raw) ? raw : []).slice(0, 40).map((x: any) => ({ do: s(x?.do, 600) || (typeof x === 'string' ? s(x, 600) : ''), why: s(x?.why, 600), x })).filter((r) => r.do)
  const ver = verifySteps(base.slice(0, 10).map((r) => ({ text: r.do, expr: r.x?.expr, result: typeof r.x?.result === 'string' && r.x.result.trim() === '' ? NaN : r.x?.result, unit: r.x?.unit })))
  return base.map((r, i) => {
    const v = ver[i]
    const out: Step = { do: r.do, why: r.why }
    if (v?.verified && v.expr) { out.expr = v.expr; out.result = v.result; if (v.unit) out.unit = v.unit }
    else if (r.x && typeof r.x === 'object' && (typeof r.x.expr === 'string' ? r.x.expr.trim() !== '' : r.x.expr != null)) out.unchecked = true // had a calculation the app could not confirm: text kept, shown as not checked
    return out
  })
}

export interface CarryStep extends NumStep { index: number } // index = position in the worked steps

// Steps usable for "change a value at step N". Text-only steps before the last computed step stay as inert placeholders (value 0), so s-numbers keep meaning.
// Null unless at least 2 steps are computed and the last one in the chain is computed.
export function carrySteps(w: Pick<Worked, 'steps'>): { steps: NumStep[]; computed: number[] } | null {
  const st = w.steps ?? []
  let last = -1
  st.forEach((x, i) => { if (x.expr && Number.isFinite(x.result)) last = i })
  if (last < 1) return null
  const computed: number[] = []
  const steps: NumStep[] = st.slice(0, last + 1).map((x, i) => {
    if (x.expr && Number.isFinite(x.result)) { computed.push(i); return { text: x.do, expr: x.expr, result: x.result!, unit: x.unit ?? '', verified: true } }
    return { text: x.do, expr: '0', result: 0, unit: '', verified: true }
  })
  const used = (e: string) => (e.match(/\bs(\d{1,2})\b/g) ?? []).map((t) => Number(t.slice(1)) - 1)
  if (used(steps[last].expr).some((j) => !computed.includes(j))) return null
  return computed.length >= 2 ? { steps, computed } : null
}

export type Carry = { rows: PropRow[]; final: PropRow } | 'not reused later' | null
export function carry(w: Pick<Worked, 'steps'>, k: number, factor: number): Carry {
  const c = carrySteps(w)
  if (!c || !c.computed.includes(k)) return null
  const r = propagate(c.steps, c.steps[c.steps.length - 1].result, k, factor)
  if (!r || r === 'not reused later') return r
  const rows = r.rows.filter((x) => c.computed.includes(x.step))
  return { rows, final: r.final }
}
