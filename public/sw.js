// learnos service worker: app shell offline. Never touches /api, cross-origin or non-GET requests.
// The build (vite.config.ts) rewrites the two lines below: a version from the build hash and the entry assets to precache.
const CACHE = 'learnos-shell-dev'
const PRECACHE = [] // __PRECACHE__
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg']

// Mirror of src/swroute.ts
function swRoute(req, origin) {
  if (req.method !== 'GET') return 'ignore'
  let u
  try { u = new URL(req.url) } catch { return 'ignore' }
  if (u.origin !== origin) return 'ignore'
  if (u.pathname === '/api' || u.pathname.startsWith('/api/')) return 'ignore'
  if (req.mode === 'navigate') return 'navigate'
  if (u.pathname.startsWith('/assets/')) return 'asset'
  return 'ignore'
}

self.addEventListener('install', (e) => {
  // no skipWaiting: the page asks the learner first
  e.waitUntil(caches.open(CACHE).then(async (c) => { await c.addAll(SHELL); await Promise.all(PRECACHE.map((u) => c.add(u).catch(() => {}))) })) // the shell must arrive; a missing asset only costs offline use of that file
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting()
  // the page lists the /assets files it already loaded, so the first visit works offline too
  else if (e.data && e.data.type === 'CACHE_URLS' && Array.isArray(e.data.urls)) {
    e.waitUntil(caches.open(CACHE).then((c) => Promise.all(e.data.urls.slice(0, 100).map((u) => {
      let p; try { p = new URL(u, self.location.origin) } catch { return null }
      if (p.origin !== self.location.origin || !p.pathname.startsWith('/assets/')) return null
      return c.match(p.pathname).then((hit) => hit || c.add(p.pathname)).catch(() => {})
    }))))
  }
})

self.addEventListener('fetch', (e) => {
  const action = swRoute(e.request, self.location.origin)
  if (action === 'ignore') return // browser handles it, untouched
  if (action === 'navigate') {
    e.respondWith(
      fetch(e.request).then((r) => {
        if (r.ok && r.type === 'basic' && !r.redirected && (r.headers.get('content-type') || '').includes('text/html')) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('/index.html', copy)) }
        return r
      }).catch(() => caches.match('/index.html').then((r) => r || Response.error())),
    )
    return
  }
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      if (r.ok && r.type === 'basic') { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) }
      return r
    })),
  )
})
