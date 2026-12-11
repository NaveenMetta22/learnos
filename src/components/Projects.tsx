import { useEffect, useRef, useState } from 'react'
import type { Course, Idea, Project } from '../types.ts'
import { deleteProject, getIdeas, listProjects, putProject, setIdeas } from '../db.ts'
import { getIdeas as fetchIdeas } from '../api.ts'
import Scratchpad from './Scratchpad.tsx'

// Small new projects that fit what the learner already understands. They work on them here and write them up here.
interface Props {
  course: Course
  tops: Map<string, number> // -2 not started, -1 started, >=0 understood
}

const KIND = { conceptual: 'Conceptual: worked out on paper', technical: 'Technical: built, coded or measured' } as const

function Section({ id, label, ph, value, onSave }: { id: string; label: string; ph: string; value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  const t = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(t.current), [])
  return (
    <>
      <label className="lbl" htmlFor={id}>{label}</label>
      <textarea id={id} rows={3} placeholder={ph} value={v} onChange={(e) => { setV(e.target.value); window.clearTimeout(t.current); const x = e.target.value; t.current = window.setTimeout(() => onSave(x), 400) }} onBlur={() => onSave(v)} />
    </>
  )
}

export function Workspace({ p, onChange, onDelete }: { p: Project; onChange: (p: Project) => void; onDelete: () => void }) {
  const [padOpen, setPadOpen] = useState(false)
  const [sure, setSure] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const latest = useRef(p)
  latest.current = p
  const save = (patch: Partial<Project>) => onChange({ ...latest.current, ...patch })
  useEffect(() => () => window.clearTimeout(timer.current), [])

  return (
    <div className="workspace">
      <h4>To do</h4>
      <ul className="to-do">
        {p.steps.map((s, i) => (
          <li key={i}>
            <label htmlFor={`${p.id}-s${i}`}>{s.text}</label>
            <input id={`${p.id}-s${i}`} type="checkbox" className="tick" checked={s.done} onChange={(e) => save({ steps: p.steps.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)) })} />
          </li>
        ))}
      </ul>
      {p.deliverable && <p className="small"><b>At the end you will have:</b> {p.deliverable}</p>}
      {([['plan', 'Plan', 'What do you want to find out or make, and what will you do first?'], ['how', 'How it works', 'Explain how it works, step by step, in your own words.'], ['why', 'Why', 'Why does it work that way? What would change if one thing were different?'], ['notes', 'Findings', 'What you tried, what you found, what surprised you, what you would change.']] as const).map(([k, label, ph]) => (
        <Section key={k} id={`${p.id}-${k}`} label={label} ph={ph} value={(p as any)[k] ?? ''} onSave={(v) => save({ [k]: v } as Partial<Project>)} />
      ))}
      <div className="row">
        <button aria-expanded={padOpen} onClick={() => setPadOpen(!padOpen)}>{padOpen ? 'Hide sketch pad' : 'Sketch pad'}</button>
        <button className={p.status === 'active' ? 'primary' : ''} onClick={() => save({ status: p.status === 'active' ? 'done' : 'active' })}>{p.status === 'active' ? 'Mark finished' : 'Reopen'}</button>
        {!sure ? <button className="link" onClick={() => setSure(true)}>Delete project</button> : <button onClick={onDelete}>Yes, delete it and its write-up</button>}
      </div>
      {padOpen && <Scratchpad strokes={p.ink} onChange={(ink) => save({ ink })} />}
    </div>
  )
}

