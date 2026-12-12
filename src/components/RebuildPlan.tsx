import { useEffect, useRef, useState } from 'react'
import type { Course, Evidence } from '../types.ts'
import { putCourse } from '../db.ts'
import { courseProgress, replanCourse } from '../replan.ts'

// Re-plans the whole course with one plan request. Matched concepts keep their old ids, so passed work never moves.
export default function RebuildPlan({ course, evidence, onChanged }: { course: Course; evidence: Evidence[]; onChanged: (c: Course) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(course.query)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = useRef(0) // bumped by Cancel and unmount: a request that finishes after that is ignored
  const sending = useRef(false)
  const ref = useRef<HTMLDialogElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!open || !d || d.open) return
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '') // the browser's modal dialog traps focus and closes on Escape
  }, [open])
  useEffect(() => () => { run.current++ }, [])
  const after = () => { setOpen(false); setErr(''); btn.current?.focus() }
  const close = () => { // Cancel / Escape: forget a request still running
    run.current++; sending.current = false; setBusy(false)
    const d = ref.current
    if (d && typeof d.close === 'function' && d.open) d.close()
    after()
  }

  const progress = () => courseProgress(course, evidence)

  async function submit() {
    if (sending.current) return
    const q = text.trim()
    if (!q) return
    sending.current = true
    const me = ++run.current
    setBusy(true)
    setErr('')
    try {
      const r = await replanCourse(course, evidence, q, { cancelled: () => me !== run.current })
      if ('cancelled' in r) return
      if ('error' in r) { setErr(r.error); return }
      const next = r.course
      onChanged(next)
      close()
    } catch (e: any) {
      if (me === run.current) setErr(e?.message || 'Could not re-plan the course. Nothing was changed.')
    } finally {
      if (me === run.current) { sending.current = false; setBusy(false) }
    }
  }

  async function undo() {
    const p = course.previous
    if (!p || !confirm('Undo the rebuild? The course goes back to its earlier list of concepts, title and level. Anything you started in the new plan that was not in the old one is kept under "From your earlier version".')) return
    const { stages: _s, previous: _p, rebuiltAt: _r, ...keep } = course
    const { started } = await progress().catch(() => ({ started: (id: string) => evidence.some((e) => e.conceptId === id) }))
    const old = new Set(p.concepts.map((k) => k.id))
    const kept = course.concepts.filter((k) => !old.has(k.id) && started(k.id)).map((k) => ({ ...k, earlier: true, prereqs: k.prereqs.filter((x) => old.has(x)) })) // progress made in the new plan stays visible
    const next: Course = { ...keep, query: p.query, title: p.title ?? course.title, intent: p.intent ?? course.intent, concepts: [...p.concepts, ...kept] }
    await putCourse(next)
    onChanged(next)
  }

  return (
    <>
      <button ref={btn} className="link" onClick={() => { setText(course.query); setOpen(true) }}>Rebuild this course</button>{' '}
      {course.previous && <button className="link" onClick={() => void undo()}>Undo rebuild</button>}
      {open && (
        <dialog ref={ref} className="settings" aria-labelledby="rp-h" onClose={after}>
          <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
            <h2 id="rp-h">Rebuild this course</h2>
            <label htmlFor="rp-q" className="small">What should this course teach?</label>
            <textarea id="rp-q" rows={4} value={text} onChange={(e) => setText(e.target.value)} aria-describedby="rp-hint rp-note" />
            <p id="rp-hint" className="small muted">Change anything: more maths, a different country, a new exam board.</p>
            <p id="rp-note" className="small">This re-plans the whole course with your AI key (1 plan request). Everything you have passed stays passed. Lessons are rewritten when you next open them; old versions stay under Versions. You can undo.</p>
            {err && <p className="small" role="alert">{err}</p>}
            <div className="row">
              <button type="submit" className="primary" disabled={busy || !text.trim()}>{busy ? 'Re-planning…' : 'Re-plan course'}</button>
              <button type="button" onClick={close}>Cancel</button>
            </div>
          </form>
        </dialog>
      )}
    </>
  )
}
