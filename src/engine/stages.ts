import type { CourseStage, Evidence } from '../types.ts'
import { DEFAULT_CONFIG, conceptCleared, type DepthConfig } from './depth.ts'
import { hasClearedFlag } from './complete.ts'

// Splits a course into small stages: pure, subject-neutral, no model call.
export interface StageIn { id: string; title: string; extra?: boolean; stage?: string }

const MAX_SINGLE = 8 // a course this short is one stage and shows no stage chrome
const MIN = 4
const MAX = 8
const TARGET = 6
const HARD_MAX = 10
export const EXTRAS_TITLE = 'Going further'
const STOP = new Set('a an and are as at be by for from in into is it of on or the their this to with how what why when your you using use via vs about'.split(' '))
const sing = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)
const words = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).map(sing)

// Share of key words two titles have in common (0 = unrelated, 1 = same).
const likeness = (a: string, b: string) => {
  const x = new Set(words(a)), y = new Set(words(b))
  if (!x.size || !y.size) return 0
  let n = 0
  for (const w of x) if (y.has(w)) n++
  return n / (x.size + y.size - n)
}

// Consecutive chunks of MIN..MAX (target 6), cut where neighbouring titles share the fewest words.
export function chunkSizes(titles: string[]): number[] {
  const m = titles.length
  if (m <= MAX) return [m]
  const best: number[] = Array(m + 1).fill(Infinity)
  const from: number[] = Array(m + 1).fill(0)
  best[0] = 0
  for (let j = MIN; j <= m; j++) {
    for (let s = MIN; s <= MAX && s <= j; s++) {
      if (best[j - s] === Infinity) continue
      const cut = j < m ? likeness(titles[j - 1], titles[j]) : 0
      const c = best[j - s] + cut + 0.04 * Math.abs(s - TARGET)
      if (c < best[j]) { best[j] = c; from[j] = s }
    }
  }
  const out: number[] = []
  for (let j = m; j > 0; j -= from[j]) out.unshift(from[j])
  return out
}

// A short plain name from the words most of the chunk's titles share; empty when nothing sensible.
export function nameFrom(titles: string[]): string {
  const count = new Map<string, number>()
  for (const t of titles) for (const w of new Set(words(t))) count.set(w, (count.get(w) ?? 0) + 1)
  const top = [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([w]) => w)
  if (!top.length) return ''
  const first = titles.map((t) => t.split(/\s+/).find((x) => sing(x.toLowerCase().replace(/[^a-z0-9]/g, '')) === top[0])).find(Boolean)
  const s = top.length === 2 ? `${top[0]} and ${top[1]}` : (first ?? top[0]).replace(/[^A-Za-z0-9-]/g, '') || top[0]
  return s[0].toUpperCase() + s.slice(1)
}

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 60) : '')

interface Run { title: string; ids: string[] }

// Merge size-1 runs into a neighbour, split runs above HARD_MAX.
function normalise(runs: Run[], keep?: Run): Run[] {
  let r = runs.map((x) => ({ ...x, ids: [...x.ids] }))
  for (let i = 0; i < r.length && r.length > 1;) {
    if (r[i].ids.length === 1 && r[i] !== keep) {
      const j = i > 0 ? i - 1 : 1
      if (j < i) r[j].ids.push(...r[i].ids); else r[j].ids.unshift(...r[i].ids)
      r.splice(i, 1)
      i = Math.max(0, i - 1)
    } else i++
  }
  const out: Run[] = []
  for (const x of r) {
    if (x.ids.length <= HARD_MAX) { out.push(x); continue }
    const parts = Math.ceil(x.ids.length / MAX)
    const size = Math.ceil(x.ids.length / parts)
    for (let p = 0; p < parts; p++) out.push({ title: p === 0 ? x.title : `${x.title.replace(/ \(continued\)$/, '')} (continued)`, ids: x.ids.slice(p * size, (p + 1) * size) })
  }
  return out
}

