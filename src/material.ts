// Own material: turn a PDF or slide deck into plain text in the browser. Nothing leaves this computer here; the text is fenced as data downstream.
export const MATERIAL_CAP = 12000 // same cap the server clips to (AddLine keeps its own copy so this file loads lazily)
export const MAX_FILE = 20_000_000
export const MAX_PAGES = 60

// Drop control characters (keep newline and tab), invisible Unicode tag characters (U+E0000-E007F, a hiding place for injected text), zero-width, variation-selector and bidi controls; collapse whitespace.
export function cleanMaterial(s: string, cap = MATERIAL_CAP): string {
  return s
    .normalize('NFKC')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁠-⁤﻿]|[\u{E0000}-\u{E007F}]/gu, '')
    .replace(/[\u00AD\u061C\u115F\u1160\u180B-\u180E\u2066-\u2069\u3164\uFE00-\uFE0F\uFFA0]|[\u{E0100}-\u{E01EF}]/gu, '') // soft hyphen, Arabic letter mark, Hangul fillers, Mongolian and other variation selectors, bidi isolates
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, cap)
}

export interface Extracted { text: string; note: string }

export async function readPdf(f: File): Promise<Extracted> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]) // loaded only when a PDF is chosen
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) })
  const doc = await task.promise
  const n = Math.min(doc.numPages, MAX_PAGES)
  let out = ''
  for (let i = 1; i <= n && out.length < MATERIAL_CAP * 2; i++) {
    const tc = await (await doc.getPage(i)).getTextContent()
    out += tc.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join('') + '\n\n'
  }
  const text = cleanMaterial(out)
  await task.destroy()
  const cut = doc.numPages > n
  return { text, note: cut ? `Only the first ${n} pages were read.` : out.length >= MATERIAL_CAP * 2 || cleanMaterial(out, Infinity).length > MATERIAL_CAP ? 'Only the first part of the text was kept.' : '' }
}

const u16 = (d: DataView, o: number) => d.getUint16(o, true)
const u32 = (d: DataView, o: number) => d.getUint32(o, true)

// A .pptx is a zip of XML: read the central directory, inflate each slide with the built-in DecompressionStream, keep the text runs.
export async function readPptx(f: File): Promise<Extracted> {
  const buf = new Uint8Array(await f.arrayBuffer())
  const d = new DataView(buf.buffer)
  let e = buf.length - 22
  while (e >= 0 && u32(d, e) !== 0x06054b50) e--
  if (e < 0) throw new Error('Not a slide file')
  const count = u16(d, e + 10)
  let p = u32(d, e + 16)
  const slides: { n: number; method: number; size: number; at: number }[] = []
  const dec = new TextDecoder()
  for (let i = 0; i < count && p + 46 <= buf.length && u32(d, p) === 0x02014b50; i++) {
    const nl = u16(d, p + 28)
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nl))
    const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name)
    if (m) slides.push({ n: +m[1], method: u16(d, p + 10), size: u32(d, p + 20), at: u32(d, p + 42) })
    p += 46 + nl + u16(d, p + 30) + u16(d, p + 32)
  }
  slides.sort((a, b) => a.n - b.n)
  let out = ''
  for (const s of slides.slice(0, MAX_PAGES)) {
    const start = s.at + 30 + u16(d, s.at + 26) + u16(d, s.at + 28)
    const raw = buf.subarray(start, start + s.size)
    let xml: string
    if (s.method === 0) xml = dec.decode(raw)
    else if (s.method === 8) xml = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
    else continue
    const paras = xml.split('</a:p>').map((x) => [...x.matchAll(/<a:t[^>]*>([^<]*)<\/a:t>/g)].map((t) => t[1]).join('')).filter(Boolean)
    out += `Slide ${s.n}\n${paras.join('\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')}\n\n`
  }
  return { text: cleanMaterial(out), note: slides.length > MAX_PAGES ? `Only the first ${MAX_PAGES} slides were read.` : '' }
}
