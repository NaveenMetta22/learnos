// Turns the planner's raw concept list into a safe course outline. Pure code, no model, any subject:
// repairs prerequisites, merges duplicates, keeps research extras last, files the learner's own syllabus topics under their modules,
// and guarantees that every concept except the first needs something earlier (so nothing is ever open by accident).
import { overlap, splitTopics, type TopicItem } from '../src/engine/topics.ts'

export interface Motive { from: string; limit: string }
export type Visual = 'curve' | 'waveform' | 'schematic'
export interface PlanConcept {
  id: string
  title: string
  oneLine: string
  term?: string
  prereqs: string[]
  motive?: Motive
  extra?: boolean
  was?: string
  visual?: Visual
  [k: string]: unknown
}

export const MAX_CONCEPTS = 64
const VISUALS = ['curve', 'waveform', 'schematic']
const STOP = new Set(['and', 'of', 'the', 'in', 'to', 'a', 'an', 'for', 'with', 'on', 'at', 'by', 'from', 'is', 'are', 'how', 'what', 'its', 'as', 'or'])

const sing = (w: string) => (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') ? w.slice(0, -1) : w)
const keyWords = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).map(sing)
export const normTitle = (s: string) => keyWords(s).join(' ')

// Research extras (history, state of the art, future, open questions): a title pattern is only a fallback for a model that forgot the flag.
const EXTRA = /^(?:the\s+)?(?:history|origins?|state of the art|current state|present day|future|open (?:problems|questions)|research (?:frontier|frontiers|directions)|where (?:the field|it) (?:stands|is going))\b|\b(?:history of|state of the art|future of|future directions|open problems|open questions|research frontiers?)\b/i
export const looksExtra = (title: string) => EXTRA.test(title.trim())

const cleanMotive = (m: any, earlier: Set<string>): Motive | undefined => {
  if (!m || typeof m !== 'object' || typeof m.from !== 'string' || typeof m.limit !== 'string') return undefined
  const limit = m.limit.replace(/\s+/g, ' ').trim().slice(0, 160)
  return limit && earlier.has(m.from) ? { from: m.from, limit } : undefined
}

// 1. Merge concepts that are the same idea (same normalised title, or the same term); the first keeps its place, prerequisites are remapped.
export function mergeDuplicates(list: PlanConcept[]): PlanConcept[] {
  const byTitle = new Map<string, PlanConcept>()
  const byTerm = new Map<string, PlanConcept>()
  const remap = new Map<string, string>()
  const out: PlanConcept[] = []
  for (const c of list) {
    const t = normTitle(c.title), k = c.term ? normTitle(c.term) : ''
    const same = (t && byTitle.get(t)) || (k && byTerm.get(k)) || undefined
    if (same) {
      remap.set(c.id, same.id)
      same.prereqs = [...new Set([...same.prereqs, ...c.prereqs])]
      if (c.extra === false) same.extra = false
      same.was ??= c.was
      continue
    }
    if (t) byTitle.set(t, c)
    if (k) byTerm.set(k, c)
    out.push(c)
  }
  if (remap.size === 0) return out
  const res = (id: string) => { let x = id, n = 0; while (remap.has(x) && n++ < 10) x = remap.get(x)!; return x }
  for (const c of out) {
    c.prereqs = [...new Set(c.prereqs.map(res))].filter((p) => p !== c.id)
    if (c.motive) c.motive = { ...c.motive, from: res(c.motive.from) }
  }
  return out
}

// 2. Prerequisites may only point at EARLIER concepts that exist.
export function cleanPrereqs(list: PlanConcept[]): PlanConcept[] {
  const seen = new Set<string>()
  for (const c of list) {
    c.prereqs = [...new Set(c.prereqs.filter((p) => seen.has(p)))]
    const m = cleanMotive(c.motive, seen)
    if (m) { c.motive = m; if (!c.prereqs.includes(m.from)) c.prereqs.push(m.from) } else delete c.motive
    seen.add(c.id)
  }
  return list
}

// 3. Stable topological order: a concept comes after all its prerequisites; ties keep the model's order.
export function topoSort(list: PlanConcept[]): PlanConcept[] {
  const ids = new Set(list.map((c) => c.id))
  const placed = new Set<string>()
  const out: PlanConcept[] = []
  let rest = list
  while (rest.length) {
    const next: PlanConcept[] = []
    let moved = false
    for (const c of rest) {
      if (c.prereqs.every((p) => placed.has(p) || !ids.has(p))) { out.push(c); placed.add(c.id); moved = true } else next.push(c)
    }
    if (!moved) { out.push(...next); break } // a cycle: keep order, cleanPrereqs will cut the back edges
    rest = next
  }
  return out
}

