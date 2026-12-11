import { describe, expect, it } from 'vitest'
import { cleanMaterial, readPptx } from './material.ts'

describe('cleanMaterial', () => {
  it('drops control, tag and zero-width characters', () => {
    const tag = String.fromCodePoint(0xe0041, 0xe0042)
    expect(cleanMaterial(`a\u0000b${tag}c​d‮e\u001Bf`)).toBe('abcdef')
  })
  it('collapses whitespace but keeps paragraphs', () => {
    expect(cleanMaterial('a   b \t c \n\n\n\n d  \n  e')).toBe('a b c\n\nd\ne')
  })
  it('caps the length', () => { expect(cleanMaterial('x'.repeat(50), 10)).toHaveLength(10) })
})

const enc = new TextEncoder()
async function deflate(t: string): Promise<Uint8Array> { return new Uint8Array(await new Response(new Blob([enc.encode(t)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) }
function cat(a: Uint8Array[]): Uint8Array { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length } return o }

async function zip(files: Record<string, string>): Promise<File> {
  const parts: Uint8Array[] = []
  const cen: Uint8Array[] = []
  let off = 0
  for (const [name, text] of Object.entries(files)) {
    const data = await deflate(text), nm = enc.encode(name)
    const lh = new Uint8Array(30), lv = new DataView(lh.buffer); lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, 8, true); lv.setUint32(18, data.length, true); lv.setUint16(26, nm.length, true)
    const ch = new Uint8Array(46), cv = new DataView(ch.buffer); cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 8, true); cv.setUint32(20, data.length, true); cv.setUint16(28, nm.length, true); cv.setUint32(42, off, true)
    parts.push(lh, nm, data); cen.push(ch, nm); off += 30 + nm.length + data.length
  }
  const cd = cat(cen), end = new Uint8Array(22), ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(10, Object.keys(files).length, true); ev.setUint32(12, cd.length, true); ev.setUint32(16, off, true)
  return new File([cat([...parts, cd, end]) as BlobPart], 'a.pptx')
}

describe('readPptx', () => {
  it('reads slide text in order', async () => {
    const f = await zip({
      'ppt/slides/slide2.xml': '<a:p><a:t>Second &amp; last</a:t></a:p>',
      'ppt/slides/slide1.xml': '<a:p><a:r><a:t>First</a:t></a:r><a:r><a:t> slide</a:t></a:r></a:p><a:p><a:t>Point</a:t></a:p>',
      'docProps/app.xml': '<x/>',
    })
    expect((await readPptx(f)).text).toBe('Slide 1\nFirst slide\nPoint\n\nSlide 2\nSecond & last')
  })
})
