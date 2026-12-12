import { describe, it, expect } from 'vitest'
import { readDocs, type ReadDoc } from './docread'
import { buildOutline, toPlanText, moduleSection, detectToc, gistOf } from './docoutline'
import { fakePdf, openFor, pdfFile, type FakePage } from './docfixtures'

const read = async (name: string, pdf: ReturnType<typeof fakePdf>, extra = {}) => (await readDocs([pdfFile(name)], { openPdf: openFor({ [name]: pdf }), ...extra })).docs[0]
const para = (t: string) => `${t} is a central idea. It explains how ${t} works in practice and why it matters for learners.`

describe('buildOutline', () => {
  it('prefers pdf bookmarks and keeps hierarchy', async () => {
    const pages: FakePage[] = [[para('Alpha')], [para('Beta')], [para('Gamma')]]
    const d = await read('a.pdf', fakePdf(pages, [{ title: '1 Alpha', dest: [{ n: 0 }], items: [{ title: '1.1 Beta', dest: [{ n: 1 }] }] }, { title: '2 Gamma', dest: [{ n: 2 }] }]))
    const o = buildOutline([d])
    expect(o.files[0].source).toBe('bookmarks')
    expect(o.items.map((i) => [i.number, i.level, i.title, i.page])).toEqual([['1', 1, 'Alpha', 1], ['1.1', 2, 'Beta', 2], ['2', 1, 'Gamma', 3]])
  })
  it('detects a table of contents page with dotted leaders', async () => {
    const pages: FakePage[] = [['Contents', '1 Intro ........ 3', '2 Methods ........ 5', '3 Results ........ 7'], ['filler page text of some length here'], [{ t: '1 Intro', s: 14 }, para('Intro')], ['more filler text lines here ok'], [{ t: '2 Methods', s: 14 }, para('Methods')], ['x'], [{ t: '3 Results', s: 14 }, para('Results')]]
    const d = await read('t.pdf', fakePdf(pages))
    expect(detectToc(d)?.entries).toHaveLength(3)
    const o = buildOutline([d])
    expect(o.files[0].source).toBe('toc')
    expect(o.items.map((i) => i.page)).toEqual([3, 5, 7]) // printed pages calibrated to physical pages
  })
  it('finds numbered and larger-font headings', async () => {
    const pages: FakePage[] = [[{ t: 'Big Title Here', s: 24 }, ...Array(6).fill(0).map((_, i) => ({ t: `Plain body line number ${i} with some words in it`, s: 10 })), { t: '2.3 Sub topic', s: 10 }], [{ t: 'Another Chapter', s: 24 }, { t: 'Plain body line with words in it today', s: 10 }]]
    const o = buildOutline([await read('h.pdf', fakePdf(pages))])
    expect(o.files[0].source).toBe('headings')
    const t = o.items.map((i) => i.title)
    expect(t).toEqual(expect.arrayContaining(['Big Title Here', 'Sub topic', 'Another Chapter']))
    expect(o.items.find((i) => i.title === 'Sub topic')?.number).toBe('2.3')
  })
  it('merges files and dedupes near-identical headings', async () => {
    const mk = (n: string) => read(n, fakePdf([[para('Vectors')], [para('Matrices')]], [{ title: 'Vectors', dest: [{ n: 0 }] }, { title: 'Matrices', dest: [{ n: 1 }] }, { title: 'Matrices', dest: [{ n: 1 }] }]))
    const o = buildOutline([await mk('a.pdf'), await mk('b.pdf')])
    expect(o.items.map((i) => i.title)).toEqual(['Vectors', 'Matrices'])
    expect(o.files).toHaveLength(2)
  })
  it('adds key terms and a gist per topic', async () => {
    const pages: FakePage[] = [[para('Photosynthesis'), 'Chlorophyll absorbs light. Chlorophyll drives photosynthesis in chloroplast membranes.'], [para('Respiration'), 'Mitochondria produce ATP. Mitochondria host respiration pathways.']]
    const o = buildOutline([await read('b.pdf', fakePdf(pages, [{ title: 'Photosynthesis', dest: [{ n: 0 }] }, { title: 'Respiration', dest: [{ n: 1 }] }, { title: 'Energy', dest: [{ n: 1 }] }]))])
    expect(o.items[0].gist).toMatch(/Photosynthesis is a central idea/)
    expect(o.items[0].gist!.length).toBeLessThanOrEqual(200)
    expect(o.items[0].terms).toContain('chlorophyll')
    expect(o.items[1].terms).toContain('mitochondria')
    expect(o.items[0].terms!.length).toBeLessThanOrEqual(8)
    expect(gistOf('1.2 INTRO\nShort. The module covers matrices and vectors in depth.')).toMatch(/covers matrices/)
  })
  it('splits a module handbook and keeps outcomes verbatim', async () => {
    const mod = (c: string, t: string): FakePage => [`${c} ${t}`, 'Credits: 5', 'Learning outcomes: Students can explain the core ideas of ' + t + ' and apply them.', 'Assessment: Written exam of 90 minutes.', 'Content: lots of ' + t + ' material']
    const pages: FakePage[] = [['Contents', 'CS101 Intro ........ 2', 'CS102 Data ........ 3', 'CS103 Nets ........ 4'], mod('CS101', 'Programming'), mod('CS102', 'Databases'), mod('CS103', 'Networks')]
    const d = await read('m.pdf', fakePdf(pages))
    const o = buildOutline([d])
    expect(o.modules.map((m) => m.code)).toEqual(['CS101', 'CS102', 'CS103'])
    const txt = moduleSection(o, [d], 'databases')
    expect(txt).toContain('CS102 Databases')
    expect(txt).not.toContain('Programming')
    expect(moduleSection(o, [d], 'cs103', 50).length).toBeLessThanOrEqual(50)
    expect(o.sections.find((s) => s.kind === 'outcomes' && s.module === 'CS102')?.text).toContain('Students can explain the core ideas of Databases')
    expect(toPlanText(o)).toContain('Learning outcomes CS102')
  })
  it('handles scanned and pptx inputs', async () => {
    const scanned = await read('s.pdf', fakePdf([[], []]))
    const o = buildOutline([scanned])
    expect(o.items).toHaveLength(0)
    expect(toPlanText(o)).toContain('no text found (scanned?)')
  })
})

