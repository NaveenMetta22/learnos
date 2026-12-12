import { createElement, useId, useMemo, useState, type ReactNode } from 'react'
import { parseSvg, type SvgNode } from '../engine/svg.ts'
import type { Figure as Fig, FigAxis, FigParam } from '../types.ts'
import MathText from './MathText.tsx'
import Schematic from './Schematic.tsx'
import '../figures.css'
import { breakPoints, segmentsPath } from '../engine/plot.ts'
import { figureText, figureValueAt, heldOf, linearFit, matrixTex, sampleCurve, tangentAt } from '../engine/figure.ts'
import { matchesStem, MASK_TEXT } from '../engine/playguard.ts'
import { formatNumber } from '../engine/numerical.ts'

const W = 560, H = 320, PAD = { l: 62, r: 20, t: 14, b: 48 }
const DASH = ['', '7 4', '1.5 4', '7 4 1.5 4']
const fmt = (n: number) => String(Number(n.toPrecision(3)))
const label = (a: FigAxis) => (a.unit ? `${a.label} (${a.unit})` : a.label)
const f1 = (n: number) => n.toFixed(1)

interface Win { x0: number; x1: number; y0: number; y1: number; h?: number } // h: panel height (stacked panels)
const px = (w: Win, x: number) => PAD.l + ((x - w.x0) / (w.x1 - w.x0)) * (W - PAD.l - PAD.r)
const py = (w: Win, y: number) => (w.h ?? H) - PAD.b - ((y - w.y0) / (w.y1 - w.y0)) * ((w.h ?? H) - PAD.t - PAD.b)
const PH = 170 // height of each stacked panel
const STEPPY = /\b(?:step|sign|wrap)\s*\(/ // exact switching curves: break the line at every big jump
const clampY = (w: Win, y: number) => Math.min(w.y1, Math.max(w.y0, y))

function Axes({ w, x, y, last = true }: { w: Win; x: FigAxis; y: FigAxis; last?: boolean }) {
  const ticks = [0, 1, 2, 3, 4], H = w.h ?? 320
  return (
    <g fontSize="11" fill="var(--ink)">
      <line x1={PAD.l} y1={H - PAD.b} x2={W - PAD.r} y2={H - PAD.b} stroke="var(--ink)" />
      <line x1={PAD.l} y1={PAD.t} x2={PAD.l} y2={H - PAD.b} stroke="var(--ink)" />
      {ticks.map((i) => {
        const xv = w.x0 + ((w.x1 - w.x0) * i) / 4, yv = w.y0 + ((w.y1 - w.y0) * i) / 4
        return (
          <g key={i}>
            <line x1={px(w, xv)} y1={H - PAD.b} x2={px(w, xv)} y2={H - PAD.b + 4} stroke="var(--ink)" />
            <text x={px(w, xv)} y={H - PAD.b + 16} textAnchor="middle">{fmt(xv)}</text>
            <line x1={PAD.l - 4} y1={py(w, yv)} x2={PAD.l} y2={py(w, yv)} stroke="var(--ink)" />
            <text x={PAD.l - 7} y={py(w, yv) + 4} textAnchor="end">{fmt(yv)}</text>
            {i > 0 && <line x1={PAD.l} y1={py(w, yv)} x2={W - PAD.r} y2={py(w, yv)} stroke="var(--line)" strokeWidth="0.5" />}
          </g>
        )
      })}
      {last && <text x={(PAD.l + W - PAD.r) / 2} y={H - 8} textAnchor="middle">{label(x)}</text>}
      <text transform={`translate(13 ${(PAD.t + H - PAD.b) / 2}) rotate(-90)`} textAnchor="middle">{label(y)}</text>
    </g>
  )
}

function range(vals: number[]): [number, number] {
  let lo = Math.min(...vals), hi = Math.max(...vals)
  if (!(hi > lo)) { lo -= 1; hi += 1 }
  return [lo, hi]
}

// The automatic y window of a function figure at its given values (percentiles of the sampled curves).
function autoWindow(fig: Extract<Fig, { kind: 'function' }>): [number, number] | undefined {
  const ys = fig.curves.flatMap((c) => sampleCurve(c.expr, fig.x.min, fig.x.max, undefined, heldOf(fig)).map((p) => p.y)).sort((a, b) => a - b)
  if (!ys.length) return undefined
  const [a, b] = range([ys[Math.floor(ys.length * 0.02)] ?? 0, ys[Math.ceil(ys.length * 0.98) - 1] ?? 1])
  return [a, b]
}

function FunctionPlot({ fig, uid, h, last = true, noDots, win }: { fig: Extract<Fig, { kind: 'function' }>; uid: string; h?: number; last?: boolean; noDots?: boolean; win?: [number, number] }) {
  const H = h ?? 320
  const held = heldOf(fig) // slider values (none for a fixed figure)
  const curves = fig.curves.map((c) => sampleCurve(c.expr, fig.x.min, fig.x.max, undefined, held))
  const ys = curves.flat().map((p) => p.y).sort((a, b) => a - b)
  let y0 = fig.y.min ?? win?.[0], y1 = fig.y.max ?? win?.[1] // win: the window of the starting values, so a slider visibly moves the curve
  if (y0 === undefined || y1 === undefined) {
    // No explicit window: the 2nd-98th percentile keeps exp-like curves from flattening everything else.
    const lo = ys[Math.floor(ys.length * 0.02)] ?? 0, hi = ys[Math.ceil(ys.length * 0.98) - 1] ?? 1
    const [a, b] = range([lo, hi])
    y0 ??= Math.min(a, y1 ?? a); y1 ??= Math.max(b, y0)
  }
  if (!(y1 > y0)) y1 = y0 + 1
  const w: Win = { x0: fig.x.min, x1: fig.x.max, y0, y1, h }
  const exact = fig.curves.some((c) => STEPPY.test(c.expr))
  const clip = `${uid}-clip`
  // A curve is drawn in pieces: never joined across missing samples or an asymptote (1/(x-3), tan x).
  const curvePath = (pts: { x: number; y: number }[]) => segmentsPath(breakPoints(pts, { range: y1 - y0, ...(exact ? { jumpFrac: 0.4 } : {}) }), (x) => f1(px(w, x)), (y) => f1(py(w, clampY(w, y))))
  const path = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${f1(px(w, p.x))} ${f1(py(w, clampY(w, p.y)))}`).join(' ')
  return (
    <>
      <Axes w={w} x={fig.x} y={fig.y} last={last} />
      <clipPath id={clip}><rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} /></clipPath>
      <g clipPath={`url(#${clip})`} fill="none" stroke="var(--ink)">
        {fig.marks?.map((m, i) => {
          if (m.type === 'vline') return <line key={i} x1={px(w, m.x)} y1={PAD.t} x2={px(w, m.x)} y2={H - PAD.b} stroke="var(--line)" strokeDasharray="3 3" />
          if (m.type === 'region' && m.x2 !== undefined) {
            const a = px(w, m.x), b = px(w, m.x2)
            return <g key={i}><rect x={f1(a)} y={PAD.t} width={f1(b - a)} height={H - PAD.t - PAD.b} fill="var(--ink)" fillOpacity={i % 2 ? 0.07 : 0.14} stroke="none" /><line x1={f1(a)} y1={PAD.t} x2={f1(a)} y2={H - PAD.b} stroke="var(--ink)" strokeOpacity="0.55" strokeDasharray="2 3" /><text x={f1((a + b) / 2)} y={PAD.t + 13} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--ink)" stroke="none">{m.label}</text></g>
          }
          if (m.type === 'area' && m.x2 !== undefined) {
            const seg = sampleCurve(fig.curves[0].expr, m.x, m.x2, 60, held)
            if (seg.length < 2) return null
            return <path key={i} d={`${path(seg)} L${f1(px(w, m.x2))} ${f1(py(w, clampY(w, 0)))} L${f1(px(w, m.x))} ${f1(py(w, clampY(w, 0)))} Z`} fill="var(--line)" fillOpacity="0.5" stroke="none" />
          }
          if (m.type === 'tangent') {
            const t = tangentAt(fig, m.x)
            if (!t) return null
            const d = (fig.x.max - fig.x.min) * 0.15, a = m.x - d, b = m.x + d
            return <line key={i} x1={px(w, a)} y1={py(w, t.y + t.slope * (a - m.x))} x2={px(w, b)} y2={py(w, t.y + t.slope * (b - m.x))} strokeDasharray="5 3" strokeWidth="1.2" />
          }
          return null
        })}
        {curves.map((pts, i) => pts.length > 1 && <path key={i} d={curvePath(pts)} strokeWidth="2" strokeDasharray={DASH[i]} />)}
        {fig.marks?.map((m, i) => {
          const v = m.type === 'point' && !noDots ? figureValueAt(fig, 0, m.x) : null
          return v !== null ? <circle key={i} cx={px(w, m.x)} cy={py(w, clampY(w, v))} r="3.5" fill="var(--ink)" /> : null
        })}
      </g>
      <g fontSize="11" fill="var(--ink)">
        {curves.map((pts, i) => {
          const e = pts[pts.length - 1]
          return e ? <text key={i} x={W - PAD.r - 4} y={Math.max(PAD.t + 10, py(w, clampY(w, e.y)) - 6)} textAnchor="end">{fig.curves[i].label}</text> : null
        })}
      </g>
    </>
  )
}

