import { useRef, useState } from 'react'
import { useEffect } from 'react'
import type { Ask, Clarification, Course, Depth, Outline } from '../types.ts'
import { DEPTHS } from '../engine/levels.ts'
import { ApiError, findSyllabus, readUrl, getOutline, readSyllabus, type Candidate } from '../api.ts'
import AskPanel from './AskPanel.tsx'
import { parseDate, type Syllabus as WireSyllabus } from '../engine/intake.ts'
import { compactForPlan, type Packed } from '../engine/compact.ts'
import { adoptDocs } from '../engine/localextracts.ts'
import { deleteCourseDocs } from '../engine/docstore.ts'
import { moduleSection } from '../engine/docoutline.ts'
import { examDateAsk, levelAsk, mergeAsks, moduleAsk, moduleOfAnswer, MODULE_ASK_ID } from '../engine/intakeasks.ts'
import { toClarifications } from '../engine/syllabusmap.ts'
import { isList, splitTopics } from '../engine/topics.ts'
const MATERIAL_CAP = 12000 // what the server accepts; the readers live in material.ts, loaded on first use
const MAX_FILE = 20_000_000
const MAX_LINK = 2000 // URLs are never cut shorter than this
const isLink = (t: string) => /^https?:\/\/\S+$/i.test(t)

interface Props {
  courses: Course[]
  // set when the learner is inside a course: the line adds a concept to it directly
  target?: Course
  onNewCourse: (query: string, outline: Outline, depth?: Depth, extra?: { clarifications?: Clarification[] }) => void
  onAddToCourse: (course: Course, title: string) => void
  onAddMany?: (course: Course, titles: string[]) => void
  // inside a course: a link or files are read into outline text and handed to the compare flow, which adds only the missing topics
  onCompareText?: (course: Course, text: string) => void
  starters?: boolean // first-run: three plain starting points above the box
}

const norm = (s: string) => s.trim().toLowerCase()

type Step = 'idle' | 'intake' | 'find' | 'review' | 'ask'
type Last = { query: string; typed?: string; depth: Depth | ''; material?: string; syllabus?: WireSyllabus; confirmed?: string[]; codeAsks?: Ask[]; provId?: string }
type Prog = { file: string; page: number; pages: number; fileIndex: number; files: number }
const nf = (n: number) => n.toLocaleString('en-US')