export function buildStages(concepts: StageIn[]): CourseStage[] {
  if (!concepts.length) return []
  const finish = (runs: Run[]): CourseStage[] => runs.map((r, i) => ({ id: `s${i + 1}`, title: r.title, conceptIds: r.ids }))
  if (concepts.length <= MAX_SINGLE) return finish([{ title: '', ids: concepts.map((c) => c.id) }])
  let end = concepts.length
  while (end > 0 && concepts[end - 1].extra) end--
  const main = concepts.slice(0, end), extras = concepts.slice(end)
  let runs: Run[] = []
  if (main.some((c) => clean(c.stage))) {
    // named by the planner: consecutive same-name concepts form a stage; a concept with no name joins the one before it
    let lead = ''
    for (const c of main) { lead = clean(c.stage); if (lead) break }
    let prev = ''
    const seen = new Set<string>()
    for (const c of main) {
      const name = clean(c.stage) || prev || lead
      if (name.toLowerCase() === prev.toLowerCase() && runs.length) runs[runs.length - 1].ids.push(c.id)
      else {
        const key = name.toLowerCase()
        const again = seen.has(key)
        seen.add(key)
        runs.push({ title: again ? `${name.replace(/ \(continued\)$/, '')} (continued)` : name, ids: [c.id] })
      }
      prev = name
    }
  } else {
    let at = 0
    for (const n of chunkSizes(main.map((c) => c.title))) {
      const slice = main.slice(at, at + n)
      at += n
      runs.push({ title: nameFrom(slice.map((c) => c.title)), ids: slice.map((c) => c.id) })
    }
  }
  const exRun: Run | undefined = extras.length ? { title: EXTRAS_TITLE, ids: extras.map((c) => c.id) } : undefined
  runs = normalise(runs)
  if (exRun) runs.push(exRun)
  return finish(runs)
}

// Stages must cover every concept once, in order; otherwise they are ignored.
function valid(stages: CourseStage[] | undefined, concepts: StageIn[]): stages is CourseStage[] {
  if (!Array.isArray(stages) || !stages.length) return false
  const flat = stages.flatMap((s) => (s && Array.isArray(s.conceptIds) ? s.conceptIds : [null]))
  return flat.length === concepts.length && flat.every((id, i) => id === concepts[i].id) && stages.every((s) => typeof s.id === 'string' && typeof s.title === 'string' && s.conceptIds.length > 0)
}

const memo = new WeakMap<object, CourseStage[]>()
// The course's stages: saved ones when they still fit, otherwise computed (memoised, never written).
export function stagesOf(course: { concepts: StageIn[]; stages?: CourseStage[] }): CourseStage[] {
  if (valid(course.stages, course.concepts)) return course.stages
  let r = memo.get(course.concepts)
  if (!r) { r = buildStages(course.concepts); memo.set(course.concepts, r) }
  return r
}

// "Stage 2 · Title", or just "Stage 2" when the stage has no useful name.
export const stageLabel = (i: number, s: CourseStage) => (s.title ? `Stage ${i + 1} · ${s.title}` : `Stage ${i + 1}`)

// The same "cleared" rule the gate uses.
export const isCleared = (ev: Evidence[], id: string, cfg: DepthConfig = DEFAULT_CONFIG) => hasClearedFlag(id) || conceptCleared(ev, id, cfg)
export const stageCleared = (ev: Evidence[], s: CourseStage, cfg: DepthConfig = DEFAULT_CONFIG) => s.conceptIds.filter((id) => isCleared(ev, id, cfg)).length
// First stage that still has an uncleared concept, or -1 when all are done.
export const currentStage = (stages: CourseStage[], ev: Evidence[], cfg: DepthConfig = DEFAULT_CONFIG) => stages.findIndex((s) => stageCleared(ev, s, cfg) < s.conceptIds.length)