function DataPlot({ fig }: { fig: Extract<Fig, { kind: 'data' }> }) {
  const ys = fig.points.map((p) => p[1])
  const [y0, y1] = range(fig.chart === 'scatter' || fig.chart === 'step' || fig.chart === 'line' ? ys : [0, ...ys])
  if (fig.chart === 'scatter' || fig.chart === 'step' || fig.chart === 'line') {
    const xs = fig.points.map((p) => p[0] as number)
    const [x0, x1] = range(xs)
    const w: Win = { x0, x1, y0, y1 }
    const sorted = fig.chart === 'line' ? (fig.points as [number, number][]) : [...(fig.points as [number, number][])].sort((a, b) => a[0] - b[0]) // a line keeps the order given (it may double back)
    const fit = fig.fit ? linearFit(sorted) : null
    let d = ''
    sorted.forEach(([x, y], i) => { d += i ? (fig.chart === 'line' ? `L${f1(px(w, x))} ${f1(py(w, y))}` : `H${f1(px(w, x))}V${f1(py(w, y))}`) : `M${f1(px(w, x))} ${f1(py(w, y))}` })
    return (
      <>
        <Axes w={w} x={fig.x} y={fig.y} />
        {fig.chart === 'step' || fig.chart === 'line' ? <path d={d} fill="none" stroke="var(--ink)" strokeWidth="2" /> : sorted.map(([x, y], i) => <circle key={i} cx={px(w, x)} cy={py(w, y)} r="3" fill="var(--ink)" />)}
        {fig.chart === 'line' && sorted.map((q, i) => { const p0 = sorted[i - 1]; if (!p0 || i % Math.max(1, Math.ceil(sorted.length / 6)) !== 0) return null; const ax = (px(w, p0[0]) + px(w, q[0])) / 2, ay = (py(w, p0[1]) + py(w, q[1])) / 2, g = Math.atan2(py(w, q[1]) - py(w, p0[1]), px(w, q[0]) - px(w, p0[0])); return <polygon key={'a' + i} fill="var(--ink)" points={`${f1(ax + 7 * Math.cos(g))},${f1(ay + 7 * Math.sin(g))} ${f1(ax - 5 * Math.cos(g) + 4 * Math.sin(g))},${f1(ay - 5 * Math.sin(g) - 4 * Math.cos(g))} ${f1(ax - 5 * Math.cos(g) - 4 * Math.sin(g))},${f1(ay - 5 * Math.sin(g) + 4 * Math.cos(g))}`} /> })}
        {fit && <line x1={px(w, x0)} y1={py(w, clampY(w, fit.m * x0 + fit.c))} x2={px(w, x1)} y2={py(w, clampY(w, fit.m * x1 + fit.c))} stroke="var(--ink)" strokeDasharray="6 3" />}
        {fit && <text x={W - PAD.r - 4} y={PAD.t + 12} textAnchor="end" fontSize="11" fill="var(--ink)">{`fit: slope ${fmt(fit.m)}, intercept ${fmt(fit.c)}`}</text>}
      </>
    )
  }
  // Bars and histograms sit on categories by position; the x value is the tick label.
  const n = fig.points.length, w: Win = { x0: 0, x1: n, y0, y1 }
  const gap = fig.chart === 'bar' ? 0.15 : 0
  return (
    <>
      <g fontSize="11" fill="var(--ink)">
        <line x1={PAD.l} y1={H - PAD.b} x2={W - PAD.r} y2={H - PAD.b} stroke="var(--ink)" />
        <line x1={PAD.l} y1={PAD.t} x2={PAD.l} y2={H - PAD.b} stroke="var(--ink)" />
        {[0, 1, 2, 3, 4].map((i) => <text key={i} x={PAD.l - 7} y={py(w, y0 + ((y1 - y0) * i) / 4) + 4} textAnchor="end">{fmt(y0 + ((y1 - y0) * i) / 4)}</text>)}
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 8} textAnchor="middle">{label(fig.x)}</text>
        <text transform={`translate(13 ${(PAD.t + H - PAD.b) / 2}) rotate(-90)`} textAnchor="middle">{label(fig.y)}</text>
        {fig.points.map((p, i) => (i % Math.ceil(n / 10) === 0 ? <text key={i} x={px(w, i + 0.5)} y={H - PAD.b + 16} textAnchor="middle">{typeof p[0] === 'number' ? fmt(p[0]) : p[0]}</text> : null))}
      </g>
      {fig.points.map((p, i) => <rect key={i} x={px(w, i + gap)} y={Math.min(py(w, p[1]), py(w, 0))} width={Math.max(1, px(w, 1 - 2 * gap) - px(w, 0))} height={Math.abs(py(w, p[1]) - py(w, 0))} fill="var(--line)" stroke="var(--ink)" />)}
    </>
  )
}

