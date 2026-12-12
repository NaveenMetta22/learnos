import { useEffect, useMemo, useState } from 'react'
import { fieldOf } from '../types.ts'
import type { ConceptPack, Course, Evidence, Outline, CardState, Depth } from '../types.ts'
import { agoText, dueConcepts, dueQueue, examDays, withoutOpen, type QItem } from '../engine/review.ts'
import { listPacks } from '../db.ts'
import FormulaCard from './FormulaCard.tsx'
import { levelName } from '../engine/levels.ts'
import { DEFAULT_CONFIG, DEMO_CONFIG, topMastered } from '../engine/depth.ts'
import { classify } from '../engine/profile.ts'
import AddLine from './AddLine.tsx'
import { courseConcepts } from '../courseConcepts.ts'
import OpenPack from './OpenPack.tsx'

interface Props {
  courses: Course[]
  evidence: Evidence[]
  onEvidence: (e: Evidence) => void
  demo: boolean
  cursor: { courseId: string; conceptId: string } | null
  cursorState: CardState | null
  onContinue: () => void
  name: string
  onOpenField: (field: string) => void
  onOpenCourse: (id: string) => void
  onOpenConcept: (courseId: string, conceptId: string) => void
  onNewCourse: (q: string, o: Outline, depth?: Depth) => void
  onAddToCourse: (c: Course, title: string) => void
  onMixed?: () => void
  onRename: (subject: string, to: string) => void
  onArchive: (id: string) => void
  archived: Course[]
  onRestore: (id: string) => void
  onDelete: (id: string) => void
}

// Typed confirmation, inline: Delete stays disabled until the learner types "delete".
export function ConfirmDelete({ label, onConfirm, onCancel }: { label: string; onConfirm: () => void; onCancel: () => void }) {
  const [t, setT] = useState('')
  const ok = t.trim().toLowerCase() === 'delete'
  return (
    <form className="inputrow confirmdel" onSubmit={(e) => { e.preventDefault(); if (ok) onConfirm() }} onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}>
      <label htmlFor="del-typed" className="small">Type “delete” to remove {label} for good. This cannot be undone.</label>
      <input id="del-typed" value={t} onChange={(e) => setT(e.target.value)} autoComplete="off" autoFocus />
      <button type="submit" disabled={!ok}>Delete forever</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </form>
  )
}


export default function Home(p: Props) {
  const cfg = p.demo ? DEMO_CONFIG : DEFAULT_CONFIG
  const [packs, setPacks] = useState<ConceptPack[]>([])
  const [open, setOpen] = useState<QItem | null>(null) // kept apart from the list: answering makes the card not due, but its formula must stay on screen
  useEffect(() => { listPacks().then(setPacks).catch(() => setPacks([])) }, [p.courses])
  const due = useMemo(() => withoutOpen(dueQueue(p.courses, p.evidence, packs, Date.now(), p.demo), open), [p.courses, p.evidence, packs, p.demo, open])
  const exams = useMemo(() => p.courses.map((c) => ({ c, days: examDays(c), n: dueConcepts([c], p.evidence, Date.now(), p.demo, 999).length })).filter((x) => x.days !== null), [p.courses, p.evidence, p.demo])
  const byField = useMemo(() => {
    const m = new Map<string, Course[]>()
    for (const c of p.courses) m.set(fieldOf(c), [...(m.get(fieldOf(c)) ?? []), c])
    return [...m.entries()]
  }, [p.courses])

  const cc = p.cursor ? p.courses.find((c) => c.id === p.cursor!.courseId) : undefined
  const ck = cc?.concepts.find((k) => k.id === p.cursor!.conceptId)
  const where = p.cursorState
    ? p.cursorState.phase === 'practice'
      ? 'Practice'
      : p.cursorState.phase === 'done'
        ? 'Finished a level'
        : p.cursorState.phase === 'explain'
          ? 'Reading the idea'
          : 'Making a guess'
    : ''

  if (p.courses.length === 0)
    return (
      <div className="wrap first">
        <div className="band"><h1>What do you want to learn?</h1></div>
        <AddLine starters courses={[]} onNewCourse={p.onNewCourse} onAddToCourse={p.onAddToCourse} />
        <OpenPack />
      </div>
    )

  return (
    <div className="wrap home">
      <h1 className="homeh">{p.name ? `${p.name}’s shelves` : 'Your shelves'} <span className="muted small">{p.courses.length} course{p.courses.length === 1 ? '' : 's'}, {byField.length} {byField.length === 1 ? 'shelf' : 'shelves'}</span></h1>

      {cc && ck && (
        <div className="strip" role="region" aria-label="Pick up where you left off">
          <span>
            <span className="small muted">Continue</span>
            <b> {fieldOf(cc)} › {cc.title}</b> · {ck.title}{where ? ` · ${where}` : ''}
          </span>
          <button className="primary" onClick={p.onContinue}>Continue</button>
        </div>
      )}

      <div className="g12 homegrid">
        <div className="span9 shelves">
          {byField.map(([field, cs]) => (
            <Shelf {...p} key={field} field={field} courses={cs} cfg={cfg} />
          ))}
        </div>
        <aside className="span3 side" aria-label="Add and review">
          <section aria-labelledby="add-h">
            <h2 id="add-h" className="shelfh">Add a topic</h2>
            <AddLine courses={p.courses} onNewCourse={p.onNewCourse} onAddToCourse={p.onAddToCourse} />
            <OpenPack />
          </section>
          <section className="due" aria-labelledby="due-h">
            <h2 id="due-h" className="shelfh">Due for a look</h2>
            {open?.formula && <FormulaCard key={open.formula.id} pack={packs.find((k) => k.id === open.conceptId)!} rung={open.formula.rung} onEvidence={p.onEvidence} onDone={() => setOpen(null)} />}
            {due.length === 0 && !open ? (
              <p className="muted small">Nothing is fading yet.</p>
            ) : (
              <ul className="plain due">
                {due.slice(0, 5).map((d) => (
                  <li key={d.formula?.id ?? d.conceptId}>
                    <button className="chipbtn" onClick={() => (d.formula ? setOpen(d) : p.onOpenConcept(d.courseId, d.conceptId))}>{d.title}<span className="muted small"> · {p.courses.find((c) => c.id === d.courseId)?.title}</span></button>
                  </li>
                ))}
              </ul>
            )}
            {p.onMixed && new Set(due.filter((d) => !d.formula).map((d) => d.conceptId)).size >= 2 && <p><button className="link" onClick={p.onMixed}>Mixed review</button></p>}
            {due.length > 5 && <p className="muted small">and {due.length - 5} more</p>}
            {exams.map((x) => <p key={x.c.id} className="muted small">{x.c.title}: Exam in {x.days} day{x.days === 1 ? '' : 's'} · {x.n} to review</p>)}
          </section>
          <WhatIKnow courses={p.courses} evidence={p.evidence} onOpen={p.onOpenConcept} />
        </aside>
      </div>
    </div>
  )
}

