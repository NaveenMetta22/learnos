// Service worker registration (production, secure contexts only) and the "new version" signal.
export const UPDATE_EVENT = 'learnos-update'
export let pendingUpdate: (() => void) | null = null
export const applyUpdate = () => pendingUpdate?.()

export function registerSw() {
  const onWaiting = (activate: () => void) => { pendingUpdate = activate; window.dispatchEvent(new Event(UPDATE_EVENT)) }
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      // first visit: hand the worker the /assets files this page already loaded, so it works offline next time
      const assets = () => performance.getEntriesByType('resource').map((r) => { try { const u = new URL(r.name); return u.origin === location.origin && u.pathname.startsWith('/assets/') ? u.pathname : '' } catch { return '' } }).filter(Boolean)
      navigator.serviceWorker.ready.then((r) => r.active?.postMessage({ type: 'CACHE_URLS', urls: assets() })).catch(() => {})
      const offer = (w: ServiceWorker) => onWaiting(() => w.postMessage('SKIP_WAITING'))
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting)
      reg.addEventListener('updatefound', () => {
        const w = reg.installing
        w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w) })
      })
    }).catch(() => {})
    let reloading = false
    const had = !!navigator.serviceWorker.controller
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloading) { reloading = true; location.reload() } })
  })
}
