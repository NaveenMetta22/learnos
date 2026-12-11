import { useState } from 'react'
import type { Intent } from '../types.ts'
import { explainBack } from '../api.ts'
import { countWords, MAX_WORDS, PARTS, PART_LABEL, type ExplainBack as Result } from '../engine/explainback.ts'

// Teach it to a friend: optional, after a level is cleared. Gives no mastery credit; one short model call checks the four rubric parts.
export default function ExplainBack({ intent, concept, rungLabel, lesson, openIds }: { intent: Intent; concept: string; rungLabel: string; lesson: string; openIds: string[] }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [res, setRes] = useState<Result | null>(null)
  const n = countWords(text)
  async function run() {
    setBusy(true); setErr(''); setRes(null)
    try { setRes(await explainBack({ intent, concept, rung: rungLabel, lesson, text, openIds })) } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <details className="about">
      <summary>Explain it to a friend (optional)</summary>
      <p className="muted small">Write it as if for someone new to this, in {MAX_WORDS} words or fewer. It checks your ideas and rewords your own sentences. It does not count toward understanding.</p>
      <label className="sr" htmlFor="eb">Your explanation</label>
      <textarea id="eb" rows={4} value={text} onChange={(e) => { setText(e.target.value); setRes(null) }} placeholder="Say what it is, how it works, when it stops working, and one example." />
      <div className="row">
        <button onClick={run} disabled={busy || n === 0 || n > MAX_WORDS}>{busy ? 'Checking…' : 'Check my explanation'}</button>
        <span className={`small ${n > MAX_WORDS ? 'err' : 'muted'}`}>{n} / {MAX_WORDS} words</span>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      {res && (
        <div className="eb" aria-live="polite">
          <ul className="plain">
            {PARTS.map((k) => (<li key={k}><b>{PART_LABEL[k]}:</b> {res.parts[k].present ? 'yes' : 'not yet'}{res.parts[k].note ? `. ${res.parts[k].note}` : ''}</li>))}
          </ul>
          {res.comment && <p>{res.comment}</p>}
          {res.polished ? (
            <div className="ba">
              <div><b>Yours</b><p>{text.trim()}</p></div>
              <div><b>Your sentences, reworded (same ideas)</b><p>{res.polished}</p></div>
            </div>
          ) : <p className="muted small">No safe rewording this time. Your own text stands.</p>}
        </div>
      )}
    </details>
  )
}
