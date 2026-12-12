import { useId, useMemo, useState } from 'react'
import type { Practical } from '../types.ts'
import { samplePlot, scalePlot } from '../engine/plot.ts'
import { evalWith } from '../engine/calc.ts'
import { formatNumber } from '../engine/numerical.ts'
import { unitMath } from '../engine/latex.ts'
import MathText from './MathText.tsx'

const W = 480, H = 240, PAD = { l: 56, r: 14, t: 12, b: 28 }

// A line chart of the formula's result across one variable's range; the other variables are held and can be moved with sliders.
// Ticks and gridlines sit at round values; the dot marks the question's own value of the varied input. Axis titles are HTML so units can use maths.
// Controlled mode: when `held` and `point` are given the caller owns the inputs, so no sliders or selector show and the dot sits at `point`.
export type PlotPoint = Record<string, number>
export type PlotItProps = { drill: NonNullable<Practical['drill']>; start?: PlotPoint; held?: PlotPoint; x?: string; point?: PlotPoint }
export default function PlotIt({ drill, start, held: heldProp, x: xProp, point }: PlotItProps) {
  const uid = useId()
  const names = Object.keys(drill.vars)
  const controlled = heldProp !== undefined && point !== undefined
  const [xState, setX] = useState(names[0])
  const [heldState, setHeld] = useState(start ?? {})
  const x = xProp ?? xState
  const held = heldProp ?? heldState
  const mark = point ?? start ?? {}
  const pts = useMemo(() => samplePlot(drill.expr, drill.vars, x, held), [drill, x, held])
  const sc = useMemo(() => scalePlot(pts, W, H, PAD), [pts])
  const others = names.filter((n) => n !== x)
  const xt = sc ? sc.xTicks : [], yt = sc ? sc.yTicks : []
  const cur = sc && mark[x] >= sc.xMin && mark[x] <= sc.xMax ? { x: mark[x], y: evalWith(drill.expr, { ...held, [x]: mark[x] }) } : null
  const dot = sc && cur && cur.y !== null && Number.isFinite(cur.y) && cur.y >= sc.yMin && cur.y <= sc.yMax ? { cx: sc.px(cur.x), cy: sc.py(cur.y), x: cur.x, y: cur.y } : null
  return (
    <div className="plot">
      {!controlled && names.length > 1 && (
        <div className="row">
          <label htmlFor={`${uid}-x`}>Vary</label>
          <select id={`${uid}-x`} value={x} onChange={(e) => setX(e.target.value)}>{names.map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </div>
      )}
      {sc ? (
        <>
          <div className="plot-title">result{drill.unit ? <> (<MathText text={unitMath(drill.unit)} />)</> : null}</div>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Plot of result${drill.unit ? ` (${drill.unit})` : ''} against ${x}, from ${formatNumber(sc.xMin)} to ${formatNumber(sc.xMax)}; result runs from ${formatNumber(sc.yMin)} to ${formatNumber(sc.yMax)}${dot ? `; marked point ${x} = ${formatNumber(dot.x)}, result = ${formatNumber(dot.y)}` : ''}`} width="100%">
            <g className="plot-grid" stroke="var(--line)" strokeWidth="1">
              {xt.map((t) => <line key={`x${t}`} x1={sc.px(t)} y1={PAD.t} x2={sc.px(t)} y2={H - PAD.b} />)}
              {yt.map((t) => <line key={`y${t}`} x1={PAD.l} y1={sc.py(t)} x2={W - PAD.r} y2={sc.py(t)} />)}
            </g>
            {sc.yMin < 0 && sc.yMax > 0 && <line x1={PAD.l} y1={sc.py(0)} x2={W - PAD.r} y2={sc.py(0)} stroke="currentColor" strokeWidth="1" opacity="0.5" />}
            {sc.xMin < 0 && sc.xMax > 0 && <line x1={sc.px(0)} y1={PAD.t} x2={sc.px(0)} y2={H - PAD.b} stroke="currentColor" strokeWidth="1" opacity="0.5" />}
            <line x1={PAD.l} y1={H - PAD.b} x2={W - PAD.r} y2={H - PAD.b} stroke="currentColor" strokeWidth="1" />
            <line x1={PAD.l} y1={PAD.t} x2={PAD.l} y2={H - PAD.b} stroke="currentColor" strokeWidth="1" />
            <path d={sc.path} fill="none" stroke="currentColor" strokeWidth="2" />
            {dot && (
              <g stroke="currentColor" strokeWidth="1" strokeDasharray="3 3">
                <line x1={PAD.l} y1={dot.cy} x2={dot.cx} y2={dot.cy} />
                <line x1={dot.cx} y1={dot.cy} x2={dot.cx} y2={H - PAD.b} />
                <circle cx={dot.cx} cy={dot.cy} r="4" fill="currentColor" strokeDasharray="none" />
              </g>
            )}
            <g stroke="currentColor" strokeWidth="1">
              {xt.map((t) => <line key={`xt${t}`} x1={sc.px(t)} y1={H - PAD.b} x2={sc.px(t)} y2={H - PAD.b + 4} />)}
              {yt.map((t) => <line key={`yt${t}`} x1={PAD.l - 4} y1={sc.py(t)} x2={PAD.l} y2={sc.py(t)} />)}
            </g>
            <g fontSize="11" fill="currentColor">
              {xt.map((t) => <text key={`xl${t}`} x={sc.px(t)} y={H - PAD.b + 16} textAnchor="middle">{formatNumber(t)}</text>)}
              {yt.map((t) => <text key={`yl${t}`} x={PAD.l - 7} y={sc.py(t) + 4} textAnchor="end">{formatNumber(t)}</text>)}
            </g>
          </svg>
          <div className="plot-title plot-xtitle">{x}</div>
        </>
      ) : <p className="muted">This formula has no finite values over that range.</p>}
      {!controlled && others.map((n) => {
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
