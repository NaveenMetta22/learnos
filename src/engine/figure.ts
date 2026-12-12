import type { Figure, FigAxis, FigMark, FigParam } from '../types.ts'
import { evalWith } from './calc.ts'
import { samplePlot, type PlotPoint } from './plot.ts'
import { cleanSvg, parseSvg, svgTexts } from './svg.ts'
import { cleanSchematic, schematicText } from './schematic.ts'

const BIG = 1e9
const N = 200

// Plain text only: control chars stripped, truncated, and anything that could be markup or a TeX command rejected (null).
export function txt(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
  return /[<>\\]/.test(s) ? null : s
}
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= BIG ? v : null)
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

function axis(v: unknown): FigAxis | null {
  const o = obj(v)
  if (!o) return null
  const label = txt(o.label, 40)
  if (!label) return null
  const out: FigAxis = { label }
  if (o.unit !== undefined && o.unit !== null && o.unit !== '') {
    const u = txt(o.unit, 40)
    if (u === null) return null
    if (u) out.unit = u
  }
  return out
}

// t is accepted as a second name for the variable.
export const varOf = (expr: string): 'x' | 't' => (/(^|[^A-Za-z0-9_])t(?![A-Za-z0-9_])/.test(expr) ? 't' : 'x')
export function sampleCurve(expr: string, min: number, max: number, n = N, held: Record<string, number> = {}): PlotPoint[] {
  const v = varOf(expr)
  return samplePlot(expr, { [v]: { min, max, step: 0 } }, v, held, n, true)
}
// The slider values of a function figure (its starting values unless a live copy carries the learner's). Computed here, never by the model.
export const heldOf = (fig: { params?: FigParam[] }): Record<string, number> => Object.fromEntries((fig.params ?? []).map((q) => [q.sym, q.value]))
const PSYM = /^[a-df-su-wyz]$/ // not e (Euler), not t or x (the curve's variable)
function cleanParams(v: unknown): FigParam[] | null | undefined {
  if (v === undefined || v === null) return undefined
  if (!Array.isArray(v)) return null
  const out: FigParam[] = []
  for (const q of v.slice(0, 3)) {
    const o = obj(q), label = txt(o?.label, 40), min = num(o?.min), max = num(o?.max), value = num(o?.value)
    if (!o || typeof o.sym !== 'string' || !PSYM.test(o.sym) || !label || min === null || max === null || value === null || !(max > min) || value < min || value > max || out.some((p) => p.sym === o.sym)) return null
    let unit: string | undefined
    if (o.unit !== undefined && o.unit !== null && o.unit !== '') { const u = txt(o.unit, 24); if (u === null) return null; if (u) unit = u }
    const st = num(o.step)
    out.push({ sym: o.sym, label, ...(unit ? { unit } : {}), min, max, ...(st !== null && st > 0 && (max - min) / st <= 1000 ? { step: st } : {}), value })
  }
  return out.length ? out : undefined
}

type Fn = Extract<Figure, { kind: 'function' }>

export function cleanFigure(raw: unknown): Figure | null {
  try {
    const o = obj(raw)
    if (!o) return null
    const base: { title?: string; caption?: string } = {}
    const isSvg = o.kind === 'svg'
    for (const [k, max] of [['title', 60], ['caption', isSvg ? 200 : 140]] as const) {
      if (o[k] === undefined || o[k] === null || o[k] === '') continue
      const t = txt(o[k], max)
      if (t === null) return null
      if (t) base[k] = t
    }
    if (isSvg) {
      const svg = cleanSvg(o.svg)
      const at = typeof o.at === 'number' && Number.isInteger(o.at) && o.at >= 0 && o.at <= 40 ? { at: o.at } : {}
      return svg && base.caption ? { ...base, ...at, kind: 'svg', caption: base.caption, svg } : null
    }
    const body = cleanBody(o)
    const at = typeof o.at === 'number' && Number.isInteger(o.at) && o.at >= 0 && o.at <= 40 ? { at: o.at } : {}
    return body ? ({ ...base, ...at, ...body } as Figure) : null
  } catch {
    return null
  }
}

