import { useState } from 'react'
import type { Course } from '../types.ts'
import { compareCourse } from '../api.ts'
import type { Comparison, Missing } from '../api.ts'

// Paste another course outline or syllabus. See what is already covered and what is missing, then add the missing topics where they fit.
export default function CompareCourse({ course, onAdd, initialText = '' }: { course: Course; onAdd: (picks: Missing[]) => Promise<void>; initialText?: string }) {
  const [text, setText] = useState(initialText)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [res, setRes] = useState<Comparison | null>(null)
  const [pick, setPick] = useState<Set<string>>(new Set())
  const [done, setDone] = useState('')
  const title = (id: string) => course.concepts.find((c) => c.id === id)?.title ?? ''
  async function run() {
    setBusy(true); setErr(''); setRes(null); setDone('')
    try {
      const r = await compareCourse(course, text)
      setRes(r)
      setPick(new Set(r.missing.map((m) => m.title)))
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  async function add() {
    const picks = res!.missing.filter((m) => pick.has(m.title))
    setBusy(true); setErr('')
    try { await onAdd(picks); setDone(`Added ${picks.length} topic${picks.length === 1 ? '' : 's'} where they fit. They are listed in the contents.`); setRes(null); setText('') } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="compare">
      <p className="muted small">Paste the topics of another course, a syllabus or a book’s contents. The app shows what you already cover and what is missing, and adds the missing topics in a sensible place.</p>
      <label className="sr" htmlFor="cmp">Other course outline</label>
      <textarea id="cmp" rows={5} maxLength={8000} placeholder="Paste the other outline here" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row"><button className="primary" onClick={run} disabled={busy || text.trim().length < 20}>{busy ? 'Comparing…' : 'Compare'}</button></div>
      {err && <p className="err" role="alert">{err}</p>}
      {done && <p className="notice" role="status">{done}</p>}
      {res && (
        <>
          <p><b>{res.covered.length}</b> topics are already covered{res.covered.length ? ':' : '.'}</p>
          {res.covered.length > 0 && <ul className="plain small muted">{res.covered.map((c, i) => (<li key={i}>{c.theirs} → {title(c.ours)}</li>))}</ul>}
          {res.missing.length === 0 ? <p>Nothing is missing.</p> : (
            <>
              <p><b>{res.missing.length}</b> missing:</p>
              <ul className="plain">
                {res.missing.map((m) => (
                  <li key={m.title}>
                    <label className="between">
                      <span><b>{m.title}</b> <span className="muted small">after {title(m.afterId)}. {m.oneLine}</span></span>
                      <input type="checkbox" className="tick" checked={pick.has(m.title)} onChange={(e) => setPick((s) => { const n = new Set(s); if (e.target.checked) n.add(m.title); else n.delete(m.title); return n })} />
                    </label>
                  </li>
                ))}
              </ul>
              <div className="row"><button className="primary" onClick={add} disabled={busy || pick.size === 0}>Add the ticked topics</button></div>
            </>
          )}
        </>
      )}
    </div>
  )
}
