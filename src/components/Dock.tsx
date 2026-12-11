import { HomeIcon, ClockIcon } from './Icons.tsx'
import { useEffect, useRef } from 'react'

export interface Recent { key: string; label: string; sub: string; go: () => void }

// Bottom bar: Back, Home, Recents (like a phone), plus Settings. Always in the same place, so nobody gets lost.
export default function Dock({ canBack, onBack, onHome, recents, open, onOpen, onClose, onSettings }: { canBack: boolean; onBack: () => void; onHome: () => void; recents: Recent[]; open: boolean; onOpen: () => void; onClose: () => void; onSettings: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <footer className="foot dock">
      <span className="dockl" />
      <nav aria-label="Move around" className="dockc">
        <button onClick={onBack} disabled={!canBack}><span aria-hidden="true">←</span> Back</button>
        <button onClick={onHome}><HomeIcon /> Home</button>
        <button onClick={onOpen} aria-haspopup="dialog"><ClockIcon /> Recents</button>
      </nav>
      <span className="dockr"><button onClick={onSettings} aria-haspopup="dialog">Settings</button></span>
      <dialog ref={ref} className="quick" aria-label="Recent places" onClose={onClose}>
        <div className="between"><h2 className="shelfh">Recent</h2><button onClick={onClose}>Close</button></div>
        <ul>
          {recents.length === 0 && <li className="muted small">Nothing yet.</li>}
          {recents.map((r) => <li key={r.key}><button onClick={() => { r.go(); onClose() }}>{r.label} <span className="muted small">{r.sub}</span></button></li>)}
        </ul>
      </dialog>
    </footer>
  )
}
