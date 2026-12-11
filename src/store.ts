import type { Evidence, Outline } from './types.ts'

// Learner data stays in this browser. Wrapped in try/catch because storage can be blocked.

const K = { ev: 'learnos.evidence.v1', course: 'learnos.course.v1', demo: 'learnos.demo' }

function read<T>(k: string, fallback: T): T {
  try {
    const s = localStorage.getItem(k)
    return s ? (JSON.parse(s) as T) : fallback
  } catch {
    return fallback
  }
}
function write(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* storage unavailable: app still works for this visit */
  }
}

export const loadEvidence = () => read<Evidence[]>(K.ev, [])
export const saveEvidence = (e: Evidence[]) => write(K.ev, e)
export const loadCourse = () => read<{ query: string; outline: Outline } | null>(K.course, null)
export const saveCourse = (c: { query: string; outline: Outline } | null) => write(K.course, c)
export const loadDemo = () => read<boolean>(K.demo, false)
export const saveDemo = (b: boolean) => write(K.demo, b)

export const debugInUrl = () => { try { return new URLSearchParams(location.search).has('debug') } catch { return false } }
export const debugOn = () => { try { return new URLSearchParams(location.search).has('debug') || localStorage.getItem('learnos.debug') === '1' } catch { return false } }
export const saveDebug = (b: boolean) => { try { b ? localStorage.setItem('learnos.debug', '1') : localStorage.removeItem('learnos.debug') } catch { /* storage unavailable */ } }

export function sessionId(): string {
  try {
    let s = sessionStorage.getItem('learnos.session')
    if (!s) {
      s = Math.random().toString(36).slice(2)
      sessionStorage.setItem('learnos.session', s)
    }
    return s
  } catch {
    return 'nosession'
  }
}

export function wipeAll() {
  try {
    Object.values(K).forEach((k) => localStorage.removeItem(k))
  } catch {
    /* ignore */
  }
}
