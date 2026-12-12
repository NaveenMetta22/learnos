import { useEffect, useState } from 'react'
import type { Course, Evidence, Project } from '../types.ts'
import { getCourseProgress, getPack, listProjects } from '../db.ts'
import { levelName } from '../engine/levels.ts'
import { ShareToggle } from './Network.tsx'
import { topMastered, DEFAULT_CONFIG, DEMO_CONFIG } from '../engine/depth.ts'
import type { BookPart } from '../export.ts'
import type { Source } from '../types.ts'
import { attributionLine } from './SourcesPanel.tsx'

// Your own book for a course: what you guessed and wrote, in your words. Exports as Markdown.
interface Props {
  course: Course
  evidence: Evidence[]
  demo: boolean
  onBack: () => void
  onOpen: (conceptId: string) => void
}

export default function Book({ course, evidence, demo, onBack, onOpen }: Props) {
  const [rows, setRows] = useState<Record<string, { guess: string; note: string }>>({})
  const [projects, setProjects] = useState<Project[]>([])
  useEffect(() => { listProjects(course.id).then(setProjects).catch(() => {}) }, [course.id])
  // Sources used across the course's lessons (course-level list plus each lesson's own), de-duplicated.
  const [bib, setBib] = useState<Source[]>([])
  useEffect(() => {
    let live = true
    ;(async () => {
      const seen = new Map<string, Source>()
      for (const s of course.sources ?? []) seen.set(s.key || s.url, s)
      for (const k of course.concepts) for (const s of (await getPack(k.id).catch(() => null))?.sources ?? []) if (!seen.has(s.key || s.url)) seen.set(s.key || s.url, s)
      if (live) setBib([...seen.values()])
    })()
    return () => { live = false }
  }, [course.id, course.sources, course.concepts])
  const cfg = demo ? DEMO_CONFIG : DEFAULT_CONFIG
  useEffect(() => {
    getCourseProgress(course.id).then((m) => setRows(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { guess: v.guess ?? '', note: v.note ?? '' }])))).catch(() => {})
  }, [course.id])

  const topOf = (id: string) => (evidence.some((e) => e.conceptId === id) ? topMastered(evidence, id, [0, 1, 2, 3, 4, 5, 6, 7], cfg) : -2)

  function exportMd() {
    const lines = [`# ${course.title}`, '', `${course.subject}, ${course.intent.level}`, '']
    for (const k of course.concepts) {
      const r = rows[k.id]
      const t = topOf(k.id)
      lines.push(`## ${k.title}`, '', `*${t >= 0 ? `Understood to ${levelName(t)}` : t === -1 ? 'Started' : 'Not started'}*`, '')
      if (r?.guess) lines.push(`My first guess: ${r.guess}`, '')
      if (r?.note) lines.push(r.note, '')
    }
    for (const p of projects) {
      lines.push(`## Project: ${p.title}`, '', `*${p.kind}, ${p.status === 'done' ? 'finished' : 'in progress'}*`, '', p.pitch, '')
      p.steps.forEach((s) => lines.push(`- [${s.done ? 'x' : ' '}] ${s.text}`))
      for (const [h, t] of [['Plan', p.plan], ['How it works', p.how], ['Why', p.why], ['Findings', p.notes]] as const) if (t) lines.push('', `**${h}.** ${t}`)
      lines.push('')
    }
    if (bib.length) {
      lines.push('## Sources', '', 'Lessons in this course were written by AI and matched to these open sources:', '')
      bib.forEach((s) => lines.push(`- ${attributionLine(s)}`))
      lines.push('')
    }
    save(lines.join('\n'), 'md', 'text/markdown')
  }

  function save(text: string, ext: string, type: string) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type }))
    a.download = `${course.title.replace(/[^\w\- ]+/g, '').trim() || 'book'}.${ext}`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function publishHtml() {
    const { buildHtml } = await import('../publish.ts')
    const parts: import('../publish.ts').PubPart[] = []
    for (const k of course.concepts) {
      const r = rows[k.id]
      const g = (await getPack(k.id).catch(() => null))?.grounding ?? []
      parts.push({ heading: k.title, paras: [r?.guess ? `My first guess: ${r.guess}` : '', r?.note ?? ''], sources: g })
    }
    for (const p of projects) {
      parts.push({ heading: `Project: ${p.title}`, meta: `${p.kind}, ${p.status === 'done' ? 'finished' : 'in progress'}`, paras: [p.pitch, ...([['Plan', p.plan], ['How it works', p.how], ['Why', p.why], ['Findings', p.notes]] as const).map(([h, t]) => (t ? `${h}. ${t}` : ''))], sketches: p.ink?.length ? [p.ink] : [] })
    }
    const head = course.basis?.length ? [{ heading: 'Sources for this course', paras: [] as string[], sources: course.basis }] : []
    save(buildHtml(course.title, `${course.subject}, ${course.intent.level}`, [...head, ...parts]), 'html', 'text/html')
  }

  async function exportTex() {
    const { buildTex } = await import('../export.ts')
    const status = (t: number) => (t >= 0 ? `Understood to ${levelName(t)}` : t === -1 ? 'Started' : 'Not started')
    const parts: BookPart[] = course.concepts.map((k) => ({ heading: k.title, meta: status(topOf(k.id)), paras: [rows[k.id]?.guess ? `My first guess: ${rows[k.id].guess}` : '', rows[k.id]?.note ?? ''] }))
    for (const p of projects) {
      parts.push({ heading: `Project: ${p.title}`, meta: `${p.kind}, ${p.status === 'done' ? 'finished' : 'in progress'}`, paras: [p.pitch, ...([['Plan', p.plan], ['How it works', p.how], ['Why', p.why], ['Findings', p.notes]] as const).map(([h, t]) => (t ? `${h}. ${t}` : ''))], items: p.steps.map((s) => ({ done: s.done, text: s.text })) })
    }
    save(buildTex(course.title, `${course.subject}, ${course.intent.level}`, parts), 'tex', 'application/x-tex')
  }

  return (
    <div className="coursev">
      <button className="link" onClick={onBack}>← Course</button>
      <ShareToggle course={course} />
      <div className="band"><h1>My book</h1><p>{course.title}</p></div>
      <div className="row">
        <button onClick={exportMd}>Export as Markdown</button>
        <button onClick={exportTex}>Export as LaTeX</button>
        <button onClick={() => window.print()}>Print or save as PDF</button>
        <button onClick={publishHtml}>Publish as a web page</button>
      </div>
      <div className="bookpage">
        {course.concepts.map((k) => {
          const r = rows[k.id]
          const t = topOf(k.id)
          return (
            <section key={k.id} className="entry">
              <h2>{k.title}</h2>
              <p className="muted small">{t >= 0 ? `Understood to ${levelName(t)}` : t === -1 ? 'Started' : 'Not started yet'}</p>
              {r?.guess && <p><i>My first guess:</i> {r.guess}</p>}
              {r?.note ? <p className="notebody">{r.note}</p> : <p className="muted small">No notes yet. Write some inside the lesson, in your own words.</p>}
              <button className="link small" onClick={() => onOpen(k.id)}>Open this concept</button>
            </section>
          )
        })}
        {bib.length > 0 && (
          <section className="entry bibliography" aria-labelledby="bib-h">
            <h2 id="bib-h">Sources</h2>
            <ul>{bib.map((s) => <li key={s.key || s.url} className="small">{attributionLine(s)}</li>)}</ul>
          </section>
        )}
        {projects.map((p) => (
          <section key={p.id} className="entry">
            <h2>Project: {p.title}</h2>
            <p className="muted small">{p.kind === 'technical' ? 'Technical' : 'Conceptual'}, {p.status === 'done' ? 'finished' : 'in progress'}</p>
            <p>{p.pitch}</p>
            {[['Plan', p.plan], ['How it works', p.how], ['Why', p.why], ['Findings', p.notes]].map(([h, t]) => t ? <p key={h} className="notebody"><b>{h}.</b> {t}</p> : null)}
            {!p.plan && !p.how && !p.why && !p.notes && <p className="muted small">No write-up yet.</p>}
          </section>
        ))}
      </div>
    </div>
  )
}
