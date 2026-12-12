// Local document reader: turns PDFs, slide decks and text files into page texts plus heading candidates, entirely in the browser.
// Nothing here talks to a server. The AI never sees this raw text; docoutline.ts shrinks it to a compact outline and docindex.ts picks short extracts.
import { cleanMaterial } from '../material'

export interface HeadingCand { text: string; page: number; size: number; bold: boolean; hint?: number }
export interface Bookmark { title: string; level: number; page?: number }
export interface ReadDoc {
  name: string
  hash: string // SHA-256 of the file bytes (hex)
  kind: 'pdf' | 'pptx' | 'text'
  bytes: number
  pages: number // total pages in the file
  indexedPages: number // pages whose full text was read (pageTexts.length)
  pageTexts: string[] // pageTexts[i] is page i+1
  headings: HeadingCand[] // heading candidates from indexed pages plus a sample beyond the cap
  bodySize: number // dominant font size (0 when unknown)
  bookmarks: Bookmark[] // PDF outline entries, flattened with level
  scanned: boolean // no text layer found
  notes: string[]
}

// The slice of pdf.js we use, so tests can pass a fake.
export interface PdfTextItem { str: string; hasEOL?: boolean; height?: number; transform?: number[]; fontName?: string }
export interface PdfLike {
  numPages: number
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[]; styles?: Record<string, { fontFamily?: string }> }> }>
  getOutline?(): Promise<PdfOutlineNode[] | null>
  getDestination?(name: string): Promise<unknown[] | null>
  getPageIndex?(ref: unknown): Promise<number>
  destroy?(): Promise<void> | void
}
export interface PdfOutlineNode { title: string; dest?: unknown; items?: PdfOutlineNode[] }

export interface ReadProgress { file: string; page: number; pages: number }
export interface ReadOpts {
  maxPages?: number // full-text pages per file (default 2000)
  maxFiles?: number // default 20
  maxTotalBytes?: number // default 200 MB
  yieldEvery?: number // pages between event-loop yields (default 10)
  sampleBeyond?: number // pages sampled for headings beyond the cap (default 300)
  maxBookmarks?: number // default 5000
  signal?: AbortSignal
  onProgress?: (p: ReadProgress) => void
  openPdf?: (data: Uint8Array) => Promise<PdfLike> // tests inject a fake
  lookup?: (hash: string) => Promise<ReadDoc | undefined> // cache hit skips reading
  onDoc?: (doc: ReadDoc) => Promise<void> | void // called after a fresh read (for persisting)
}
export const DEFAULTS = { maxPages: 2000, maxFiles: 20, maxTotalBytes: 200_000_000, yieldEvery: 10, sampleBeyond: 300, maxBookmarks: 5000 }
export interface ReadResult { docs: ReadDoc[]; skipped: { name: string; reason: string }[]; cached: number }

export interface Line { t: string; s: number; b: boolean }

const tick = () => new Promise<void>((r) => setTimeout(r, 0))
const abortErr = () => (typeof DOMException !== 'undefined' ? new DOMException('Reading cancelled', 'AbortError') : Object.assign(new Error('Reading cancelled'), { name: 'AbortError' }))
const checkAbort = (s?: AbortSignal) => { if (s?.aborted) throw abortErr() }

export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const BOLD = /bold|black|heavy|semibold|demi/i

// Group pdf.js text items into lines with a dominant font size and a bold flag.
export function itemsToLines(items: unknown[], styles?: Record<string, { fontFamily?: string }>): Line[] {
  const lines: Line[] = []
  let cur = '', lastY: number | null = null
  let bestLen = 0, size = 0, boldChars = 0, chars = 0
  const flush = () => {
    const t = cur.replace(/\s+/g, ' ').trim()
    if (t) lines.push({ t, s: size, b: chars > 0 && boldChars / chars > 0.6 })
    cur = ''; bestLen = 0; size = 0; boldChars = 0; chars = 0
  }
  for (const raw of items) {
    const it = raw as PdfTextItem
    if (!it || typeof it.str !== 'string') continue
    const y = it.transform ? it.transform[5] : null
    if (y != null && lastY != null && Math.abs(y - lastY) > 2) flush()
    if (y != null) lastY = y
    const s = it.str
    if (s) {
      if (cur && !/\s$/.test(cur) && !/^\s/.test(s)) cur += ' '
      cur += s
      const n = s.trim().length
      const h = it.height || (it.transform ? Math.abs(it.transform[3]) : 0)
      if (n > bestLen) { bestLen = n; size = Math.round(h * 10) / 10 }
      const fam = (it.fontName && styles?.[it.fontName]?.fontFamily) || it.fontName || ''
      chars += n
      if (BOLD.test(fam)) boldChars += n
    }
    if (it.hasEOL) { flush(); lastY = null }
  }
  flush()
  return lines
}

