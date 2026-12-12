import { useEffect, useState } from 'react'
import type { ConceptPack, OutlineConcept } from '../types.ts'
import { provenanceOf, whyInCourse } from '../engine/about.ts'
import { db } from '../db.ts'
import { OPEN_CONCEPT_EVENT } from '../api.ts'
import MathText from './MathText.tsx'
import SourcesPanel from './SourcesPanel.tsx'
import { splitParts, SUPPORT_MIN } from '../engine/cites.ts'

// The overview screen: what this lesson teaches, why it is in the course, what to know first, where it came from, and that it is an AI draft.
// It is its own screen before the lesson (and one link away from it), so the lesson itself stays clean.
// Teaching parts (figures excluded) and how many have a verified cite; uses the stored counts when present.
export function groundCounts(pack: ConceptPack): { parts: number; cited: number } {
  if (pack.grounded) return pack.grounded
  const parts = pack.rungs.flatMap((r) => splitParts(r)).filter((x) => x.kind !== 'f').map((x) => x.part)
  const ok = new Set((pack.cites ?? []).filter((c) => c.ids.length > 0 && c.score >= SUPPORT_MIN).map((c) => c.part))
  return { parts: parts.length, cited: parts.filter((p) => ok.has(p)).length }
}

export default function AboutLesson({ pack, conceptId, title, oneLine, concepts, goal, needsFirst, buildsOn, onStart }: { pack: ConceptPack; conceptId: string; title: string; oneLine?: string; concepts: OutlineConcept[]; goal?: string; needsFirst: string[]; buildsOn: string[]; onStart: () => void }) {
  const from = provenanceOf(pack)
  const teaches = (oneLine ?? '').trim() || (pack.context ? `Seen through: ${pack.context}` : pack.title)
  const links = pack.links ?? []
  const srcs = pack.sources ?? []
  const gc = srcs.length ? groundCounts(pack) : null
  // Where each earlier concept lives now (matched by course title + concept title); no match means plain text.
  const [found, setFound] = useState<Record<string, { courseId: string; conceptId: string }>>({})
  useEffect(() => {
    if (!links.length) return
    let live = true
    db.courses.toArray().then((cs) => {
      const m: Record<string, { courseId: string; conceptId: string }> = {}
      for (const l of links) {
        const norm = (s: string) => s.trim().toLowerCase()
        for (const c of cs) {
          const k = !c.archived && norm(c.title) === norm(l.course) ? c.concepts.find((x) => norm(x.title) === norm(l.concept)) : undefined
          if (k) { m[`${l.course}>${l.concept}`] = { courseId: c.id, conceptId: k.id }; break }
        }
      }
      if (live) setFound(m)
    }).catch(() => {})
    return () => { live = false }
  }, [pack])
  return (
    <section className="overview" aria-labelledby="overview-h">
      <h1 className="h2" id="overview-h">Overview: {title}</h1>
      <dl>
        <div><dt>Teaches</dt><dd>{teaches}</dd></div>
        <div><dt>In this course</dt><dd>{whyInCourse(conceptId, concepts, goal)}</dd></div>
        {links.length > 0 && (
          <div className="fromearlier"><dt>From earlier</dt><dd>
            {links.map((l) => {
              const key = `${l.course}>${l.concept}`, target = found[key], name = `${l.course} > ${l.concept}`
              return (
                <div key={key}>
                  {target ? <button type="button" className="link" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_CONCEPT_EVENT, { detail: target }))}>{name}</button> : <strong>{name}</strong>}
                  <p><MathText text={l.result} /></p>
                  {l.extends && <p>Extended here: <MathText text={l.extends} /></p>}
                  {l.assumes.length > 0 && <><p>New assumptions:</p><ul>{l.assumes.map((a, i) => <li key={i}><MathText text={a} /></li>)}</ul></>}
                </div>
              )
            })}
          </dd></div>
        )}
        {needsFirst.length > 0 && <div><dt>Helps to know first</dt><dd>{needsFirst.join(', ')}</dd></div>}
        {buildsOn.length > 0 && <div><dt>Builds on what you know</dt><dd>{buildsOn.join(', ')}</dd></div>}
        <div><dt>Comes from</dt><dd>{from.text}{from.links.length > 0 && <>: {from.links.map((g, i) => <span key={g.url}>{i > 0 && ', '}<a href={g.url} target="_blank" rel="noopener noreferrer nofollow">{g.title}</a></span>)}</>}</dd></div>
        <div><dt>Status</dt><dd>{gc ? <>Written by AI from {srcs.length} {srcs.length === 1 ? 'source' : 'sources'}; {gc.cited} of {gc.parts} parts matched. Not checked by a teacher.</> : 'AI draft. Written by a model, not checked by a teacher.'}</dd></div>
        {gc && <div><dt>Sources</dt><dd><SourcesPanel sources={srcs} groundShare={gc.parts ? gc.cited / gc.parts : 0} query={title} /></dd></div>}
      </dl>
      <button className="primary" onClick={onStart}>Start the lesson</button>
    </section>
  )
}
