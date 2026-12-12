import { useEffect, useRef, useState } from 'react'
import type { Course } from '../types.ts'
import { listPacks } from '../db.ts'

// Errors that mean the key itself is out of room: carrying on would only fail again.
const LIMIT = new Set(['RATE', 'RATE_LIMIT', 'DAILY_CAP', 'TOKEN_LIMIT', 'NO_KEY', 'NO_MODEL', 'RETRY'])

// Rebuilds every opened lesson of a course, one at a time, through the single-lesson rebuild (which restores the old lesson on failure).
export default function RebuildCourse({ course, rebuildOne, repair }: { course: Course; rebuildOne: (conceptId: string) => Promise<void>; repair?: (keep: Set<string>) => Promise<void> }) {
  const [n, setN] = useState<number | null>(null)
  const [asking, setAsking] = useState(false)
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('')
  const [failed, setFailed] = useState<string[]>([])
  const stop = useRef(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; stop.current = true } }, [])
  const withPack = async () => { const have = new Set((await listPacks().catch(() => [])).map((p) => p.id)); return course.concepts.filter((k) => have.has(k.id)) }
  useEffect(() => { withPack().then((l) => alive.current && setN(l.length)) }, [course.id, running]) // eslint-disable-line react-hooks/exhaustive-deps
  const say = (s: string) => { if (alive.current) setStatus(s) }

  async function run() {
    setAsking(false)
    const list = await withPack()
    await repair?.(new Set(list.map((k) => k.id))).catch(() => {}) // the plan itself is tidied here and only here: no open concepts, no context lines
    stop.current = false
    setRunning(true)
    setFailed([])
    const bad: string[] = []
    let done = 0
    let i = 0
    let end = ''
    for (const k of list) {
      if (stop.current) { end = `Stopped after ${i} of ${list.length}.`; break }
      say(`Rebuilding ${i + 1} of ${list.length}: ${k.title}`)
      try { await rebuildOne(k.id); done++ } catch (e: any) {
        bad.push(k.title)
        if (LIMIT.has(e?.code)) { end = `Your AI key hit its limit. Try again later; ${done} of ${list.length} done.`; break }
      }
      i++
    }
    if (!end && stop.current) end = `Stopped after ${i} of ${list.length}.`
    if (alive.current) { setFailed(bad); setRunning(false) }
    say(end || `Rebuilt ${done} of ${list.length}. ${bad.length} failed.`)
  }

  return (
    <>
      <button className="link" disabled={running || !n} title={n ? undefined : 'Open a lesson first'} onClick={() => setAsking(true)}>Refresh opened lessons{n ? ` (${n})` : ''}</button>
      {asking && n ? (
        <form className="inputrow confirmdel" role="group" aria-label="Refresh opened lessons" onSubmit={(e) => { e.preventDefault(); void run() }} onKeyDown={(e) => { if (e.key === 'Escape') setAsking(false) }}>
          <p className="small">This rebuilds the {n} lesson{n === 1 ? '' : 's'} you have already opened, using your AI key. Lessons you have not opened are untouched and will be written new when you open them. Your progress, answers and the old versions stay (the old lesson is kept under Versions). It uses roughly {n} lesson request{n === 1 ? '' : 's'} of your key’s quota and may take a while. You can stop at any time.</p>
          <button type="submit" autoFocus>Refresh {n} lesson{n === 1 ? '' : 's'}</button>
          <button type="button" onClick={() => setAsking(false)}>Cancel</button>
        </form>
      ) : null}
      <span className="small" role="status" aria-live="polite">{status}</span>
      {running && <button type="button" className="link" onClick={() => { stop.current = true }}>Stop</button>}
      {failed.length > 0 && !running && <span className="small muted"> Failed: {failed.join(', ')}</span>}
    </>
  )
}