export default function AddLine({ courses, target, onNewCourse, onAddToCourse, onAddMany, onCompareText, starters }: Props) {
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
  const [step, setStep] = useState<Step>('idle')
  const [cands, setCands] = useState<Candidate[]>([])
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [draft, setDraft] = useState<{ wire: WireSyllabus; level: string; urls: string[] } | null>(null)
  const [cname, setCname] = useState('')
  const [cfiles, setCfiles] = useState<File[]>([])
  const [cexam, setCexam] = useState('')
  const [editing, setEditing] = useState(false)
  const [asks, setAsks] = useState<Ask[]>([])
  const last = useRef<Last | null>(null)
  const [prog, setProg] = useState<Prog | null>(null)
  const [readNote, setReadNote] = useState('')
  const abort = useRef<AbortController | null>(null)
  const prov = useRef('') // temporary course id the files are stored under until the plan gives the real one
  const packedRef = useRef<Packed | null>(null)
  const askMode = useRef<'plan' | 'module'>('plan')
  const modWire = useRef<{ wire: WireSyllabus; link: string; files: boolean } | null>(null)
  const dropProv = () => { if (prov.current) void deleteCourseDocs(prov.current).catch(() => {}); prov.current = ''; packedRef.current = null }
  const askDlg = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = askDlg.current
    if (step !== 'ask' || !d || d.open) return
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '') // the browser's modal dialog traps focus and closes on Escape
  }, [step])

  // One plan request. Blocking questions open the dialog before any plan is made; answers go back with the same request.
  async function plan(l: Last, answers?: Record<string, string>, asked: Ask[] = []) {
    last.current = l
    setErr('')
    setBusy(true)
    try {
      const o = await getOutline(l.query, l.depth, l.material, undefined, { ...(l.syllabus ? { syllabus: l.syllabus, confirmed: l.confirmed } : {}), ...(answers ? { answers } : {}) })
      if (o.ok === false) {
        if (o.asks?.length && !answers) { setAsks(o.asks); setStep('ask'); return }
        return setClar(o)
      }
      setStep('idle')
      const cl = answers ? toClarifications(asked, answers, o.assumed) : []
      const left = (o.asks ?? []).filter((a) => !cl.some((c) => c.askId === a.id))
      const o2: Outline = { ...o, asks: l.codeAsks?.length ? (mergeAsks(l.codeAsks, left) as typeof left) : left }
      const match = l.syllabus ? undefined : courses.find((c) => norm(c.subject) === norm(o.intent.subject))
      if (match) setPending({ query: l.typed ?? l.query, outline: o2, match })
      else {
        if (l.provId && o.concepts[0]) void adoptDocs(l.provId, o.concepts[0].id.replace(/^f:/, '').split('.')[0]).then(() => { if (prov.current === l.provId) prov.current = '' })
        onNewCourse(l.typed ?? l.query, o2, l.depth || undefined, cl.length ? { clarifications: cl } : undefined)
        setQ('')
        setMaterial('')
        setDraft(null)
      }
    } catch (e: any) {
      setErr(e instanceof ApiError ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // Inside a course: read the link or files, keep only the outline, and open the compare flow for this course.
  async function compareSource(o: { link?: string; files?: File[] }) {
    setErr(''); setBusy(true)
    const ac = new AbortController()
    abort.current = ac
    try {
      let text = ''
      if (o.link) text = (await readUrl(o.link.slice(0, MAX_LINK))).text
      else if (o.files?.length) { const packed = await compactForPlan(o.files, { signal: ac.signal, onProgress: (p) => setProg(p) }); text = packed.text; if (!text) throw new Error(packed.note) }
      text = (text ?? '').trim().slice(0, 8000)
      if (!text) throw new Error('No text was found there.')
      onCompareText!(target!, text)
      setQ('')
    } catch (e: any) {
      setErr(ac.signal.aborted ? 'Reading stopped.' : e?.message || 'Could not read that. Check the link or the files.')
    } finally { setProg(null); setBusy(false) }
  }

  // One box: a course name, a link to the course page, or files. Everything else is read from them.
  async function startCourse(o?: { text: string; files: File[] }) {
    const text = (o ? o.text : cname).trim()
    const files = o ? o.files : cfiles
    if (!text && !files.length) return setErr('Type the course name, paste a link, or add files.')
    setErr('')
    setReadNote('')
    setBusy(true)
    const ac = new AbortController()
    abort.current = ac
    try {
      const link = isLink(text) ? text.slice(0, MAX_LINK) : ''
      const exam = cexam ? parseDate(cexam) : null
      if (files.length && !prov.current) prov.current = `intake-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      const packed = files.length ? await compactForPlan(files, { courseId: prov.current, signal: ac.signal, onProgress: (p) => setProg(p) }) : { text: '', note: '', modules: [] }
      packedRef.current = files.length ? packed : null
      setProg(null)
      setReadNote(packed.note)
      if (files.length && !packed.text && !text) { setErr(packed.note || 'No text was found in those files. Type the course name instead.'); return }
      const wire: WireSyllabus = { institution: '', code: '', name: link ? '' : text.slice(0, 160), ...(link ? { link } : {}), topics: [], subtopics: [], outcomes: [], examFormat: '', examDates: exam ? [exam] : [], excerpt: packed.text }
      const mods = packed.modules ?? []
      const mAsk = moduleAsk(mods, text) // several modules and none named: ask before anything is sent
      if (mAsk) { modWire.current = { wire, link, files: files.length > 0 }; askMode.current = 'module'; setAsks([mAsk]); setStep('ask'); return }
      await afterRead(wire, link, files.length > 0)
    } catch (e: any) {
      if (ac.signal.aborted) { setProg(null); setErr('Reading stopped. Nothing was sent.'); dropProv(); return }
      setErr(e instanceof ApiError ? e.message : 'Could not read that. Check the link or the files.')
    } finally {
      setBusy(false)
      setProg(null)
      abort.current = null
    }
  }
  async function afterRead(wire: WireSyllabus, link: string, hasFiles: boolean) {
    if (!link && !hasFiles) { // a name only: look for the official page; the learner must tick what is really theirs
      let found: Candidate[] = []
      try { found = (await findSyllabus({ institution: '', code: '', name: wire.name })).candidates } catch { /* no search key or offline */ }
      if (found.length) { setDraft({ wire, level: '', urls: [] }); setCands(found); setTicked(new Set()); setStep('find'); return }
    }
    await readReview(wire, link ? [link] : [])
  }
  // The learner named their module: only that module's text goes on (cut locally from the stored files).
  async function pickModule(ans: Record<string, string>) {
    const m = modWire.current, packed = packedRef.current
    askMode.current = 'plan'
    setStep('idle')
    if (!m) return
    setBusy(true)
    try {
      const mod = packed?.full ? moduleOfAnswer(packed.modules, ans[MODULE_ASK_ID] ?? '') : null
      const sec = mod && packed?.full ? moduleSection(packed.full.outline, packed.full.docs, mod.code) : ''
      const wire = sec ? { ...m.wire, name: m.wire.name || mod!.title.slice(0, 160), code: m.wire.code || mod!.code, excerpt: sec.slice(0, MATERIAL_CAP) } : m.wire
      await afterRead(wire, m.link, m.files)
    } catch (e: any) {
      setErr(e instanceof ApiError ? e.message : 'Could not read that. Check the link or the files.')
    } finally {
      setBusy(false)
    }
  }

  // Read what was given (and only the pages the learner ticked or linked) into one compact review card.
  async function readReview(wire: WireSyllabus, urls: string[]) {
    const r = await readSyllabus(wire, urls)
    setDraft({ wire: r.syllabus, level: r.level, urls: r.pages.map((x) => x.url) })
    setEditing(false)
    setStep('review')
  }
  async function planIt() {
    if (!draft) return
    const s = draft.wire
    const query = [s.name, s.code && `(${s.code})`, s.institution && `at ${s.institution}`, draft.level && `, ${draft.level}`].filter(Boolean).join(' ').replace(' ,', ',').slice(0, 280) || 'My course'
    setStep('idle')
    const lv = levelAsk([s.name, s.code, s.excerpt, draft.level, ...s.topics.slice(0, 40), ...s.outcomes.slice(0, 10).map((o) => o.text), s.examFormat, ...(packedRef.current?.text ? [packedRef.current.text] : [])])
    await plan({ query, depth, syllabus: s, confirmed: draft.urls, ...(lv ? { codeAsks: [lv] } : {}), ...(prov.current ? { provId: prov.current } : {}) })
  }

  async function submit(text: string) {
    const t = text.trim()
    if (!t) return
    setErr('')
    setClar(null)
    setPending(null)
    if (target && onCompareText && isLink(t)) return void compareSource({ link: t })
    if (target && isLink(t)) { // a link inside a course is a source, not a topic title: the course-link flow
      setCname(t.slice(0, MAX_LINK)); setCfiles([]); dropProv(); setStep('intake'); setQ('')
      return void startCourse({ text: t, files: [] })
    }
    if (target) {
      const many = splitTopics(t).topics
      if (many.length >= 3 && onAddMany) onAddMany(target, many) // a pasted list adds every topic, not one long title
      else onAddToCourse(target, t)
      setQ('')
      return
    }
    if (isLink(t)) { // a link in the one box: the course-link flow
      setCname(t.slice(0, MAX_LINK)); setCfiles([]); dropProv(); setStep('intake'); setQ('')
      return void startCourse({ text: t, files: [] })
    }
    const listy = isList(t) || t.length > 120
    setBusy(true)
    try {
      const query = listy ? t.split('\n')[0].slice(0, 120) : t
      const mat = [material.trim(), listy ? t : ''].filter(Boolean).join('\n') || undefined // a pasted list is material, not a one-line request
      last.current = { query, typed: t, depth, material: mat }
      const o = await getOutline(query, depth, mat)
      if (o.ok === false) { if (o.asks?.length) { setAsks(o.asks); setStep('ask'); return } return setClar(o) }
      const code = [levelAsk([t, mat ?? '']), examDateAsk(exam, [t, mat ?? ''])].filter((a): a is Ask => !!a)
      if (code.length) o.asks = mergeAsks(code, o.asks ?? []) // non-blocking: they ride on the course and are answered later (one round, cap 3)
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

  // Files attached or dropped on the main box: the same course flow as "This is for a course". The typed text, if any, is the course name.
  function takeFiles(list: FileList | File[] | null | undefined) {
    const fs = [...(list ?? [])].slice(0, 20)
    if (!fs.length || busy) return
    if (target && onCompareText) return void compareSource({ files: fs })
    dropProv()
    setCfiles(fs); setCname(q.trim().slice(0, MAX_LINK)); setStep('intake'); setQ('')
    void startCourse({ text: q.trim(), files: fs })
  }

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
        onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault() }}
        onDrop={(e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); takeFiles(e.dataTransfer.files) } }}
      >
        <label htmlFor="addq" className="lbl">{label}</label>
        <div className="inputrow">
          <textarea id="addq" ref={qRef} className="big" rows={Math.min(6, Math.max(2, q.split('\n').length))} placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(q) } }} disabled={busy} autoComplete="off" />
          <button className="primary" disabled={busy || !q.trim()}>{busy ? 'Planning…' : target ? 'Add to course' : 'Start'}</button>
        </div>
        {!target && <p className="small muted">A course name, a link or dropped files work here too. <label className="link" htmlFor="addfiles">Attach course files</label><input id="addfiles" type="file" className="sr" multiple accept=".txt,.md,.pdf,.pptx,text/plain,text/markdown,application/pdf" aria-label="Attach course files" disabled={busy} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; takeFiles(f) }} /></p>}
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
      {!target && step === 'idle' && <button type="button" className="link" onClick={() => { setErr(''); setStep('intake') }}>This is for a course</button>}
      {step === 'intake' && (
        <section className="notice" aria-label="About your course">
          <label className="lbl" htmlFor="cname">Course name, a link to the course page, or drop files</label>
          <textarea id="cname" rows={2} maxLength={MAX_LINK} value={cname} onChange={(e) => setCname(e.target.value)} disabled={busy} autoComplete="off" />
          <input type="file" multiple accept=".txt,.md,.pdf,.pptx,text/plain,text/markdown,application/pdf" aria-label="Add files" disabled={busy} onChange={(e) => { setCfiles([...(e.target.files ?? [])].slice(0, 20)); dropProv() }} />
          {cfiles.length > 0 && <p className="small muted">{cfiles.map((f) => f.name.slice(0, 40)).join(', ')}</p>}
          <label className="small" htmlFor="cexam">Exam date (optional)</label>
          <input id="cexam" type="date" value={cexam} onChange={(e) => setCexam(e.target.value)} disabled={busy} />
          <p className="small muted">Only course content is needed. Do not add student numbers or names. Files are read on this computer and stay here; the AI only gets a short outline of topics and key terms.</p>
          {prog && <p className="small muted" role="status">Reading file {prog.fileIndex} of {prog.files}{prog.pages ? ` \u2014 page ${nf(prog.page)} of ${nf(prog.pages)}` : ''}</p>}
          {!prog && readNote && <p className="small muted" role="status">{readNote}</p>}
          <div className="row">
            <button type="button" className="primary" disabled={busy || (!cname.trim() && !cfiles.length)} onClick={() => void startCourse()}>{busy ? 'Reading…' : 'Read my course'}</button>
            {busy && cfiles.length > 0 && abort.current && <button type="button" onClick={() => abort.current?.abort()}>Cancel reading</button>}
            <button type="button" className="link" disabled={busy} onClick={() => { dropProv(); setReadNote(''); setStep('idle') }}>Cancel</button>
          </div>
        </section>
      )}
      {step === 'review' && draft && (
        <section className="notice" aria-label="What was found">
          <p><b>Found:</b> {[draft.wire.name, draft.wire.topics.length && `${draft.wire.topics.length} topic${draft.wire.topics.length === 1 ? '' : 's'}`, draft.wire.outcomes.length && `${draft.wire.outcomes.length} outcome${draft.wire.outcomes.length === 1 ? '' : 's'}`, draft.wire.examFormat, draft.wire.examDates[0] && `exam ${draft.wire.examDates[0]}`].filter(Boolean).join(', ') || 'only the course name'}.</p>
          {readNote && <p className="small muted" role="status">{readNote}</p>}
          {!draft.wire.topics.length && !draft.wire.outcomes.length && <p className="small muted">No topic list was found, so the plan uses the course name{draft.wire.excerpt ? ' and the text you gave' : ''}.</p>}
          {editing && (
            <div>
              <label className="small" htmlFor="rv-name">Course name</label>
              <input id="rv-name" type="text" maxLength={160} value={draft.wire.name} onChange={(e) => setDraft({ ...draft, wire: { ...draft.wire, name: e.target.value } })} />
              <label className="small" htmlFor="rv-topics">Topics, one per line</label>
              <textarea id="rv-topics" rows={6} value={draft.wire.topics.join('\n')} onChange={(e) => setDraft({ ...draft, wire: { ...draft.wire, topics: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 60) } })} />
            </div>
          )}
          <div className="row">
            <button type="button" className="primary" disabled={busy} onClick={() => void planIt()}>{busy ? 'Planning…' : 'Plan it'}</button>
            <button type="button" disabled={busy} aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : 'Edit'}</button>
            <button type="button" className="link" disabled={busy} onClick={() => setStep('intake')}>Back</button>
          </div>
        </section>
      )}
      {step === 'find' && draft && (
        <section className="notice" aria-label="Pages found on the web">
          <h2>Are any of these your course?</h2>
          <p className="small muted">Tick only the pages that really are your course. Nothing found on the web is used unless you tick it.</p>
          <ul className="plain">
            {cands.map((c) => (
              <li key={c.url}>
                <label className="small"><input type="checkbox" checked={ticked.has(c.url)} onChange={(e) => setTicked((s) => { const n = new Set(s); if (e.target.checked) n.add(c.url); else n.delete(c.url); return n })} /> <b>{c.title}</b> <span className="muted">({c.host})</span></label>
                {c.snippet && <p className="small muted">{c.snippet}</p>}
              </li>
            ))}
          </ul>
          <div className="row">
            <button type="button" className="primary" disabled={busy} onClick={async () => { setBusy(true); setErr(''); try { await readReview(draft.wire, [...ticked]) } catch (e: any) { setErr(e instanceof ApiError ? e.message : 'Could not read those pages.') } finally { setBusy(false) } }}>{busy ? 'Working…' : ticked.size ? 'Use the ticked pages' : 'Continue without them'}</button>
            <button type="button" className="link" disabled={busy} onClick={() => setStep('intake')}>Back</button>
          </div>
        </section>
      )}
      {step === 'ask' && (
        <dialog ref={askDlg} className="settings" aria-labelledby="ask-h" onClose={() => { if (askMode.current === 'module' && step === 'ask') { askMode.current = 'plan'; dropProv() } setStep('idle') }}>
          <h2 id="ask-h" className="sr">A few questions before we plan</h2>
          <AskPanel
            title="A few questions before we plan"
            items={asks.map((a) => ({ id: a.id, question: a.ask, why: a.why, ...(a.options?.length ? { options: a.options } : {}) }))}
            busy={busy}
            onDone={(ans) => { if (askMode.current === 'module') return void pickModule(ans); const l = last.current; if (l) void plan(l, ans, asks) }}
            onCancel={() => { askDlg.current?.close?.(); if (askMode.current === 'module') { askMode.current = 'plan'; dropProv() } setStep('idle') }}
          />
        </dialog>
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
