import { useState } from 'react'

// Opens a .learnos-pack.json from someone else as a new course. Nothing existing is changed.
export default function OpenPack() {
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  async function pick(f?: File) {
    setMsg(''); setErr('')
    if (!f) return
    try {
      const { importStudyPack } = await import('../studypackdb.ts')
      const c = await importStudyPack(await f.text())
      setMsg(`Added “${c.title}” as a new course. Questions are written for you when you practise.`)
      setTimeout(() => location.reload(), 1200)
    } catch (e: any) { setErr(e.message) }
  }
  return (
    <div className="openpack">
      <label className="lbl" htmlFor="openpack">Open a study pack</label>
      <input id="openpack" type="file" accept="application/json,.json" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
      <p className="muted small">A course file from another learner. It opens as a new course with its lessons. It has no questions or answers; the AI writes those for you.</p>
      {msg && <p className="small" role="status">{msg}</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  )
}