type Body = Figure extends infer F ? (F extends unknown ? Omit<F, 'title' | 'caption'> : never) : never // Omit over each union member
function cleanBody(o: Record<string, unknown>): Body | null {
  if (o.kind === 'function') {
    const x = axis(o.x), yA = axis(o.y), xo = obj(o.x), yo = obj(o.y)
    const min = num(xo?.min), max = num(xo?.max)
    if (!x || !yA || min === null || max === null || min >= max || !Array.isArray(o.curves) || o.curves.length < 1 || o.curves.length > 4) return null
    const y: Fn['y'] = { ...yA }
    for (const k of ['min', 'max'] as const) {
      if (yo?.[k] === undefined || yo[k] === null) continue
      const n = num(yo[k])
      if (n === null) return null
      y[k] = n
    }
    if (y.min !== undefined && y.max !== undefined && y.min >= y.max) return null
    const params = cleanParams(o.params)
    if (params === null) return null
    const held = heldOf({ params })
    const curves: Fn['curves'] = []
    for (const c of o.curves) {
      const co = obj(c), label = txt(co?.label, 40)
      if (!co || !label || typeof co.expr !== 'string' || co.expr.length > 120) return null
      if (sampleCurve(co.expr, min, max, N, held).length < 10) return null
      curves.push({ expr: co.expr.trim(), label })
    }
    const stack = o.stack === true && curves.length > 1
    const marks: NonNullable<Fn['marks']> = []
    if (o.marks !== undefined && !Array.isArray(o.marks)) return null
    for (const m of ((o.marks as unknown[]) ?? []).slice(0, 6)) {
      const mo = obj(m), mx = num(mo?.x)
      if (!mo || mx === null || mx < min || mx > max || !['point', 'tangent', 'area', 'vline', 'region'].includes(mo.type as string)) continue
      const type = mo.type as FigMark['type']
      if (type === 'region') { // a shaded, labelled band
        const x2 = num(mo.x2), label = txt(mo.label, 24)
        if (x2 === null || x2 <= mx || x2 > max || !label) continue
        marks.push({ type, x: mx, x2, label })
      } else if (type === 'area') {
        const x2 = num(mo.x2)
        if (x2 === null || x2 <= mx || x2 > max) continue
        marks.push({ type, x: mx, x2 })
      } else if (type === 'vline' || evalWith(curves[0].expr, { ...held, [varOf(curves[0].expr)]: mx }, true) !== null) marks.push({ type, x: mx })
    }
    return { kind: 'function', x: { ...x, min, max }, y, curves, ...(marks.length ? { marks } : {}), ...(stack ? { stack } : {}), ...(params ? { params } : {}) }
  }
  if (o.kind === 'data') {
    const chart = o.chart, x = axis(o.x), y = axis(o.y)
    if (!['scatter', 'histogram', 'bar', 'step', 'line'].includes(chart as string) || !x || !y || !Array.isArray(o.points) || o.points.length < 1 || o.points.length > 200) return null
    const numericX = chart === 'scatter' || chart === 'step' || chart === 'line'
    const points: [number | string, number][] = []
    for (const p of o.points) {
      if (!Array.isArray(p) || p.length !== 2) return null
      const py = num(p[1])
      const px = numericX ? num(p[0]) : typeof p[0] === 'string' ? txt(p[0], 40) : num(p[0])
      if (px === null || py === null) return null
      points.push([px, py])
    }
    let fit: 'linear' | undefined
    if (o.fit === 'linear' && chart === 'scatter' && linearFit(points as [number, number][])) fit = 'linear'
    return { kind: 'data', chart: chart as 'scatter', x, y, points, ...(fit ? { fit } : {}) }
  }
  if (o.kind === 'schematic') return cleanSchematic(o, txt)
  if (o.kind === 'matrix') {
    const r = o.rows
    if (!Array.isArray(r) || r.length < 1 || r.length > 6) return null
    const rows: number[][] = []
    for (const row of r) {
      if (!Array.isArray(row) || row.length < 1 || row.length > 6 || row.length !== (r[0] as unknown[]).length) return null
      const nr = row.map(num)
      if (nr.some((n) => n === null)) return null
      rows.push(nr as number[])
    }
    return { kind: 'matrix', rows }
  }
  if (o.kind === 'vectors') {
    if (!Array.isArray(o.vectors) || o.vectors.length < 1 || o.vectors.length > 6) return null
    const vectors: { x: number; y: number; label: string }[] = []
    for (const v of o.vectors) {
      const vo = obj(v), vx = num(vo?.x), vy = num(vo?.y), label = txt(vo?.label, 40)
      if (vx === null || vy === null || label === null) return null
      vectors.push({ x: vx, y: vy, label })
    }
    let transform: [[number, number], [number, number]] | undefined
    if (o.transform !== undefined && o.transform !== null) {
      const t = o.transform
      if (!Array.isArray(t) || t.length !== 2 || !t.every((r) => Array.isArray(r) && r.length === 2)) return null
      const f = (t as unknown[][]).flat().map(num)
      if (f.some((n) => n === null)) return null
      transform = [[f[0]!, f[1]!], [f[2]!, f[3]!]]
    }
    return { kind: 'vectors', vectors, ...(transform ? { transform } : {}) }
  }
  return null
}