const NUM = /^(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+(\S.*)$/
const KEYWORD = /^(chapter|unit|part|lecture|week|module|section|kapitel|teil)\s+[0-9ivxlc]+\b/i

export function bodySizeOf(pages: Line[][]): number {
  const w = new Map<number, number>()
  for (const p of pages) for (const l of p) if (l.s > 0) w.set(l.s, (w.get(l.s) ?? 0) + l.t.length)
  let best = 0, bw = 0
  for (const [s, n] of w) if (n > bw) { bw = n; best = s }
  return best
}

export function headingsOf(lines: Line[], page: number, body: number): HeadingCand[] {
  const out: HeadingCand[] = []
  for (const l of lines) {
    const t = l.t
    if (t.length < 3 || t.length > 120 || /^\d+$/.test(t)) continue
    const md = /^(#{1,4})\s+(\S.*)$/.exec(t)
    if (md) { out.push({ text: md[2].trim(), page, size: l.s, bold: l.b, hint: md[1].length }); continue }
    if (/[.,;]$/.test(t) || /\.{3,}\s*\d*$/.test(t)) continue
    const words = t.split(/\s+/).length
    const bigger = body > 0 && l.s >= body * 1.15
    const num = NUM.exec(t)
    const depth = num ? num[1].split('.').length : 0
    const upper = /^[A-Z0-9]/.test(t)
    const caps = t.length <= 60 && words <= 8 && /[A-Z]{3}/.test(t) && t === t.toUpperCase() && /[A-Z]/.test(t)
    const ok =
      (bigger && words <= 14) ||
      (l.b && t.length <= 80 && words <= 12 && upper) ||
      (num && depth >= 2 && t.length <= 80 && words <= 12 && l.s >= body * 0.95) ||
      (KEYWORD.test(t) && t.length <= 80) ||
      (caps && l.s >= body * 0.95 && body > 0)
    if (ok) out.push({ text: t, page, size: l.s, bold: l.b })
  }
  return out
}

async function resolveBookmarks(pdf: PdfLike, max: number, signal?: AbortSignal): Promise<Bookmark[]> {
  if (!pdf.getOutline) return []
  let tree: PdfOutlineNode[] | null = null
  try { tree = await pdf.getOutline() } catch { return [] }
  if (!tree?.length) return []
  const out: Bookmark[] = []
  const walk = async (nodes: PdfOutlineNode[], level: number) => {
    for (const n of nodes) {
      if (out.length >= max) return
      checkAbort(signal)
      let page: number | undefined
      try {
        let dest = n.dest
        if (typeof dest === 'string' && pdf.getDestination) dest = await pdf.getDestination(dest)
        if (Array.isArray(dest) && dest.length) {
          const ref = dest[0]
          if (typeof ref === 'number') page = ref + 1
          else if (ref && pdf.getPageIndex) page = (await pdf.getPageIndex(ref)) + 1
        }
      } catch { /* unresolved bookmark keeps no page */ }
      const title = (n.title ?? '').replace(/\s+/g, ' ').trim()
      if (title) out.push({ title, level, page })
      if (n.items?.length) await walk(n.items, level + 1)
    }
  }
  await walk(tree, 1)
  return out
}

async function defaultOpenPdf(data: Uint8Array): Promise<PdfLike> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data })
  const doc = await task.promise
  const pdf = doc as unknown as PdfLike
  const destroy = pdf.destroy?.bind(pdf)
  pdf.destroy = async () => { await destroy?.(); await task.destroy() }
  return pdf
}

const finish = (d: Omit<ReadDoc, 'scanned' | 'indexedPages'>): ReadDoc => {
  const withText = d.pageTexts.filter((t) => t.length >= 20).length
  const scanned = d.pageTexts.length > 0 ? withText / d.pageTexts.length < 0.1 : true
  const notes = [...d.notes]
  if (scanned && d.kind !== 'text') notes.push('no text found (scanned?)')
  if (d.pages > d.pageTexts.length && !scanned) notes.push(`indexed first ${d.pageTexts.length} of ${d.pages} pages`)
  return { ...d, indexedPages: d.pageTexts.length, scanned, notes }
}