const S = 220 // each vector panel is S x S
function VectorPanel({ vs, t, R, step, uid, name }: { vs: { x: number; y: number; label: string }[]; t: [[number, number], [number, number]]; R: number; step: number; uid: string; name: string }) {
  const m = 16, k = (S - 2 * m) / (2 * R)
  const P = (x: number, y: number): [number, number] => [S / 2 + (t[0][0] * x + t[0][1] * y) * k, S / 2 - (t[1][0] * x + t[1][1] * y) * k]
  const lines: ReactNode[] = []
  for (let g = -R; g <= R + 1e-9; g += step) {
    const a = P(g, -R), b = P(g, R), c = P(-R, g), d = P(R, g)
    lines.push(<line key={'v' + g} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />, <line key={'h' + g} x1={c[0]} y1={c[1]} x2={d[0]} y2={d[1]} />)
  }
  return (
    <svg viewBox={`0 0 ${S} ${S + 16}`} width="100%" style={{ maxWidth: 270 }} aria-hidden="true">
      <clipPath id={`${uid}-${name}`}><rect x="0" y="0" width={S} height={S} /></clipPath>
      <g clipPath={`url(#${uid}-${name})`} stroke="var(--line)" strokeWidth="0.6">{lines}</g>
      <rect x="0.5" y="0.5" width={S - 1} height={S - 1} fill="none" stroke="var(--line)" />
      <g stroke="var(--ink)" fill="var(--ink)" fontSize="11">
        {vs.map((v, i) => {
          const [ox, oy] = P(0, 0), [tx, ty] = P(v.x, v.y)
          const ang = Math.atan2(ty - oy, tx - ox), h = 7
          const head = `${tx},${ty} ${tx - h * Math.cos(ang - 0.4)},${ty - h * Math.sin(ang - 0.4)} ${tx - h * Math.cos(ang + 0.4)},${ty - h * Math.sin(ang + 0.4)}`
          return (
            <g key={i}>
              <line x1={ox} y1={oy} x2={tx} y2={ty} strokeWidth="1.6" strokeDasharray={DASH[i % 4]} />
              <polygon points={head} stroke="none" />
              <text x={Math.min(S - 4, Math.max(4, tx + 4))} y={Math.min(S - 4, Math.max(12, ty - 4))} stroke="none">{v.label}</text>
            </g>
          )
        })}
      </g>
      <text x={S / 2} y={S + 12} textAnchor="middle" fontSize="11" fill="var(--ink)">{name}</text>
    </svg>
  )
}

