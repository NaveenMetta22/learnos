import type { Figure, SchNode, SchPart, SchPath, SchType } from '../types.ts'

// A typed diagram the app draws itself from fixed symbols (never model-written markup): nodes on a 10 x 6 grid joined by typed parts.
// Neutral part names so it fits circuits, pipelines, flow networks, process charts and routes alike:
// wire (plain link), box (a labelled block), oneway (passes one direction only), switch (opens/closes, optionally steered by `ctrl`), source (pushes along the link), ctrl (a part steered by a control node).
type Sch = Extract<Figure, { kind: 'schematic' }>
export const SCH_TYPES: SchType[] = ['wire', 'box', 'oneway', 'switch', 'source', 'ctrl']
const NAME: Record<SchType, string> = { wire: 'link', box: 'box', oneway: 'one-way element', switch: 'switch', source: 'source', ctrl: 'controlled element' }
type Txt = (v: unknown, max: number) => string | null
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const inRange = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null)

// Parts in the order given are walked as one connected route: each part must start where the last one ended (links and boxes may be walked either way, a one-way element only from `from` to `to`).
export function chainNodes(parts: SchPart[], idx: number[]): string[] | null {
  if (!idx.length || new Set(idx).size !== idx.length || idx.some((i) => !Number.isInteger(i) || i < 0 || i >= parts.length)) return null
  const walk = (cur: string, k: number, seq: string[]): string[] | null => {
    if (k === idx.length) return seq
    const p = parts[idx[k]]
    for (const [a, b] of p.type === 'oneway' ? [[p.from, p.to]] : [[p.from, p.to], [p.to, p.from]]) if (a === cur) { const r = walk(b, k + 1, [...seq, b]); if (r) return r }
    return null
  }
  const p0 = parts[idx[0]]
  for (const s of p0.type === 'oneway' ? [p0.from] : [p0.from, p0.to]) { const r = walk(s, 0, [s]); if (r) return r }
  return null
}

export function cleanSchematic(o: Record<string, unknown>, txt: Txt): Omit<Sch, 'title' | 'caption'> | null {
  if (!Array.isArray(o.nodes) || o.nodes.length < 2 || o.nodes.length > 16 || !Array.isArray(o.parts) || o.parts.length < 1 || o.parts.length > 20) return null
  const nodes: SchNode[] = []
  for (const n of o.nodes) {
    const no = obj(n), id = txt(no?.id, 12), x = inRange(no?.x, 0, 10), y = inRange(no?.y, 0, 6)
    const label = no?.label === undefined || no.label === '' ? '' : txt(no.label, 24)
    if (!no || !id || x === null || y === null || label === null || nodes.some((m) => m.id === id)) return null
    nodes.push({ id, x, y, ...(label ? { label } : {}) })
  }
  const has = (id: unknown) => typeof id === 'string' && nodes.some((n) => n.id === id)
  const parts: SchPart[] = []
  for (const p of o.parts) {
    const po = obj(p), label = txt(po?.label, 24)
    if (!po || !label || !SCH_TYPES.includes(po.type as SchType) || !has(po.from) || !has(po.to) || po.from === po.to) return null
    if (po.ctrl !== undefined && po.ctrl !== null && po.ctrl !== '' && !has(po.ctrl)) return null
    parts.push({ type: po.type as SchType, from: po.from as string, to: po.to as string, ...(typeof po.ctrl === 'string' && po.ctrl ? { ctrl: po.ctrl } : {}), label })
  }
  let paths: SchPath[] | undefined
  if (o.paths !== undefined && o.paths !== null) {
    if (!Array.isArray(o.paths) || o.paths.length > 4) return null
    paths = []
    for (const p of o.paths) {
      const po = obj(p), label = txt(po?.label, 24)
      if (!po || !label || !Array.isArray(po.parts) || !chainNodes(parts, po.parts as number[])) return null
      paths.push({ label, parts: po.parts as number[] })
    }
  }
  return { kind: 'schematic', nodes, parts, ...(paths?.length ? { paths } : {}) }
}

export const schematicText = (f: Sch): string =>
  `Diagram of ${f.parts.length} parts. Parts: ${f.parts.map((p) => `${p.label} (${NAME[p.type]})`).join(', ')}.${f.nodes.some((n) => n.label) ? ` Points: ${f.nodes.filter((n) => n.label).map((n) => n.label).join(', ')}.` : ''}${f.paths?.length ? ` Routes: ${f.paths.map((p) => p.label).join(', ')}.` : ''}`

// "A -> B -> C" built from the labels of a path's parts.
export const pathAnswer = (f: Sch, path: number): string | null => {
  const p = f.paths?.[path]
  return p ? p.parts.map((i) => f.parts[i].label).join(' → ') : null
}
const steps = (s: string) => s.split(/\s*(?:→|->|=>|>)\s*/).map((x) => x.trim().toLowerCase()).filter(Boolean)
export const sameRoute = (a: string, b: string) => { const x = steps(a), y = steps(b); return x.length > 0 && x.length === y.length && x.every((t, i) => t === y[i]) }
// An option that spells a route: every step is a part label and the steps form one connected chain (labels may repeat: any matching part will do).
export function isRoute(f: Sch, option: string): boolean {
  const st = steps(option)
  if (st.length < 1) return false
  const cand = st.map((t) => f.parts.map((p, i) => (p.label.toLowerCase() === t ? i : -1)).filter((i) => i >= 0))
  if (cand.some((c) => !c.length)) return false
  const go = (k: number, pick: number[]): boolean => (k === cand.length ? !!chainNodes(f.parts, pick) : cand[k].some((i) => !pick.includes(i) && chainNodes(f.parts, [...pick, i]) !== null && go(k + 1, [...pick, i])))
  return go(0, [])
}
