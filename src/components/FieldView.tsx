import { useMemo } from 'react'
import type { Course, Evidence } from '../types.ts'
import { DEFAULT_CONFIG, DEMO_CONFIG, topMastered } from '../engine/depth.ts'
import Projects from './Projects.tsx'
import { courseConcepts } from '../courseConcepts.ts'

// A whole field (Robotics, Railway Engineering...): its courses, and project ideas that draw on everything learned across them.
export default function FieldView({ field, courses, evidence, demo, onOpenCourse }: { field: string; courses: Course[]; evidence: Evidence[]; demo: boolean; onOpenCourse: (id: string) => void }) {
  const cfg = demo ? DEMO_CONFIG : DEFAULT_CONFIG
  // one combined course, so the same project tools work across the field; concept ids are already unique per course
  const virt: Course = useMemo(() => ({ ...courses[0], id: `field:${field}`, title: field, concepts: courses.flatMap((c) => courseConcepts(c)) }), [courses, field])
  const tops = useMemo(() => new Map(virt.concepts.map((k) => [k.id, evidence.some((e) => e.conceptId === k.id) ? topMastered(evidence, k.id, [0, 1, 2, 3, 4, 5, 6, 7], cfg) : -2] as const)), [virt, evidence, cfg])
  const understood = [...tops.values()].filter((t) => t >= 0).length
  return (
    <div className="fieldv">
      <div className="band">
        <p className="crumb">Field</p>
        <h1>{field}</h1>
        <p>{courses.length} course{courses.length === 1 ? '' : 's'} · {understood} of {virt.concepts.length} concepts understood</p>
      </div>
      <div className="g12 fieldgrid">
        <section className="span9" aria-labelledby="fp-h">
          <h2 id="fp-h" className="shelfh">Projects across {field}</h2>
          <p className="muted small">Ideas that combine what you understand from every course on this shelf. Plan them, work out how and why they work, and write up what you find, right here.</p>
          <Projects course={virt} tops={tops} />
        </section>
        <aside className="span3" aria-labelledby="fc-h">
          <h2 id="fc-h" className="shelfh">Courses</h2>
          <ul className="plain">
            {courses.map((c) => (
              <li key={c.id}><button className="chipbtn" onClick={() => onOpenCourse(c.id)}>{c.title}<span className="muted small"> · {c.intent.level}</span></button></li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  )
}
