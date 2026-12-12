import MathText from './MathText.tsx'
import { useEffect, useId, useState } from 'react'
import type { Evidence, Item } from '../types.ts'
import { gradeItem } from '../api.ts'
import { parseNumber } from '../engine/grade.ts'
import { sessionId } from '../store.ts'
import { markTestedOut, markTestOutTried, testOutTried } from '../db.ts'

// A short check for someone who already knows an idea. No hints, no retries, no skip: the idea counts as cleared only through the same
// correct answers the lesson would have needed (see conceptCleared). Two misses end it, and the lesson is the way forward.
export default function TestOut({ conceptId, title, evidence, loadItems, onEvidence, onLesson, onNext }: { conceptId: string; title: string; evidence: Evidence[]; loadItems: () => Promise<Item[]>; onEvidence: (e: Evidence) => void; onLesson: () => void; onNext?: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [i, setI] = useState(0)
  const [answer, setAnswer] = useState('')
  const [choice, setChoice] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [right, setRight] = useState(0)
  const [wrong, setWrong] = useState(0)
  const [finished, setFinished] = useState(false)
  const [log, setLog] = useState<Evidence[]>([])
  const uid = useId()
  const [blocked, setBlocked] = useState(false) // a check that was started once is over, finished or not (db.meta `testout-tried:<id>`)
  useEffect(() => { let on = true; testOutTried(conceptId).then((t) => { if (on) setBlocked(t) }); return () => { on = false } }, [conceptId])

  async function start() {
    setBusy(true); setErr('')
    try {
      if (await testOutTried(conceptId)) { setBlocked(true); return }
      const seen = new Set(evidence.filter((e) => e.conceptId === conceptId).map((e) => e.itemId))
      const fresh = (await loadItems()).filter((x) => !seen.has(x.id))
      const pick: Item[] = []
      for (const kind of ['core', 'transfer', 'why'] as const) { const f = fresh.find((x) => x.kind === kind && !pick.includes(x)); if (f) pick.push(f) }
      for (const x of fresh) if (pick.length < 3 && !pick.includes(x)) pick.push(x)
      if (pick.length < 3 || !pick.some((x) => x.kind === 'transfer' || x.kind === 'why')) throw new Error('Not enough new questions for a check. Start the lesson instead.')
      await markTestOutTried(conceptId) // BEFORE the first question shows: leaving or reloading now still counts as a failed check
      setItems(pick)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  async function submit() {
    const item = items![i]
    setBusy(true); setErr('')
    let ok = false
    try {
      if (item.type === 'mcq' && choice === null) return
      if (item.type === 'number' && parseNumber(answer) === null) { setErr('Type a number.'); return }
      if (item.type === 'text' && !answer.trim()) return
      ok = (await gradeItem(item, { choice, answer })).ok
    } catch (e: any) { setErr(e.message); return } finally { setBusy(false) }
    const rec: Evidence = { itemId: item.id, conceptId, rung: 0, kind: item.kind, correct: ok, hintsUsed: 0, session: sessionId(), at: Date.now(), source: 'testout' }
    const all = [...log, rec]
    setLog(all)
    onEvidence(rec) // every answer is evidence the moment it is given
    const w = wrong + (ok ? 0 : 1)
    if (ok) setRight((r) => r + 1); else setWrong(w)
    setAnswer(''); setChoice(null)
    if (w >= 2 || i + 1 >= items!.length) {
      // Only a check with every answer right clears the idea; any other end leaves it for the lesson, and the check cannot be retaken.
      if (w === 0 && ok) await markTestedOut(conceptId)
      setFinished(true)
    } else setI(i + 1)
  }

  if (finished) {
    const passed = wrong < 2 && right === items!.length
    return (
      <div role="status">
        <p>{passed ? `Cleared. You already knew ${title}.` : `Not quite yet on ${title}. That is fine: the lesson will get you there.`}</p>
        {!passed && <button className="primary" onClick={onLesson}>Start the lesson</button>}
        {passed && onNext && <button className="primary" onClick={onNext}>Next</button>}
      </div>
    )
  }
  if (blocked && !items) return <p className="muted small">The check was already tried. The lesson is the way to clear this one.</p>
  if (!items) return (
    <div>
      <button className="link" onClick={start} disabled={busy}>{busy ? 'Preparing…' : 'Know this already? Take a 3-question check'}</button>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  )
  const item = items[i]
  return (
    <div className="testout">
      <p className="muted small">Question {i + 1} of {items.length}. No hints here, and the first answer counts.</p>
      <p><MathText text={item.prompt} /></p>
      {item.type === 'mcq' && (
        <fieldset><legend className="sr">Choose one</legend>
          {item.options?.map((o, k) => (<label key={k} className="opt"><input type="radio" name={`${uid}-${i}`} checked={choice === k} onChange={() => setChoice(k)} /> <MathText text={o} /></label>))}
        </fieldset>
      )}
      {item.type !== 'mcq' && <><label className="sr" htmlFor={`${uid}-a`}>Your answer</label><textarea id={`${uid}-a`} rows={item.type === 'text' ? 3 : 1} value={answer} onChange={(e) => setAnswer(e.target.value)} /></>}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="primary" onClick={submit} disabled={busy}>{busy ? 'Checking…' : 'Check'}</button>
    </div>
  )
}
