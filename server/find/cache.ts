// Disk cache for finder results. Files are sha1-hashed names under <dataDir>/cache/find; no personal data is stored (only queries and public metadata).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dataDir } from '../datafile.ts'

// Generic client name for every request. OWNER MUST BE REPLACED with the real GitHub owner before release. No personal data.
export const UA = 'learnOS (+https://github.com/OWNER/learnos)'

export const HOUR = 3_600_000
export const TTL = { catalogue: 7 * 24 * HOUR, search: 24 * HOUR, empty: 6 * HOUR } as const
export const CAP_BYTES = 20 * 1024 * 1024
export type CacheKind = 'catalogue' | 'search'

export const defaultCacheDir = () => path.join(dataDir(), 'cache', 'find')

export interface FindCache {
  get<T = unknown>(key: string): T | undefined
  set(key: string, value: unknown, kind?: CacheKind): void
  clear(): void
  dir: string
}

export function createCache(dir: string = defaultCacheDir(), now: () => number = Date.now, cap = CAP_BYTES): FindCache {
  const file = (key: string) => path.join(dir, createHash('sha1').update(key).digest('hex') + '.json')
  const isEmpty = (v: unknown) => v == null || (Array.isArray(v) && v.length === 0)
  function evict() {
    let files: { f: string; at: number; size: number }[]
    try {
      files = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).map((n) => {
        const f = path.join(dir, n)
        const st = fs.statSync(f)
        return { f, at: st.mtimeMs, size: st.size }
      })
    } catch { return }
    let total = files.reduce((n, x) => n + x.size, 0)
    files.sort((a, b) => a.at - b.at)
    for (const x of files) {
      if (total <= cap) break
      try { fs.unlinkSync(x.f); total -= x.size } catch { /* ignore */ }
    }
  }
  return {
    dir,
    get<T>(key: string): T | undefined {
      const f = file(key)
      try {
        const e = JSON.parse(fs.readFileSync(f, 'utf8')) as { at: number; ttl: number; v: T }
        if (now() - e.at < e.ttl) return e.v
        fs.unlinkSync(f)
      } catch { /* miss */ }
      return undefined
    },
    set(key, value, kind = 'search') {
      try {
        fs.mkdirSync(dir, { recursive: true })
        const ttl = isEmpty(value) ? TTL.empty : TTL[kind]
        const f = file(key)
        fs.writeFileSync(f, JSON.stringify({ at: now(), ttl, v: value }))
        // keep mtime in step with the injected clock so "oldest" means oldest by our time
        fs.utimesSync(f, new Date(now()), new Date(now()))
        evict()
      } catch { /* a cache failure never breaks a lesson */ }
    },
    clear() {
      try { for (const n of fs.readdirSync(dir)) if (n.endsWith('.json')) fs.unlinkSync(path.join(dir, n)) } catch { /* nothing cached */ }
    },
  }
}

let shared: FindCache | undefined
export const findCache = (): FindCache => (shared ??= createCache())
export const clearCache = (c: FindCache = findCache()) => c.clear()