// Least-squares y = m x + c; null when x has no spread.
export function linearFit(pts: [number, number][]): { m: number; c: number } | null {
  const n = pts.length
  if (n < 2) return null
  const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n
  const sxx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0)
  if (!(sxx > 0)) return null
  const m = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / sxx
  return { m, c: my - m * mx }
}

export function figureValueAt(fig: Figure, curveIndex: number, x: number): number | null {
  if (fig.kind !== 'function' || !Number.isFinite(x)) return null
  const c = fig.curves[curveIndex]
  return c ? evalWith(c.expr, { ...heldOf(fig), [varOf(c.expr)]: x }, true) : null
}

// Reads a value off a figure: {x} gives y, {y} gives x. A curve is searched for the one place it crosses y (bisection); more than one crossing is ambiguous (null).
// A data "line" figure is read by linear interpolation along its segments, the same way.
export function figureRead(fig: Figure, rd: { curve?: number; x?: number; y?: number }): number | null {
  const ci = Number.isInteger(rd.curve) ? (rd.curve as number) : 0
  if (Number.isFinite(rd.x)) return fig.kind === 'function' ? figureValueAt(fig, ci, rd.x as number) : fig.kind === 'data' && fig.chart === 'line' ? interp(fig.points as [number, number][], 0, 1, rd.x as number) : null
  if (!Number.isFinite(rd.y)) return null
  const y = rd.y as number
  if (fig.kind === 'data') return fig.chart === 'line' ? interp(fig.points as [number, number][], 1, 0, y) : null
  if (fig.kind !== 'function') return null
  const f = (x: number) => figureValueAt(fig, ci, x), n = 400, step = (fig.x.max - fig.x.min) / n
  const hits: [number, number][] = []
  let prev = f(fig.x.min)
  for (let i = 1; i <= n; i++) {
    const a = fig.x.min + (i - 1) * step, b = a + step, cur = f(b)
    if (prev !== null && cur !== null && (prev - y) * (cur - y) <= 0 && !(prev === y && hits.length && hits[hits.length - 1][1] === a)) hits.push([a, b])
    prev = cur
  }
  if (hits.length !== 1) return null
  let [lo, hi] = hits[0]
  for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2, v = f(mid), l = f(lo); if (v === null || l === null) return null; if ((l - y) * (v - y) <= 0) hi = mid; else lo = mid }
  return (lo + hi) / 2
}
// Value of column `to` where column `from` equals `at`, along the polyline of points; exactly one distinct answer, else null.
function interp(pts: [number, number][], from: 0 | 1, to: 0 | 1, at: number): number | null {
  const found: number[] = []
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    if (Math.min(a[from], b[from]) <= at && at <= Math.max(a[from], b[from]) && a[from] !== b[from]) found.push(a[to] + ((b[to] - a[to]) * (at - a[from])) / (b[from] - a[from]))
  }
  const u = found.filter((v, i) => found.findIndex((w) => Math.abs(w - v) <= 1e-9 * Math.max(1, Math.abs(v))) === i)
  return u.length === 1 ? u[0] : null
}