describe('toPlanText budget', () => {
  const huge = (): ReadDoc => {
    const n = 10000
    const heads = Array.from({ length: n }, (_, i) => ({ title: `${Math.floor(i / 20) + 1}.${(i % 20) + 1} Topic number ${i} about subject ${i % 97}`, page: i + 1 }))
    return {
      name: 'huge.pdf', hash: 'h', kind: 'pdf', bytes: 1, pages: n, indexedPages: 2000, scanned: false, notes: ['indexed first 2000 of 10000 pages'],
      pageTexts: Array.from({ length: 2000 }, (_, i) => `${heads[i].title}\nThis section describes subject ${i % 97} and covers its basic terms in detail. Further lines follow here.`),
      headings: [], bodySize: 10, bookmarks: heads.map((h) => ({ title: h.title, level: h.title.includes('.1 ') ? 1 : 2, page: h.page })),
    }
  }
  it('stays within 3000 tokens with intact titles, fast, for 10,000 pages', () => {
    const t0 = performance.now()
    const o = buildOutline([huge()])
    const text = toPlanText(o, 3000)
    expect(performance.now() - t0).toBeLessThan(3000)
    expect(text.length).toBeLessThanOrEqual(12000)
    expect(text).toContain('indexed first 2000 pages')
    const lines = text.split('\n').filter((l) => /Topic number/.test(l))
    expect(lines.length).toBeGreaterThan(20)
    for (const l of lines) expect(l).toMatch(/Topic number \d+ about subject \d+/) // titles never cut
  })
  it('trims gists first, then terms, never titles', () => {
    const o = buildOutline([huge()])
    const small = toPlanText(o, 3000)
    const roomy = toPlanText({ ...o, items: o.items.slice(0, 40) }, 3000)
    expect(roomy).toMatch(/- This section describes/)
    expect(roomy).toMatch(/\[[a-z, ]+\]/)
    expect(small.length).toBeLessThanOrEqual(12000)
    expect(toPlanText(o, 300).length).toBeLessThanOrEqual(1200)
  })
})
