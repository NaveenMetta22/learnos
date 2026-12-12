// Completeness check: which build-up parts a SEALED lesson is missing, per rung. Pure, deterministic, never throws.
// It only reports gaps; it never rewrites or removes teaching. Subject-neutral: it looks at structure, never at subject words.
// WIRING POINT (owner): in the repair loop in api.ts, after sealing the concept, call
//   const gaps = lessonGaps(sealed); if (gaps.some(g => g.severity === 'fix')) ask the model again with gapsToRepairHints(gaps)
// and MERGE the added parts into the rung (add-only), then seal again.
import { undefinedTerms } from '../src/engine/grounded.ts'

export type GapCode = 'thin-explanation' | 'no-latex' | 'no-derivation' | 'no-assumptions' | 'no-example' | 'figure-missing' | 'figure-unreferenced' | 'undefined-term' | 'asks-before-teaching'
export interface Gap { rung: number; code: GapCode; severity: 'fix' | 'note'; hint: string }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const words = (t: string) => (t.match(/[A-Za-z0-9]+/g) ?? []).length
const FIG_REF = /\b(figures?|fig\.)\b|\b(graph|diagram|chart|plot|picture)\b[^.]{0,20}\b(above|below|shown)\b|\b(shown|drawn|seen)\s+(above|below)\b/i
const ANY_REF = /\b(figures?|graph|diagram|chart|plot|curve|picture|drawing|schematic|below|above|shown)\b/i

function rungGaps(r: any, taught: string): Gap[] {
  const out: Gap[] = []
  const n = typeof r?.rung === 'number' ? r.rung : -1
  const add = (code: GapCode, severity: Gap['severity'], hint: string) => out.push({ rung: n, code, severity, hint })
  const exp = str(r?.explanation)
  const p = r?.practical && typeof r.practical === 'object' ? r.practical : null

  if (words(exp) < (n <= 1 ? 30 : 50)) add('thin-explanation', 'fix', `Rung ${n}: the explanation is too short; add the missing parts (what it is, why it happens, how it works, what changes it) without removing anything.`)

  const first = exp.replace(/\*\*[^*]*\*\*/g, ' ').replace(/\s+/g, ' ').trim().match(/^[^.!?]*[.!?]?/)?.[0] ?? ''
  if (first.trim().endsWith('?')) add('asks-before-teaching', 'fix', `Rung ${n}: the explanation opens with a question; state the idea first, then ask.`)

  if (p) {
    const latex = str(p.latex).trim()
    if (!latex) add('no-latex', 'fix', `Rung ${n}: give the formula as KaTeX LaTeX in practical.latex.`)
    else if (latex.includes('=') && (latex.match(/[A-Za-z]/g) ?? []).length > 1 && !arr(p.derivation).length && str(p.why).trim().length < 15)
      add('no-derivation', 'fix', `Rung ${n}: derive the formula step by step, or say in "why" where it comes from (a definition or a measured law).`)
    if ((n === 4 || n === 5) && !arr(p.assumptions).length && !/\bassumes?\s*:/i.test(exp))
      add('no-assumptions', 'fix', `Rung ${n}: list the assumptions the model needs, starting "Assumes:".`)
    if ((n === 3 || n === 4) && !arr(r?.worked).length && !p.example && !p.numerical)
      add('no-example', 'fix', `Rung ${n}: add one worked numerical example with units, every step with its why.`)
  }

  const figs = arr(r?.figures).length + (r?.figure ? 1 : 0)
  if (!figs && FIG_REF.test(exp)) add('figure-missing', 'fix', `Rung ${n}: the text points to a figure that is not there; add the figure or remove the reference.`)
  if (figs && !ANY_REF.test(exp)) add('figure-unreferenced', 'note', `Rung ${n}: a figure is never mentioned; refer to it in the part it illustrates.`)

  const lacking = new Set<string>()
  for (const it of arr(r?.items)) if (it && typeof it === 'object') for (const w of undefinedTerms(it as any, taught)) lacking.add(w)
  if (lacking.size) add('undefined-term', 'fix', `Rung ${n}: define in the explanation or terms: ${[...lacking].slice(0, 5).join(', ')}.`)
  return out
}

export function lessonGaps(result: unknown): Gap[] {
  try {
    const rungs = arr((result as any)?.rungs).filter((r) => r && typeof r === 'object') as any[]
    const out: Gap[] = []
    let taught = ''
    for (const r of rungs) {
      try {
        taught += ' ' + str(r.explanation) + ' ' + arr(r.terms).map((t: any) => `${str(t?.term)} ${str(t?.plain)}`).join(' ')
        out.push(...rungGaps(r, taught))
      } catch { /* one bad rung never hides the others */ }
    }
    return out
  } catch { return [] }
}

// At most 6 short lines, 'fix' gaps first.
export function gapsToRepairHints(gaps: Gap[]): string[] {
  const list = Array.isArray(gaps) ? gaps : []
  return [...list.filter((g) => g?.severity === 'fix'), ...list.filter((g) => g?.severity !== 'fix')].map((g) => str(g?.hint)).filter(Boolean).slice(0, 6)
}
