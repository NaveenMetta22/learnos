import Dexie from 'dexie'
import { db, exportAll, importAll, TABLES } from './db.ts'
import { HOSTED } from './keys.ts'
import { adoptHead, canProtect, isEnvelope, isUnlocked, NeedSecret, openValue, protectionOn, sealObject } from './protect.ts'

// Local mode only: a copy of the learner's data is kept in a file on this computer (server/datafile.ts), so clearing browser data
// or opening the app from another address loses nothing. The browser database stays the working copy and wins when both exist.
// API keys are never part of it (exportAll leaves them out).
const URL_ = '/api/data'
const hdr = { 'content-type': 'application/json' }

// Which browser saved last, and when the disk copy we last saw was written. Two devices (laptop and tablet) share the one disk copy:
// when it was saved by another device after our last sync, we ask before replacing anything in either direction.
// crypto.randomUUID is missing on plain http (not a secure context, e.g. a tablet on the home network), so fall back to getRandomValues, then Math.random.
const newId = () => {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  const b = c?.getRandomValues ? c.getRandomValues(new Uint8Array(16)) : Uint8Array.from({ length: 16 }, () => Math.floor(Math.random() * 256))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}
export const dev = () => { let d = localStorage.getItem('learnos.device'); if (!d) { d = newId(); localStorage.setItem('learnos.device', d) } return d }
// A failed save is shown (DiskNotice), not swallowed. '' = last save fine.
const errListeners = new Set<(e: string) => void>()
let saveErr = ''
const setSaveErr = (v: string) => { saveErr = v; errListeners.forEach((f) => f(v)) }
export const onSaveError = (f: (e: string) => void) => { errListeners.add(f); if (saveErr) f(saveErr); return () => { errListeners.delete(f) } }
let plainOnce = false // set only by "turn off protection": the one save allowed to replace an encrypted disk copy with plain JSON
export const allowPlainOnce = () => { plainOnce = true }
const SEEN = 'learnos.diskSavedAt'
const seen = () => localStorage.getItem(SEEN) ?? ''
const listeners = new Set<(newer: string) => void>()
let newer = '' // savedAt of a disk copy from another device that this browser has not taken or declined
export const onNewerOnDisk = (f: (newer: string) => void) => { listeners.add(f); if (newer) f(newer); return () => { listeners.delete(f) } }
const setNewer = (v: string) => { newer = v; listeners.forEach((f) => f(v)) }

// A protected disk copy is opened with the session key, or by asking for the passphrase or recovery code. Returns null when cancelled or wrong (nothing is imported).
async function plainSnap(snap: unknown): Promise<unknown | null> {
  if (!isEnvelope(snap)) return snap
  try { return await openValue(snap) } catch (e) {
    if (!(e instanceof NeedSecret)) return null
    if (!canProtect()) { window.alert('Your saved copy is protected, and this browser cannot open it over a plain http address. Open the app on the computer itself, or over https.'); return null }
    const s = window.prompt('Your saved copy is protected. Enter your passphrase or recovery code to restore it.')
    if (!s) return null
    try { return await openValue(snap, s) } catch { window.alert('That passphrase or recovery code did not work. Nothing was restored.'); return null }
  }
}

async function checkNewer(): Promise<boolean> {
  try {
    const m = await fetch(URL_ + '?meta=1').then((r) => (r.ok ? r.json() : null))
    if (m?.exists && m.savedBy && m.savedBy !== dev() && m.savedAt > seen()) { setNewer(m.savedAt); return true }
  } catch { /* offline: nothing to compare */ }
  return !!newer
}
// Load the disk copy into this browser (replacing what is here), or keep this device's copy (the next save replaces the disk one).
export async function takeDiskCopy(): Promise<void> {
  const j = await fetch(URL_).then((r) => (r.ok ? r.json() : null))
  if (!j?.exists) return
  const snap = await plainSnap(j.snapshot)
  if (!snap) return
  await importAll(snap)
  if (isEnvelope(j.snapshot)) adoptHead(j.snapshot)
  localStorage.setItem(SEEN, j.savedAt)
  location.reload()
}
export function keepThisDevice(): void { localStorage.setItem(SEEN, newer || new Date().toISOString()); setNewer('') }

const isEmpty = async () => {
  for (const t of TABLES) if ((await db.table(t).count()) > 0) return false
  return true
}

// If this browser has no data but a snapshot exists on disk, restore it and reload once. Returns true when it reloads.
export async function restoreFromDisk(): Promise<boolean> {
  if (HOSTED) return false
  try {
    if (sessionStorage.getItem('learnos.restored') || !(await isEmpty())) return false
    const j = await fetch(URL_).then((r) => (r.ok ? r.json() : null))
    if (!j?.exists) return false
    sessionStorage.setItem('learnos.restored', '1') // never loop, even if the snapshot holds no rows
    const snap = await plainSnap(j.snapshot)
    if (!snap) return false
    await importAll(snap)
    if (isEnvelope(j.snapshot)) adoptHead(j.snapshot)
    localStorage.setItem(SEEN, j.savedAt ?? '')
    location.reload()
    return true
  } catch { return false } // no server file, or the data is unreadable: start normally
}

let busy = false
export async function saveToDisk(): Promise<void> {
  if (HOSTED || busy) return
  busy = true
  try {
    if (await isEmpty()) return // never replace a saved snapshot with an empty one
    if (protectionOn() && !isUnlocked()) return // protection is on but locked after a reload: keep the protected copy, never write plain over it
    if (await checkNewer()) return // never silently overwrite another device's newer progress
    const plain = plainOnce
    plainOnce = false
    const body = await sealObject({ ...(await exportAll()), device: dev(), ...(plain && !protectionOn() ? { allowPlain: true } : {}) })
    const r = await fetch(URL_, { method: 'POST', headers: hdr, body })
    if (r.ok) { const j = await r.json(); if (j?.savedAt) localStorage.setItem(SEEN, j.savedAt); setSaveErr('') }
    else setSaveErr((await r.json().catch(() => null))?.error ?? 'Saving a copy on this computer failed. Your progress is still in this browser.')
  } catch (e: any) { setSaveErr(`Saving a copy on this computer failed (${e?.message ?? 'unknown error'}). Your progress is still in this browser.`) } finally { busy = false }
}

// Save a few seconds after each change, and whenever the page is hidden or closed.
export function startAutosave(): () => void {
  if (HOSTED) return () => {}
  let t: number | undefined
  const later = () => { window.clearTimeout(t); t = window.setTimeout(() => void saveToDisk(), 4000) }
  const now = () => { window.clearTimeout(t); void saveToDisk() }
  const hide = () => { if (document.visibilityState === 'hidden') now() }
  Dexie.on('storagemutated', later)
  const show = () => { if (document.visibilityState === 'visible') void checkNewer() }
  document.addEventListener('visibilitychange', hide)
  document.addEventListener('visibilitychange', show)
  void checkNewer()
  window.addEventListener('pagehide', now)
  later()
  return () => {
    window.clearTimeout(t)
    Dexie.on('storagemutated').unsubscribe(later)
    document.removeEventListener('visibilitychange', hide)
    document.removeEventListener('visibilitychange', show)
    window.removeEventListener('pagehide', now)
  }
}
