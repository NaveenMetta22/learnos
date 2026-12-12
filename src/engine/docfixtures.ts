// Test helpers: a fake pdf.js document and files built in code (no real PDF needed).
import type { PdfLike, PdfOutlineNode } from './docread'

export interface FakeLine { t: string; s?: number; b?: boolean }
export type FakePage = (string | FakeLine)[]
export function fakePdf(pages: FakePage[], outline: PdfOutlineNode[] | null = null, numPages = pages.length, pageFor?: (n: number) => FakePage): PdfLike {
  return {
    numPages,
    async getPage(n: number) {
      const lines = pageFor ? pageFor(n) : pages[n - 1] ?? []
      return {
        async getTextContent() {
          return {
            items: lines.map((l, i) => { const o = typeof l === 'string' ? { t: l } as FakeLine : l; const s = o.s ?? 10; return { str: o.t, height: s, transform: [s, 0, 0, s, 0, 800 - i * 20], fontName: o.b ? 'f_Bold' : 'f_Reg', hasEOL: true } }),
            styles: {},
          }
        },
      }
    },
    async getOutline() { return outline },
    async getPageIndex(ref: unknown) { return (ref as { n: number }).n },
    async destroy() {},
  }
}
export const fakeFile = (name: string, body: string | Uint8Array = 'x') => new File([body as BlobPart], name)
// Distinct bytes per name so each fake file gets its own hash.
export const openFor = (map: Record<string, PdfLike>) => async (data: Uint8Array) => map[new TextDecoder().decode(data)]
export const pdfFile = (name: string) => fakeFile(name, name)

export function zipStore(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder()
  const parts: number[][] = []
  const central: number[][] = []
  let off = 0
  const le = (n: number, b: number) => Array.from({ length: b }, (_, i) => (n >>> (8 * i)) & 255)
  for (const [name, body] of Object.entries(files)) {
    const nm = [...enc.encode(name)], data = [...enc.encode(body)]
    const local = [...le(0x04034b50, 4), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...le(nm.length, 2), ...le(0, 2), ...nm, ...data]
    parts.push(local)
    central.push([...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...le(nm.length, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(off, 4), ...nm])
    off += local.length
  }
  const cd = central.flat()
  const end = [...le(0x06054b50, 4), ...le(0, 2), ...le(0, 2), ...le(central.length, 2), ...le(central.length, 2), ...le(cd.length, 4), ...le(off, 4), ...le(0, 2)]
  return Uint8Array.from([...parts.flat(), ...cd, ...end])
}
