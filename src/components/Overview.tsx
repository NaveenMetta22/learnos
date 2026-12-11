import { useEffect, useRef } from 'react'
import type { Course, Evidence, Item } from '../types.ts'
import TestOut from './TestOut.tsx'

// What a locked concept is about, and what to understand first. Fundamentals cannot be skipped, but anyone can read the overview.
export default function Overview({ course, conceptId, unmet, evidence, canTest, loadItems, onEvidence, onGo, onCourse }: { course: Course; conceptId: string; unmet: string[]; evidence: Evidence[]; canTest: (id: string) => boolean; loadItems: (id: string) => Promise<Item[]>; onEvidence: (e: Evidence) => void; onGo: (id: string) => void; onCourse: () => void }) {
  const k = course.concepts.find((c) => c.id === conceptId)!
  const h = useRef<HTMLHeadingElement>(null)
  useEffect(() => { h.current?.focus() }, [conceptId]) // screen readers land on the new page title
  const title = (id: string) => course.concepts.find((c) => c.id === id)?.title ?? ''
  return (
    <div className="panel overview">
      <div className="cardhead"><button className="link" onClick={onCourse}>← Course</button><span className="stepno">Overview</span></div>
      <h1 className="h2" ref={h} tabIndex={-1}>{k.title}</h1>
      <p className="lead">{k.oneLine}</p>
      <div className="notice">
        <p><b>This one opens after the fundamentals.</b> Each idea builds on the one before, so it is worth going in order. You can read what it is about here at any time.</p>
        <p className="small">First understand:</p>
        <ul className="plain">
          {unmet.map((id) => (<li key={id}><button className="primary" onClick={() => onGo(id)}>{title(id)}</button>{canTest(id) && <TestOut conceptId={id} title={title(id)} evidence={evidence} loadItems={() => loadItems(id)} onEvidence={onEvidence} onLesson={() => onGo(id)} />}</li>))}
        </ul>
      </div>
    </div>
  )
}
