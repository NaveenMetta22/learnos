// Compact outline of any number of uploaded documents, independent of their size: topics/subtopics, key terms and a one-line gist per topic.
// The AI sees only toPlanText(); full text stays on this device.
import { stemTokens } from './relevance'
import type { ReadDoc } from './docread'

export interface OutlineItem { number?: string; level: number; title: string; file: string; page?: number; terms?: string[]; gist?: string }
export interface ModuleInfo { code: string; title: string; file: string; page: number; line: number; endPage: number; endLine: number }
export interface Section { kind: 'outcomes' | 'assessment' | 'reading'; label: string; text: string; file: string; page: number; module?: string }
export type OutlineSource = 'bookmarks' | 'toc' | 'headings' | 'slides' | 'none'
export interface FileOutline { file: string; source: OutlineSource; pages: number; indexedPages: number; scanned: boolean; notes: string[] }
export interface Outline { items: OutlineItem[]; modules: ModuleInfo[]; sections: Section[]; files: FileOutline[] }

const MAX_ITEMS = 5000
const MAX_ENRICH = 800
const SECTION_CHARS = 2500
const NUMT = /^(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+(\S.*)$/

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const splitNumber = (t: string): { number?: string; title: string } => {
  const m = NUMT.exec(t.trim())
  return m ? { number: m[1], title: m[2].trim() } : { title: t.trim() }
}
const depthOf = (n?: string) => (n ? n.split('.').length : 0)

// ---- table of contents pages ----
const LEADER = '(?:[.·…_]\\s?){2,}'
const TOC_STRICT = new RegExp(`^(.{2,110}?)\\s*${LEADER}\\s*(\\d{1,4}|[ivxlc]{1,6})$`, 'i')
const TOC_LOOSE = /^(\d+(?:\.\d+)*\.?\s+.{2,100}?)\s+(\d{1,4})$/
const TOC_TITLE = /^(?:table of )?contents$|^inhaltsverzeichnis$|^table des mati[eè]res$/i

function tocLine(l: string, loose: boolean): { title: string; printed: number } | null {
  const t = l.trim()
  const m = TOC_STRICT.exec(t) ?? (loose ? TOC_LOOSE.exec(t) : null)
  if (!m) return null
  const printed = /^\d+$/.test(m[2]) ? +m[2] : NaN
  return { title: m[1].replace(/[\s.·…_]+$/, '').trim(), printed }
}

export interface TocResult { pages: Set<number>; entries: { title: string; printed: number }[] }
export function detectToc(d: ReadDoc): TocResult | null {
  const lim = Math.min(d.pageTexts.length, 60)
  for (let p = 0; p < lim; p++) {
    const lines = d.pageTexts[p].split('\n')
    const hasTitle = lines.slice(0, 8).some((l) => TOC_TITLE.test(l.trim()))
    const ms = lines.map((l) => tocLine(l, hasTitle)).filter((x): x is { title: string; printed: number } => !!x)
    if (ms.length < (hasTitle ? 3 : 8)) continue
    const pages = new Set([p + 1])
    const entries = [...ms]
    for (let q = p + 1; q < Math.min(d.pageTexts.length, p + 30); q++) {
      const m2 = d.pageTexts[q].split('\n').map((l) => tocLine(l, hasTitle)).filter((x): x is { title: string; printed: number } => !!x)
      if (m2.length < 5) break
      pages.add(q + 1); entries.push(...m2)
    }
    return { pages, entries }
  }
  return null
}

function tocOffset(d: ReadDoc, toc: TocResult): number {
  const last = Math.max(...toc.pages)
  const votes = new Map<number, number>()
  let tried = 0
  for (const e of toc.entries) {
    if (tried >= 6) break
    if (!Number.isFinite(e.printed)) continue
    const key = norm(splitNumber(e.title).title).slice(0, 30)
    if (key.length < 4) continue
    tried++
    for (let p = last; p < d.pageTexts.length && p < last + e.printed + 80; p++) {
      if (d.pageTexts[p].split('\n').slice(0, 12).some((l) => norm(l).startsWith(key))) {
        const off = p + 1 - e.printed
        votes.set(off, (votes.get(off) ?? 0) + 1)
        break
      }
    }
  }
  let best = 0, bv = 0
  for (const [o, v] of votes) if (v > bv) { bv = v; best = o }
  return best
}

// ---- items per file ----
function itemsFor(d: ReadDoc, toc: TocResult | null): { items: OutlineItem[]; source: OutlineSource } {
  const mk = (raw: string, level: number | undefined, page: number | undefined): OutlineItem => {
    const { number, title } = splitNumber(raw)
    return { number, level: number ? depthOf(number) : level ?? 1, title: title.slice(0, 120), file: d.name, page }
  }
  if (d.bookmarks.length >= 3) return { items: d.bookmarks.map((b) => { const it = mk(b.title, b.level, b.page); if (it.number) it.level = Math.max(it.level, Math.min(b.level, 4)); return it }), source: 'bookmarks' }
  if (toc && toc.entries.length >= 3) {
    const off = tocOffset(d, toc)
    return { items: toc.entries.map((e) => mk(e.title, undefined, Number.isFinite(e.printed) && e.printed + off >= 1 ? Math.min(e.printed + off, d.pages) : undefined)), source: 'toc' }
  }
  if (d.kind === 'pptx') return { items: d.headings.map((h) => mk(h.text, 1, h.page)), source: d.headings.length ? 'slides' : 'none' }
  if (d.headings.length) {
    const sizes = [...new Set(d.headings.filter((h) => !h.hint && !NUMT.test(h.text) && h.size > 0).map((h) => h.size))].sort((a, b) => b - a)
    const items = d.headings.map((h) => {
      const it = mk(h.text, undefined, h.page)
      if (!it.number) it.level = h.hint ?? Math.min(sizes.indexOf(h.size) + 1 || 3, 3)
      return it
    })
    return { items, source: 'headings' }
  }
  return { items: [], source: 'none' }
}

// ---- modules (module handbooks) ----
const MOD_LINE = /^(?:(?:module|modul|course|unit)\s*(?:code|no\.?|number|nr\.?|id)?\s*[:\-–]?\s*)?([A-Z]{2,6}[ -]?\d{3,5}[A-Z]?)\b\s*[:\-–—|]?\s*(.*)$/
const normCode = (c: string) => c.replace(/[\s-]+/g, '').toUpperCase()

function detectModules(d: ReadDoc, tocPages: Set<number>): ModuleInfo[] {
  const starts: { code: string; title: string; page: number; line: number }[] = []
  const seen = new Set<string>()
  for (let p = 0; p < d.pageTexts.length; p++) {
    if (tocPages.has(p + 1)) continue
    const lines = d.pageTexts[p].split('\n')
    for (let i = 0; i < lines.length; i++) {
      const m = MOD_LINE.exec(lines[i].trim())
      if (!m) continue
      const code = normCode(m[1])
      if (seen.has(code)) continue
      let title = m[2].replace(/^(?:module\s+)?(?:title|name)\s*[:\-]\s*/i, '').trim()
      if (/(?:[.·…]\s?){3,}\s*\d*$/.test(title)) continue
      if (!title && i + 1 < lines.length && lines[i + 1].length <= 100 && !MOD_LINE.test(lines[i + 1].trim())) title = lines[i + 1].replace(/^(?:module\s+)?(?:title|name)\s*[:\-]\s*/i, '').trim()
      seen.add(code)
      starts.push({ code, title: title.slice(0, 100), page: p + 1, line: i })
    }
  }
  if (starts.length < 3) return []
  return starts.map((s, i) => {
    const n = starts[i + 1]
    return { code: s.code, title: s.title, file: d.name, page: s.page, line: s.line, endPage: n ? n.page : d.pageTexts.length, endLine: n ? n.line : Infinity }
  })
}

export function moduleSection(outline: Outline, docs: ReadDoc[], query: string, cap = 6000): string {
  const q = query.trim()
  if (!q) return ''
  const code = normCode(q)
  const low = q.toLowerCase()
  const m = outline.modules.find((x) => x.code === code) ?? outline.modules.find((x) => x.title.toLowerCase().includes(low))
  if (!m) return ''
  const d = docs.find((x) => x.name === m.file)
  if (!d) return ''
  let out = ''
  for (let p = m.page; p <= m.endPage && p <= d.pageTexts.length && out.length < cap; p++) {
    let lines = d.pageTexts[p - 1].split('\n')
    const to = p === m.endPage ? m.endLine : lines.length
    lines = lines.slice(p === m.page ? m.line : 0, to)
    out += (out ? '\n' : '') + lines.join('\n')
  }
  return out.slice(0, cap)
}

// ---- learning outcomes / assessment / reading list kept verbatim ----
const SEC: [Section['kind'], RegExp][] = [
  ['outcomes', /^(?:intended |expected |course )?(?:learning (?:outcomes?|objectives?|goals?)|objectives?|competenc(?:e|ies)|lernziele|qualification (?:goals|objectives))\b(\s*:)?\s*(.*)$/i],
  ['assessment', /^(?:assessment(?: methods?| and grading)?|examinations?|exam(?: form)?|grading|pr[üu]fung(?:sleistung)?)\b(\s*:)?\s*(.*)$/i],
  ['reading', /^(?:reading list|recommended (?:reading|literature)|(?:required )?(?:reading|literature)|textbooks?|bibliography|references|literatur)\b(\s*:)?\s*(.*)$/i],
]
const FIELD = /^[A-Z][A-Za-z/& -]{2,40}:(\s|$)/
const LABEL: Record<Section['kind'], string> = { outcomes: 'Learning outcomes', assessment: 'Assessment', reading: 'Reading list' }

function detectSections(d: ReadDoc, tocPages: Set<number>, modules: ModuleInfo[]): Section[] {
  const out: Section[] = []
  const per = new Map<string, number>()
  const limit = modules.length ? 1 : 2
  for (let p = 0; p < d.pageTexts.length && out.length < 60; p++) {
    if (tocPages.has(p + 1)) continue
    const lines = d.pageTexts[p].split('\n')
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].trim()
      if (l.length > 400) continue
      for (const [kind, re] of SEC) {
        const m = re.exec(l)
        if (!m) continue
        const rest = m[2] ?? ''
        if (rest ? !m[1] : l.length > 60) continue
        let text = rest
        for (let j = i + 1; j < lines.length && text.length < 600; j++) {
          const n = lines[j].trim()
          if (FIELD.test(n) || SEC.some(([, r]) => r.test(n) && n.length <= 60)) break
          text += (text ? ' ' : '') + n
        }
        text = text.replace(/\s+/g, ' ').trim().slice(0, 600)
        if (text.length < 15) break
        let mod: string | undefined
        for (const mm of modules) if (mm.page < p + 1 || (mm.page === p + 1 && mm.line <= i)) mod = mm.code
        const key = `${mod ?? d.name}|${kind}`
        if ((per.get(key) ?? 0) >= limit) break
        per.set(key, (per.get(key) ?? 0) + 1)
        out.push({ kind, label: LABEL[kind], text, file: d.name, page: p + 1, module: mod })
        break
      }
    }
  }
  return out
}