async function readPdfDoc(name: string, hash: string, bytes: number, data: Uint8Array, o: Required<Pick<ReadOpts, 'maxPages' | 'yieldEvery' | 'sampleBeyond' | 'maxBookmarks'>> & ReadOpts): Promise<ReadDoc> {
  const pdf = await (o.openPdf ?? defaultOpenPdf)(data)
  try {
    const n = pdf.numPages
    const cap = Math.min(n, o.maxPages)
    const lines: Line[][] = []
    const pageTexts: string[] = []
    for (let i = 1; i <= cap; i++) {
      checkAbort(o.signal)
      const tc = await (await pdf.getPage(i)).getTextContent()
      const ls = itemsToLines(tc.items, tc.styles)
      lines.push(ls)
      pageTexts.push(cleanMaterial(ls.map((l) => l.t).join('\n'), Infinity))
      o.onProgress?.({ file: name, page: i, pages: n })
      if (i % o.yieldEvery === 0) await tick()
    }
    const body = bodySizeOf(lines)
    const headings: HeadingCand[] = []
    lines.forEach((ls, i) => { if (headings.length < 4000) headings.push(...headingsOf(ls, i + 1, body)) })
    // Beyond the cap: sample pages for headings only, keep no text.
    if (n > cap && o.sampleBeyond > 0) {
      const rest = n - cap
      const k = Math.min(o.sampleBeyond, rest)
      for (let j = 0; j < k; j++) {
        checkAbort(o.signal)
        const p = cap + 1 + Math.floor((j * rest) / k)
        try {
          const tc = await (await pdf.getPage(p)).getTextContent()
          headings.push(...headingsOf(itemsToLines(tc.items, tc.styles), p, body))
        } catch { /* skip unreadable page */ }
        if (j % o.yieldEvery === 0) await tick()
      }
    }
    const bookmarks = await resolveBookmarks(pdf, o.maxBookmarks, o.signal)
    const notes: string[] = []
    if (bookmarks.length) notes.push(`${bookmarks.length} bookmarks read`)
    return finish({ name, hash, kind: 'pdf', bytes, pages: n, pageTexts, headings, bodySize: body, bookmarks, notes })
  } finally {
    try { await pdf.destroy?.() } catch { /* ignore */ }
  }
}

// ---- pptx (zip of XML): same approach as material.ts, no 60-slide cap, with slide titles ----
const u16 = (d: DataView, o: number) => d.getUint16(o, true)
const u32 = (d: DataView, o: number) => d.getUint32(o, true)
const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

export async function readSlides(buf: Uint8Array): Promise<string[][]> {
  const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let e = buf.length - 22
  while (e >= 0 && u32(d, e) !== 0x06054b50) e--
  if (e < 0) throw new Error('Not a slide file')
  const count = u16(d, e + 10)
  let p = u32(d, e + 16)
  const slides: { n: number; method: number; size: number; at: number }[] = []
  const dec = new TextDecoder()
  for (let i = 0; i < count && p + 46 <= buf.length && u32(d, p) === 0x02014b50; i++) {
    const nl = u16(d, p + 28)
    const nm = dec.decode(buf.subarray(p + 46, p + 46 + nl))
    const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(nm)
    if (m) slides.push({ n: +m[1], method: u16(d, p + 10), size: u32(d, p + 20), at: u32(d, p + 42) })
    p += 46 + nl + u16(d, p + 30) + u16(d, p + 32)
  }
  slides.sort((a, b) => a.n - b.n)
  const out: string[][] = []
  for (const s of slides) {
    const start = s.at + 30 + u16(d, s.at + 26) + u16(d, s.at + 28)
    const raw = buf.subarray(start, start + s.size)
    let xml: string
    if (s.method === 0) xml = dec.decode(raw)
    else if (s.method === 8) xml = await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
    else { out.push([]); continue }
    out.push(xml.split('</a:p>').map((x) => unxml([...x.matchAll(/<a:t[^>]*>([^<]*)<\/a:t>/g)].map((t) => t[1]).join('')).trim()).filter(Boolean))
  }
  return out
}