function Vectors({ fig, uid }: { fig: Extract<Fig, { kind: 'vectors' }>; uid: string }) {
  const I: [[number, number], [number, number]] = [[1, 0], [0, 1]], T = fig.transform
  const all = fig.vectors.flatMap((v) => (T ? [[v.x, v.y], [T[0][0] * v.x + T[0][1] * v.y, T[1][0] * v.x + T[1][1] * v.y]] : [[v.x, v.y]])).flat()
  const max = Math.max(1e-9, ...all.map(Math.abs))
  const raw = max / 2, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((s) => s * mag).find((s) => s >= raw / 1.0001) ?? mag * 10
  const R = Math.ceil(max / step - 1e-9) * step
  return (
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
      <VectorPanel vs={fig.vectors} t={I} R={R} step={step} uid={uid} name={T ? 'before' : 'vectors'} />
      {T && <VectorPanel vs={fig.vectors} t={T} R={R} step={step} uid={uid} name="after" />}
    </div>
  )
}

const REACT_ATTR: Record<string, string> = { 'stroke-width': 'strokeWidth', 'stroke-dasharray': 'strokeDasharray', 'font-size': 'fontSize', 'text-anchor': 'textAnchor' }
// Rebuilt from the allowlisted tree only: the parser already dropped everything else.
function svgEl(n: SvgNode, key: number, root?: string): ReactNode {
  const props: Record<string, unknown> = { key }
  for (const [k, v] of Object.entries(n.attrs)) props[REACT_ATTR[k] ?? k] = v
  if (root) Object.assign(props, { xmlns: 'http://www.w3.org/2000/svg', role: 'img', 'aria-label': root, stroke: 'currentColor', fill: props.fill ?? 'none' })
  return createElement(n.tag, props, n.tag === 'text' ? n.text : n.children.map((c, i) => svgEl(c, i)))
}

