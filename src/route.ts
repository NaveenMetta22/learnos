// Pure helpers: what a URL or a saved view points at, and whether it still exists.
export type Target =
  | { name: 'home' }
  | { name: 'field'; field: string } | { name: 'course'; courseId: string } | { name: 'book'; courseId: string }
  | { name: 'card'; courseId: string; conceptId: string }
type Shape = { id: string; concepts: { id: string }[]; field?: string; subject: string }

const KNOWN_HASH = new Set(['', '#', '#/', '#/log', '#/privacy', '#/shared'])

/** True when the page address is not one the app owns ('/' or '/index.html'). */
export const unknownPath = (pathname: string): boolean => pathname !== '/' && pathname !== '/index.html'
/** True when the hash looks like a route ('#/...') but is not a known one. Plain anchors like '#top' are left alone. */
export const unknownHash = (hash: string): boolean => hash.startsWith('#/') && !KNOWN_HASH.has(hash)
/** Page-level not-found: unknown path or unknown hash route. */
export const pageNotFound = (pathname: string, hash: string): boolean => unknownPath(pathname) || unknownHash(hash)

export type Resolved = { ok: true } | { ok: false; courseId?: string }
/** Does the view still point at something that exists? When the course exists but the lesson does not, courseId says which course to offer. */
export function resolveView(view: Target, courses: Shape[]): Resolved {
  if (view.name === 'home') return { ok: true }
  if (view.name === 'field') return courses.some((c) => (c.field || c.subject) === view.field) ? { ok: true } : { ok: false }
  const c = courses.find((x) => x.id === view.courseId)
  if (!c) return { ok: false }
  if (view.name === 'card' && !c.concepts.some((k) => k.id === view.conceptId)) return { ok: false, courseId: c.id }
  return { ok: true }
}

type Entry = { courseId: string; conceptId?: string; field?: string; view?: 'home' | 'book' | 'mixed'; tab?: string; settings?: boolean }
/** The view to reopen on load, or null when the last entry is stale (the caller drops it and shows Home). */
export function resumeTarget(r0: Entry | undefined, courses: Shape[]): Target | null {
  if (!r0) return null
  if (r0.view === 'home' || r0.view === 'mixed') return { name: 'home' } // Home is a real saved place; a mixed-review round is not kept, so it reopens on Home
  const t: Target = r0.view === 'book' ? { name: 'book', courseId: r0.courseId } : r0.field ? { name: 'field', field: r0.field } : r0.conceptId ? { name: 'card', courseId: r0.courseId, conceptId: r0.conceptId } : { name: 'course', courseId: r0.courseId }
  return resolveView(t, courses).ok ? t : null
}