// ---- key terms and gist per topic ----
const EXTRA_STOP = new Set('figure table page also one two use used using can may such than then them there their they will would should could which while where when been being have has had not but all any each more most other some very just only into over under between within without chapter section example examples'.split(' '))
const stemCache = new Map<string, string>()
const stemWord = (w: string): string => {
  let s = stemCache.get(w)
  if (s === undefined) { s = stemTokens(w)[0] ?? ''; if (stemCache.size > 50000) stemCache.clear(); stemCache.set(w, s) }
  return s
}
const DEFINING = /\b(is|are|describes?|introduces?|covers?|explains?|deals? with|focus(?:es)? on|refers? to|defined as|consists? of|includes?|presents?)\b/i

function sectionText(d: ReadDoc, it: OutlineItem, endPage: number | undefined): string {
  const p = it.page
  if (!p || p > d.pageTexts.length) return ''
  const t0 = d.pageTexts[p - 1]
  const at = t0.toLowerCase().indexOf(it.title.toLowerCase().slice(0, 40))
  let from = 0
  if (at >= 0) { const nl = t0.indexOf('\n', at); const lineLen = (nl < 0 ? t0.length : nl) - at; from = lineLen <= it.title.length + 8 ? (nl < 0 ? t0.length : nl + 1) : at } // skip the heading line itself, keep a sentence that starts with the title
  let out = t0.slice(from, from + SECTION_CHARS)
  const last = Math.min(endPage ?? p, p + 3, d.pageTexts.length)
  for (let q = p + 1; q <= last && out.length < SECTION_CHARS; q++) out += '\n' + d.pageTexts[q - 1].slice(0, SECTION_CHARS - out.length)
  return out
}

