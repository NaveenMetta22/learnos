import type { Figure } from '../types.ts'
import { cleanFigure } from './figure.ts'
// What was already taught per concept (stored in db.meta as `teach:<conceptId>`). Pure: no DB access.
export type TeachFrom = 'lesson' | 'reteach' | 'another' | 'rebuild'
export type TeachVersion = { rung: number; method: string; text: string; at: number; why: string; from: TeachFrom; figures?: Figure[]; figure?: Figure | null }
export type Teach = { versions: TeachVersion[]; beliefs: string[]; breaks: string; updatedAt: number }

const FROM: TeachFrom[] = ['lesson', 'reteach', 'another', 'rebuild']
const MAX_PER_RUNG = 10
const MAX_TEXT = 30000 // stored in full: never less teaching
const SEND_TEXT = 600 // what is sent to the server as already-shown context
const figs = (x: unknown): Figure[] => (Array.isArray(x) ? x : []).slice(0, 3).map((f) => cleanFigure(f)).filter((f): f is Figure => !!f)
const empty = (): Teach => ({ versions: [], beliefs: [], breaks: '', updatedAt: 0 })
const str = (x: unknown, n: number) => (typeof x === 'string' ? x.slice(0, n) : '')

export function parseTeach(raw: unknown): Teach {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty()
  const r = raw as Record<string, unknown>
  const versions: TeachVersion[] = []
  if (Array.isArray(r.versions)) for (const v of r.versions) {
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    if (typeof o.rung !== 'number' || !Number.isFinite(o.rung) || typeof o.text !== 'string' || !o.text) continue
    const figures = figs(o.figures), figure = cleanFigure(o.figure)
    versions.push({
      ...(figures.length ? { figures } : {}), ...(figure ? { figure } : {}),
      rung: o.rung, method: str(o.method, 60), text: o.text.slice(0, MAX_TEXT),
      at: typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : 0, why: str(o.why, 200),
      from: FROM.includes(o.from as TeachFrom) ? (o.from as TeachFrom) : 'lesson',
    })
  }
  return {
    versions,
    beliefs: Array.isArray(r.beliefs) ? r.beliefs.filter((b): b is string => typeof b === 'string').slice(0, 3).map((b) => b.slice(0, 140)) : [],
    breaks: str(r.breaks, 160),
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : 0,
  }
}

export function addVersion(t: Teach, v: TeachVersion): Teach {
  const text = v.text.slice(0, MAX_TEXT)
  if (!text) return t
  const dup = t.versions.find((x) => x.rung === v.rung && x.text === text)
  if (dup) { // a legacy copy stored without figures gets them now
    if (dup.figures?.length || dup.figure || !(v.figures?.length || v.figure)) return t
    return { ...t, versions: t.versions.map((x) => (x === dup ? { ...x, figures: v.figures?.slice(0, 3), figure: v.figure } : x)) }
  }
  const versions = [...t.versions, { ...v, text, figures: v.figures?.slice(0, 3) }]
  const same = versions.filter((x) => x.rung === v.rung)
  const drop = same.slice(0, Math.max(0, same.length - MAX_PER_RUNG)) // oldest first
  return { ...t, versions: versions.filter((x) => !drop.includes(x)), updatedAt: v.at }
}

const ofRung = (t: Teach, rung?: number) => (rung === undefined ? t.versions : t.versions.filter((v) => v.rung === rung))
const newestFirst = (t: Teach, rung?: number) => ofRung(t, rung).map((v, i) => ({ v, i })).sort((a, b) => b.v.at - a.v.at || b.i - a.i).map((x) => x.v)

export const usedMethods = (t: Teach, rung?: number): string[] => [...new Set(ofRung(t, rung).map((v) => v.method).filter(Boolean))]
export const alreadyShown = (t: Teach, rung?: number): string[] => newestFirst(t, rung).slice(0, 6).map((v) => v.text.slice(0, SEND_TEXT))
export const latest = (t: Teach, rung: number): TeachVersion | null => newestFirst(t, rung)[0] ?? null
export const earlier = (t: Teach, rung: number): TeachVersion[] => newestFirst(t, rung).slice(1)

export const setDiagnosis = (t: Teach, beliefs: string[], breaks: string): Teach => ({
  ...t, beliefs: beliefs.slice(0, 3).map((b) => b.slice(0, 140)), breaks: breaks.slice(0, 160),
})
