import { useId, useState } from 'react'
import { formatNumber } from '../engine/numerical.ts'
import type { PropRow } from '../engine/playground.ts'

const FACTORS = [-0.1, -0.01, 0.01, 0.1]
const pct = (f: number) => `${f > 0 ? '+' : '-'}${Math.abs(f * 100)}%`
const signed = (n: number) => `${n >= 0 ? '+' : '-'}${formatNumber(Math.abs(Number(n.toFixed(1))))}%`

export type CarryResult = { rows: PropRow[]; final: PropRow } | 'not reused later' | null

// "What if a step is off?": pick a step and a small error, see which later steps move and how the final answer changes. All numbers come from `compute` (engine code).
// `steps` are the 0-based step indexes the learner may pick; labels count from 1.
export default function CarryPanel({ steps, compute }: { steps: number[]; compute: (k: number, factor: number) => CarryResult }) {
  const uid = useId()
  const [k, setK] = useState(steps[0] ?? 0)
  const [factor, setFactor] = useState(0.1)
  const what = compute(k, factor)
  return (
    <section aria-label="What if a step is off?">
      <h4>What if a step is off?</h4>
      <p className="muted small">Pretend one step of the worked example was wrong by a small amount. This shows which later steps move and how much the final answer changes.</p>
      <div className="row">
        <label htmlFor={`${uid}-k`}>Wrong step</label>
        <select id={`${uid}-k`} value={k} onChange={(e) => setK(Number(e.target.value))}>{steps.map((i) => <option key={i} value={i}>{i + 1}</option>)}</select>
        <label htmlFor={`${uid}-f`}>It is off by</label>
        <select id={`${uid}-f`} value={factor} onChange={(e) => setFactor(Number(e.target.value))}>{FACTORS.map((f) => <option key={f} value={f}>{pct(f)}</option>)}</select>
      </div>
      <div aria-live="polite" className="pg-what">
        {what === 'not reused later' ? <p>Not reused later: the final answer does not change.</p>
          : what ? <>
            <ul>{what.rows.filter((r) => r.step !== k).map((r) => <li key={r.step}>Step {r.step + 1}: {formatNumber(r.before)} to {formatNumber(r.after)} ({signed(r.deltaPct)})</li>)}</ul>
            <p>Final answer: {formatNumber(what.final.before)} becomes {formatNumber(what.final.after)} ({signed(what.final.deltaPct)})</p>
          </> : <p>Not defined here.</p>}
      </div>
    </section>
  )
}