export function gistOf(text: string, title = ''): string {
  const sents = text.replace(/\s*\n\s*/g, ' ').split(/(?<=[.!?])\s+/).map((s) => s.trim())
  const ok = (s: string) => s.length >= 25 && s.length <= 400 && !/(?:[.·…]\s?){3,}/.test(s) && s !== s.toUpperCase() && norm(s) !== norm(title) && /[a-z]{3}/.test(s)
  const cand = sents.filter(ok)
  const pick = cand.slice(0, 6).find((s) => DEFINING.test(s)) ?? cand[0]
  if (!pick) return ''
  return pick.length <= 200 ? pick : pick.slice(0, 199).replace(/\s+\S*$/, '') + '…'
}

function enrich(items: OutlineItem[], docs: Map<string, ReadDoc>): void {
  // end page of each item's section = page of the next item of the same or higher level in the same file
  const ends: (number | undefined)[] = new Array(items.length)
  const nearest: (number | undefined)[] = []
  let file = ''
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.file !== file) { file = it.file; nearest.length = 0 }
    let e: number | undefined
    for (let l = 0; l <= Math.min(it.level, 8); l++) { const v = nearest[l]; if (v != null && (e == null || v < e)) e = v }
    ends[i] = e
    if (it.page != null) nearest[Math.min(it.level, 8)] = it.page
  }
  const idx = items.map((_, i) => i).filter((i) => items[i].page).sort((a, b) => items[a].level - items[b].level || a - b).slice(0, MAX_ENRICH)
  const tfs: { i: number; tf: Map<string, number>; word: Map<string, string>; text: string }[] = []
  const df = new Map<string, number>()
  for (const i of idx) {
    const d = docs.get(items[i].file)
    if (!d) continue
    const text = sectionText(d, items[i], ends[i])
    if (text.length < 30) continue
    const tf = new Map<string, number>(), word = new Map<string, string>()
    for (const w of text.toLowerCase().match(/[a-z][a-z0-9]{2,}/g) ?? []) {
      if (EXTRA_STOP.has(w)) continue
      const s = stemWord(w)
      if (!s || s.length < 3 || EXTRA_STOP.has(s)) continue
      tf.set(s, (tf.get(s) ?? 0) + 1)
      const prev = word.get(s)
      if (!prev || w.length < prev.length) word.set(s, w)
    }
    for (const s of tf.keys()) df.set(s, (df.get(s) ?? 0) + 1)
    tfs.push({ i, tf, word, text })
  }
  const N = tfs.length || 1
  for (const { i, tf, word, text } of tfs) {
    const scored = [...tf].filter(([, n]) => n >= 1).map(([s, n]) => [s, (1 + Math.log(n)) * Math.log(1 + N / (df.get(s) ?? 1))] as const)
    scored.sort((a, b) => b[1] - a[1])
    items[i].terms = scored.slice(0, 8).map(([s]) => word.get(s) ?? s)
    const g = gistOf(text, items[i].title)
    if (g) items[i].gist = g
  }
}

