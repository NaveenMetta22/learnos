import { useMemo, useState } from 'react'
import { fieldOf } from '../types.ts'
import type { Ask, Clarification, Course, Depth, Evidence, Outline } from '../types.ts'
import CheckThese, { Assumptions } from './CheckThese.tsx'
import { outcomeRows } from '../engine/outcomes.ts'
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
import RebuildCourse from './RebuildCourse.tsx'
import RebuildPlan from './RebuildPlan.tsx'
import { dueConcepts, examDays } from '../engine/review.ts'
import TestOut from './TestOut.tsx'
import { ShareToggle } from './Network.tsx'
import { placementList } from '../engine/depth.ts'
import type { Item } from '../types.ts'
import { stageHasStarted } from '../engine/review.ts'
import MixedReview from './MixedReview.tsx'
import { currentStage, isCleared, stageCleared, stageLabel, stagesOf } from '../engine/stages.ts'
import '../stages.css'
import { hasBeyond } from '../courseConcepts.ts'

interface Props {
  course: Course
  courses: Course[]
  evidence: Evidence[]
  demo: boolean
  onOpen: (conceptId: string) => void
  onNewCourse: (q: string, o: Outline, depth?: Depth) => void
  onAnswerAsks?: (asks: Ask[], answers: Record<string, string>) => Promise<void>
  onChangeAssumption?: (c: Clarification, answer: string) => void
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
  onRebuildConcept?: (conceptId: string) => Promise<void>
  onCourseChanged?: (c: Course) => void
  onRepairOutline?: (keep: Set<string>) => Promise<void>
  placement?: { loadItems: (conceptId: string) => Promise<Item[]>; onEvidence: (e: Evidence) => void }
}

