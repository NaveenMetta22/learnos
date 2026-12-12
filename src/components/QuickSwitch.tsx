import { stripMath } from '../engine/latex.ts'
import { useEffect, useRef, useState } from 'react'
import type { Course } from '../types.ts'
import { db } from '../db.ts'

// Ctrl/Cmd+K: jump to any course or concept without hunting. A native <dialog> gives the focus trap and Esc for free.
export default function QuickSwitch({ courses, open, onClose, onCourse, onConcept }: { courses: Course[]; open: boolean; onClose: () => void; onCourse: (id: string) => void; onConcept: (courseId: string, conceptId: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const inp = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [notes, setNotes] = useState<{ conceptId: string; text: string }[]>([])
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      setQ(''); setSel(0); d.showModal(); inp.current?.focus()
      db.progress.toArray().then((r) => setNotes(r.flatMap((x) => [x.state.note, x.state.guess].filter((t): t is string => !!t?.trim()).map((text) => ({ conceptId: x.conceptId, text }))))).catch(() => {})
    }
    if (!open && d.open) d.close()
  }, [open])
  const all = courses.flatMap((c) => [{ k: c.id, label: c.title, sub: c.subject, go: () => onCourse(c.id) }, ...c.concepts.map((k) => ({ k: `${c.id}/${k.id}`, label: k.title, sub: c.title, go: () => onConcept(c.id, k.id) }))])
  const needle = q.trim().toLowerCase()
  const byConcept = new Map(courses.flatMap((c) => c.concepts.map((k) => [k.id, { c, k }] as const)))
  const noteHits = needle.length < 2 ? [] : notes.filter((n) => n.text.toLowerCase().includes(needle) && byConcept.has(n.conceptId)).map((n) => {
    const { c, k } = byConcept.get(n.conceptId)!
    const at = Math.max(0, n.text.toLowerCase().indexOf(needle) - 30)
    return { k: `note:${n.conceptId}:${at}`, label: `Note: …${n.text.slice(at, at + 90).replace(/\s+/g, ' ')}…`, sub: `${k.title}, ${c.title}`, go: () => onConcept(c.id, k.id) }
  })
  const hits = [...all.filter((x) => x.label.toLowerCase().includes(needle)), ...noteHits].slice(0, 20)
  const pick = (i: number) => { hits[i]?.go(); onClose() }
  return (
    <dialog ref={ref} className="quick" aria-label="Search your courses" onClose={onClose}>
      <div className="between"><span className="small muted">Search your courses and notes</span><button type="button" className="link small" onClick={onClose}>Close</button></div>
      <input
        ref={inp}
        role="combobox"
        aria-expanded="true"
        aria-controls="quick-list"
        aria-autocomplete="list"
        aria-activedescendant={hits.length ? `qo-${sel}` : undefined}
        aria-label="Search courses, concepts and your notes"
        placeholder="Jump to a course or concept, or search your notes"
        value={q}
        onChange={(e) => { setQ(e.target.value); setSel(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)) }
          else if (e.key === 'Enter') { e.preventDefault(); pick(sel) }
        }}
      />
      <ul id="quick-list" role="listbox">
        {hits.map((h, i) => (
          <li key={h.k} id={`qo-${i}`} role="option" aria-selected={i === sel}>
            <button tabIndex={-1} className={i === sel ? 'on' : ''} onClick={() => pick(i)}>{stripMath(h.label)} <span className="muted small">{h.sub}</span></button>
          </li>
        ))}
        {hits.length === 0 && <li className="muted small">Nothing matches.</li>}
      </ul>
    </dialog>
  )
}