// ---- merge ----
export function buildOutline(docs: ReadDoc[]): Outline {
  const all: OutlineItem[] = []
  const modules: ModuleInfo[] = []
  const sections: Section[] = []
  const files: FileOutline[] = []
  const seen = new Set<string>()
  for (const d of docs) {
    const toc = d.kind === 'pdf' || d.kind === 'text' ? detectToc(d) : null
    const { items, source } = itemsFor(d, toc)
    const mods = d.kind === 'pptx' ? [] : detectModules(d, toc?.pages ?? new Set())
    modules.push(...mods)
    sections.push(...detectSections(d, toc?.pages ?? new Set(), mods))
    for (const it of items) {
      const toks = stemTokens(it.title)
      const key = (it.number ?? '') + '|' + (toks.length ? [...new Set(toks)].sort().join(' ') : norm(it.title))
      if (!key.replace('|', '') || seen.has(key)) continue
      seen.add(key)
      all.push(it)
    }
    files.push({ file: d.name, source, pages: d.pages, indexedPages: d.indexedPages, scanned: d.scanned, notes: d.notes })
  }
  let items = all
  for (let max = 6; items.length > MAX_ITEMS && max >= 1; max--) items = all.filter((i) => i.level <= max)
  if (items.length > MAX_ITEMS) items = items.slice(0, MAX_ITEMS)
  enrich(items, new Map(docs.map((d) => [d.name, d])))
  return { items, modules, sections: sections.slice(0, 60), files }
}

// ---- text for the planning prompt ----
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…')

