// Live web search through a key the learner supplies (Tavily, Brave Search or Exa). Endpoints are fixed constants here, never user input.
// Docs checked on 2026-12-11 (official docs via fetch):
//   Tavily: POST https://api.tavily.com/search, header "Authorization: Bearer <key>", body { query, max_results, search_depth }, response results[] { title, url, content, published_date? } (date only when include_published_date is true). CONFIRMED.
//   Brave:  GET https://api.search.brave.com/res/v1/web/search?q=&count=, header "X-Subscription-Token: <key>", response web.results[] { title, url, description }. CONFIRMED. The "page_age" date field is NOT in the pages I could read: it is used only if present.
//   Exa:    POST https://api.exa.ai/search, header "x-api-key: <key>", body { query, numResults, contents.highlights }, response results[] { title, url, publishedDate?, highlights[]?, text? }. CONFIRMED.
// Results are untrusted web text: https public DNS names only, control characters stripped, lengths capped. The key is never logged or put in an error.
import { createHash } from 'node:crypto'
import { publicName } from './webreader.ts'
import { cleanQuery } from './curriculum.ts'

export type SearchProvider = 'tavily' | 'brave' | 'exa'
export const SEARCH_PROVIDERS: SearchProvider[] = ['tavily', 'brave', 'exa']
export interface WebHit { title: string; url: string; snippet: string; published?: string }
export class SearchError extends Error {
  code: string
  constructor(code: string, message: string) { super(message); this.code = code }
}

const MAX_RESULTS = 8
const MAX_BYTES = 1_000_000
const TIMEOUT_MS = 10_000
const DAY_MS = 86_400_000
export const DAILY_SEARCHES = 100
const ENDPOINT: Record<SearchProvider, string> = { tavily: 'https://api.tavily.com/search', brave: 'https://api.search.brave.com/res/v1/web/search', exa: 'https://api.exa.ai/search' }

const clean = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)

// Keeps only https links whose host is a public DNS name (no IP literals, no .local/.internal etc.), without credentials or fragments.
export function safeUrl(raw: unknown): string | null {
  let u: URL
  try { u = new URL(String(raw ?? '').trim()) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443') || !publicName(u.hostname.toLowerCase()) || u.href.length > 500) return null
  u.hash = ''
  return u.href
}
const day = (v: unknown) => { const m = /^\d{4}-\d{2}-\d{2}/.exec(String(v ?? '')); return m ? m[0] : undefined }

export function parseHits(provider: SearchProvider, j: any): WebHit[] {
  const rows: any[] = provider === 'brave' ? j?.web?.results : j?.results
  if (!Array.isArray(rows)) return []
  const seen = new Set<string>()
  const out: WebHit[] = []
  for (const r of rows) {
    const url = safeUrl(r?.url)
    if (!url || seen.has(url)) continue
    const raw = provider === 'tavily' ? r?.content : provider === 'brave' ? r?.description : Array.isArray(r?.highlights) && r.highlights.length ? r.highlights.join(' ') : r?.text
    const snippet = clean(raw, 500)
    const title = clean(r?.title, 160)
    if (!title || !snippet) continue
    seen.add(url)
    const published = day(provider === 'tavily' ? r?.published_date : provider === 'brave' ? r?.page_age : r?.publishedDate)
    out.push({ title, url, snippet, ...(published ? { published } : {}) })
    if (out.length >= MAX_RESULTS) break
  }
  return out
}

const cache = new Map<string, { at: number; v: WebHit[] }>()
const usage = new Map<string, { day: string; n: number }>() // per key (hashed), per UTC day
const keyId = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 24)
export const resetSearchState = () => { cache.clear(); usage.clear() }

async function readCapped(r: Response): Promise<any> {
  const reader = r.body?.getReader()
  if (!reader) return JSON.parse((await r.text()).slice(0, MAX_BYTES))
  const parts: Uint8Array[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.length
    if (n > MAX_BYTES) { reader.cancel().catch(() => {}); throw new Error('too big') }
    parts.push(value)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

export async function webSearch(provider: SearchProvider, key: string, query: string, opts: { doFetch?: typeof fetch; fresh?: boolean; now?: () => number } = {}): Promise<WebHit[]> {
  if (!SEARCH_PROVIDERS.includes(provider)) throw new SearchError('SEARCH_FAIL', 'Unknown search service.')
  const q = cleanQuery(query)
  if (!q || !key) return []
  const now = opts.now?.() ?? Date.now()
  const ck = `${provider}|${q.toLowerCase()}`
  const hit = cache.get(ck)
  if (!opts.fresh && hit && now - hit.at < DAY_MS) return hit.v
  const id = keyId(key)
  const today = new Date(now).toISOString().slice(0, 10)
  const u = usage.get(id)
  const used = u && u.day === today ? u.n : 0
  if (used >= DAILY_SEARCHES) throw new SearchError('SEARCH_CAP', 'The daily limit of web searches was reached. It resets tomorrow.')
  for (const [k, v] of usage) if (v.day !== today) usage.delete(k)
  usage.set(id, { day: today, n: used + 1 })
  const doFetch = opts.doFetch ?? fetch
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  try {
    const r = provider === 'brave'
      ? await doFetch(`${ENDPOINT.brave}?${new URLSearchParams({ q, count: String(MAX_RESULTS) })}`, { headers: { accept: 'application/json', 'X-Subscription-Token': key }, redirect: 'manual', signal })
      : await doFetch(ENDPOINT[provider], { method: 'POST', redirect: 'manual', signal, headers: provider === 'tavily' ? { 'content-type': 'application/json', authorization: `Bearer ${key}` } : { 'content-type': 'application/json', 'x-api-key': key }, body: JSON.stringify(provider === 'tavily' ? { query: q, max_results: MAX_RESULTS, search_depth: 'basic', include_published_date: true } : { query: q, numResults: MAX_RESULTS, contents: { highlights: { maxCharacters: 500 } } }) })
    if (r.status === 401 || r.status === 403) throw new SearchError('SEARCH_KEY', 'The search service did not accept the key.')
    if (r.status === 429 || r.status === 432 || r.status === 433) throw new SearchError('SEARCH_LIMIT', 'The search service says the free credits or rate limit are used up.')
    if (!r.ok) throw new SearchError('SEARCH_FAIL', 'The search service did not answer.')
    const v = parseHits(provider, await readCapped(r))
    if (v.length) { if (cache.size >= 200) cache.delete(cache.keys().next().value!); cache.set(ck, { at: now, v }) } // an empty answer is not worth remembering
    return v
  } catch (e) {
    if (e instanceof SearchError) throw e
    throw new SearchError('SEARCH_FAIL', 'The search service could not be reached.')
  }
}
