import { SidebarIcon } from './Icons.tsx'
import { Lock } from './Icons.tsx'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { lineEnd } from '../engine/line.ts'
import type { Clarification, Course, Evidence } from '../types.ts'
import { Assumptions } from './CheckThese.tsx'
import { fieldOf } from '../types.ts'
import { DEFAULT_CONFIG, DEMO_CONFIG, topMastered, rungPassed, topicReached } from '../engine/depth.ts'
import { stepsOf, progressOf } from '../engine/complete.ts'
import { LEVELS } from '../engine/levels.ts'
import { currentStage, stageCleared, stageLabel, stagesOf } from '../engine/stages.ts'
import '../stages.css'
import { hasBeyond } from '../courseConcepts.ts'

// The course's table of contents, always at hand beside the page, like a textbook or a docs site.
export default function Contents({ course, evidence, demo, current, book, locked, onOpen, onCourse, onBook, onChangeAssumption }: { onChangeAssumption?: (c: Clarification, answer: string) => void; course: Course; evidence: Evidence[]; demo: boolean; current?: string; book?: boolean; locked?: Set<string>; onOpen: (id: string) => void; onCourse: () => void; onBook: () => void }) {
  const cfg = demo ? DEMO_CONFIG : DEFAULT_CONFIG
  const mq = window.matchMedia('(min-width: 768px)')
  const [open, setOpen] = useState(mq.matches)
  const [shown, setShown] = useState<Set<string>>(new Set(current ? [current] : []))
  const earlier = useMemo(() => course.concepts.filter((k) => k.earlier), [course.concepts])
  const split = hasBeyond(course)
  const beyond = useMemo(() => (split ? course.concepts.filter((k) => k.extra && !k.earlier) : []), [course.concepts, split])
  const main = useMemo(() => (earlier.length || split ? course.concepts.filter((k) => !k.earlier && !(split && k.extra)) : course.concepts), [course.concepts, earlier, split])
  const stages = useMemo(() => stagesOf({ concepts: main, stages: split ? undefined : course.stages }), [main, course.stages, split]) // eslint-disable-line react-hooks/exhaustive-deps
  const multi = stages.length > 1
  const [fold, setFold] = useState<Record<string, boolean>>({}) // the learner's own open or closed choice per stage
  const activeStage = (() => { const at = stages.findIndex((s) => current && s.conceptIds.includes(current)); return at >= 0 ? at : currentStage(stages, evidence, cfg) })()
  const stageOpen = (id: string, i: number) => fold[id] ?? i === activeStage
  const byId = new Map(course.concepts.map((k) => [k.id, k]))
  const flip = (id: string) => setShown((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n })
  useEffect(() => {
    const f = () => setOpen(mq.matches)
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [mq])
  const [hidden, setHidden] = useState(() => localStorage.getItem('learnos.toc') === 'off')
  useEffect(() => { document.documentElement.dataset.toc = hidden ? 'off' : 'on'; localStorage.setItem('learnos.toc', hidden ? 'off' : 'on'); return () => { delete document.documentElement.dataset.toc } }, [hidden])
  const navRef = useRef<HTMLElement>(null)
  // the single left line: dark from the top of the topic down to the last passed step's row (measured, so it follows the layout)
  useLayoutEffect(() => {
    const nv = navRef.current
    if (!nv) return
    const measure = () => {
      const lis = [...nv.querySelectorAll<HTMLElement>('li.tseg')]
      // all reads first, then all writes, so the browser lays out once
      const out = lis.map((li) => {
        const top = li.getBoundingClientRect().top
        const rows = [...li.querySelectorAll<HTMLElement>('.ladder > li')].map((r) => { const b = r.getBoundingClientRect(); return { top: b.top - top, height: b.height } })
        const t = (li.querySelector('.crow') as HTMLElement | null)?.getBoundingClientRect().height ?? 0
        return { li, t, rows, h: li.getBoundingClientRect().height }
      })
      for (const { li, t, rows, h } of out) {
        const id = li.dataset.id ?? ''
        const passed = progressOf(evidence, id, stepsOf(course, id), cfg)
        // dark only for progress; the title block alone only on the open topic; a locked or untouched topic stays light grey
        li.style.setProperty('--h', li.classList.contains('ahead') || (id !== current && !passed.some(Boolean)) ? '0px' : `${lineEnd(t, rows, passed, h)}px`)
      }
    }
    measure()
    const ro = new ResizeObserver(measure) // wrapping text or a window resize moves the rows
    ro.observe(nv)
    return () => ro.disconnect()
  }, [evidence, course, demo, shown, hidden, open, current, fold])
  const nav = (f: () => void) => () => { f(); if (!mq.matches) setOpen(false) } // on a phone the tree gets out of the way after a choice
  const state = (id: string) => (evidence.some((e) => e.conceptId === id) ? (topMastered(evidence, id, [0, 1, 2, 3, 4, 5, 6, 7], cfg) >= 0 ? 'k' : 'p') : 'n')
  // how far up this topic's ladder the learner has climbed (1/3, 1.5 of 4 ...), as a share of the steps the course aims for
  const steps = (id: string) => stepsOf(course, id) // only the steps this topic really has
  const passed = (id: string) => progressOf(evidence, id, steps(id), cfg)
  const label = { k: 'understood', p: 'started', n: 'not yet' } as const
  if (hidden) return <button type="button" className="tocopen" onClick={() => setHidden(false)} aria-label="Show contents" title="Show contents"><SidebarIcon open={false} /></button>
  return (
    <details className="contents" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="ctoc"  onClick={(e) => { if (mq.matches) e.preventDefault() }}>Contents</summary> {/* beside the page on a wide screen the tree stays open; it only folds on a phone */}
      <nav aria-label="Course contents" ref={navRef}>
        <div className="between"><span className="small fieldname">{fieldOf(course)}</span><button type="button" className="tocclose" onClick={() => setHidden(true)} aria-label="Hide contents" title="Hide contents"><SidebarIcon /></button></div>
        <button className={`ctitle ${current || book ? '' : 'on'}`} aria-current={current || book ? undefined : 'page'} onClick={nav(onCourse)}>{course.title}</button>
        {(() => { const n = main.filter((k) => state(k.id) === 'k').length; return <p className="small muted ccount">{n} of {main.length} covered</p> })()}
        <Assumptions items={(course.clarifications ?? []).filter((c) => c.assumed && c.step !== 'lesson')} onChange={onChangeAssumption} />
        <span id="toc-lock" className="sr">Locked until the previous topic is done</span>
        <ol className="track">
          {stages.map((st, si) => (
            <Fragment key={st.id}>
            {multi && (
              <li className="stagehead">
                <button type="button" aria-expanded={stageOpen(st.id, si)} onClick={() => setFold((f) => ({ ...f, [st.id]: !stageOpen(st.id, si) }))}>
                  <span className="stl">{stageLabel(si, st)}</span>
                  <span className="small muted"> {stageCleared(evidence, st, cfg)} of {st.conceptIds.length} cleared</span>
                </button>
              </li>
            )}
            {(!multi || stageOpen(st.id, si)) && st.conceptIds.map((id) => byId.get(id)).filter((k): k is NonNullable<typeof k> => !!k).map((k) => {
            const s = state(k.id)
            const seen = k.id === current || topicReached(evidence, course, k.id, cfg) // a later topic shows only its title until the one before it is cleared
            return (
              <li key={k.id} data-id={k.id} className={`tseg ${s}${seen ? '' : ' ahead'}`}>
                <div className="crow">
                <button type="button" className="chev" disabled={!seen} aria-expanded={seen && shown.has(k.id)} aria-label={`${shown.has(k.id) ? 'Hide' : 'Show'} what ${k.title} covers`} aria-describedby={seen ? undefined : 'toc-lock'} onClick={() => flip(k.id)}>{seen && shown.has(k.id) ? '–' : '+'}</button>
                <button className={`${k.id === current ? 'on' : ''} ${locked?.has(k.id) ? 'locked' : ''}`} aria-current={k.id === current ? 'page' : undefined} onClick={nav(() => onOpen(k.id))}>
                  <i className={`dot ${s}`} aria-hidden="true" />{locked?.has(k.id) && <span className="lockg"><Lock /></span>}
                  <span>{k.title}{k.linked && <span className="small muted" title={`Covered in ${k.linked}`}> linked</span>}<span className="sr"> ({locked?.has(k.id) ? 'locked, needs earlier ideas; opens an overview' : label[s]}; {`Step ${passed(k.id).filter(Boolean).length} of ${steps(k.id).length} passed`})</span></span>
                </button>
                </div>
                {seen && shown.has(k.id) && (
                  <div className="cparts">
                    <p className="small muted">{k.oneLine}</p>
                    {k.prep && <p className="small muted">Added as groundwork: your course description assumes it.</p>}
                    {(() => { const os = (course.syllabus?.outcomes ?? []).filter((o) => k.outcomes?.includes(o.id)); return os.length > 0 && <ul className="plain small muted" aria-label={`Learning outcomes of ${k.title}`}>{os.map((o) => <li key={o.id}>{o.text}</li>)}</ul> })()}
                    <ol className="ladder" aria-label={`Steps in ${k.title}`}>
                      {LEVELS.filter((l) => steps(k.id).includes(l.rung)).map((l) => (
                        <li key={l.rung} className={rungPassed(evidence, k.id, l.rung, cfg) ? 'k' : ''} title={l.blurb}>
                          <span className={`rk ${rungPassed(evidence, k.id, l.rung, cfg) ? 'k' : ''}`} aria-hidden="true" />{l.name} <span className="muted"> {l.blurb}</span>
                          <span className="sr">{rungPassed(evidence, k.id, l.rung, cfg) ? ' (passed)' : ' (not yet)'}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </li>
            )
          })}
            </Fragment>
          ))}
        </ol>
        {beyond.length > 0 && (
          <>
            <h3 className="small">Beyond your course</h3>
            <ul className="plain" aria-label="Beyond your course">
              {beyond.map((k) => (
                <li key={k.id}><button className={k.id === current ? 'on' : ''} aria-current={k.id === current ? 'page' : undefined} onClick={nav(() => onOpen(k.id))}>{k.title}<span className="sr"> (optional, {label[state(k.id)]})</span></button><p className="small muted">{k.oneLine}</p></li>
              ))}
            </ul>
          </>
        )}
        {earlier.length > 0 && (
          <>
            <h3 className="small">From your earlier version</h3>
            <ul className="plain" aria-label="From your earlier version">
              {earlier.map((k) => (
                <li key={k.id}><button className={k.id === current ? 'on' : ''} aria-current={k.id === current ? 'page' : undefined} onClick={nav(() => onOpen(k.id))}>{k.title}<span className="sr"> ({label[state(k.id)]})</span></button></li>
              ))}
            </ul>
          </>
        )}
        <button className={`link small ${book ? 'on' : ''}`} aria-current={book ? 'page' : undefined} onClick={nav(onBook)}>My book</button>
      </nav>
    </details>
  )
}
