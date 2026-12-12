import type { OutlineConcept } from '../types.ts'

// OutlineConcept has no `was` / `earlier` fields yet, so they are added locally.
export type RemapConcept = OutlineConcept & { was?: string; earlier?: boolean }

export interface RemapOpts { courseId: string; isPassed: (oldId: string) => boolean; wasValid?: Set<string> }

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim()

// Keeps earned progress on a re-plan: matched fresh concepts take the old id. Never throws.
// Note: callers send at most the first 64 old concepts as `previous` to the planner; the rest can only match by title (or be kept as earlier if passed/started).
export function remapOutline(oldConcepts: RemapConcept[], freshConcepts: RemapConcept[], opts: RemapOpts): { concepts: RemapConcept[]; idMap: Record<string, string> } {
  const idMap: Record<string, string> = Object.create(null)
  try {
    const olds = (oldConcepts ?? []).filter((c) => c && typeof c.id === 'string')
    const fresh = (freshConcepts ?? []).filter((c) => c && typeof c.id === 'string')
    const oldById = new Map(olds.map((c) => [c.id, c]))
    const taken = new Set<string>() // old ids already used by a fresh concept
    const used = new Set<string>([...oldById.keys(), ...fresh.map((c) => c.id)]) // every id that must not be minted
    const titleIdx = new Map<string, string[]>()
    for (const o of olds) { const k = norm(o.title); if (k) titleIdx.set(k, [...(titleIdx.get(k) ?? []), o.id]) }
    const wasOk = (id: string) => oldById.has(id) && (!opts.wasValid || opts.wasValid.has(id))

    const finalId = new Map<string, string>() // fresh id -> final id
    let n = 1
    for (const f of fresh) {
      let id: string | undefined
      if (typeof f.was === 'string' && wasOk(f.was) && !taken.has(f.was)) id = f.was
      else {
        const k = norm(f.title)
        id = k ? titleIdx.get(k)?.find((o) => !taken.has(o)) : undefined
      }
      if (id) taken.add(id)
      else {
        const llm = f.id.includes('.') ? f.id.slice(f.id.indexOf('.') + 1) : f.id
        do id = `${opts.courseId}.r${n++}${llm}`; while (used.has(id))
        used.add(id)
      }
      if (!finalId.has(f.id)) finalId.set(f.id, id) // duplicate fresh ids: first wins
      idMap[f.id] = finalId.get(f.id)!
    }

    const out: RemapConcept[] = []
    const ids = new Set<string>()
    const tr = (x: string) => finalId.get(x)
    for (const f of fresh) {
      const id = finalId.get(f.id)!
      if (ids.has(id)) continue
      ids.add(id)
      const { was: _w, ...rest } = f
      out.push({ ...rest, id, prereqs: (f.prereqs ?? []).map((p) => tr(p) ?? ''), ...(f.links ? { links: f.links.map((l) => ({ ...l, to: tr(l.to) ?? '' })) } : {}), ...(f.motive ? { motive: { ...f.motive, from: tr(f.motive.from) ?? '' } } : {}) })
    }
    for (const o of olds) {
      if (taken.has(o.id) || ids.has(o.id) || !opts.isPassed(o.id)) continue
      ids.add(o.id)
      out.push({ ...o, earlier: true, prereqs: [...(o.prereqs ?? [])] })
    }

    // Filter references against ids that exist; drop self edges and edges that would close a cycle.
    const deps = new Map<string, Set<string>>()
    const reaches = (from: string, to: string) => {
      const seen = new Set<string>(), st = [from]
      while (st.length) { const x = st.pop()!; if (x === to) return true; if (seen.has(x)) continue; seen.add(x); st.push(...(deps.get(x) ?? [])) }
      return false
    }
    for (const c of out) {
      const keep: string[] = []
      deps.set(c.id, new Set())
      for (const p of c.prereqs) {
        if (!ids.has(p) || p === c.id || keep.includes(p) || reaches(p, c.id)) continue
        keep.push(p); deps.get(c.id)!.add(p)
      }
      c.prereqs = keep
      if (c.links) { c.links = c.links.filter((l) => ids.has(l.to) && l.to !== c.id).slice(0, 2); if (!c.links.length) delete c.links }
      if (c.motive && (!ids.has(c.motive.from) || c.motive.from === c.id)) delete c.motive
    }
    return { concepts: out, idMap }
  } catch {
    return { concepts: [], idMap }
  }
}