export default function Projects({ course, tops }: Props) {
  const [projects, setProjects] = useState<Project[]>([])
  const [ideas, setIdeaList] = useState<Idea[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)

  const title = (id: string) => course.concepts.find((k) => k.id === id)?.title ?? ''
  const known = course.concepts.filter((k) => (tops.get(k.id) ?? -2) >= 0).map((k) => ({ id: k.id, title: k.title }))
  const learning = course.concepts.filter((k) => (tops.get(k.id) ?? -2) === -1).map((k) => ({ id: k.id, title: k.title }))

  useEffect(() => {
    listProjects(course.id).then(setProjects).catch(() => {})
    getIdeas(course.id).then(setIdeaList).catch(() => {})
  }, [course.id])

  async function suggest() {
    setBusy(true)
    setErr('')
    try {
      const fresh = await fetchIdeas({
        stage: course.intent.stage, level: course.intent.level, region: course.intent.region, place: course.intent.place, course: course.title,
        known, learning, existing: [...projects.map((p) => p.title), ...ideas.map((i) => i.title)],
      })
      const next = [...ideas, ...fresh]
      setIdeaList(next)
      await setIdeas(course.id, next)
    } catch (e: any) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const dropIdea = (id: string) => {
    const next = ideas.filter((i) => i.id !== id)
    setIdeaList(next)
    setIdeas(course.id, next).catch(() => {})
  }
  async function start(i: Idea) {
    const now = Date.now()
    const p: Project = {
      id: `p${now.toString(36)}`, courseId: course.id, title: i.title, kind: i.kind, pitch: i.pitch,
      uses: i.uses.map(title).filter(Boolean), needsToLearn: i.needsToLearn,
      steps: (i.steps.length ? i.steps : ['Write down what you want to find out.']).map((text) => ({ text, done: false })),
      deliverable: i.deliverable, notes: '', ink: [], status: 'active', createdAt: now, updatedAt: now,
    }
    await putProject(p)
    setProjects([p, ...projects])
    dropIdea(i.id)
    setOpenId(p.id)
  }
  const update = (p: Project) => {
    setProjects((ps) => ps.map((x) => (x.id === p.id ? { ...p, updatedAt: Date.now() } : x)))
    putProject(p).catch(() => setErr('Could not save on this device. Free some space and try again.'))
  }
  const remove = async (id: string) => {
    await deleteProject(id)
    setProjects((ps) => ps.filter((p) => p.id !== id))
  }

  // Ready now (uses only what you understand, no new learning) first, then the ones that need a little more.
  const sorted = [...ideas].sort((a, b) => a.needsToLearn.length - b.needsToLearn.length)
  const ordered = [...projects].sort((a, b) => (a.status === b.status ? b.updatedAt - a.updatedAt : a.status === 'active' ? -1 : 1))

  return (
    <section aria-labelledby="proj-h">
      <h2 id="proj-h" className="sr">Projects</h2>
      <div className="row">
        <button onClick={suggest} disabled={busy || known.length === 0}>{busy ? 'Thinking up ideas…' : ideas.length ? 'More ideas' : 'Suggest project ideas'}</button>
      </div>
      <p className="muted small">Small new projects built from what you already understand. Some are worked out on paper, some are built. They are ideas to try, not a promise that nobody has done something similar.</p>
      {known.length === 0 && <p className="notice small">Understand one concept first. Then ideas that use it will appear here.</p>}
      {err && <p className="err" role="alert">{err}</p>}

      {sorted.length > 0 && (
        <ul className="plain ideas">
          {sorted.map((i) => (
            <li key={i.id} className="source">
              <p className="muted small">{KIND[i.kind]}{i.needsToLearn.length === 0 ? ', ready now' : ''}</p>
              <h3>{i.title}</h3>
              <p>{i.pitch}</p>
              {i.uses.length > 0 && <p className="small"><b>Uses what you know:</b> {i.uses.map(title).filter(Boolean).join(', ')}</p>}
              {i.needsToLearn.length > 0 && <p className="small"><b>Learn first:</b> {i.needsToLearn.join(', ')}</p>}
              <div className="row">
                <button className="primary" onClick={() => start(i)}>Start this project</button>
                <button className="link" onClick={() => dropIdea(i.id)}>Not for me</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {ordered.length > 0 && (
        <>
          <h3 className="sub">Your projects</h3>
          <ul className="plain ideas">
            {ordered.map((p) => {
              const done = p.steps.filter((s) => s.done).length
              const open = openId === p.id
              return (
                <li key={p.id} className="source">
                  <p className="muted small">{p.kind === 'technical' ? 'Technical' : 'Conceptual'}, {p.status === 'done' ? 'finished' : `${done} of ${p.steps.length} steps done`}</p>
                  <h3>{p.title}</h3>
                  <p className="small">{p.pitch}</p>
                  <button className="link" aria-expanded={open} onClick={() => setOpenId(open ? null : p.id)}>{open ? 'Close workspace' : 'Open workspace'}</button>
                  {open && <Workspace p={p} onChange={update} onDelete={() => remove(p.id)} />}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
