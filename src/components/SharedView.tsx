import { useEffect, useState } from 'react'
import type { StudyPack } from '../studypack.ts'

export const isGuest = () => /(?:^|;\s*)learnos_role=guest/.test(document.cookie)

// A line at the top for a guest: the data here is theirs, and what the host shares is one click away.
export function GuestBar() {
  if (!isGuest()) return null
  return <p className="notice small" role="status">You are a guest on someone's network. Your courses and progress stay in this browser only. <a href="#/shared">See what was shared with you</a></p>
}

// Read-only: the lessons of courses the owner ticked "Show on my network" for, with a way to copy one into this browser.
export default function SharedView() {
  const [list, setList] = useState<{ by: string; items: { id: string; title: string }[] } | null>(null)
  const [pack, setPack] = useState<StudyPack | null>(null)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => { fetch('/api/shared').then((r) => (r.ok ? r.json() : Promise.reject(new Error('Nothing is shared here.')))).then(setList).catch((e) => setErr(e.message)) }, [])
  const open = (id: string) => { setErr(''); fetch('/api/shared?id=' + encodeURIComponent(id)).then((r) => (r.ok ? r.json() : Promise.reject(new Error('That course is no longer shared.')))).then(setPack).catch((e) => setErr(e.message)) }
  async function take() {
    try {
      const { importStudyPack } = await import('../studypackdb.ts')
      const c = await importStudyPack(JSON.stringify(pack))
      setMsg(`Added “${c.title}” to this browser as a new course.`)
      setTimeout(() => { location.hash = ''; location.reload() }, 1200)
    } catch (e: any) { setErr(e.message) }
  }
  return (
    <div className="shell"><main className="wrap" aria-labelledby="sh-h">
      <p><a href="#/" onClick={() => { location.hash = '' }}>Back to the app</a></p>
      <h1 id="sh-h">Shared by {list?.by ?? 'the host'}</h1>
      <p className="muted small">Read only. You see lessons, not anyone's answers or progress.</p>
      {err && <p className="err" role="alert">{err}</p>}
      {list && list.items.length === 0 && <p className="muted">Nothing is shared right now.</p>}
      {!pack && list && <ul className="plain">{list.items.map((i) => <li key={i.id}><button className="link" onClick={() => open(i.id)}>{i.title}</button></li>)}</ul>}
      {pack && (
        <>
          <div className="row"><button onClick={() => setPack(null)}>Back to the list</button><button className="primary" onClick={take}>Take this course into my own browser</button></div>
          {msg && <p role="status">{msg}</p>}
          <h2>{pack.title}</h2>
          <p className="muted small">{pack.intent.subject}, level: {pack.intent.level || 'not set'}, region: {pack.intent.region || 'not set'}</p>
          {pack.concepts.map((k) => {
            const l = pack.lessons[k.id]
            return (
              <details key={k.id} className="panel fold">
                <summary>{k.title}</summary>
                <p>{k.oneLine}</p>
                {l && <p>{l.context}</p>}
                {l?.rungs.map((r) => <div key={r.rung}><h3>{r.label}</h3><p>{r.explanation}</p>{r.example && <p className="muted">{r.example}</p>}</div>)}
              </details>
            )
          })}
        </>
      )}
    </main></div>
  )
}
