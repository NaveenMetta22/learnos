import { useState } from 'react'

interface Rec { at: string; type: string; provider: string; model: string; tokensIn: number; tokensOut: number; estimated: boolean; charsIn: number; charsOut: number; ms: number; ok: boolean; code: string }

// What each kind of call carries. The list shows sizes and names only; the text itself is never kept.
const WHAT: Record<string, string> = {
  outline: 'the course topic, your level and place, and any pages or material you gave',
  concept: 'the lesson: the topic, your level and place, and reference text from the pages listed',
  grade: 'one question and your answer, to mark it',
  judge: 'a short page excerpt or question list, to decide if it is useful',
  sources: 'the topic, to rank reference pages',
  gloss: 'a term and a short page excerpt, to explain it',
  ideas: 'the course title and your level, to suggest what to learn next',
  extend: 'the course map and your level, to plan deeper concepts',
  compare: 'two course maps, to find what is missing',
  transfer: 'a concept you cleared and your place, to write a new situation',
  combine: 'concept titles from your courses, to link them',
  trace: 'one wrong answer and its question, to find where it went wrong',
  story: 'a concept title and your level, to tell it as a short story',
  cite: 'a concept and reference titles, to show where it comes from',
  read: 'text you pasted or opened, to turn it into questions',
  check: 'a question and your answer, to check it',
  diagnose: 'a question and your answer, to find where it went wrong',
  reexplain: 'a concept and the part you missed, to explain it again',
  bridge: 'the concept, the hook and your short guess, to say what is right in it',
  explainback: 'the concept and the explanation you wrote for a friend, to check it',
  search: 'a search phrase made from the topic (no personal details), sent to your search service',
}

export default function CallLog() {
  const [rows, setRows] = useState<Rec[] | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(false)
  async function toggle() {
    if (open) return setOpen(false)
    setOpen(true); setErr('')
    try { const r = await fetch('/api/calls'); if (!r.ok) throw new Error('The list is not available here.'); setRows((await r.json()).calls) } catch (e: any) { setErr(e.message) }
  }
  const types = rows ? [...new Set(rows.map((r) => r.type))] : []
  return (
    <>
      <button className="link" aria-expanded={open} onClick={toggle}>What was sent</button>
      {open && (
        <div className="callog">
          <p className="muted small">Each time the app asks an AI service or a search service, one line is kept here on this computer: when, what for, which service, how much, and how long. The words themselves (your answers, the questions, your keys) are not kept. The last 500 are shown, newest first.</p>
          {err && <p className="err" role="alert">{err}</p>}
          {rows && rows.length === 0 && <p className="muted small">Nothing has been sent yet.</p>}
          {types.length > 0 && <ul className="plain">{types.map((t) => <li key={t} className="small"><b>{t}</b>: sends {WHAT[t] ?? 'what this step needs'}.</li>)}</ul>}
          {rows && rows.length > 0 && (
            <ul className="plain">
              {rows.map((r, i) => (
                <li key={i} className="small">
                  {r.at.slice(0, 19).replace('T', ' ')} UTC, {r.type}, {r.provider || 'unknown'}{r.model ? ` ${r.model}` : ''}: {r.tokensIn} in, {r.tokensOut} out{r.estimated ? ' (est.)' : ''} tokens, {r.charsIn} and {r.charsOut} characters, {(r.ms / 1000).toFixed(1)} s, {r.ok ? 'ok' : `error ${r.code}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  )
}
