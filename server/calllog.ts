import fs from 'node:fs'
import path from 'node:path'
import { dataDir } from './datafile.ts'

// Local mode only: what was sent to the AI, as a list the learner can read. Sizes and names only, never prompt text, answers, keys or URLs.
export interface CallRec { at: string; type: string; provider: string; model: string; tokensIn: number; tokensOut: number; estimated: boolean; charsIn: number; charsOut: number; ms: number; ok: boolean; code: string }
export const CALLS_MAX = 500
export const ROTATE_AT = 5 * 1024 * 1024
const ring: CallRec[] = []
export const callsFile = () => path.join(dataDir(), 'calls.jsonl')
const word = (s: unknown, n: number) => String(s ?? '').replace(/[^\w.:/-]/g, '').slice(0, n) // a short label only
const num = (n: unknown) => (Number.isFinite(n) ? Math.max(0, Math.round(n as number)) : 0)

export function logCall(r: Partial<CallRec>): void {
  const rec: CallRec = { at: new Date().toISOString(), type: word(r.type, 30) || 'other', provider: word(r.provider, 30), model: word(r.model, 80), tokensIn: num(r.tokensIn), tokensOut: num(r.tokensOut), estimated: !!r.estimated, charsIn: num(r.charsIn), charsOut: num(r.charsOut), ms: num(r.ms), ok: !!r.ok, code: r.ok ? '' : word(r.code, 30) || 'ERROR' }
  ring.push(rec)
  if (ring.length > CALLS_MAX) ring.shift()
  try {
    const f = callsFile()
    fs.mkdirSync(path.dirname(f), { recursive: true })
    try { if (fs.statSync(f).size >= ROTATE_AT) fs.renameSync(f, f + '.1') } catch { /* no file yet */ }
    fs.appendFileSync(f, JSON.stringify(rec) + '\n')
  } catch { /* the list still works from memory */ }
}

// Newest first. After a restart the ring is refilled from the end of the file.
let loaded = false
export function recentCalls(): CallRec[] {
  if (!loaded) {
    loaded = true
    try {
      const rows = fs.readFileSync(callsFile(), 'utf8').split('\n').filter(Boolean).slice(-CALLS_MAX).map((l) => JSON.parse(l) as CallRec)
      const seen = new Set(ring.map((r) => JSON.stringify(r))) // rows logged before the first read are already in memory
      ring.unshift(...rows.filter((r) => !seen.has(JSON.stringify(r))).slice(0, Math.max(0, CALLS_MAX - ring.length)))
    } catch { /* none yet */ }
  }
  return [...ring].reverse()
}
export const resetCalls = () => { ring.length = 0; loaded = false }
