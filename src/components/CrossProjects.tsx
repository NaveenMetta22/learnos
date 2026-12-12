import { useEffect, useMemo, useState } from 'react'
import type { Course, Evidence, Depth, Project } from '../types.ts'
import { deleteProject, listProjects, putProject } from '../db.ts'
import { Workspace } from './Projects.tsx'
import { fieldOf } from '../types.ts'
import type { Outline } from '../types.ts'
import { getCombined, getOutline } from '../api.ts'
import type { Combined } from '../api.ts'
import { courseConcepts } from '../courseConcepts.ts'
import { conceptCleared, DEFAULT_CONFIG, DEMO_CONFIG } from '../engine/depth.ts'

// Transfer: carry what you learned into a different system. Projects here combine two or more of YOUR fields, and anything the
// project needs that you have not learned comes as a short boost (a Basic course) instead of a gap.
const CROSS = 'cross' // projects that belong to no single course are filed under this id

export default function CrossProjects({ courses, evidence, demo, onNewCourse }: { courses: Course[]; evidence: Evidence[]; demo: boolean; onNewCourse: (q: string, o: Outline, d?: Depth) => void }) {
  const cfg = demo ? DEMO_CONFIG : DEFAULT_CONFIG
  const fields = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const c of courses) for (const k of courseConcepts(c)) if (conceptCleared(evidence, k.id, cfg)) m.set(fieldOf(c), [...(m.get(fieldOf(c)) ?? []), k.title])
    return [...m].map(([field, concepts]) => ({ field, concepts: concepts.slice(-8) }))
  }, [courses, evidence, cfg])
  const [list, setList] = useState<Combined[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [mine, setMine] = useState<Project[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  useEffect(() => { listProjects(CROSS).then(setMine).catch(() => {}) }, [])
  const key = (t: string) => t.trim().toLowerCase()
  const seen = new Set<string>() // one card per title, and no suggestion that is already saved
  const fresh = (list ?? []).filter((p) => !mine.some((m) => key(m.title) === key(p.title)) && !seen.has(key(p.title)) && !!seen.add(key(p.title)))

  const change = (p: Project) => { setMine((m) => m.map((x) => (x.id === p.id ? p : x))); putProject(p).catch(() => setErr('Could not save on this device.')) }
  const shown = mine.filter((p, i) => mine.findIndex((x) => x.id === p.id || key(x.title) === key(p.title)) === i)
  const saved = shown.length > 0 && (
    <>
      <h3 className="sub">Your combined projects</h3>
      <ul className="plain ideas">
        {shown.map((p) => (
          <li key={p.id} className="source">
            <p className="muted small">{p.status === 'done' ? 'Finished' : `${p.steps.filter((x) => x.done).length} of ${p.steps.length} steps done`}. Uses: {p.uses.join('; ')}</p>
            <h3>{p.title}</h3>
            <p className="small">{p.pitch}</p>
            <button className="link" aria-expanded={openId === p.id} onClick={() => setOpenId(openId === p.id ? null : p.id)}>{openId === p.id ? 'Close workspace' : 'Open workspace'}</button>
            {openId === p.id && <Workspace p={p} onChange={change} onDelete={async () => { await deleteProject(p.id); setMine((m) => m.filter((x) => x.id !== p.id)) }} />}
          </li>
        ))}
      </ul>
    </>
  )
  if (fields.length < 2) return (
    <div>
    <div className="notice">
      <p><b>Transfer combines your fields.</b> Clear a few concepts in at least two different fields, then come back. You will get projects that use them together.</p>
      <p className="muted small">So far: {fields.length ? fields.map((f) => `${f.field} (${f.concepts.length})`).join(', ') : 'nothing cleared yet'}.</p>
    </div>
    {saved}
    </div>
  )
  const ref = courses[0]?.intent
  async function suggest() {
    setBusy(true); setErr('')
    try { setList(await getCombined(fields, ref?.level ?? 'general', ref?.region ?? 'general', ref?.place)) } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  async function start(p: Combined) {
    const now = Date.now()
    const pr: Project = {
      id: `x${now.toString(36)}`, courseId: CROSS, title: p.title, kind: 'technical', pitch: p.idea,
      uses: p.uses.map((u) => `${u.concept} (${u.field})`), needsToLearn: p.boosts.map((b) => b.topic),
      steps: (p.steps.length ? p.steps : ['Write down what you want to build.']).map((text) => ({ text, done: false })),
      deliverable: '', notes: '', ink: [], status: 'active', createdAt: now, updatedAt: now,
    }
    try { await putProject(pr) } catch { return setErr('Could not save on this device. Free some space and try again.') }
    setMine((m) => [pr, ...m]); setList((l) => l?.filter((x) => key(x.title) !== key(p.title)) ?? null); setOpenId(pr.id)
  }
  async function boost(topic: string) {
    setBusy(true); setErr('')
    try { const o = await getOutline(topic, 'basic'); if (o.ok === false) throw new Error(o.clarify ?? 'Say a little more about that topic.'); onNewCourse(topic, o, 'basic') } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <div>
      <p className="muted small">Your fields: {fields.map((f) => `${f.field} (${f.concepts.length} cleared)`).join(', ')}.</p>
      <div className="row"><button className="primary" onClick={suggest} disabled={busy}>{busy && !list ? 'Designing projects…' : list ? 'Suggest different projects' : 'Suggest projects that combine my fields'}</button></div>
      {err && <p className="err" role="alert">{err}</p>}
      {list && fresh.length === 0 && <p>No project that truly combines your fields came back. Try again.</p>}
      {fresh.map((p, i) => (
        <article key={i} className="panel">
          <h3>{p.title}</h3>
          <p>{p.idea}</p>
          <p className="small"><b>Uses what you learned:</b> {p.uses.map((u) => `${u.concept} (${u.field})`).join('; ')}.</p>
          {p.steps.length > 0 && <ol className="derive">{p.steps.map((s, k) => (<li key={k}>{s}</li>))}</ol>}
          <div className="row"><button className="primary" onClick={() => start(p)}>Start this project</button></div>
          {p.boosts.length > 0 && (
            <>
              <p className="small"><b>A small boost first:</b></p>
              <ul className="plain">{p.boosts.map((b, k) => (<li key={k} className="between"><span>{b.topic} <span className="muted small">{b.why}</span></span><button onClick={() => boost(b.topic)} disabled={busy}>Learn the basics</button></li>))}</ul>
            </>
          )}
        </article>
      ))}
      {saved}
    </div>
  )
}