async function readPptxDoc(name: string, hash: string, bytes: number, data: Uint8Array, o: ReadOpts & { maxPages: number; yieldEvery: number }): Promise<ReadDoc> {
  const slides = await readSlides(data)
  const cap = Math.min(slides.length, o.maxPages)
  const pageTexts: string[] = []
  const headings: HeadingCand[] = []
  for (let i = 0; i < cap; i++) {
    checkAbort(o.signal)
    const paras = slides[i]
    pageTexts.push(cleanMaterial(paras.join('\n'), Infinity))
    if (paras[0]) headings.push({ text: paras[0].slice(0, 120), page: i + 1, size: 0, bold: false, hint: 1 })
    o.onProgress?.({ file: name, page: i + 1, pages: slides.length })
    if ((i + 1) % o.yieldEvery === 0) await tick()
  }
  for (let i = cap; i < slides.length && i < cap + o.sampleBeyond!; i++) if (slides[i][0]) headings.push({ text: slides[i][0].slice(0, 120), page: i + 1, size: 0, bold: false, hint: 1 })
  return finish({ name, hash, kind: 'pptx', bytes, pages: slides.length, pageTexts, headings, bodySize: 0, bookmarks: [], notes: [] })
}

// txt / md: split into virtual pages of ~3000 characters at line breaks.
export function splitVirtualPages(text: string, size = 3000): string[] {
  const pages: string[] = []
  let cur = ''
  for (const line of text.split('\n')) {
    if (cur.length + line.length + 1 > size && cur) { pages.push(cur); cur = '' }
    cur += (cur ? '\n' : '') + line
  }
  if (cur.trim()) pages.push(cur)
  return pages
}

async function readTextDoc(name: string, hash: string, bytes: number, data: Uint8Array, o: ReadOpts & { maxPages: number }): Promise<ReadDoc> {
  const all = splitVirtualPages(cleanMaterial(new TextDecoder().decode(data), Infinity))
  const pageTexts = all.slice(0, o.maxPages)
  const headings: HeadingCand[] = []
  pageTexts.forEach((t, i) => headings.push(...headingsOf(t.split('\n').map((x) => ({ t: x.trim(), s: 0, b: false })), i + 1, 0)))
  return finish({ name, hash, kind: 'text', bytes, pages: all.length, pageTexts, headings, bodySize: 0, bookmarks: [], notes: [] })
}

const kindOf = (f: { name: string; type?: string }): ReadDoc['kind'] | null => {
  const n = f.name.toLowerCase()
  if (n.endsWith('.pdf') || f.type === 'application/pdf') return 'pdf'
  if (n.endsWith('.pptx')) return 'pptx'
  if (/\.(txt|md|markdown)$/.test(n) || f.type?.startsWith('text/')) return 'text'
  return null
}

export async function readDocs(files: File[], opts: ReadOpts = {}): Promise<ReadResult> {
  const o = { ...DEFAULTS, ...opts }
  const docs: ReadDoc[] = []
  const skipped: { name: string; reason: string }[] = []
  let total = 0, cached = 0
  for (const f of files) {
    checkAbort(o.signal)
    if (docs.length >= o.maxFiles) { skipped.push({ name: f.name, reason: `only the first ${o.maxFiles} files are read` }); continue }
    const kind = kindOf(f)
    if (!kind) { skipped.push({ name: f.name, reason: 'unsupported file type' }); continue }
    if (total + f.size > o.maxTotalBytes) { skipped.push({ name: f.name, reason: `total size limit of ${Math.round(o.maxTotalBytes / 1e6)} MB reached` }); continue }
    total += f.size
    try {
      const buf = await f.arrayBuffer()
      const hash = await sha256Hex(buf)
      const hit = await o.lookup?.(hash)
      if (hit) { docs.push({ ...hit, name: f.name }); cached++; continue }
      const data = new Uint8Array(buf)
      const doc = kind === 'pdf' ? await readPdfDoc(f.name, hash, f.size, data, o) : kind === 'pptx' ? await readPptxDoc(f.name, hash, f.size, data, o) : await readTextDoc(f.name, hash, f.size, data, o)
      docs.push(doc)
      await o.onDoc?.(doc)
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e
      skipped.push({ name: f.name, reason: `could not be read (${(e as Error)?.message || 'error'})` })
    }
  }
  return { docs, skipped, cached }
}
