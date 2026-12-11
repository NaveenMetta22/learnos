import { useRef, useState } from 'react'
import type { Course, Depth, Outline } from '../types.ts'
import { DEPTHS } from '../engine/levels.ts'
import { ApiError, getOutline } from '../api.ts'
import { isList, splitTopics } from '../engine/topics.ts'
const MATERIAL_CAP = 12000 // what the server accepts; the readers live in material.ts, loaded on first use
const MAX_FILE = 20_000_000

interface Props {
  courses: Course[]
  // set when the learner is inside a course: the line adds a concept to it directly
  target?: Course
  onNewCourse: (query: string, outline: Outline, depth?: Depth) => void
  onAddToCourse: (course: Course, title: string) => void
  onAddMany?: (course: Course, titles: string[]) => void
  starters?: boolean // first-run: three plain starting points above the box
}

const norm = (s: string) => s.trim().toLowerCase()

export default function AddLine({ courses, target, onNewCourse, onAddToCourse, onAddMany, starters }: Props) {
  const [q, setQ] = useState('')
  const [depth, setDepth] = useState<Depth | ''>('')
  const [material, setMaterial] = useState('')
  const [matOpen, setMatOpen] = useState(false)
  const [reading, setReading] = useState(false)
  const [note, setNote] = useState('')
  const [exam, setExam] = useState(false)
  const qRef = useRef<HTMLTextAreaElement>(null)
  const matRef = useRef<HTMLTextAreaElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [clar, setClar] = useState<Outline | null>(null)
  const [pending, setPending] = useState<{ query: string; outline: Outline; match: Course } | null>(null)

  async function submit(text: string) {
    const t = text.trim()
    if (!t) return
    setErr('')
    setClar(null)
    setPending(null)
    if (target) {
      const many = splitTopics(t)
      if (many.length >= 3 && onAddMany) onAddMany(target, many) // a pasted list adds every topic, not one long title
      else onAddToCourse(target, t)
      setQ('')
      return
    }
    const listy = isList(t) || t.length > 120
    setBusy(true)
    try {
      const o = await getOutline(listy ? t.split('\n')[0].slice(0, 120) : t, depth, [material.trim(), listy ? t : ''].filter(Boolean).join('\n') || undefined) // a pasted list is material, not a one-line request
      if (o.ok === false) return setClar(o)
      const match = courses.find((c) => norm(c.subject) === norm(o.intent.subject))
      if (match) setPending({ query: t, outline: o, match })
      else {
        onNewCourse(t, o, depth || undefined)
        setQ('')
        setMaterial('')
      }
    } catch (e: any) {
      setErr(e instanceof ApiError ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const label = target ? 'What did you learn today?' : 'What do you want to learn?'
  const placeholder = target ? 'Say it in your own words: the topic you covered' : exam ? 'The exam name and its date, then your level and what it covers' : 'Say it in your own words: level, subject, place, topic'

  async function load(f: File) {
    setErr('')
    setNote('')
    const ext = /\.(txt|md|pdf|pptx)$/i.exec(f.name)?.[1].toLowerCase()
    if (!ext) return setErr('Use a .txt, .md, .pdf or .pptx file, or paste the text.')
    if (f.size > (ext === 'txt' || ext === 'md' ? 200_000 : MAX_FILE)) return setErr(ext === 'txt' || ext === 'md' ? 'Use a text file under 200 KB, or paste the text.' : 'Use a file under 20 MB, or paste the text.')
    setReading(true)
    try {
      const m = await import('../material.ts')
      const r = ext === 'pdf' ? await m.readPdf(f) : ext === 'pptx' ? await m.readPptx(f) : { text: m.cleanMaterial(await f.text()), note: '' }
      if (!r.text) return setErr('No text was found in that file. A scanned file has no text to read; paste the text instead.')
      setMaterial(r.text.slice(0, MATERIAL_CAP))
      setNote(r.note)
    } catch {
      setErr('That file could not be read. Paste the text instead.')
    } finally {
      setReading(false)
    }
  }

  return (
    <div className="addline">
      {starters && !target && (
        <div className="starters" role="group" aria-label="Ways to start">
          <button type="button" onClick={() => { setExam(false); qRef.current?.focus() }}>Learn a topic</button>
          <button type="button" onClick={() => { setMatOpen(true); setTimeout(() => matRef.current?.focus(), 0) }}>Bring my course material</button>
          <button type="button" onClick={() => { setExam(true); qRef.current?.focus() }}>Prepare for an exam</button>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit(q)
        }}
      >
        <label htmlFor="addq" className="lbl">{label}</label>
        <div className="inputrow">
          <textarea id="addq" ref={qRef} className="big" rows={Math.min(6, Math.max(2, q.split('\n').length))} placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(q) } }} disabled={busy} autoComplete="off" />
          <button className="primary" disabled={busy || !q.trim()}>{busy ? 'Planning…' : target ? 'Add to course' : 'Start'}</button>
        </div>
      </form>
      {!target && (
        <fieldset className="depthpick">
          <legend className="small muted">How deep? You can change this later.</legend>
          <div className="seg" role="radiogroup" aria-label="How deep">
            <button type="button" role="radio" aria-checked={depth === ''} className={depth === '' ? 'on' : ''} onClick={() => setDepth('')}>Suggest for me</button>
            {DEPTHS.map((d) => (
              <button key={d.id} type="button" role="radio" aria-checked={depth === d.id} className={depth === d.id ? 'on' : ''} onClick={() => setDepth(d.id)}>{d.name}</button>
            ))}
          </div>
          {depth && <p className="small muted">{DEPTHS.find((d) => d.id === depth)!.blurb}</p>}
        </fieldset>
      )}
      {!target && (
        <details className="fold" open={matOpen} onToggle={(e) => setMatOpen(e.currentTarget.open)}>
          <summary>Add your own material (optional)</summary>
          <p className="muted small">Paste your notes, a syllabus or a slide outline, or load a .txt, .md, .pdf or .pptx file (PDFs and slides: the first 60 pages are read). Only the text is used, only to shape the plan, and it stays on this computer apart from the planning request.</p>
          <label className="sr" htmlFor="mat">Your material</label>
          <textarea id="mat" ref={matRef} rows={4} maxLength={MATERIAL_CAP} value={material} onChange={(e) => setMaterial(e.target.value)} />
          <input type="file" accept=".txt,.md,.pdf,.pptx,text/plain,text/markdown,application/pdf" aria-label="Load a file" disabled={reading} onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) load(f)
          }} />
          {reading && <p className="small muted" role="status">Reading the file…</p>}
          {note && <p className="small muted" role="status">{note}</p>}
        </details>
      )}
      {!target && <p className="hint">Say your level, subject, place and topic in any words. A school chapter, a university topic, or a project you want to build.</p>}
      {err && <p className="err" role="alert">{err}</p>}
      {clar && (
        <div className="notice" role="status">
          <p>{clar.clarify ?? 'Say a little more about what you want to learn.'}</p>
          <div className="row">
            {clar.options.map((o) => (
              <button key={o} onClick={() => { setQ(o); submit(o) }}>{o}</button>
            ))}
          </div>
        </div>
      )}
      {pending && (
        <div className="notice" role="status">
          <p>
            You already have <b>{pending.match.title}</b> in {pending.match.subject}. Where should this go?
          </p>
          <div className="row">
            <button className="primary" onClick={() => { onAddToCourse(pending.match, pending.outline.intent.topic || pending.query); setPending(null); setQ(''); setMaterial('') }}>
              Add to {pending.match.title}
            </button>
            <button onClick={() => { onNewCourse(pending.query, pending.outline, depth || undefined); setPending(null); setQ(''); setMaterial('') }}>Make a new course</button>
          </div>
        </div>
      )}
    </div>
  )
}
