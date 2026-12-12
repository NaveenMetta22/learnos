// Real-PDF check: a Chromium-printed handbook (6 chapters, h1-h3, PDF outline) read through the same pdf.js code path, in Node.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { readDocs, type PdfLike } from './docread'
import { buildOutline, toPlanText } from './docoutline'

const bytes = readFileSync(new URL('./fixtures/handbook.pdf', import.meta.url))
const openNode = async (data: Uint8Array): Promise<PdfLike> => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({ data: new Uint8Array(data), useWorkerFetch: false, useSystemFonts: false, verbosity: 0 })
  const doc = (await task.promise) as unknown as PdfLike
  const d = doc.destroy?.bind(doc)
  doc.destroy = async () => { await d?.(); await task.destroy() }
  return doc
}

describe('real PDF through readDocs and buildOutline', () => {
  it('finds pages, headings and chapters, and the plan text stays in budget', async () => {
    const file = new File([new Uint8Array(bytes)], 'handbook.pdf', { type: 'application/pdf' })
    const r = await readDocs([file], { openPdf: openNode })
    expect(r.skipped).toEqual([])
    const d = r.docs[0]
    expect(d.pages).toBeGreaterThan(10)
    expect(d.scanned).toBe(false)
    expect(d.pageTexts.join(' ')).toMatch(/theory of calculus/)
    const o = buildOutline([d])
    expect(o.files[0].source).not.toBe('none')
    expect(o.items.length).toBeGreaterThanOrEqual(6)
    const titles = o.items.map((i) => i.title).join(' | ')
    expect(titles).toMatch(/Limits/)
    expect(titles).toMatch(/Differential equations/)
    const plan = toPlanText(o, 3000)
    expect(plan.length / 4).toBeLessThanOrEqual(3000)
    expect(plan).toMatch(/Derivatives/)
  }, 60_000)
})
