import type { Ask, Clarification } from '../types.ts'
import AskPanel from './AskPanel.tsx'
import { useState } from 'react'

// "Check these": questions that did not block the plan or lesson. Answering stores them on the course and re-runs the step with the answers.
export default function CheckThese({ asks, onAnswer }: { asks: Ask[]; onAnswer: (asks: Ask[], answers: Record<string, string>) => Promise<void> | void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!asks.length) return null
  return (
    <section className="notice checkthese" aria-label="Check these">
      <AskPanel
        title="Check these"
        busy={busy}
        items={asks.slice(0, 3).map((a) => ({ id: a.id, question: a.ask, why: a.why, ...(a.options?.length ? { options: a.options } : {}) }))}
        onDone={async (ans) => { setBusy(true); setErr(''); try { await onAnswer(asks.slice(0, 3), ans) } catch (e: any) { setErr(e?.message || 'Could not apply your answers. They are saved.') } finally { setBusy(false) } }}
      />
      <p className="small muted">The plan used its best guess until you answer.</p>
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  )
}

// What was assumed, shown as a muted line the learner can change.
export function Assumptions({ items, notes = [], onChange }: { items: Clarification[]; notes?: string[]; onChange?: (c: Clarification, answer: string) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const [text, setText] = useState('')
  if (!items.length && !notes.length) return null
  return (
    <div className="assumptions small muted">
      {items.map((c) => (
        <p key={c.askId}>
          Assumption: {c.answer ? `${c.ask} ${c.answer}` : `${c.ask} (left to best judgement)`}.{' '}
          {onChange && <button type="button" className="link" aria-expanded={open === c.askId} onClick={() => { setOpen(open === c.askId ? null : c.askId); setText('') }}>Change</button>}
          {open === c.askId && onChange && (
            <span className="row">
              <label className="sr" htmlFor={`as-${c.askId}`}>{c.ask}</label>
              <input id={`as-${c.askId}`} type="text" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
              <button type="button" disabled={!text.trim()} onClick={() => { onChange(c, text.trim()); setOpen(null) }}>Save</button>
            </span>
          )}
        </p>
      ))}
      {notes.map((n, i) => <p key={i}>Assumption: {n}</p>)}
    </div>
  )
}
