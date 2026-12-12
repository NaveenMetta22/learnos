import { evalWith, type VarRange } from './calc.ts'

export interface PlotPoint { x: number; y: number }

// Evaluate the formula at n evenly spaced values of one variable; the others stay at their held values. Non-finite results are skipped.
export function samplePlot(expr: string, vars: Record<string, VarRange>, x: string, held: Record<string, number>, n = 50, fig = false): PlotPoint[] {
  const r = vars[x]
  if (!r || !(r.max > r.min) || n < 2) return []
  const out: PlotPoint[] = []
  for (let i = 0; i < n; i++) {
    const xv = r.min + ((r.max - r.min) * i) / (n - 1)
    const y = evalWith(expr, { ...held, [x]: xv }, fig)
    if (y !== null && Number.isFinite(y)) out.push({ x: xv, y })
  }
  return out
}

// Splits a sampled curve into pieces that must not be joined: where samples are missing (the formula was undefined there, so the x gap is wider
// than the sample spacing) and where the curve jumps across an asymptote (the sign flips and the jump is bigger than the visible y range).
// `range` is the visible y range (default: the spread of the middle 90% of the values, so one huge sample near an asymptote cannot hide the jump).
export function breakPoints(pts: PlotPoint[], opts: { range?: number; jumpFrac?: number } = {}): PlotPoint[][] {
  if (pts.length === 0) return []
  let range = opts.range
  if (range === undefined || !(range > 0)) {
    const ys = pts.map((p) => p.y).sort((a, b) => a - b)
    range = (ys[Math.min(ys.length - 1, Math.floor(ys.length * 0.95))] ?? 0) - (ys[Math.floor(ys.length * 0.05)] ?? 0)
    if (!(range > 0)) range = ys[ys.length - 1] - ys[0]
  }
  let dx = Infinity
  for (let i = 1; i < pts.length; i++) { const d = pts[i].x - pts[i - 1].x; if (d > 0 && d < dx) dx = d }
  const segs: PlotPoint[][] = [[pts[0]]]
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    const gap = pts[i].x - a.x > dx * 1.5
    const jump = (a.y * b.y < 0 && Math.abs(b.y - a.y) > range) || (opts.jumpFrac !== undefined && Math.abs(b.y - a.y) > opts.jumpFrac * range) // jumpFrac: exact step/wrap curves break at any big jump
    if (gap || jump) segs.push([b]); else segs[segs.length - 1].push(b)
  }
  return segs
}
export const segmentsPath = (segs: PlotPoint[][], fx: (x: number) => string, fy: (y: number) => string): string =>
  segs.filter((s) => s.length > 1).map((s) => s.map((p, i) => `${i ? 'L' : 'M'}${fx(p.x)} ${fy(p.y)}`).join(' ')).join(' ')

// Round tick values (steps of 1, 2 or 5 x 10^k) inside [min, max]: at most 6, usually 4-5. Zero is included whenever it lies in the range.
export function niceTicks(min: number, max: number): number[] {
  if (!(max > min) || !Number.isFinite(min) || !Number.isFinite(max)) return []
  const mag = 10 ** Math.floor(Math.log10((max - min) / 4))
  for (const m of [1, 2, 5, 10, 20, 50]) {
    const step = m * mag, out: number[] = []
    if (!(step > 0) || !Number.isFinite(step)) continue
    let k = Math.ceil(min / step - 1e-9)
    for (let n = 0; n < 7 && k * step <= max + step * 1e-9; n++, k++) { // bounded: past 2^53 k++ stops changing k
      const v = Number((k * step).toPrecision(12)) + 0
      if (out.length && v <= out[out.length - 1]) break
      out.push(v)
    }
    if (out.length > 0 && out.length <= 6) return out
  }
  return []
}

export interface PlotScale { xTicks: number[]; yTicks: number[]; path: string; xMin: number; xMax: number; yMin: number; yMax: number; px: (x: number) => number; py: (y: number) => number }
// Map points into a width x height box (y grows upward on screen), with a padding on every side. Returns null when there is nothing to draw.
// The path is broken at gaps and asymptotes (see breakPoints); when it is, the y range ignores the extreme 2% so a spike does not flatten the rest.
export function scalePlot(pts: PlotPoint[], width: number, height: number, pad: { l: number; r: number; t: number; b: number }): PlotScale | null {
  if (pts.length < 2) return null
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  let xMin = Math.min(...xs), xMax = Math.max(...xs)
  const segs = breakPoints(pts)
  let yMin = Math.min(...ys), yMax = Math.max(...ys)
  if (segs.length > 1) {
    const sorted = [...ys].sort((a, b) => a - b)
    yMin = sorted[Math.floor(sorted.length * 0.02)]; yMax = sorted[Math.ceil(sorted.length * 0.98) - 1]
  }
  const flat = (a: number, b: number) => !(b - a >= 1e-9 * Math.max(Math.abs(a), Math.abs(b))) // equal or below float noise: draw a centred flat line
  const xFlat = flat(xMin, xMax), yFlat = flat(yMin, yMax), xc = xMin, yc = yMin
  const pad1 = (v: number) => Math.abs(v) * 0.1 || 1 // a margin that survives huge and tiny values
  if (xFlat) { const d = pad1(xMin); xMin -= d; xMax += d }
  if (yFlat) { const d = pad1(yMin); yMin -= d; yMax += d }
  const w = width - pad.l - pad.r, h = height - pad.t - pad.b
  const px = (x: number) => pad.l + ((x - xMin) / (xMax - xMin)) * w
  const py = (y: number) => pad.t + h - ((Math.min(yMax, Math.max(yMin, y)) - yMin) / (yMax - yMin)) * h
  const path = segmentsPath(segs, (x) => px(x).toFixed(1), (y) => py(y).toFixed(1))
  return path ? { xTicks: xFlat ? [xc] : niceTicks(xMin, xMax), yTicks: yFlat ? [yc] : niceTicks(yMin, yMax), path, xMin, xMax, yMin, yMax, px, py } : null
}
