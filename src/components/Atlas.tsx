import { useMemo, useState } from 'react'
import type { Course } from '../types.ts'
import { levelName } from '../engine/levels.ts'

// The concept map: prerequisites flow left to right. Filled = understood, half = started, empty = not yet.
// A dashed ring means it is ready to revisit.
interface Props {
  course: Course
  tops: Map<string, number> // -2 not started, -1 started, >=0 top mastered rung
  due: Set<string>
  onOpen: (conceptId: string) => void
}

export default function Atlas({ course, tops, due, onOpen }: Props) {
  const [zoom, setZoom] = useState(1)
  const layout = useMemo(() => {
    const depth = new Map<string, number>()
    const byId = new Map(course.concepts.map((c) => [c.id, c]))
    const d = (id: string, seen: Set<string> = new Set()): number => {
      if (depth.has(id)) return depth.get(id)!
      if (seen.has(id)) return 0
      seen.add(id)
      const c = byId.get(id)
      const v = c && c.prereqs.length ? 1 + Math.max(...c.prereqs.filter((p) => byId.has(p)).map((p) => d(p, seen)), -1) : 0
      depth.set(id, v)
      return v
    }
    course.concepts.forEach((c) => d(c.id))
    const layers = new Map<number, string[]>()
    course.concepts.forEach((c) => layers.set(depth.get(c.id)!, [...(layers.get(depth.get(c.id)!) ?? []), c.id]))
    const pos = new Map<string, { x: number; y: number }>()
    const colW = 190
    const rowH = 84
    let maxRows = 1
    for (const [dep, ids] of layers) {
      maxRows = Math.max(maxRows, ids.length)
      ids.forEach((id, i) => pos.set(id, { x: 60 + dep * colW, y: 50 + i * rowH }))
    }
    return { pos, w: 120 + (Math.max(...layers.keys()) + 1) * colW, h: 60 + maxRows * rowH }
  }, [course])

  return (
    <div className="atlas">
      <div className="padtools">
        <button onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))} aria-label="Zoom out">Zoom out</button>
        <button onClick={() => setZoom((z) => Math.min(2, +(z + 0.2).toFixed(1)))} aria-label="Zoom in">Zoom in</button>
        <span className="muted small">Prerequisites flow left to right.</span>
      </div>
      <div className="atlaswrap">
        <svg width={layout.w * zoom} height={layout.h * zoom} viewBox={`0 0 ${layout.w} ${layout.h}`} role="group" aria-label="Concept map">
          {course.concepts.flatMap((c) =>
            c.prereqs.filter((p) => layout.pos.has(p)).map((p) => {
              const a = layout.pos.get(p)!
              const b = layout.pos.get(c.id)!
              return <path key={`${p}-${c.id}`} d={`M${a.x + 12},${a.y} C${a.x + 80},${a.y} ${b.x - 80},${b.y} ${b.x - 12},${b.y}`} fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
            }),
          )}
          {course.concepts.map((c) => {
            const p = layout.pos.get(c.id)!
            const t = tops.get(c.id) ?? -2
            const label = t >= 0 ? `Understood to ${levelName(t)}` : t === -1 ? 'Started' : 'Not yet'
            return (
              <g key={c.id} role="button" tabIndex={0} aria-label={`${c.title}. ${label}${due.has(c.id) ? '. Ready to revisit' : ''}`} className="anode" onClick={() => onOpen(c.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onOpen(c.id)}>
                {due.has(c.id) && <circle cx={p.x} cy={p.y} r="17" fill="none" stroke="currentColor" strokeDasharray="3 3" />}
                <circle cx={p.x} cy={p.y} r="11" fill="var(--paper)" stroke="currentColor" strokeWidth="1.6" />
                {t >= 0 && <circle cx={p.x} cy={p.y} r="11" fill="currentColor" />}
                {t === -1 && <path d={`M${p.x},${p.y - 11} A11,11 0 0 0 ${p.x},${p.y + 11} Z`} fill="currentColor" />}
                <text x={p.x} y={p.y + 30} textAnchor="middle" fontSize="12" fill="currentColor">
                  {c.title.length > 26 ? c.title.slice(0, 25) + '…' : c.title}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}