// 4. Research extras go after every syllabus concept.
export function extrasLast(list: PlanConcept[]): PlanConcept[] {
  const main = list.filter((c) => !c.extra)
  const tail = list.filter((c) => c.extra)
  return tail.length ? [...main, ...tail] : list
}

// 5. Every concept but the first needs an earlier one: the previous concept of its module, else the previous concept.
export function chainOpen(list: PlanConcept[], mod: Map<string, string> = new Map()): PlanConcept[] {
  for (let i = 1; i < list.length; i++) {
    const c = list[i]
    if (c.prereqs.length > 0) continue
    const m = mod.get(c.id)
    let prev: PlanConcept | undefined
    if (m) for (let j = i - 1; j >= 0; j--) if (mod.get(list[j].id) === m) { prev = list[j]; break }
    c.prereqs = [(prev ?? list[i - 1]).id]
  }
  return list
}

// A title that joins three or more items ("A, B and C") is several concepts in one.
export const joinedParts = (title: string): string[] => {
  const parts = title.split(/\s*(?:,|;|&|\band\b)\s*/i).map((p) => p.trim()).filter(Boolean)
  return parts.length >= 3 && parts.every((p) => p.length >= 3 && p.split(/\s+/).length <= 5) ? parts : []
}
export const isJoined = (title: string) => joinedParts(title).length >= 3

// Splits joined titles into a chain of concepts (the learner's own listed wording is never split).
export function splitJoined(list: PlanConcept[], listed: string[] = []): PlanConcept[] {
  const used = new Set(list.map((c) => c.id))
  const out: PlanConcept[] = []
  const last = new Map<string, string>() // original id -> id of its last part
  for (const c of list) {
    const parts = joinedParts(c.title)
    const own = listed.some((t) => normTitle(t) === normTitle(c.title))
    c.prereqs = c.prereqs.map((p) => last.get(p) ?? p)
    if (!parts.length || own || list.length + parts.length > MAX_CONCEPTS) { out.push(c); continue }
    let prev = ''
    parts.forEach((p, i) => {
      let id = i === 0 ? c.id : `${c.id}s${i}`
      while (i > 0 && used.has(id)) id += 'x'
      used.add(id)
      out.push({ ...c, id, title: p[0].toUpperCase() + p.slice(1), term: i === 0 ? c.term : undefined, was: i === 0 ? c.was : undefined, oneLine: i === 0 ? c.oneLine : `Part of: ${c.title}`.slice(0, 200), prereqs: i === 0 ? c.prereqs : [prev], motive: i === 0 ? c.motive : undefined })
      prev = id
    })
    last.set(c.id, prev)
  }
  return out
}

const covers = (c: PlanConcept, topic: string) => Math.max(overlap(topic, c.title), c.term ? overlap(topic, c.term) : 0)
function bestFor(topic: string, list: PlanConcept[], min = 0.75): PlanConcept | undefined {
  let best: PlanConcept | undefined, bs = 0
  for (const c of list) { const s = covers(c, topic); if (s > bs) { bs = s; best = c } }
  return bs >= min ? best : undefined
}
// How much of the topic's words a concept's title, term or one-liner contains.
const contained = (topic: string, c: PlanConcept) => {
  const w = keyWords(topic)
  if (!w.length) return 0
  const have = new Set(keyWords(`${c.title} ${c.term ?? ''} ${c.oneLine}`))
  return w.filter((x) => have.has(x)).length / w.length
}

// 6. The learner's own syllabus: every topic the plan skipped goes INSIDE its module, after its siblings, needing the one before it.
export function fileTopics(list: PlanConcept[], items: TopicItem[], mod: Map<string, string>): PlanConcept[] {
  if (!items.length) return list
  const out = [...list]
  const itemConcept = new Map<number, string>() // item index -> concept id
  const root = (i: number) => { let x = i; while (items[x].parent !== undefined) x = items[x].parent!; return x }
  const ids = new Set(out.map((c) => c.id))
  let n = 0
  const newId = () => { let id: string; do id = `l${n++}`; while (ids.has(id)); ids.add(id); return id }
  const syllabusEnd = () => { let k = out.length; while (k > 0 && out[k - 1].extra) k--; return k }
  items.forEach((it, i) => {
    const r = root(i)
    const found = bestFor(it.title, out)
    if (found) { itemConcept.set(i, found.id); if (!mod.has(found.id)) mod.set(found.id, `m${r}`); return }
    if (out.length >= MAX_CONCEPTS) return
    // right behind the previous listed topic (its sibling, or its module's opening concept for a first child)
    const anchorId = i > 0 ? itemConcept.get(i - 1) : undefined
    let at: number
    if (anchorId) at = out.findIndex((c) => c.id === anchorId) + 1
    else {
      let bi = -1, bs = 0.3
      out.forEach((c, k) => { if (c.extra) return; const s = Math.max(contained(it.title, c), covers(c, it.title)); if (s > bs) { bs = s; bi = k } })
      at = bi >= 0 ? bi + 1 : syllabusEnd()
    }
    while (at > 0 && out[at - 1]?.extra && !out.slice(at).some((c) => !c.extra)) at-- // never behind the research extras
    const prev = out[at - 1]
    const c: PlanConcept = { id: newId(), title: it.title, oneLine: 'From your list', prereqs: prev ? [prev.id] : [] }
    out.splice(at, 0, c)
    mod.set(c.id, `m${r}`)
    itemConcept.set(i, c.id)
  })
  return out
}
export interface FinishOpts { items?: TopicItem[]; listed?: string[]; depth?: string }

