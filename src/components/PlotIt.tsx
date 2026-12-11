import { useId, useMemo, useState } from 'react'
import type { Practical } from '../types.ts'
import { samplePlot, scalePlot } from '../engine/plot.ts'

const W = 480, H = 240, PAD = { l: 56, r: 14, t: 12, b: 40 }
const fmt = (n: number) => String(Number(n.toPrecision(3)))

// A line chart of the formula's result across one variable's range; the other variables are held and can be moved with sliders.
export default function PlotIt({ drill, start }: { drill: NonNullable<Practical['drill']>; start: Record<string, number> }) {
  const uid = useId()
  const names = Object.keys(drill.vars)
  const [x, setX] = useState(names[0])
  const [held, setHeld] = useState(start)
  const pts = useMemo(() => samplePlot(drill.expr, drill.vars, x, held), [drill, x, held])
  const sc = useMemo(() => scalePlot(pts, W, H, PAD), [pts])
  const others = names.filter((n) => n !== x)
  const yl = drill.unit ? `result (${drill.unit})` : 'result'
  return (
    <div className="plot">
      {names.length > 1 && (
        <div className="row">
          <label htmlFor={`${uid}-x`}>Vary</label>
          <select id={`${uid}-x`} value={x} onChange={(e) => setX(e.target.value)}>{names.map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </div>
      )}
      {sc ? (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Line chart of ${yl} as ${x} goes from ${fmt(sc.xMin)} to ${fmt(sc.xMax)}, from ${fmt(sc.yMin)} to ${fmt(sc.yMax)}`} width="100%">
          <line x1={PAD.l} y1={H - PAD.b} x2={W - PAD.r} y2={H - PAD.b} stroke="currentColor" strokeWidth="1" />
          <line x1={PAD.l} y1={PAD.t} x2={PAD.l} y2={H - PAD.b} stroke="currentColor" strokeWidth="1" />
          <path d={sc.path} fill="none" stroke="currentColor" strokeWidth="2" />
          <g fontSize="11" fill="currentColor">
            <text x={PAD.l} y={H - PAD.b + 14} textAnchor="start">{fmt(sc.xMin)}</text>
            <text x={W - PAD.r} y={H - PAD.b + 14} textAnchor="end">{fmt(sc.xMax)}</text>
            <text x={PAD.l - 6} y={H - PAD.b} textAnchor="end">{fmt(sc.yMin)}</text>
            <text x={PAD.l - 6} y={PAD.t + 8} textAnchor="end">{fmt(sc.yMax)}</text>
            <text x={(PAD.l + W - PAD.r) / 2} y={H - 8} textAnchor="middle">{x}</text>
            <text transform={`translate(12 ${(PAD.t + H - PAD.b) / 2}) rotate(-90)`} textAnchor="middle">{yl}</text>
          </g>
        </svg>
      ) : <p className="muted">This formula has no finite values over that range.</p>}
      {others.map((n) => {
        const r = drill.vars[n]
        return (
          <div className="row" key={n}>
            <label htmlFor={`${uid}-${n}`}>{n} = {held[n]}</label>
            <input id={`${uid}-${n}`} type="range" min={r.min} max={r.max} step={r.step} value={held[n]} onChange={(e) => setHeld({ ...held, [n]: Number(e.target.value) })} />
          </div>
        )
      })}
    </div>
  )
}
