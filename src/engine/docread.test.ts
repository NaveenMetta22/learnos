import { describe, it, expect } from 'vitest'
import { readDocs, itemsToLines, splitVirtualPages } from './docread'
import { fakePdf, openFor, pdfFile, fakeFile, zipStore } from './docfixtures'

const body = (n: number) => `Body text sentence number ${n} describes the topic in some detail here.`

describe('readDocs', () => {
  it('reads pdf pages with progress and bookmarks', async () => {
    const pdf = fakePdf([[{ t: 'Intro', s: 20 }, body(1)], [body(2)], [body(3)]], [{ title: 'Intro', dest: [{ n: 0 }] }, { title: 'Deep', dest: [{ n: 2 }], items: [] }])
    const prog: number[] = []
    const r = await readDocs([pdfFile('a.pdf')], { openPdf: openFor({ 'a.pdf': pdf }), onProgress: (p) => prog.push(p.page) })
    expect(r.docs[0].pageTexts).toHaveLength(3)
    expect(r.docs[0].bookmarks).toEqual([{ title: 'Intro', level: 1, page: 1 }, { title: 'Deep', level: 1, page: 3 }])
    expect(prog).toEqual([1, 2, 3])
    expect(r.docs[0].headings.map((h) => h.text)).toContain('Intro')
  })
  it('caps pages and reports indexed first N pages, still sampling headings beyond', async () => {
    const pdf = fakePdf([], null, 100, (n) => [n % 10 === 0 ? { t: `Heading ${n}`, s: 20 } : body(n), body(n), body(n)])
    const r = await readDocs([pdfFile('b.pdf')], { openPdf: openFor({ 'b.pdf': pdf }), maxPages: 20, sampleBeyond: 80 })
    const d = r.docs[0]
    expect(d.indexedPages).toBe(20)
    expect(d.pages).toBe(100)
    expect(d.notes).toContain('indexed first 20 of 100 pages')
    expect(d.headings.some((h) => h.page > 20)).toBe(true)
  })
  it('flags scanned pdfs', async () => {
    const r = await readDocs([pdfFile('s.pdf')], { openPdf: openFor({ 's.pdf': fakePdf([[], [], []]) }) })
    expect(r.docs[0].scanned).toBe(true)
    expect(r.docs[0].notes).toContain('no text found (scanned?)')
  })
  it('enforces file count, total size and type limits; cancels on abort', async () => {
    const files = [fakeFile('a.txt', 'hello world text here and more'), fakeFile('b.txt', 'second file text here and more'), fakeFile('c.txt', 'third'), fakeFile('d.exe', 'x')]
    const r = await readDocs(files, { maxFiles: 2 })
    expect(r.docs.map((d) => d.name)).toEqual(['a.txt', 'b.txt'])
    expect(r.skipped.map((s) => s.name)).toEqual(['c.txt', 'd.exe'])
    const r2 = await readDocs(files.slice(0, 2), { maxTotalBytes: 35 })
    expect(r2.docs).toHaveLength(1)
    const ac = new AbortController(); ac.abort()
    await expect(readDocs(files, { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
  it('uses the cache lookup by hash', async () => {
    const f = fakeFile('a.txt', 'some text that is long enough to count as text')
    const first = await readDocs([f])
    const again = await readDocs([f], { lookup: async (h) => (h === first.docs[0].hash ? first.docs[0] : undefined) })
    expect(again.cached).toBe(1)
  })
  it('reads slide titles and text from a pptx', async () => {
    const slide = (t: string, b: string) => `<p:sld><a:p><a:t>${t}</a:t></a:p><a:p><a:t>${b}</a:t></a:p></p:sld>`
    const zip = zipStore({ 'ppt/slides/slide2.xml': slide('Second', 'More &amp; more text on this slide'), 'ppt/slides/slide1.xml': slide('First', 'Opening text of the deck here') })
    const r = await readDocs([fakeFile('d.pptx', zip)])
    expect(r.docs[0].kind).toBe('pptx')
    expect(r.docs[0].headings.map((h) => h.text)).toEqual(['First', 'Second'])
    expect(r.docs[0].pageTexts[1]).toContain('More & more')
  })
  it('helpers', () => {
    expect(itemsToLines([{ str: 'A', transform: [10, 0, 0, 10, 0, 100] }, { str: 'B', transform: [10, 0, 0, 10, 0, 80] }])).toHaveLength(2)
    expect(splitVirtualPages('x'.repeat(10) + '\n' + 'y'.repeat(10), 12)).toHaveLength(2)
  })
})
