import { latexToCalc, consistent } from './texcalc.ts'
import { evaluate, startValues, type PlayModel, type PlayParam } from './playground.ts'
import { lockedUntil } from './playguard.ts'
import { splitMath } from './latex.ts'
import type { Practical } from '../types.ts'

// "Try it" sliders for a formula written inside a lesson explanation or derivation. Ranges are set by the app; every result comes from evalWith.
export interface FormulaParam extends PlayParam { display: string } // sym = the calc letter the engine evaluates; display = the symbol the lesson wrote
export interface FormulaModel extends PlayModel { params: FormulaParam[]; tex: string; names: string[]; madeUp: boolean }
export interface OpenDrill { expr: string; vars: Record<string, { min: number; max: number; step: number }>; answered: boolean }

const POOL = 'abcd'
const MAX_NAMES = 4
export const MAX_PER_PART = 1
export const MAX_PER_LESSON = 3

export function inlineModel(tex: string, practical?: Practical, open?: OpenDrill[]): FormulaModel | null {
  const r = latexToCalc(tex)
  if (!r || r.names.length < 1 || r.names.length > MAX_NAMES || new Set(r.names).size !== r.names.length) return null
  const map = new Map(r.names.map((n, k) => [n, POOL[k]]))
  const expr = r.expr.replace(/[A-Za-z_$][\w$]*/g, (m) => map.get(m) ?? m)
  const known = new Map((practical?.numerical?.model?.vars ?? []).map((v) => [v.sym, v]))
  let madeUp = false
  const params: FormulaParam[] = r.names.map((n) => {
    const v = known.get(n), s = practical?.symbols.find((x) => x.sym === n)
    let min = 0.1, max = 10, start = 1
    if (v && Number.isFinite(v.value) && v.value !== 0) {
      const a = v.value / 10, b = v.value * 10
      min = Math.min(a, b); max = Math.max(a, b); start = v.value
    } else madeUp = true
    return { sym: map.get(n) as string, display: n, min, max, step: (max - min) / 200, start, unit: s?.unit || v?.unit || '', meaning: s?.meaning || v?.meaning || '' }
  })
  const model: FormulaModel = { expr, params, tex, names: r.names, madeUp }
  if (evaluate(model, startValues(model)) === null) return null
  if (open && revealsOpen(model, open)) return null
  return model
}

// True while an unanswered drill is this same formula (or has the same input names): the slider would hand over its answer.
export function revealsOpen(model: FormulaModel, drills: OpenDrill[]): boolean {
  const mine = [...model.names].sort().join(',')
  return drills.some((d) => {
    if (!lockedUntil(d.answered)) return false
    return [...Object.keys(d.vars)].sort().join(',') === mine || consistent(model.tex, d.expr, d.vars) === 'ok'
  })
}

export const displayFormulas = (text: string): string[] => splitMath(text).filter((g) => g.math && g.display).map((g) => g.s.trim())

const norm = (t: string) => t.replace(/\s+/g, '')

// Decide up front which parts get a control, so the result does not depend on render order. groups = explanation parts, then derivation steps, etc.
// Returns, per group, a map from item index to its model. Cap: 1 per item, 3 in all; an expression already offered (or listed in `skip`) is not offered twice.
export function planFormulas(groups: string[][], practical?: Practical, open?: OpenDrill[], skip: string[] = [], main?: { expr: string; vars: OpenDrill['vars'] }): Map<number, FormulaModel>[] {
  const seen = new Set(skip.map(norm))
  let total = 0
  return groups.map((items) => {
    const out = new Map<number, FormulaModel>()
    items.forEach((text, i) => {
      if (total >= MAX_PER_LESSON) return
      for (const tex of displayFormulas(text)) {
        if (seen.has(norm(tex))) continue
        const m = inlineModel(tex, practical, open)
        if (!m) continue
        if (main && consistent(tex, main.expr, main.vars) === 'ok') continue // the main playground already offers this one
        seen.add(norm(tex)); out.set(i, m); total++
        break // 1 per part
      }
    })
    return out
  })
}