// The version of a figure a QUESTION may show: shaded regions are lettered A, B, C... by position (the real labels go to the sealed key), and traced paths are removed.
export function questionFigure(fig: Figure): { fig: Figure; regionLabels?: string[] } {
  if (fig.kind === 'schematic') { const { paths: _p, ...rest } = fig; return { fig: rest } }
  if (fig.kind !== 'function' || !fig.marks?.some((m) => m.type === 'region')) return { fig }
  const regionLabels: string[] = []
  const marks = fig.marks.map((m) => (m.type === 'region' ? (regionLabels.push(m.label ?? ''), { ...m, label: String.fromCharCode(64 + regionLabels.length) }) : m))
  return { fig: { ...fig, marks }, regionLabels }
}

// Central difference.
export function tangentAt(fig: Fn, x: number): { slope: number; y: number } | null {
  const y = figureValueAt(fig, 0, x)
  const h = (fig.x.max - fig.x.min) * 1e-4
  const a = figureValueAt(fig, 0, x - h), b = figureValueAt(fig, 0, x + h)
  return y === null || a === null || b === null ? null : { slope: (b - a) / (2 * h), y }
}

// Trapezoid sum under the first curve.
export function areaUnder(fig: Fn, x1: number, x2: number, n = N): number | null {
  let sum = 0, prev = figureValueAt(fig, 0, x1)
  for (let i = 1; i <= n && prev !== null; i++) {
    const cur = figureValueAt(fig, 0, x1 + ((x2 - x1) * i) / n)
    if (cur === null) return null
    sum += ((prev + cur) / 2) * ((x2 - x1) / n)
    prev = cur
  }
  return prev === null ? null : sum
}

const fmtN = (n: number) => String(Number(n.toPrecision(6)))
export const matrixTex = (rows: number[][]) => `$\\begin{bmatrix}${rows.map((r) => r.map(fmtN).join('&')).join('\\\\')}\\end{bmatrix}$`

const ax = (a: FigAxis) => (a.unit ? `${a.label} (${a.unit})` : a.label)
export function figureText(f: Figure): string {
  const p: string[] = []
  if (f.title) p.push(f.title)
  if (f.kind === 'function') {
    p.push(`Graph of ${ax(f.y)} against ${ax(f.x)}, ${fmtN(f.x.min)} to ${fmtN(f.x.max)}.`, `Curves: ${f.curves.map((c) => c.label).join(', ')}.`)
    if (f.marks?.length) p.push(`Marked: ${f.marks.map((m) => (m.type === 'region' ? `region ${m.label} from ${fmtN(m.x)} to ${fmtN(m.x2 ?? m.x)}` : m.type + ' at ' + fmtN(m.x))).join(', ')}.`)
    if (f.stack) p.push('Each curve has its own panel on a shared horizontal axis.')
    if (f.params?.length) p.push(`Adjustable: ${f.params.map((q) => `${q.label}${q.unit ? ` (${q.unit})` : ''} from ${fmtN(q.min)} to ${fmtN(q.max)}`).join(', ')}.`)
  } else if (f.kind === 'data') {
    p.push(`${f.chart} chart of ${ax(f.y)} against ${ax(f.x)}, ${f.points.length} points.`)
    if (f.fit) p.push('Least-squares line fitted.')
  } else if (f.kind === 'schematic') p.push(schematicText(f))
  else if (f.kind === 'svg') {
    const n = parseSvg(f.svg)
    if (n) p.push(`Diagram labels: ${svgTexts(n).join(', ')}.`)
  } else if (f.kind === 'matrix') p.push(`Matrix with ${f.rows.length} rows and ${f.rows[0].length} columns: ${f.rows.map((r) => r.map(fmtN).join(' ')).join('; ')}.`)
  else p.push(`Vectors: ${f.vectors.map((v) => `${v.label || 'vector'} (${fmtN(v.x)}, ${fmtN(v.y)})`).join(', ')}.${f.transform ? ' Shown before and after a transformation.' : ''}`)
  if (f.caption) p.push(f.caption)
  return p.join(' ')
}
