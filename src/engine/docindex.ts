// Local BM25 index over document chunks (pure TypeScript, no dependencies). Used to hand each lesson at most two short, cited extracts.
import { stemTokens } from './relevance'
import type { ReadDoc } from './docread'

export interface Chunk { file: string; page: number; start: number; text: string }
export interface Hit { file: string; page: number; text: string; score: number }
export interface IndexJSON { v: 1; files: string[]; meta: [number, number, number, number][]; lens: number[]; avg: number; post: Record<string, number[]> }

export function chunkText(text: string, size = 800, overlap = 100): { start: number; text: string }[] {
  const t = text.trim()
  if (t.length < 30) return []
  if (t.length <= size) return [{ start: 0, text: t }]
  const out: { start: number; text: string }[] = []
  let s = 0
  while (s < t.length) {
    let e = Math.min(t.length, s + size)
    if (e < t.length) { const sp = t.lastIndexOf(' ', e); if (sp > s + size * 0.6) e = sp }
    out.push({ start: s, text: t.slice(s, e) })
    if (e >= t.length) break
    s = Math.max(e - overlap, s + 1)
    const sp = t.indexOf(' ', s)
    if (sp > 0 && sp < s + 30) s = sp + 1
  }
  return out
}

export function chunkDocs(docs: ReadDoc[], size = 800, overlap = 100): Chunk[] {
  const out: Chunk[] = []
  for (const d of docs) d.pageTexts.forEach((pt, i) => { for (const c of chunkText(pt, size, overlap)) out.push({ file: d.name, page: i + 1, start: c.start, text: c.text }) })
  return out
}

export class DocIndex {
  chunks: Chunk[]
  private lens: number[] = []
  private avg = 0
  private post = new Map<string, number[]>() // term -> [chunk, tf, chunk, tf, ...]
  constructor(chunks: Chunk[], pre?: { lens: number[]; avg: number; post: Map<string, number[]> }) {
    this.chunks = chunks
    if (pre) { this.lens = pre.lens; this.avg = pre.avg; this.post = pre.post; return }
    let total = 0
    chunks.forEach((c, i) => {
      const toks = stemTokens(c.text)
      const tf = new Map<string, number>()
      for (const w of toks) tf.set(w, (tf.get(w) ?? 0) + 1)
      for (const [w, n] of tf) { const a = this.post.get(w); if (a) a.push(i, n); else this.post.set(w, [i, n]) }
      this.lens.push(toks.length)
      total += toks.length
    })
    this.avg = chunks.length ? total / chunks.length : 0
  }
  static build(docs: ReadDoc[]): DocIndex { return new DocIndex(chunkDocs(docs)) }
  get size(): number { return this.chunks.length }

  search(query: string, k = 5): Hit[] {
    const N = this.chunks.length
    if (!N) return []
    const scores = new Map<number, number>()
    const k1 = 1.5, b = 0.75
    for (const term of new Set(stemTokens(query))) {
      const p = this.post.get(term)
      if (!p) continue
      const df = p.length / 2
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
      for (let j = 0; j < p.length; j += 2) {
        const i = p[j], tf = p[j + 1]
        scores.set(i, (scores.get(i) ?? 0) + (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * this.lens[i]) / (this.avg || 1))))
      }
    }
    return [...scores].sort((a, b2) => b2[1] - a[1]).slice(0, k).map(([i, score]) => ({ file: this.chunks[i].file, page: this.chunks[i].page, text: this.chunks[i].text, score }))
  }

  // At most `k` extracts of at most `maxChars`, from different pages, each with file and page for the citation.
  extracts(query: string, k = 2, maxChars = 700): Hit[] {
    const out: Hit[] = []
    const used = new Set<string>()
    for (const h of this.search(query, k * 6)) {
      const key = h.file + '|' + h.page
      if (used.has(key)) continue
      used.add(key)
      out.push({ ...h, text: h.text.length <= maxChars ? h.text : h.text.slice(0, maxChars).replace(/\s+\S*$/, '') + '…' })
      if (out.length >= k) break
    }
    return out
  }

  toJSON(): IndexJSON {
    const files: string[] = []
    const meta = this.chunks.map((c) => {
      let f = files.indexOf(c.file)
      if (f < 0) { f = files.length; files.push(c.file) }
      return [f, c.page, c.start, c.text.length] as [number, number, number, number]
    })
    return { v: 1, files, meta, lens: this.lens, avg: this.avg, post: Object.fromEntries(this.post) }
  }
  // Chunk text is not stored twice: it is cut again from the stored page texts.
  static fromJSON(j: IndexJSON, docs: ReadDoc[]): DocIndex {
    const byName = new Map(docs.map((d) => [d.name, d]))
    const chunks = j.meta.map(([f, page, start, len]) => ({ file: j.files[f], page, start, text: (byName.get(j.files[f])?.pageTexts[page - 1] ?? '').trim().slice(start, start + len) }))
    return new DocIndex(chunks, { lens: j.lens, avg: j.avg, post: new Map(Object.entries(j.post)) })
  }
}
