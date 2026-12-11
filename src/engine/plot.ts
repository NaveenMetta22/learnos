import { evalWith, type VarRange } from './calc.ts'

export interface PlotPoint { x: number; y: number }

// Evaluate the formula at n evenly spaced values of one variable; the others stay at their held values. Non-finite results are skipped.
export function samplePlot(expr: string, vars: Record<string, VarRange>, x: string, held: Record<string, number>, n = 50): PlotPoint[] {
  const r = vars[x]
  if (!r || !(r.max > r.min) || n < 2) return []
  const out: PlotPoint[] = []
  for (let i = 0; i < n; i++) {
    const xv = r.min + ((r.max - r.min) * i) / (n - 1)
    const y = evalWith(expr, { ...held, [x]: xv })
    if (y !== null && Number.isFinite(y)) out.push({ x: xv, y })
  }
  return out
}

export interface PlotScale { path: string; xMin: number; xMax: number; yMin: number; yMax: number }
// Map points into a width x height box (y grows upward on screen), with a padding on every side. Returns null when there is nothing to draw.
export function scalePlot(pts: PlotPoint[], width: number, height: number, pad: { l: number; r: number; t: number; b: number }): PlotScale | null {
  if (pts.length < 2) return null
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  const xMin = Math.min(...xs), xMax = Math.max(...xs)
  let yMin = Math.min(...ys), yMax = Math.max(...ys)
  if (yMax === yMin) { yMin -= 1; yMax += 1 } // a flat line sits in the middle
  const w = width - pad.l - pad.r, h = height - pad.t - pad.b
  const px = (x: number) => pad.l + ((x - xMin) / (xMax - xMin)) * w
  const py = (y: number) => pad.t + h - ((y - yMin) / (yMax - yMin)) * h
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${px(p.x).toFixed(1)} ${py(p.y).toFixed(1)}`).join(' ')
  return { path, xMin, xMax, yMin, yMax }
}
