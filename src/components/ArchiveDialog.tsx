import { useEffect, useRef, useState } from 'react'
import type { Course } from '../types.ts'
import type { ArchivedCourse } from '../db.ts'
import { ConfirmDelete } from './Home.tsx'

// Archived courses live behind the top-bar button, not on Home: Home shows only what is in use.
export default function ArchiveDialog({ open, onClose, archived, onRestore, onDelete }: { open: boolean; onClose: () => void; archived: Course[]; onRestore: (id: string) => void; onDelete: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [asking, setAsking] = useState<string | null>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className="settings" aria-labelledby="arch-h" onClose={() => { setAsking(null); onClose() }}>
      <div className="between"><h2 id="arch-h">Archive</h2><button onClick={onClose}>Close</button></div>
      <p className="muted small">Archived courses are tucked away, not deleted. Restore brings one back. Delete forever removes it and cannot be undone.</p>
      {archived.length === 0 && <p className="muted">Nothing is archived.</p>}
      <ul className="plain">
        {archived.map((c) => (
          <li key={c.id}>
            <span className="ctitle">{c.title}</span> <span className="muted small">{c.intent.level} · archived {new Date((c as ArchivedCourse).archivedAt ?? c.lastActiveAt).toLocaleDateString()}</span>
            {asking === c.id ? (
              <ConfirmDelete label={c.title} onCancel={() => setAsking(null)} onConfirm={() => { setAsking(null); onDelete(c.id) }} />
            ) : (
              <span className="row">
                <button className="link small" onClick={() => onRestore(c.id)} aria-label={`Restore ${c.title}`}>Restore</button>
                <button className="link small" onClick={() => setAsking(c.id)} aria-label={`Delete ${c.title} forever`}>Delete forever</button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </dialog>
  )
}
