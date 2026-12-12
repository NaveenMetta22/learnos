import MathText from './MathText.tsx'
import { useMemo, useState } from 'react'
import type { ConceptPack, Evidence } from '../types.ts'
import { fillDrill, gradeTyped } from '../engine/calc.ts'
import { formulaId } from '../engine/review.ts'
import { sessionId } from '../store.ts'
import Formula from './Formula.tsx'

// A review card for one rung's formula. With a drill, the learner writes the formula and code grades it; without, they mark themselves.
export default function FormulaCard({ pack, rung, onEvidence, onDone }: { pack: ConceptPack; rung: number; onEvidence: (e: Evidence) => void; onDone: () => void }) {
  const pr = pack.rungs.find((r) => r.rung === rung)?.practical
  const [text, setText] = useState('')
  const [shown, setShown] = useState(false)
  const [bad, setBad] = useState(false)
  const [res, setRes] = useState<'right' | 'wrong' | 'self' | null>(null)
  const t0 = useMemo(() => Date.now(), [])
  if (!pr) return null
  const done = (correct: boolean, how: 'right' | 'wrong' | 'self') => {
    const id = formulaId(pack.id, rung)
    onEvidence({ itemId: id, conceptId: id, rung, kind: 'core', correct, hintsUsed: 0, session: sessionId(), at: Date.now(), ms: Date.now() - t0, answer: how === 'self' ? 'self-marked' : text.slice(0, 400) })
    setRes(how)
  }
  const d = pr.drill
  return (
    <div className="card">
      <p className="small muted">{pack.title}</p>
      {res ? (
        <>
          <p>{res === 'right' ? 'Right.' : res === 'wrong' ? 'Not the same.' : 'You marked this yourself.'}</p>
          <Formula p={pr} />
          <button className="primary" onClick={onDone}>Done</button>
        </>
      ) : d ? (
        <form onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; const g = gradeTyped(text, d.expr, d.vars); setBad(g === 'unreadable'); if (g !== 'unreadable') done(g === 'right', g) }}>
          <p><MathText text={fillDrill(d.question, Object.fromEntries(Object.keys(d.vars).map((k) => [k, k])))} /></p>
          <label className="small" htmlFor="fc-in">Write it with {Object.keys(d.vars).join(' and ')}</label>
          <input id="fc-in" value={text} onChange={(e) => { setText(e.target.value); setBad(false) }} autoComplete="off" autoFocus />
          {bad && <p role="alert" className="small">I could not read that. Use letters like {Object.keys(d.vars).join(' and ')}, and * for times.</p>}
          <button className="primary" disabled={!text.trim()}>Check</button>
        </form>
      ) : shown ? (
        <>
          <Formula p={pr} />
          <p className="small muted">Did you have it? You mark this yourself.</p>
          <button onClick={() => done(true, 'self')}>I had it</button> <button onClick={() => done(false, 'self')}>Not yet</button>
        </>
      ) : (
        <>
          <p>Recall the formula for this step.</p>
          <button className="primary" onClick={() => setShown(true)}>Show it</button>
        </>
      )}
    </div>
  )
}