function AiSvg({ figure }: { figure: Extract<Fig, { kind: 'svg' }> }) {
  const tree = parseSvg(figure.svg)
  if (!tree) return null
  return (
    <figure className="figure ai-svg">
      {figure.title && <strong style={{ display: 'block' }}>{figure.title}</strong>}
      {svgEl(tree, 0, figure.caption)}
      <div className="ai-svg-note muted">AI-drawn diagram, not to scale</div>
      <figcaption className="muted">{figure.caption}</figcaption>
    </figure>
  )
}

const snap = (q: FigParam, v: number) => { const st = q.step ?? (q.max - q.min) / 100; return Math.min(q.max, Math.max(q.min, Number((q.min + Math.round((v - q.min) / st) * st).toPrecision(8)))) }

// stems: the open questions' texts. When given, a function figure with sliders shows the value at its marked points, masked while any slider
// number or that value matches a number in an open question (the playground rule). Without it no readout is shown at all.
export default function Figure({ figure: given, stems }: { figure: Fig; stems?: string[] }) {
  const uid = useId().replace(/:/g, '')
  const [vals, setVals] = useState<Record<string, number>>({})
  const ps = given.kind === 'function' ? given.params : undefined
  const win = useMemo(() => (given.kind === 'function' && given.params?.length && (given.y.min === undefined || given.y.max === undefined) ? autoWindow(given) : undefined), [given])
  const figure: Fig = given.kind === 'function' && ps?.length ? { ...given, params: ps.map((q) => ({ ...q, value: vals[q.sym] ?? q.value })) } : given
  if (figure.kind === 'svg') return <AiSvg figure={figure} />
  if (figure.kind === 'schematic') return <Schematic figure={figure} />
  const live = figure.kind === 'function' && figure.params?.length ? figure : null
  const readout = live && stems ? live.marks?.filter((m) => m.type === 'point').slice(0, 2).map((m) => ({ x: m.x, y: figureValueAt(live, 0, m.x) })) ?? [] : []
  const masked = !!live && !!stems && (matchesStem(heldOf(live), stems) || readout.some((r) => r.y !== null && matchesStem({ y: r.y }, stems)))
  const desc = figureText(figure)
  const body = (() => {
    if (figure.kind === 'matrix') return <div style={{ fontSize: '1.25em', margin: '0.5em 0' }}><MathText text={matrixTex(figure.rows)} /></div>
    if (figure.kind === 'vectors') return <Vectors fig={figure} uid={uid} />
    if (figure.kind === 'function' && figure.stack && figure.curves.length > 1) { // one panel per curve, shared x axis
      const n = figure.curves.length
      return (
        <div className="fig-panels">
          {figure.curves.map((c, i) => (
            <svg key={i} viewBox={`0 0 ${W} ${PH + (i === n - 1 ? 0 : -24)}`} width="100%" style={{ maxWidth: 560, display: 'block' }} aria-hidden="true" data-panel={i}>
              <FunctionPlot fig={{ ...figure, curves: [c], stack: false, y: { ...figure.y, label: c.label }, marks: i === 0 ? figure.marks : figure.marks?.filter((m) => m.type === 'vline' || m.type === 'region') }} uid={`${uid}p${i}`} h={PH + (i === n - 1 ? 0 : -24)} last={i === n - 1} />
            </svg>
          ))}
        </div>
      )
    }
    return (
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: 560, display: 'block' }} aria-hidden="true">
        {figure.kind === 'function' ? <FunctionPlot fig={figure} uid={uid} noDots={masked} win={win} /> : <DataPlot fig={figure} />}
      </svg>
    )
  })()
  // aria-label on the wrapper: the drawing is one image to a screen reader.
  return (
    <figure className="figure" role="img" aria-label={desc}>
      {figure.title && <strong style={{ display: 'block' }}>{figure.title}</strong>}
      {body}
      {live && (
        <div className="fig-params" role="group" aria-label="Change the graph">
          {live.params!.map((q) => {
            const id = `${uid}-${q.sym}`, unit = q.unit ? ` ${q.unit}` : '', st = q.step ?? (q.max - q.min) / 100
            return (
              <div className="pg-row" key={q.sym}>
                <label htmlFor={`${id}-r`}><b>{q.label}</b>{q.unit ? ` (${q.unit})` : ''}</label>
                <input id={`${id}-r`} type="range" min={q.min} max={q.max} step={st} value={q.value} aria-valuetext={`${formatNumber(q.value)}${unit}`}
                  onChange={(e) => setVals((o) => ({ ...o, [q.sym]: snap(q, Number(e.target.value)) }))} />
                <input type="number" aria-label={`${q.label} value`} min={q.min} max={q.max} step={st} value={q.value}
                  onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) setVals((o) => ({ ...o, [q.sym]: Math.min(q.max, Math.max(q.min, v)) })) }} />
              </div>
            )
          })}
          {readout.length > 0 && <p className="small" role="status">{masked ? <span className="muted">{MASK_TEXT}</span> : readout.map((r) => (r.y === null ? '' : `At ${live.x.label} = ${formatNumber(r.x)}: ${live.y.label} = ${formatNumber(Number(r.y.toPrecision(4)))}. `)).join('')}</p>}
        </div>
      )}
      {figure.caption && <figcaption className="muted">{figure.caption}</figcaption>}
    </figure>
  )
}
