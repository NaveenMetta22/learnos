// Finds out what a course on this topic really contains (official curricula, standards, university module handbooks) using Gemini's
// built-in Google Search grounding. The web text never reaches the planner raw: only short "MODULE:" lines survive parsing, fenced as data.
// Source links come from the grounding metadata (server code), never from the model's words.

export interface Basis { title: string; url: string }
export interface Research { modules: string; basis: Basis[]; chip: string }

export const RESEARCH_SYSTEM = `You research what a course contains. Using web search, find official curricula and standards (school boards, ministries, state or national standards) and university module handbooks or syllabi that match the course described, in the place and at the level given. Reply ONLY with lines of the form
MODULE: <topic name> | <one-line learning outcome>
at most 25 lines, in the order a learner meets them, in your own words (no quotes, no URLs, no commentary). If you cannot find real course documents, reply with the single word NONE.`

const HOST = 'vertexaisearch.cloud.google.com'

export const cleanQuery = (q: string) => q.replace(/\S+@\S+/g, ' ').replace(/\d{6,}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)

export function parseResearch(j: any): Research | null {
  const cand = j?.candidates?.[0]
  const text: string = (cand?.content?.parts ?? []).map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('\n')
  const modules = text.split('\n').map((l) => l.trim()).filter((l) => /^MODULE:/i.test(l)).slice(0, 25).map((l) => l.replace(/[<>]/g, '').slice(0, 140)).join('\n').slice(0, 3000)
  const chunks: any[] = cand?.groundingMetadata?.groundingChunks ?? []
  if (!modules || chunks.length === 0) return null // no sources: it answered from memory, so it is not research
  const seen = new Set<string>()
  const basis: Basis[] = []
  for (const c of chunks) {
    let u: URL
    try { u = new URL(String(c?.web?.uri)) } catch { continue }
    if (u.protocol !== 'https:' || u.hostname !== HOST || seen.has(u.href)) continue
    seen.add(u.href)
    basis.push({ title: String(c?.web?.title ?? u.hostname).replace(/[<>]/g, '').slice(0, 120), url: u.href })
    if (basis.length >= 6) break
  }
  if (basis.length === 0) return null
  const chip = typeof cand?.groundingMetadata?.searchEntryPoint?.renderedContent === 'string' ? cand.groundingMetadata.searchEntryPoint.renderedContent.slice(0, 20000) : ''
  return { modules, basis, chip }
}

const cache = new Map<string, { at: number; v: Research | null }>()
const inflight = new Map<string, Promise<Research | null>>()

export async function research(keys: string[], model: string, query: string, doFetch: typeof fetch = fetch, onUsage?: (j: any) => void): Promise<Research | null> {
  const q = cleanQuery(query)
  if (!q || keys.length === 0) return null
  const k = q.toLowerCase()
  const hit = cache.get(k)
  if (hit && Date.now() - hit.at < (hit.v ? 86_400_000 : 600_000)) return hit.v
  const run = inflight.get(k) ?? (async () => {
    let v: Research | null = null
    const signal = AbortSignal.timeout(15000)
    for (const key of keys) {
      try {
        const r = await doFetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: RESEARCH_SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: `Course: "${q}"` }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2, maxOutputTokens: 1200 } }),
          signal,
        })
        if (r.status === 429) continue // this key is out of quota: try the next
        if (!r.ok) break
        const j = await r.json()
        onUsage?.(j)
        v = parseResearch(j)
        break
      } catch { break }
    }
    if (cache.size >= 200) cache.delete(cache.keys().next().value!)
    cache.set(k, { at: Date.now(), v })
    inflight.delete(k)
    return v
  })()
  inflight.set(k, run)
  return run
}