// The whole pipeline, in the order that keeps each step's guarantee.
// Model text is shown as plain text: strip control and text-direction characters, and cap the length.
const plain = (s: string, max: number) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').slice(0, max)
const APP_OWNED = ['cleared', 'passed', 'keyId', 'evidence', 'done', 'mastery']
export function finishOutline(raw: unknown[], o: FinishOpts = {}): PlanConcept[] {
  const listed = o.listed ?? o.items?.map((i) => i.title) ?? []
  const clientId = (v: unknown, i: number) => (typeof v === 'string' || typeof v === 'number' ? plain(String(v), 80).replace(/[^A-Za-z0-9_-]/g, '') : '') || `c${i + 1}` // the client strips every other character from ids, so "1.1" and "11" would collide there
  const seen = new Set<string>()
  const rawIds = new Set(raw.map((c: any, i) => (c && typeof c === 'object' ? clientId(c.id, i) : '')))
  const uniq = (id: string, i: number) => { let u = id, n = i + 1; while (seen.has(u) || (u !== id && rawIds.has(u))) u = `${id}-${n++}`; seen.add(u); return u } // a repeated id would share progress and can turn a prereq into a self-loop
  let list: PlanConcept[] = raw
    .filter((c: any) => c && typeof c === 'object' && typeof c.title === 'string' && plain(c.title, 200).trim())
    .map((c: any, i): PlanConcept => {
      const motive = c.motive && typeof c.motive === 'object' ? { from: String(c.motive.from ?? ''), limit: String(c.motive.limit ?? '') } : undefined
      const own = listed.some((t) => overlap(t, c.title) >= 0.75)
      const extra = c.extra === true ? true : c.extra === false ? false : o.depth === 'ultra' && !own && looksExtra(c.title)
      const { motive: _m, extra: _e, visual: _v, stage: _s, ...rest } = c
      for (const k of APP_OWNED) delete rest[k]
      const stage = typeof c.stage === 'string' ? c.stage.replace(/\s+/g, ' ').trim().slice(0, 60) : ''
      return {
        ...rest,
        id: uniq(clientId(c.id, i), i),
        title: plain(c.title.trim(), 200).trim(),
        oneLine: typeof c.oneLine === 'string' ? plain(c.oneLine, 400) : '',
        prereqs: Array.isArray(c.prereqs) ? c.prereqs.filter((p: unknown) => typeof p === 'string' || typeof p === 'number').map(String) : [],
        ...(typeof c.term === 'string' && c.term.trim() ? { term: plain(c.term.trim(), 120) } : {}),
        ...(motive ? { motive } : {}),
        ...(extra ? { extra: true } : {}),
        ...(stage ? { stage } : {}),
        ...(VISUALS.includes(c.visual) ? { visual: c.visual as Visual } : {}),
      }
    })
  const mod = new Map<string, string>()
  list = mergeDuplicates(list)
  list = splitJoined(list, listed)
  list = fileTopics(list, o.items ?? [], mod)
  list = extrasLast(list)
  list = cleanPrereqs(list)
  list = topoSort(list)
  list = cleanPrereqs(list)
  list = chainOpen(list, mod)
  // No stage names from the planner: the learner's own modules become the stages (named by each module's heading).
  if (o.items?.length && !list.some((c) => c.stage)) {
    const root = (i: number) => { let x = i; while (o.items![x].parent !== undefined) x = o.items![x].parent!; return x }
    const name = new Map([...mod].map(([id, m]) => [id, o.items![Number(m.slice(1))] ? o.items![root(Number(m.slice(1)))].title.trim().slice(0, 60) : '']))
    let last = ''
    list = list.map((c) => { last = name.get(c.id) || last; return last && !c.extra ? { ...c, stage: last } : c })
  }
  return list.slice(0, MAX_CONCEPTS)
}

