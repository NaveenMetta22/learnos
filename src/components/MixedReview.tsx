import MathText from './MathText.tsx'
import { useEffect, useId, useRef, useState } from 'react'
import type { ConceptPack, Course, Evidence } from '../types.ts'
import { gradeItem } from '../api.ts'
import { parseNumber } from '../engine/grade.ts'
import { dueQueue, mixedReview, stageMixDue, type MixedItem } from '../engine/review.ts'
import { sessionId } from '../store.ts'
import { listPacks } from '../db.ts'

// One question from each of a few due ideas, interleaved. No hints, the first answer counts, and each answer is evidence on its own idea.
export default function MixedReview({ courses, evidence, demo, onEvidence, onHome, onlyIds, backLabel = 'Back to Home' }: { courses: Course[]; evidence: Evidence[]; demo: boolean; onEvidence: (e: Evidence) => void; onHome: () => void; onlyIds?: string[]; backLabel?: string }) {
  const [items, setItems] = useState<MixedItem[] | null>(null) // fixed at the start: answering changes what is due, but not this round
  const [i, setI] = useState(0)
  const [answer, setAnswer] = useState('')
  const [choice, setChoice] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [result, setResult] = useState<{ ok: boolean; afterwards: string } | null>(null)
  const [right, setRight] = useState(0)
  const uid = useId()
  const head = useRef<HTMLHeadingElement>(null)
  const shownAt = useRef(Date.now())

  useEffect(() => {
    let on = true
    listPacks().then((packs: ConceptPack[]) => { if (on) setItems(mixedReview(onlyIds ? stageMixDue(courses[0], onlyIds, evidence) : dueQueue(courses, evidence, packs, Date.now(), demo).filter((d) => !('formula' in d && d.formula)), packs, evidence)) }).catch(() => { if (on) setItems([]) })
    return () => { on = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { head.current?.focus(); shownAt.current = Date.now() }, [i, items])

  async function submit() {
    const m = items![i]
    const item = m.item
    if (item.type === 'mcq' && choice === null) return
    if (item.type === 'number' && parseNumber(answer) === null) { setErr('Type a number.'); return }
    if (item.type === 'text' && !answer.trim()) return
    setBusy(true); setErr('')
    let ok = false
    let afterwards = ''
    try {
      const g = await gradeItem(item, { choice, answer })
      ok = g.ok
      afterwards = item.keyId ? g.afterwards : ok ? item.afterwards : '' // same release rule as the lesson: sealed ones come from the server only when due
    } catch (e: any) { setErr(e.message); setBusy(false); return }
    setBusy(false)
    onEvidence({ itemId: item.id, conceptId: m.conceptId, rung: m.rung, kind: item.kind, correct: ok, hintsUsed: 0, answer: (item.type === 'mcq' ? item.options?.[choice ?? -1] ?? '' : answer).slice(0, 400), session: sessionId(), at: Date.now(), ms: Date.now() - shownAt.current })
    if (ok) setRight((r) => r + 1)
    setResult({ ok, afterwards })
  }
  function next() { setResult(null); setAnswer(''); setChoice(null); setErr(''); setI(i + 1) }

  if (!items) return <p className="muted" role="status">Picking questions…</p>
  if (items.length === 0) return (
    <div><p>Nothing to mix right now.</p><button className="primary" onClick={onHome}>{backLabel}</button></div>
  )
  if (i >= items.length) return (
    <div role="status">
      <h2 ref={head} tabIndex={-1}>Done — {right} of {items.length} right</h2>
      <button className="primary" onClick={onHome}>{backLabel}</button>
    </div>
  )
  const m = items[i]
  const item = m.item
  return (
    <div className="testout">
      <h2 ref={head} tabIndex={-1}>{m.title}</h2>
      <p className="muted small">Question {i + 1} of {items.length}. No hints here, and the first answer counts.</p>
      <p><MathText text={item.prompt} /></p>
      {item.type === 'mcq' && (
        <fieldset disabled={!!result}><legend className="sr">Choose one</legend>
          {item.options?.map((o, k) => (<label key={k} className="opt"><input type="radio" name={`${uid}-${i}`} checked={choice === k} onChange={() => setChoice(k)} /> <MathText text={o} /></label>))}
        </fieldset>
      )}
      {item.type !== 'mcq' && <><label className="sr" htmlFor={`${uid}-a`}>Your answer</label><textarea id={`${uid}-a`} rows={item.type === 'text' ? 3 : 1} value={answer} disabled={!!result} onChange={(e) => setAnswer(e.target.value)} /></>}
      {err && <p className="err" role="alert">{err}</p>}
      {result ? (
        <>
          <div className={`result ${result.ok ? 'good' : 'bad'}`} role="status">
            <b>{result.ok ? 'Yes, that works.' : 'Not quite yet.'}</b>
            {result.afterwards && <div className="after"><MathText text={result.afterwards} /></div>}
          </div>
          <button className="primary" onClick={next}>{i + 1 >= items.length ? 'Finish' : 'Next'}</button>
        </>
      ) : <button className="primary" onClick={submit} disabled={busy}>{busy ? 'Checking…' : 'Check'}</button>}
    </div>
  )
}
