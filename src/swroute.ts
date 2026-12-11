// Which requests the service worker may cache. public/sw.js carries an identical copy (a classic worker cannot import modules);
// src/swroute.test.ts checks both stay in step.
export type SwAction = 'ignore' | 'navigate' | 'asset'

export function swRoute(req: { method: string; url: string; mode?: string }, origin: string): SwAction {
  if (req.method !== 'GET') return 'ignore'
  let u: URL
  try { u = new URL(req.url) } catch { return 'ignore' }
  if (u.origin !== origin) return 'ignore'
  if (u.pathname === '/api' || u.pathname.startsWith('/api/')) return 'ignore'
  if (req.mode === 'navigate') return 'navigate'
  if (u.pathname.startsWith('/assets/')) return 'asset'
  return 'ignore'
}
