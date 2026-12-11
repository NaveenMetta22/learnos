import { useEffect, useState } from 'react'
import type { Course } from '../types.ts'
import { HOSTED } from '../keys.ts'

// Owner side of "Share on your network" (only when the app was started with npm run tablet and the guest code is on).
const getCfg = () => fetch('/api/guestcfg').then((r) => (r.ok ? r.json() : null)).catch(() => null)
const post = (path: string, body: unknown) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

// A tick on the course page and the Book: guests can then read this course (lessons only) and take a copy. Off by default.
export function ShareToggle({ course }: { course: Course }) {
  const key = `learnos.share.${course.id}`
  const [cfg, setCfg] = useState<any>(null)
  const [on, setOn] = useState(() => localStorage.getItem(key) === '1')
  const [err, setErr] = useState('')
  const push = async () => {
    const { exportStudyPack } = await import('../studypackdb.ts') // same rules as a study pack: no questions, answers, notes, progress or place
    const pack = JSON.parse(await exportStudyPack(course, { includeNotes: false, includePlace: false }))
    const r = await post('/api/share', { id: course.id, by: localStorage.getItem('learnos.name') ?? '', pack })
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Could not share.')
  }
  useEffect(() => { if (!HOSTED) void getCfg().then(setCfg) }, [])
  useEffect(() => { if (cfg?.guests && on) push().catch(() => {}) }, [cfg?.guests]) // eslint-disable-line react-hooks/exhaustive-deps -- refresh the shared copy when this page opens
  if (HOSTED || !cfg?.guests) return null
  async function change(v: boolean) {
    setErr('')
    try {
      if (v) await push(); else await post('/api/share', { id: course.id, remove: true })
      localStorage.setItem(key, v ? '1' : '0'); setOn(v)
    } catch (e: any) { setErr(e.message) }
  }
  return (
    <p className="small">
      <label><input type="checkbox" checked={on} onChange={(e) => void change(e.target.checked)} /> Show on my network</label>{' '}
      <span className="muted">People you gave the guest code can read this course's lessons and copy it. No answers, notes or progress are shared.</span>
      {err && <span className="err" role="alert"> {err}</span>}
    </p>
  )
}

// Settings: guests and the owner's AI keys.
export function GuestSettings() {
  const [cfg, setCfg] = useState<any>(null)
  const [cap, setCap] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => { if (!HOSTED) void getCfg().then((c) => { setCfg(c); if (c) setCap(String(c.cap)) }) }, [])
  if (HOSTED || !cfg?.guests) return null
  const save = async (keys: boolean, capN: number) => {
    setErr('')
    try { const r = await post('/api/guestcfg', { keys, cap: capN }); if (!r.ok) throw new Error('Could not save.'); const c = await r.json(); setCfg({ ...cfg, ...c }); setCap(String(c.cap)) } catch (e: any) { setErr(e.message) }
  }
  return (
    <>
      <h3 className="shelfh">Guests on your network</h3>
      <label className="small"><input type="checkbox" checked={cfg.keys} onChange={(e) => void save(e.target.checked, Number(cap))} /> Let guests use my AI keys (guests who paste their own key never use yours)</label>
      <label className="lbl" htmlFor="gcap">Guest AI use limit per day, shared by all guests</label>
      <div className="row"><input id="gcap" type="number" min={1000} step={10000} value={cap} onChange={(e) => setCap(e.target.value)} /><button onClick={() => void save(cfg.keys, Number(cap))}>Save cap</button></div>
      <p className="muted small">Guests used {cfg.used.toLocaleString()} of {cfg.cap.toLocaleString()} units of AI use today.</p>
      {err && <p className="err" role="alert">{err}</p>}
    </>
  )
}
