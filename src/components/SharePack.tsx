import { useState } from 'react'
import type { Course } from '../types.ts'

// Saves the course as a study pack file. Lessons and outline only: no questions, answers, progress, name or keys.
export default function SharePack({ course }: { course: Course }) {
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState(false)
  const [place, setPlace] = useState(false)
  const [err, setErr] = useState('')
  async function save() {
    setErr('')
    try {
      const { exportStudyPack } = await import('../studypackdb.ts')
      const text = await exportStudyPack(course, { includeNotes: notes, includePlace: place })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
      a.download = `${course.title.replace(/[^\w\- ]+/g, '').trim() || 'course'}.learnos-pack.json`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (e: any) { setErr(e.message) }
  }
  return (
    <div className="small">
      <button className="link" onClick={() => setOpen(!open)} aria-expanded={open}>Share as a study pack</button>
      {open && (
        <div>
          <p className="muted">Saves a file with the outline, the lessons you have opened and their source links. It has no questions, answers, progress or name. Whoever opens it gets their own questions.</p>
          <label><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /> Include my notes</label><br />
          <label><input type="checkbox" checked={place} onChange={(e) => setPlace(e.target.checked)} /> Include my place</label>
          <p><button onClick={save}>Save the study pack</button></p>
          {err && <p className="err" role="alert">{err}</p>}
        </div>
      )}
    </div>
  )
}
