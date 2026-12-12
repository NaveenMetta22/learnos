import { describe, it, expect } from 'vitest'
import { DocIndex, chunkText } from './docindex'
import type { ReadDoc } from './docread'

const doc = (name: string, pages: string[]): ReadDoc => ({ name, hash: name, kind: 'pdf', bytes: 1, pages: pages.length, indexedPages: pages.length, pageTexts: pages, headings: [], bodySize: 10, bookmarks: [], scanned: false, notes: [] })

describe('chunking', () => {
  it('chunks at ~800 chars with 100 overlap', () => {
    const t = Array.from({ length: 400 }, (_, i) => 'word' + i).join(' ')
    const c = chunkText(t)
    expect(c.length).toBeGreaterThan(2)
    expect(Math.max(...c.map((x) => x.text.length))).toBeLessThanOrEqual(800)
    expect(c[1].text.slice(0, 20)).toBe(t.slice(c[1].start, c[1].start + 20))
    expect(c[0].start + c[0].text.length).toBeGreaterThan(c[1].start)
  })
})

describe('DocIndex', () => {
  const docs = [
    doc('bio.pdf', ['Mitochondria are organelles producing ATP through respiration in cells.', 'Photosynthesis happens in chloroplasts where chlorophyll absorbs light energy.']),
    doc('math.pdf', ['Eigenvalues and eigenvectors of a matrix describe linear transformations.', 'The derivative measures the rate of change of a function.']),
  ]
  const idx = DocIndex.build(docs)
  it('ranks relevant chunks with file and page, stemmed', () => {
    const h = idx.search('matrices eigenvalue', 3)
    expect(h[0]).toMatchObject({ file: 'math.pdf', page: 1 })
    expect(idx.search('chloroplast light')[0]).toMatchObject({ file: 'bio.pdf', page: 2 })
    expect(idx.search('zzzz')).toEqual([])
  })
  it('extracts at most k short extracts', () => {
    const long = doc('l.pdf', [('Gradient descent minimises a loss. ' + 'filler words '.repeat(40)).repeat(3)])
    const e = DocIndex.build([long, ...docs]).extracts('gradient descent loss', 2, 100)
    expect(e.length).toBeLessThanOrEqual(2)
    expect(e[0].text.length).toBeLessThanOrEqual(101)
  })
  it('round-trips through JSON', () => {
    const back = DocIndex.fromJSON(JSON.parse(JSON.stringify(idx.toJSON())), docs)
    expect(back.search('derivative rate')[0]).toMatchObject({ file: 'math.pdf', page: 2 })
    expect(back.search('derivative rate')[0].text).toContain('derivative')
  })
  it('indexes 10,000 pages quickly', () => {
    const pages = Array.from({ length: 10000 }, (_, i) => `Page ${i} discusses subject${i % 50} and topic${i % 331} with several ordinary words around them.`)
    const t0 = performance.now()
    const big = DocIndex.build([doc('big.pdf', pages)])
    expect(big.search('topic7 subject7', 3).length).toBe(3)
    expect(performance.now() - t0).toBeLessThan(3000)
  })
})
