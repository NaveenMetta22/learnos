import { useState } from 'react'
import { fieldOf } from '../types.ts'
import type { Course, Depth, Evidence, Outline } from '../types.ts'
import { DEFAULT_CONFIG, DEMO_CONFIG, topMastered } from '../engine/depth.ts'
import { DEPTHS, LEVELS, STAGE_NAME, ceilingOf, depthOf, levelName } from '../engine/levels.ts'
import { ConfirmDelete } from './Home.tsx'
import AddLine from './AddLine.tsx'
import CompareCourse from './CompareCourse.tsx'
import TransferTab from './TransferTab.tsx'
import CrossProjects from './CrossProjects.tsx'
import type { Missing } from '../api.ts'
import Atlas from './Atlas.tsx'
import Projects from './Projects.tsx'
import SharePack from './SharePack.tsx'
import { dueConcepts, examDays } from '../engine/review.ts'
import TestOut from './TestOut.tsx'
import { ShareToggle } from './Network.tsx'
import { unmetPrereqs } from '../engine/depth.ts'
import type { Item } from '../types.ts'

interface Props {
  course: Course
  courses: Course[]
  evidence: Evidence[]
  demo: boolean
  onOpen: (conceptId: string) => void
  onNewCourse: (q: string, o: Outline, depth?: Depth) => void
  onAddToCourse: (c: Course, title: string) => void
  onBook: () => void
  onDepth: (d: Depth) => void
  onExam: (date: string | null) => void
  onDeepen: () => Promise<number>
  tab: 'learn' | 'understand' | 'transfer' | 'apply'
  onAddMany: (course: Course, titles: string[]) => void
  onAddMissing: (picks: Missing[]) => Promise<void>
  onTab: (t: 'learn' | 'understand' | 'transfer' | 'apply') => void
  onArchive: () => void
  onDelete: () => void
  placement?: { loadItems: (conceptId: string) => Promise<Item[]>; onEvidence: (e: Evidence) => void }
}