function Shelf({ field, courses, evidence, cfg, onOpenCourse, onOpenField, onRename, onArchive }: Props & { field: string; courses: Course[]; cfg: typeof DEFAULT_CONFIG }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(field)
  return (
    <section className="shelf" aria-label={field}>
      <div className="between shelfhead">
        {editing ? (
          <form className="inputrow" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onRename(field, name.trim()); setEditing(false) }}>
            <label className="sr" htmlFor={`ren-${field}`}>Shelf name</label>
            <input id={`ren-${field}`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setName(field); setEditing(false) } }} autoFocus />
            <button className="primary">Save name</button>
            <button type="button" onClick={() => { setName(field); setEditing(false) }}>Cancel</button>
          </form>
        ) : (
          <>
            <h2 className="shelfh"><button className="fieldlink" onClick={() => onOpenField(field)}>{field} <span aria-hidden="true">›</span><span className="sr"> (open field and its projects)</span></button></h2>
            <button className="link small" onClick={() => setEditing(true)}>Rename</button>
          </>
        )}
      </div>
      <ul className="spines">
        {courses.map((c) => {
          const tops = courseConcepts(c).map((k) => (evidence.some((e) => e.conceptId === k.id) ? topMastered(evidence, k.id, [0, 1, 2, 3, 4, 5, 6, 7], cfg) : -2))
          return (
            <li key={c.id} className="spine">
              <button className="spinebtn" onClick={() => onOpenCourse(c.id)}>
                <span className="ctitle" title={c.title}>{c.title}</span>
                <span className="muted small">{c.intent.level}{c.intent.place ? `, ${c.intent.place}` : ''}{c.intent.region !== 'general' ? `, ${c.intent.region}` : ''}</span>
                <span className="dots" role="img" aria-label={`${tops.filter((t) => t >= 0).length} of ${tops.length} concepts understood`}>
                  {(tops.length > 30 ? tops.slice(0, 29) : tops).map((t, i) => (<i key={i} className={t >= 0 ? 'k' : t === -1 ? 'p' : 'n'} title={t >= 0 ? `understood to ${levelName(t)}` : 'not yet'} />))}
                  {tops.length > 30 && <span className="more muted small" aria-hidden="true">+{tops.length - 29}</span>}
                </span>
                <span className="muted small">opened {agoText(c.lastActiveAt)}</span>
              </button>
              <button className="link small" onClick={() => onArchive(c.id)} aria-label={`Archive ${c.title}`}>Archive</button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// Across every course: what is understood, what is in progress, what is still new. The same sorting the lessons use to build on what you know.
function WhatIKnow({ courses, evidence, onOpen }: { courses: Course[]; evidence: Evidence[]; onOpen: (courseId: string, conceptId: string) => void }) {
  const rows = useMemo(() => classify(courses, evidence), [courses, evidence])
  const groups = [['Understood', rows.filter((r) => r.standing === 'understood')], ['In progress', rows.filter((r) => r.standing === 'progress' || r.standing === 'struggling')], ['Not yet', rows.filter((r) => r.standing === 'new')]] as const
  return (
    <details className="known">
      <summary className="shelfh">What I know</summary>
      {groups.map(([label, list]) => (
        <div key={label}>
          <p className="small"><b>{label}</b> <span className="muted">{list.length}</span></p>
          {label !== 'Not yet' && list.length > 0 && (
            <ul className="plain">
              {list.slice(0, 60).map((r) => (
                <li key={r.conceptId}><button className="link small" onClick={() => onOpen(r.conceptId.split('.')[0], r.conceptId)}>{r.title}</button><span className="muted small"> · {r.course}</span></li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </details>
  )
}
