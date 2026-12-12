import type { ReactNode } from 'react'
import type { Figure, SchPart } from '../types.ts'
import { chainNodes, schematicText } from '../engine/schematic.ts'
import '../figures.css'

// Draws a typed schematic from fixed symbols on a grid. Strokes use currentColor; paths are shown as thick dashed routes with arrowheads, numbered in a key.
type Sch = Extract<Figure, { kind: 'schematic' }>
const W = 560, H = 300, GX = 48, GY = 42, OX = 40, OY = 30
const DASH = ['', '9 5', '2 5', '9 4 2 4']
const f1 = (n: number) => n.toFixed(1)

function Sym({ p, a, b }: { p: SchPart; a: [number, number]; b: [number, number] }): ReactNode {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux
  const at = (t: number, off = 0): [number, number] => [a[0] + dx * t + nx * off, a[1] + dy * t + ny * off]
  const size = Math.min(34, len * 0.5), half = size / 2 / len
  const s = at(0.5 - half), e = at(0.5 + half), m = at(0.5)
  const line = (p1: [number, number], p2: [number, number], k: string) => <line key={k} x1={f1(p1[0])} y1={f1(p1[1])} x2={f1(p2[0])} y2={f1(p2[1])} />
  const poly = (pts: [number, number][]) => pts.map((q) => `${f1(q[0])},${f1(q[1])}`).join(' ')
  const lead = [line(a, s, 'l1'), line(e, b, 'l2')]
  if (p.type === 'wire') return line(a, b, 'w')
  if (p.type === 'box' || p.type === 'ctrl') {
    const h = size / 3, c = [at(0.5 - half, h), at(0.5 + half, h), at(0.5 + half, -h), at(0.5 - half, -h)]
    return <g>{lead}<polygon points={poly(c)} fill="var(--card, none)" />{p.type === 'ctrl' && <path d={`M${f1(at(0.5 - half * 0.5, -h * 0.6)[0])} ${f1(at(0.5 - half * 0.5, -h * 0.6)[1])} L${f1(at(0.5 + half * 0.5, h * 0.6)[0])} ${f1(at(0.5 + half * 0.5, h * 0.6)[1])}`} />}</g>
  }
  if (p.type === 'oneway') {
    const t = [at(0.5 - half, size / 3), at(0.5 - half, -size / 3), at(0.5 + half, 0)]
    return <g>{lead}<polygon points={poly(t)} />{line(at(0.5 + half, size / 3), at(0.5 + half, -size / 3), 'bar')}</g>
  }
  if (p.type === 'switch') return <g>{lead}<circle cx={f1(s[0])} cy={f1(s[1])} r="2.5" /><circle cx={f1(e[0])} cy={f1(e[1])} r="2.5" />{line(s, at(0.5 + half, size / 2.2), 'blade')}</g>
  const r = Math.min(15, size / 2)
  const tip = at(0.5 + 0.3 * (r / len)), tail = at(0.5 - 0.3 * (r / len))
  return <g>{lead}<circle cx={f1(m[0])} cy={f1(m[1])} r={f1(r)} fill="var(--card, none)" />{line(tail, tip, 'dir')}<polygon points={poly([tip, at(0.5 + 0.1 * (r / len), r / 3), at(0.5 + 0.1 * (r / len), -r / 3)])} stroke="none" fill="currentColor" /></g>
}

export default function Schematic({ figure }: { figure: Sch }) {
  const pos = new Map(figure.nodes.map((n) => [n.id, [OX + n.x * GX, OY + n.y * GY] as [number, number]]))
  const deg = new Map<string, number>()
  for (const p of figure.parts) for (const id of [p.from, p.to]) deg.set(id, (deg.get(id) ?? 0) + 1)
  const desc = schematicText(figure)
  return (
    <figure className="figure schematic" role="img" aria-label={desc}>
      {figure.title && <strong style={{ display: 'block' }}>{figure.title}</strong>}
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: 560, display: 'block' }} aria-hidden="true">
        <title>{figure.title ?? 'Diagram'}</title><desc>{desc}</desc>
        <g stroke="currentColor" strokeWidth="1.6" fill="none">
          {figure.parts.map((p, i) => {
            const a = pos.get(p.from)!, b = pos.get(p.to)!, c = p.ctrl ? pos.get(p.ctrl) : undefined
            const m: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
            return (
              <g key={i} data-part={i}>
                <Sym p={p} a={a} b={b} />
                {c && <line x1={f1(c[0])} y1={f1(c[1])} x2={f1(m[0])} y2={f1(m[1])} strokeDasharray="3 3" strokeWidth="1" />}
                <text x={f1(m[0] + (Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]) ? 20 : 0))} y={f1(m[1] - (Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]) ? 0 : 22))} textAnchor="middle" fontSize="11" fill="currentColor" stroke="none">{p.label}</text>
              </g>
            )
          })}
          {figure.nodes.map((n) => { const q = pos.get(n.id)!; return (
            <g key={n.id}>
              {(deg.get(n.id) ?? 0) > 2 && <circle cx={q[0]} cy={q[1]} r="3.5" fill="currentColor" />}
              {n.label && <text x={q[0]} y={q[1] - 9} textAnchor="middle" fontSize="11" fill="currentColor" stroke="none">{n.label}</text>}
            </g>
          ) })}
          {figure.paths?.map((path, k) => {
            const seq = chainNodes(figure.parts, path.parts)
            if (!seq) return null
            const pts = seq.map((id) => pos.get(id)!)
            return (
              <g key={k} strokeWidth="3.2" strokeOpacity="0.55" strokeDasharray={DASH[k]} data-path={k}>
                <polyline points={pts.map((q) => `${f1(q[0] + 3 * k)},${f1(q[1] + 3 * k)}`).join(' ')} />
                {pts.slice(1).map((q, i) => { const p0 = pts[i], ang = Math.atan2(q[1] - p0[1], q[0] - p0[0]), mx = (p0[0] + q[0]) / 2 + 3 * k, my = (p0[1] + q[1]) / 2 + 3 * k
                  return <polygon key={i} stroke="none" fill="currentColor" strokeOpacity="1" points={`${f1(mx + 8 * Math.cos(ang))},${f1(my + 8 * Math.sin(ang))} ${f1(mx - 6 * Math.cos(ang) + 5 * Math.sin(ang))},${f1(my - 6 * Math.sin(ang) - 5 * Math.cos(ang))} ${f1(mx - 6 * Math.cos(ang) - 5 * Math.sin(ang))},${f1(my - 6 * Math.sin(ang) + 5 * Math.cos(ang))}`} /> })}
              </g>
            )
          })}
        </g>
      </svg>
      {!!figure.paths?.length && <ul className="sch-key small">{figure.paths.map((p, k) => <li key={k}><svg width="34" height="8" aria-hidden="true"><line x1="0" y1="4" x2="34" y2="4" stroke="currentColor" strokeWidth="3" strokeDasharray={DASH[k]} /></svg> {p.label}</li>)}</ul>}
      {figure.caption && <figcaption className="muted">{figure.caption}</figcaption>}
    </figure>
  )
}
