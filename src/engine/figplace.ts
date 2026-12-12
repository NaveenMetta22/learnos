import type { Figure } from '../types.ts'

const REF = /\b(graph|figure|curve|plot|diagram|chart|waveform|below|picture|matrix|vector)\b/i

// Map: explanation part index -> figures drawn right after that part. Pure.
export function placeFigures(parts: string[], figs: Figure[], legacy?: Figure | null): Map<number, Figure[]> {
  const out = new Map<number, Figure[]>()
  if (!parts.length) return out
  const seen = new Set<string>()
  const all = [...figs, ...(legacy ? [legacy] : [])].filter((f) => { const k = JSON.stringify(f); return !seen.has(k) && !!seen.add(k) }).slice(0, 3)
  for (const f of all) {
    let i = f.at !== undefined && Number.isInteger(f.at) && f.at >= 0 && f.at < parts.length ? f.at : parts.findIndex((p) => REF.test(p))
    if (i < 0) i = Math.min(1, parts.length - 1)
    out.set(i, [...(out.get(i) ?? []), f])
  }
  return out
}
