// Per-provider rate limiting, a circuit breaker and a per-call timeout. Rates follow each provider's published terms.
export type Provider =
  | 'openalex' | 'opentextbooks' | 'openstax' | 'arxiv' | 'crossref' | 'doaj' | 'europepmc' | 'openlibrary' | 'wikibooks' | 'core' | 'springer' | 'semanticscholar'

// Minimum spacing between calls, ms. arXiv is also serialised (one request at a time).
export const SPACING_MS: Record<Provider, number> = {
  openalex: 200, // 5 req/s
  opentextbooks: 120_000, // robots Crawl-delay 120: at most one call per course (cache covers the rest)
  openstax: 1000,
  arxiv: 3000,
  crossref: 1000,
  doaj: 500, // 2 req/s
  europepmc: 200,
  openlibrary: 1000,
  wikibooks: 200,
  core: 2000, // 5 per 10 s
  springer: 1000,
  semanticscholar: 1000,
}
export const TIMEOUT_MS = 4000
export const BREAKER_MS = 3_600_000
const MAX_WAIT_MS = 5000

export class SkippedError extends Error {
  code: 'rate-limited' | 'breaker-open' | 'timeout'
  constructor(code: SkippedError['code'], m: string) { super(m); this.code = code }
}
export const statusOf = (e: unknown): number | undefined => {
  const x = e as { status?: unknown; message?: unknown }
  if (typeof x?.status === 'number') return x.status
  const m = /\b(403|429|503)\b/.exec(String(x?.message ?? ''))
  return m ? Number(m[1]) : undefined
}

export interface Limiter {
  run<T>(p: Provider, fn: () => Promise<T>): Promise<T>
  isOpen(p: Provider): boolean
}

export function createLimiter(now: () => number = Date.now): Limiter {
  const next = new Map<Provider, number>()
  const open = new Map<Provider, number>() // provider -> breaker closes at
  const tail = new Map<Provider, Promise<unknown>>() // arXiv serialisation
  const isOpen = (p: Provider) => {
    const until = open.get(p)
    if (until === undefined) return false
    if (now() >= until) { open.delete(p); return false }
    return true
  }
  async function call<T>(p: Provider, fn: () => Promise<T>): Promise<T> {
    if (isOpen(p)) throw new SkippedError('breaker-open', `${p} paused`)
    const at = Math.max(now(), next.get(p) ?? 0)
    const wait = at - now()
    if (wait > MAX_WAIT_MS) throw new SkippedError('rate-limited', `${p} rate limit`)
    next.set(p, at + SPACING_MS[p])
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        fn(),
        new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new SkippedError('timeout', `${p} timeout`)), TIMEOUT_MS) }),
      ])
    } catch (e) {
      const s = statusOf(e)
      if (s === 403 || s === 429 || s === 503) open.set(p, now() + BREAKER_MS)
      throw e
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  return {
    isOpen,
    run(p, fn) {
      if (p !== 'arxiv') return call(p, fn)
      const prev = tail.get(p) ?? Promise.resolve()
      const mine = prev.catch(() => undefined).then(() => call(p, fn))
      tail.set(p, mine.catch(() => undefined))
      return mine
    },
  }
}
