import { useMemo, useState } from 'react'
import type { Course, Evidence } from '../types.ts'
import { fieldOf } from '../types.ts'
import { gradeItem, getTransfer } from '../api.ts'
import type { Challenge } from '../api.ts'
import { conceptCleared, DEFAULT_CONFIG, DEMO_CONFIG } from '../engine/depth.ts'

// Use what you have learned in a situation you have not seen. Concepts can come from other courses in the same field.
// Challenges give no mastery credit (they are for stretching, not for opening doors), and the answer key shows only after a good answer.
export default function TransferTab({ course, courses, evidence, demo }: { course: Course; courses: Course[]; evidence: Evidence[]; demo: boolean }) {
  const cfg = demo ? DEMO_CONFIG : DEFAULT_CONFIG
  const pool = useMemo(() => courses.filter((c) => fieldOf(c) === fieldOf(course) || c.id === course.id).flatMap((c) => c.concepts.filter((k) => conceptCleared(evidence, k.id, cfg)).map((k) => ({ ...k, course: c.title }))), [courses, course, evidence, cfg])
  const [pick, setPick] = useState<string[]>([])
  const [ch, setCh] = useState<Challenge | null>(null)
  const [used, setUsed] = useState<string[]>([])
  const [answer, setAnswer] = useState('')
  const [hints, setHints] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [res, setRes] = useState<{ ok: boolean; feedback: string; afterwards: string } | null>(null)

  if (pool.length === 0) return <p className="notice">Transfer opens once you have cleared a concept. Learn one first, then come back and use it somewhere new.</p>
  const chosen = pool.filter((k) => pick.includes(k.id))

  async function make() {
    setBusy(true); setErr(''); setRes(null); setAnswer(''); setHints(0)
    try {
      const c = await getTransfer(course, chosen.map((k) => ({ title: k.title, oneLine: k.oneLine })), used)
      setCh(c); setUsed((u) => [...u, c.scenario.slice(0, 120)])
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  async function check() {
    if (!ch || !answer.trim()) return
    setBusy(true); setErr('')
    try {
      const g = await gradeItem(ch.item, { answer })
      setRes({ ok: g.ok, feedback: g.feedback, afterwards: g.afterwards })
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="transfer">
      <p className="muted small">Pick one to three ideas you have cleared. You get a new situation that needs them together. There is no score and nothing to lose.</p>
      <fieldset>
        <legend className="small">Ideas to use</legend>
        <ul className="plain">
          {pool.map((k) => (
            <li key={k.id}><label><input type="checkbox" checked={pick.includes(k.id)} disabled={!pick.includes(k.id) && pick.length >= 3} onChange={(e) => setPick((p) => (e.target.checked ? [...p, k.id] : p.filter((x) => x !== k.id)))} /> {k.title} <span className="muted small">{k.course !== course.title ? `· ${k.course}` : ''}</span></label></li>
          ))}
        </ul>
      </fieldset>
      <div className="row"><button className="primary" onClick={make} disabled={busy || chosen.length === 0}>{busy && !ch ? 'Writing a challenge…' : ch ? 'Another challenge' : 'Give me a challenge'}</button></div>
      {err && <p className="err" role="alert">{err}</p>}
      {ch && (
        <div className="panel">
          <p>{ch.scenario}</p>
          <p><b>{ch.task}</b></p>
          <label className="sr" htmlFor="tans">Your answer</label>
          <textarea id="tans" rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={res?.ok} />
          <div className="row">
            <button className="primary" onClick={check} disabled={busy || !answer.trim() || res?.ok}>{busy ? 'Checking…' : 'Check'}</button>
            {hints < ch.hints.length && !res?.ok && <button className="link" onClick={() => setHints((h) => h + 1)}>Give me a nudge</button>}
          </div>
          {ch.hints.slice(0, hints).map((h, i) => (<p key={i} className="muted">Nudge {i + 1}: {h}</p>))}
          {res && <p role="status">{res.ok ? 'Yes, that works.' : 'Not there yet.'} {res.feedback}</p>}
          {res?.afterwards && <p className="small muted">{res.afterwards}</p>}
        </div>
      )}
    </div>
  )
}
