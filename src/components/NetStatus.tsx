import { useEffect, useState } from 'react'
import { UNREACHABLE_EVENT, UNREACHABLE_MSG } from '../api.ts'
import { UPDATE_EVENT, applyUpdate, pendingUpdate } from '../pwa.ts'

const useOnline = () => {
  const [on, setOn] = useState(() => navigator.onLine)
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  return on
}

// Small text in the top bar: only says something when there is no connection.
export function OnlineBadge() {
  const on = useOnline()
  return <span className="muted small" role="status">{on ? '' : 'Offline'}</span>
}

// Shown when a new version of the app is waiting; the learner chooses when to reload.
export function UpdateNotice() {
  const [ready, setReady] = useState(() => !!pendingUpdate)
  useEffect(() => {
    const f = () => setReady(true)
    window.addEventListener(UPDATE_EVENT, f)
    return () => window.removeEventListener(UPDATE_EVENT, f)
  }, [])
  if (!ready) return null
  return <p className="notice" role="status">A new version is ready. <button onClick={applyUpdate}>Reload</button></p>
}

// Shown when the browser is online but the learnos server does not answer (stopped, or the computer was asleep).
export function ServerBanner() {
  const [down, setDown] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const f = () => setDown(true)
    window.addEventListener(UNREACHABLE_EVENT, f)
    return () => window.removeEventListener(UNREACHABLE_EVENT, f)
  }, [])
  if (!down) return null
  const retry = () => {
    setBusy(true)
    fetch('/healthz').then((r) => { if (r.ok) setDown(false) }).catch(() => {}).finally(() => setBusy(false))
  }
  return (
    <p className="notice" role="alert">
      {UNREACHABLE_MSG} <button onClick={retry} disabled={busy}>{busy ? 'Checking…' : 'Retry'}</button>
    </p>
  )
}