// Saved courses: the same guarantees, used only when the learner rebuilds the course.
export function repairOutline<T extends { id: string; title: string; oneLine: string; prereqs: string[] }>(concepts: T[]): T[] {
  const byId = new Map(concepts.map((c) => [c.id, c]))
  const fixed = chainOpen(cleanPrereqs(concepts.map((c) => ({ ...c, prereqs: [...c.prereqs] })) as unknown as PlanConcept[]))
  return fixed.map((c) => ({ ...byId.get(c.id)!, prereqs: c.prereqs }))
}

// ---- coverage against researched course modules ----
export interface ResearchModule { name: string; outcome: string }
export function parseModules(text: string): ResearchModule[] {
  return text.split('\n').map((l) => l.match(/^MODULE:\s*([^|]+?)\s*(?:\|\s*(.*))?$/i)).filter((m): m is RegExpMatchArray => !!m).map((m) => ({ name: m[1].trim(), outcome: (m[2] ?? '').trim() }))
}
// A researched module counts as covered when some concept holds at least half of its key words, or most of its name's.
export function uncoveredModules(mods: ResearchModule[], list: PlanConcept[]): ResearchModule[] {
  return mods.filter((m) => {
    const all = [...new Set(keyWords(`${m.name} ${m.outcome}`))]
    const name = [...new Set(keyWords(m.name))]
    if (!all.length) return false
    return !list.some((c) => {
      const have = new Set(keyWords(`${c.title} ${c.term ?? ''} ${c.oneLine}`))
      const hit = (w: string[]) => w.filter((x) => have.has(x)).length / Math.max(1, w.length)
      return hit(all) >= 0.5 || (name.length > 0 && hit(name) >= 0.75)
    })
  })
}
export const fallbackQuery = (topic: string) => `${topic} syllabus pdf learning outcomes`

// One cheap call, only when something is missing. `call` is the COMPARE path: (outlineText, existing) => its JSON reply.
export async function fillFromResearch(list: PlanConcept[], researchText: string, call: (outline: string, existing: { id: string; title: string }[]) => Promise<any>): Promise<{ list: PlanConcept[]; called: boolean }> {
  const missing = uncoveredModules(parseModules(researchText), list).slice(0, 12)
  if (!missing.length) return { list, called: false }
  const reply = await call(missing.map((m) => `${m.name}${m.outcome ? ': ' + m.outcome : ''}`).join('\n'), list.map((c) => ({ id: c.id, title: c.title })))
  const add: any[] = Array.isArray(reply?.missing) ? reply.missing : []
  const out = [...list]
  const ids = new Set(out.map((c) => c.id))
  let n = 0
  for (const a of add.slice(0, 12)) {
    const title = typeof a?.title === 'string' ? a.title.trim().slice(0, 80) : ''
    if (!title || out.length >= MAX_CONCEPTS || bestFor(title, out)) continue
    let id: string; do id = `r${n++}`; while (ids.has(id))
    ids.add(id)
    const afterIdx = out.findIndex((c) => c.id === a.after)
    let at = afterIdx >= 0 ? afterIdx + 1 : out.length
    while (at > 0 && out[at - 1]?.extra && !out.slice(at).some((c) => !c.extra)) at-- // never behind the research extras
    out.splice(at, 0, {
      id, title,
      oneLine: typeof a.oneLine === 'string' ? a.oneLine.slice(0, 200) : '',
      ...(typeof a.term === 'string' && a.term.trim() ? { term: a.term.trim().slice(0, 80) } : {}),
      prereqs: [...new Set([...(Array.isArray(a.prereqs) ? a.prereqs.filter((p: unknown) => typeof p === 'string') : []), ...(out[at - 1] ? [out[at - 1].id] : [])])],
    })
  }
  return { list: out, called: true }
}

// Rebuild course on a saved plan: drops "From your list" concepts that are really context lines (course title, institution, level; never one the learner opened),
// then gives every concept after the first an earlier prerequisite.
export function repairCourse<T extends { id: string; title: string; oneLine: string; prereqs: string[] }>(concepts: T[], courseTitle: string, keep: Set<string> = new Set()): T[] {
  const listed = concepts.filter((c) => c.oneLine === 'From your list' && !keep.has(c.id))
  const context = new Set(listed.length ? splitTopics(['Pad topic alpha', 'Pad topic beta', 'Pad topic gamma', ...listed.map((c) => c.title)].join('\n'), courseTitle).context : [])
  const gone = new Set(listed.filter((c) => context.has(c.title)).map((c) => c.id))
  const kept = concepts.filter((c) => !gone.has(c.id)).map((c) => ({ ...c, prereqs: c.prereqs.filter((p) => !gone.has(p)) }))
  return repairOutline(kept)
}
