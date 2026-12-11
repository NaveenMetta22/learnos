import type { ConceptPack, OutlineConcept } from '../types.ts'
import { provenanceOf, whyInCourse } from '../engine/about.ts'

// The overview screen: what this lesson teaches, why it is in the course, what to know first, where it came from, and that it is an AI draft.
// It is its own screen before the lesson (and one link away from it), so the lesson itself stays clean.
export default function AboutLesson({ pack, conceptId, title, oneLine, concepts, goal, needsFirst, buildsOn, onStart }: { pack: ConceptPack; conceptId: string; title: string; oneLine?: string; concepts: OutlineConcept[]; goal?: string; needsFirst: string[]; buildsOn: string[]; onStart: () => void }) {
  const from = provenanceOf(pack)
  const teaches = (oneLine ?? '').trim() || (pack.context ? `Seen through: ${pack.context}` : pack.title)
  return (
    <section className="overview" aria-labelledby="overview-h">
      <h1 className="h2" id="overview-h">Overview: {title}</h1>
      <dl>
        <div><dt>Teaches</dt><dd>{teaches}</dd></div>
        <div><dt>In this course</dt><dd>{whyInCourse(conceptId, concepts, goal)}</dd></div>
        {needsFirst.length > 0 && <div><dt>Helps to know first</dt><dd>{needsFirst.join(', ')}</dd></div>}
        {buildsOn.length > 0 && <div><dt>Builds on what you know</dt><dd>{buildsOn.join(', ')}</dd></div>}
        <div><dt>Comes from</dt><dd>{from.text}{from.links.length > 0 && <>: {from.links.map((g, i) => <span key={g.url}>{i > 0 && ', '}<a href={g.url} target="_blank" rel="noopener noreferrer nofollow">{g.title}</a></span>)}</>}</dd></div>
        <div><dt>Status</dt><dd>AI draft. Written by a model, not checked by a teacher.</dd></div>
      </dl>
      <button className="primary" onClick={onStart}>Start the lesson</button>
    </section>
  )
}