export default function CourseView({ course, courses, evidence, demo, onOpen, onNewCourse, onAddToCourse, onAddMany, onBook, onDepth, onExam, onDeepen, onAddMissing, tab: tabIn, onTab, onArchive, onDelete, onRebuildConcept, onCourseChanged, onRepairOutline, placement, onAnswerAsks, onChangeAssumption }: Props) {
  const [deleting, setDeleting] = useState(false)
  const [cmp, setCmp] = useState<{ text: string; n: number } | null>(null) // a link or file given in the add box, waiting in the compare panel
  // Offered once per course: the same test-out as on a locked concept, run on the first few foundation concepts in order.
  const pKey = `learnos.placement.${course.id}`
  const [pState, setPState] = useState<'' | 'offer' | 'run' | 'done'>(() => (placement && !localStorage.getItem(pKey) && !evidence.some((e) => course.concepts.some((k) => k.id === e.conceptId)) ? 'offer' : ''))
  const [pStep, setPStep] = useState(0)
  const pList = placementList([], course).map((p) => course.concepts.find((k) => k.id === p.id)!)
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
  // A course from a description: its own concepts first; "Beyond your course" concepts are optional, listed apart, and never counted, locked or gating.
  const split = hasBeyond(course)
  const mainC = split ? course.concepts.filter((k) => !k.extra) : course.concepts
  const beyond = split ? course.concepts.filter((k) => k.extra) : []
  const known = mainC.filter((k) => (tops.get(k.id) ?? -2) >= target).length
  const next = mainC.find((k) => (tops.get(k.id) ?? -2) < target) // first concept not yet at your target
  const stages = useMemo(() => stagesOf(split ? { concepts: mainC } : course), [course.concepts, course.stages]) // split: no stored stages (they may include the optional ones) // eslint-disable-line react-hooks/exhaustive-deps
  const curStage = currentStage(stages, evidence, cfg)
  const [mixStage, setMixStage] = useState<string | null>(null) // a stage id: a mixed review of just that stage is open
  const [, bump] = useState(0)
  const flagOf = (i: number) => `stageDone:${course.id}:${stages[i]?.id}`
  const recapAt = stages.length > 1 ? (curStage < 0 ? stages.length - 1 : curStage - 1) : -1 // the stage just finished, shown once
  const recap = recapAt >= 0 && stageCleared(evidence, stages[recapAt], cfg) === stages[recapAt].conceptIds.length && !localStorage.getItem(flagOf(recapAt)) ? stages[recapAt] : null
  const seen = () => { if (recap) { localStorage.setItem(flagOf(recapAt), '1'); bump((n) => n + 1) } }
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
        {course.syllabus && <p className="small muted">From your course description{[course.syllabus.institution, course.syllabus.code].filter(Boolean).length ? `: ${[course.syllabus.institution, course.syllabus.code].filter(Boolean).join(', ')}` : ''}.{course.syllabus.assessment?.format ? ` Exam: ${course.syllabus.assessment.format}.` : ''}</p>}
        <Assumptions items={(course.clarifications ?? []).filter((c) => c.assumed && c.step !== 'lesson')} onChange={onChangeAssumption} />
        {beyond.length > 0 && (
          <details className="fold" aria-label="Beyond your course">
            <summary>Beyond your course ({beyond.length}, optional)</summary>
            <p className="small muted">Related ideas that are not in your course description. They are never required and do not count toward your progress.</p>
            <ul className="plain">{beyond.map((k) => <li key={k.id}><button type="button" className="link" onClick={() => onOpen(k.id)}>{k.title}</button> <span className="muted small">{k.oneLine}</span></li>)}</ul>
          </details>
        )}
        {onAnswerAsks && <CheckThese asks={(course.pendingAsks ?? []).filter((a) => a.step !== 'lesson')} onAnswer={onAnswerAsks} />}
        {(() => {
          const rows = outcomeRows(course, evidence, cfg)
          if (!rows.length) return null
          const n = rows.filter((r) => r.covered).length
          return (
            <details className="fold" aria-label="Learning outcomes">
              <summary>Learning outcomes ({n} of {rows.length} covered)</summary>
              <ul className="plain">
                {rows.map((r) => <li key={r.id}>{r.text} <span className="muted small">{r.covered ? 'covered' : 'not yet'}{r.conceptIds.length ? ` · ${r.conceptIds.map((id) => titleOf(id)).filter(Boolean).join(', ')}` : ''}</span></li>)}
              </ul>
            </details>
          )
        })()}
        <div className="small row inline">
          <button className="link" onClick={onArchive}>Archive this course</button>{' '}
          <button className="link" onClick={() => setDeleting(true)}>Delete this course</button>{' '}
          {onCourseChanged && <RebuildPlan course={course} evidence={evidence} onChanged={onCourseChanged} />}{' '}
          {onRebuildConcept && <RebuildCourse course={course} rebuildOne={onRebuildConcept} repair={onRepairOutline} />}
        </div>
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
          {known} of {mainC.length} concepts at your target so far.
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
            {recap && (
              <section className="stagebox stagedone" aria-labelledby="stagedone-h">
                <h3 id="stagedone-h">Stage done: {recap.title || `Stage ${recapAt + 1}`}</h3>
                <p>You can now:</p>
                <ul>{recap.conceptIds.map((id) => <li key={id}>{titleOf(id)}</li>)}</ul>
                <div className="row">
                  {stages[recapAt + 1] && <button className="primary" onClick={() => { seen(); onOpen(stages[recapAt + 1].conceptIds[0]) }}>Open the next stage</button>}
                  <button onClick={seen}>Close</button>
                </div>
              </section>
            )}
            {stages.length > 1 && (
              <section className="stagebox" aria-labelledby="stage-h">
                {curStage >= 0 ? (
                  <>
                    <h3 id="stage-h">{`Stage ${curStage + 1} of ${stages.length}${stages[curStage].title ? ' · ' + stages[curStage].title : ''}`}</h3>
                    <p className="small muted">{stageCleared(evidence, stages[curStage], cfg)} of {stages[curStage].conceptIds.length} cleared</p>
                    <div className="stagebar" aria-hidden="true"><i style={{ width: `${(100 * stageCleared(evidence, stages[curStage], cfg)) / stages[curStage].conceptIds.length}%` }} /></div>
                    <ol>{stages[curStage].conceptIds.map((id) => <li key={id} className={isCleared(evidence, id, cfg) ? 'k' : ''}>{titleOf(id)}{isCleared(evidence, id, cfg) && <span className="small muted"> (cleared)</span>}</li>)}</ol>
                  </>
                ) : <h3 id="stage-h">Every stage is done</h3>}
                {mixStage && placement ? (
                  <MixedReview key={mixStage} courses={[course]} evidence={evidence} demo={demo} onEvidence={placement.onEvidence} onHome={() => setMixStage(null)} backLabel="Back to the course" onlyIds={stages.find((x) => x.id === mixStage)?.conceptIds ?? []} />
                ) : null}
                <ul className="stagelist" aria-label="All stages">
                  {stages.map((st, i) => i === curStage ? null : (
                    <li key={st.id}><span>{stageLabel(i, st)}</span><span className="muted">{stageCleared(evidence, st, cfg) === st.conceptIds.length ? 'done' : `${st.conceptIds.length} concepts`}</span></li>
                  ))}
                  {placement && stages.map((st, i) => stageHasStarted(st.conceptIds, evidence) ? (
                    <li key={`mix-${st.id}`}><button type="button" className="link" onClick={() => setMixStage(st.id)}>Mix review this stage<span className="sr">: {stageLabel(i, st)}</span></button></li>
                  ) : null)}
                </ul>
              </section>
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
            <p className="muted small">{known} of {mainC.length} concepts at your target so far. Every lesson is listed in the contents on the left.</p>
            <details className="panel fold" open={cmp ? true : undefined}>
              <summary>Compare with another course</summary>
              <CompareCourse key={cmp?.n ?? 0} course={course} onAdd={onAddMissing} initialText={cmp?.text} />
            </details>
            <details className="panel fold">
              <summary>Add what you learned today</summary>
              <AddLine courses={courses} target={course} onNewCourse={onNewCourse} onAddToCourse={onAddToCourse} onAddMany={onAddMany} onCompareText={(_c, text) => setCmp({ text, n: (cmp?.n ?? 0) + 1 })} />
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