export default function CourseView({ course, courses, evidence, demo, onOpen, onNewCourse, onAddToCourse, onAddMany, onBook, onDepth, onExam, onDeepen, onAddMissing, tab: tabIn, onTab, onArchive, onDelete, placement }: Props) {
  const [deleting, setDeleting] = useState(false)
  // Offered once per course: the same test-out as on a locked concept, run on the first few foundation concepts in order.
  const pKey = `learnos.placement.${course.id}`
  const [pState, setPState] = useState<'' | 'offer' | 'run' | 'done'>(() => (placement && !localStorage.getItem(pKey) && !evidence.some((e) => course.concepts.some((k) => k.id === e.conceptId)) ? 'offer' : ''))
  const [pStep, setPStep] = useState(0)
  const pList = course.concepts.filter((k) => unmetPrereqs([], course, k.id).length === 0).slice(0, 3)
  const pEnd = () => { localStorage.setItem(pKey, '1'); setPState('done') }
  const tab = (['learn', 'understand', 'apply', 'transfer'] as const).includes(tabIn) ? tabIn : 'learn' // never a blank page on an unknown tab
  const [growing, setGrowing] = useState(false)
  const [growMsg, setGrowMsg] = useState('')
  const due = new Set(dueConcepts([course], evidence, Date.now(), demo, 10).map((d) => d.conceptId))
  const left = examDays(course)
  const toReview = left === null ? 0 : dueConcepts([course], evidence, Date.now(), demo, 999).length
  const cfg = demo ? DEMO_CONFIG : DEFAULT_CONFIG
  const [showLevels, setShowLevels] = useState(false)
  const depth = depthOf(course)
  const dInfo = DEPTHS.find((d) => d.id === depth)!
  const target = ceilingOf(course)
  const rank = (d: Depth) => DEPTHS.findIndex((x) => x.id === d)
  const planned = course.plannedDepth ?? depthOf({ intent: course.intent })
  const needsMore = rank(depth) > rank(planned)
  async function grow() {
    setGrowing(true)
    setGrowMsg('')
    try {
      const n = await onDeepen()
      setGrowMsg(n > 0 ? `Added ${n} deeper concept${n > 1 ? 's' : ''} to your map.` : 'Your plan already covers this depth.')
    } catch (e: any) {
      setGrowMsg(e.message)
    } finally {
      setGrowing(false)
    }
  }
  const tops = new Map(
    course.concepts.map((k) => {
      const ev = evidence.filter((e) => e.conceptId === k.id)
      return [k.id, ev.length === 0 ? -2 : topMastered(evidence, k.id, [0, 1, 2, 3, 4, 5, 6, 7], cfg)] as const
    }),
  )
  const known = [...tops.values()].filter((t) => t >= target).length
  const next = course.concepts.find((k) => (tops.get(k.id) ?? -2) < target) // first concept not yet at your target
  const titleOf = (id: string) => course.concepts.find((k) => k.id === id)?.title ?? ''

  const TABS = [['learn', '1. Learn'], ['understand', '2. Understand'], ['apply', '3. Apply'], ['transfer', '4. Transfer']] as const
  return (
    <div className="coursev">
      <div className="band">
        <p className="crumb">{fieldOf(course)} › {course.title}</p>
        <h1>{course.title}</h1>
        {course.basis && course.basis.length > 0 && <p className="small muted basis">Based on: {course.basis.map((b, i) => (<span key={b.url}>{i > 0 && ', '}<a href={b.url} target="_blank" rel="noopener noreferrer nofollow">{b.title || 'source'}</a></span>))}</p>}
        <p>
          {course.subject}, {course.intent.level}
          {course.intent.place ? `, ${course.intent.place}` : ''}
          {course.intent.region !== 'general' ? `, ${course.intent.region}` : ''}
        </p>
        <p className="small row examrow">
          <label htmlFor="exam">Exam date </label>
          <input id="exam" type="date" value={course.examDate ?? ''} onChange={(e) => onExam(e.target.value || null)} />{' '}
          {course.examDate && <button className="link" onClick={() => onExam(null)}>Clear</button>}
          {left !== null && <span className="muted"> Exam in {left} day{left === 1 ? '' : 's'} · {toReview} to review</span>}
        </p>
        <p className="small row inline">
          <button className="link" onClick={onArchive}>Archive this course</button>{' '}
          <button className="link" onClick={() => setDeleting(true)}>Delete this course</button>
        </p>
        <SharePack course={course} />
        <ShareToggle course={course} />
        {deleting && <ConfirmDelete label={course.title} onCancel={() => setDeleting(false)} onConfirm={onDelete} />}
      </div>

      <div className="tabs">
        <div role="tablist" aria-label="Course sections" className="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls="tabpanel" tabIndex={tab === id ? 0 : -1} className={tab === id ? 'on' : ''}
              onClick={() => onTab(id)}
              onKeyDown={(e) => {
                const i = TABS.findIndex((t) => t[0] === id)
                const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1
                if (n < 0) return
                e.preventDefault()
                const t = TABS[(n + TABS.length) % TABS.length][0]
                onTab(t)
                document.getElementById(`tab-${t}`)?.focus()
              }}>
              {label}
            </button>
          ))}
        </div>
        <button className="bookbtn" onClick={onBook}>Book</button>
      </div>

      <div id="tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'understand' && (
          <div className="g12">
            <section className="span9" aria-labelledby="map-h">
              <h2 id="map-h" className="sr">Your map</h2>
              <p className="muted small">Filled means you showed it on new questions. Half means you’ve started. Empty means not yet. A dashed ring means it’s ready to revisit.</p>
              <Atlas course={course} tops={tops} due={due} onOpen={onOpen} />
            </section>
            <aside className="span3">
      <section className="sidebox" aria-labelledby="goal-h">
        <h2 id="goal-h">Where this is heading</h2>
        <div className="depth">
          <label htmlFor="depth" className="lbl">How deep do you want to go?</label>
          <input id="depth" type="range" min={0} max={3} step={1} value={DEPTHS.findIndex((d) => d.id === depth)} aria-valuetext={dInfo.name}
            onChange={(e) => onDepth(DEPTHS[Number(e.target.value)].id)} />
          <div className="ticks" aria-hidden="true">{DEPTHS.map((d) => <span key={d.id} className={d.id === depth ? 'on' : rank(d.id) < rank(depth) ? 'in' : ''}>{d.name}</span>)}</div>
          <p className="small muted">{depth === 'basic' ? 'Basic covers the foundation.' : `${dInfo.name} includes ${DEPTHS.slice(0, rank(depth)).map((d) => d.name).join(', ')}.`}</p>
          <p><b>{dInfo.name}</b>: {dInfo.blurb} Goes up to <b>{levelName(target)}</b>. Sources: {dInfo.sources}</p>
          {needsMore && (
            <div className="notice" role="status">
              <p>You raised the depth to <b>{dInfo.name}</b>. Your plan was made for {DEPTHS.find((d) => d.id === planned)!.name}. Add deeper concepts that build on what you have?</p>
              <button className="primary" onClick={grow} disabled={growing}>{growing ? 'Planning deeper concepts…' : 'Plan deeper concepts'}</button>
            </div>
          )}
          {growMsg && <p className="small" role="status">{growMsg}</p>}
          <p className="muted small">{STAGE_NAME[course.intent.stage]} learners usually start at {DEPTHS.find((d) => d.id === depthOf({ intent: course.intent }))!.name}. Deeper levels still open only after you show you understand.</p>
        </div>
        <p className="muted">
          {known} of {course.concepts.length} concepts at your target so far.
        </p>
        <button className="link" aria-expanded={showLevels} onClick={() => setShowLevels(!showLevels)}>
          {showLevels ? 'Hide the levels' : 'See all the levels'}
        </button>
        {showLevels && (
          <ol className="levels">
            {LEVELS.map((l) => (
              <li key={l.rung} className={l.rung === target ? 'target' : ''}>
                <b>{l.name}</b> {l.blurb}
                {l.rung === target && <span className="muted"> (your target)</span>}
                {l.rung === 6 && <span className="muted"> This is the graduation level: enough depth to build it.</span>}
              </li>
            ))}
          </ol>
        )}
      </section>
            </aside>
          </div>
        )}

        {tab === 'learn' && (
          <section aria-labelledby="les-h" className="learn">
            <h2 id="les-h" className="sr">Learn</h2>
            {next ? (
              <div className="upnext">
                <p className="shelfh">{[...tops.values()].some((t) => t >= -1 && t !== -2) ? 'Up next' : 'Start here'}</p>
                <h3>{next.title}</h3>
                <p>{next.oneLine}</p>
                {(next.links ?? []).filter((l) => titleOf(l.to)).map((l) => <p key={l.to + l.kind} className="muted small">Related: {titleOf(l.to)} ({l.kind.replace(/-/g, ' ')})</p>)}
                {next.prereqs.map(titleOf).filter(Boolean).length > 0 && <p className="muted small">Builds on {next.prereqs.map(titleOf).filter(Boolean).join(', ')}</p>}
                <div className="row"><button className="primary" onClick={() => onOpen(next.id)}>{(tops.get(next.id) ?? -2) === -1 ? 'Continue' : 'Start'}</button></div>
              </div>
            ) : (
              <p className="notice">You have shown every concept in this course. Go deeper with the depth slider on the Understand tab, or try a project on the Apply tab.</p>
            )}
            {placement && (pState === 'offer' || pState === 'run') && pList.length > 0 && (
              <div className="notice">
                {pState === 'offer' ? (
                  <>
                    <p>Already know some of this? Take a short check.</p>
                    <div className="row"><button className="primary" onClick={() => { localStorage.setItem(pKey, '1'); setPState('run') }}>Take the check</button><button onClick={pEnd}>No thanks</button></div>
                  </>
                ) : (
                  <>
                    <p className="small muted">Check {pStep + 1} of {pList.length}: {pList[pStep].title}</p>
                    <TestOut key={pList[pStep].id} conceptId={pList[pStep].id} title={pList[pStep].title} evidence={evidence} loadItems={() => placement.loadItems(pList[pStep].id)} onEvidence={placement.onEvidence}
                      onLesson={() => { pEnd(); onOpen(pList[pStep].id) }} onNext={pStep + 1 < pList.length ? () => setPStep(pStep + 1) : pEnd} />
                    <button className="link small" onClick={pEnd}>Stop the check</button>
                  </>
                )}
              </div>
            )}
            <p className="muted small">{known} of {course.concepts.length} concepts at your target so far. Every lesson is listed in the contents on the left.</p>
            <details className="panel fold">
              <summary>Compare with another course</summary>
              <CompareCourse course={course} onAdd={onAddMissing} />
            </details>
            <details className="panel fold">
              <summary>Add what you learned today</summary>
              <AddLine courses={courses} target={course} onNewCourse={onNewCourse} onAddToCourse={onAddToCourse} onAddMany={onAddMany} />
            </details>
          </section>
        )}

        {tab === 'apply' && (
          <>
            <h2>Try it in a new situation</h2>
            <p className="muted small">A short application first: use what you cleared in a situation you have not seen.</p>
            <TransferTab course={course} courses={courses} evidence={evidence} demo={demo} />
            <h2>Build something with it</h2>
            <Projects course={course} tops={tops} />
          </>
        )}
        {tab === 'transfer' && (
          <>
            <h2>Carry it into other systems</h2>
            <CrossProjects courses={courses} evidence={evidence} demo={demo} onNewCourse={onNewCourse} />
          </>
        )}
      </div>
    </div>
  )
}