interface Rich { gist: number; terms: number }
const RICH: Rich[] = [{ gist: 200, terms: 8 }, { gist: 120, terms: 8 }, { gist: 60, terms: 8 }, { gist: 0, terms: 8 }, { gist: 0, terms: 4 }, { gist: 0, terms: 0 }]

function renderItems(items: OutlineItem[], files: FileOutline[], maxDepth: number, r: Rich): string {
  const byFile = new Map<string, OutlineItem[]>()
  for (const it of items) if (it.level <= maxDepth) { const a = byFile.get(it.file) ?? []; a.push(it); byFile.set(it.file, a) }
  const out: string[] = []
  for (const f of files) {
    const a = byFile.get(f.file)
    if (!a?.length) continue
    out.push(`# ${f.file} (${f.pages} pages, from ${f.source})`)
    for (const it of a) {
      let l = `${'  '.repeat(Math.max(0, Math.min(it.level, 4) - 1))}${it.number ? it.number + ' ' : ''}${it.title}${it.page ? ` (p.${it.page})` : ''}`
      if (r.gist && it.gist) l += ` - ${clip(it.gist, r.gist)}`
      if (r.terms && it.terms?.length) l += ` [${it.terms.slice(0, r.terms).join(', ')}]`
      out.push(l)
    }
  }
  return out.join('\n')
}

export function toPlanText(o: Outline, maxTokens = 3000): string {
  const budget = Math.max(200, Math.floor(maxTokens * 4))
  const head = o.files.map((f) => `- ${f.file}: ${f.pages} pages${f.scanned ? ', no text found (scanned?)' : f.indexedPages < f.pages ? `, indexed first ${f.indexedPages} pages` : ''}`).join('\n')
  const parts: string[] = [`Documents:\n${clip(head, Math.floor(budget * 0.12))}`]
  let left = budget - parts[0].length - 40

  // verbatim sections: learning outcomes, assessment, reading list
  if (o.sections.length) {
    const share = Math.floor(Math.min(left * 0.35, o.sections.reduce((n, s) => n + s.text.length + 40, 0)))
    const per = Math.max(120, Math.floor(share / o.sections.length))
    const lines: string[] = []
    let used = 0
    for (const s of o.sections) {
      const l = `[${s.label}${s.module ? ' ' + s.module : ''}, ${s.file} p.${s.page}] ${clip(s.text, per)}`
      if (used + l.length > share) break
      lines.push(l); used += l.length + 1
    }
    if (lines.length) { parts.push(lines.join('\n')); left -= used + 10 }
  }
  if (o.modules.length) {
    const share = Math.floor(left * 0.25)
    const all = o.modules.map((m) => `${m.code} ${m.title}`.trim())
    let list = all
    if (all.join('; ').length > share) { const avg = all.join('; ').length / all.length; const keep = Math.max(1, Math.floor(share / avg)); const step = all.length / keep; list = Array.from({ length: keep }, (_, i) => all[Math.floor(i * step)]) }
    const t = `Modules (${all.length}): ${list.join('; ')}`
    parts.push(t); left -= t.length + 2
  }
  const ctx = 30
  const room = left - ctx
  let outline = ''
  const maxLevel = 4
  outer: {
    for (const r of RICH) { const t = renderItems(o.items, o.files, maxLevel, r); if (t.length <= room) { outline = t; break outer } }
    for (let d = maxLevel - 1; d >= 1; d--) { const t = renderItems(o.items, o.files, d, RICH[RICH.length - 1]); if (t.length <= room) { outline = t; break outer } }
    // still too long: keep an even sample of top-level topics, whole titles only
    const top = o.items.filter((i) => i.level <= 1)
    const base = top.length ? top : o.items
    let keep = base.length
    for (let tries = 0; tries < 12; tries++) {
      const step = base.length / keep
      const pick = Array.from({ length: keep }, (_, i) => base[Math.floor(i * step)])
      const t = renderItems(pick, o.files, 99, RICH[RICH.length - 1]) + (keep < base.length ? `\n(sample: ${keep} of ${o.items.length} headings)` : '')
      if (t.length <= room) { outline = t; break outer }
      keep = Math.max(1, Math.floor(keep * Math.min(0.85, room / t.length)))
    }
  }
  if (outline) parts.push('Outline (topic, page, gist, key terms):\n' + outline)
  const text = parts.join('\n\n')
  return text.length <= budget ? text : text.slice(0, budget)
}
