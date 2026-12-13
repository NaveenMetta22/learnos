import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { gateExtract, stripLinkOnly } from './find/licence.ts'
import { firstSentence } from './sources.ts'

const crossref = (total: number) => (url: string) => {
  const u = String(url)
  const body = u.includes('update-type:retraction')
    ? { message: { 'total-results': total } }
    : u.includes('api.crossref.org/works/')
      ? { message: { title: ['Entropy and heat engines'], author: [{ given: 'A', family: 'Carnot' }], issued: { 'date-parts': [[2019]] }, type: 'journal-article' } }
      : { results: [] }
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) })
}
const fetchMock = vi.hoisted(() => ({ fn: (_u: string, _o?: unknown): Promise<unknown> => Promise.resolve() }))
vi.mock('./agents/webreader.ts', () => ({ safeFetch: (u: string, o?: unknown) => fetchMock.fn(u, o) }))

describe('retraction check', () => {
  it('retracted fixture: retracted=true, no BibTeX', async () => {
    const { citePaper } = await import('./agents/citation.ts')
    const urls: string[] = []
    fetchMock.fn = (u) => (urls.push(u), crossref(1)(u))
    const r = await citePaper('10.1234/entropy.1', 'Entropy and heat engines')
    expect(r.retracted).toBe(true)
    expect(r.bibtex).toBe('')
    expect(urls.filter((u) => u.includes('api.crossref.org')).length).toBe(2) // lookup plus the one retraction call
    expect(urls.some((u) => u.includes('update-type:retraction') && u.includes('rows=0'))).toBe(true)
  })
  it('not retracted: unchanged', async () => {
    const { citePaper } = await import('./agents/citation.ts')
    fetchMock.fn = (u) => crossref(0)(u)
    const r = await citePaper('10.1234/entropy.1', 'Entropy and heat engines')
    expect(r.retracted).toBe(false)
    expect(r.bibtex).toContain('@article')
  })
})

describe('copyright gates', () => {
  it('NC and ND extracts removed at the end, CC BY kept', () => {
    const s = (code: string) => ({ licence: { code }, extract: 'x' }) as never as Parameters<typeof stripLinkOnly>[0]
    for (const c of ['CC BY-NC', 'CC BY-NC-SA', 'CC BY-ND']) expect(stripLinkOnly(s(c)).extract).toBeUndefined()
    for (const c of ['CC BY', 'CC BY-SA', 'CC0', 'PD']) expect(stripLinkOnly(s(c)).extract).toBe('x')
    expect(gateExtract('CC BY', 'Some text here. And more.')).toBe('Some text here. And more.')
    expect(gateExtract('CC0', 'Open text.')).toBe('Open text.')
  })
  it('firstSentence', () => {
    expect(firstSentence('Pi is about 3.14 in value. Next.')).toBe('Pi is about 3.14 in value.')
    expect(firstSentence('Dr. Smith showed this works. Later it failed.')).toBe('Dr. Smith showed this works.')
    expect(firstSentence('Many things, e.g. cats, matter. Next one.')).toBe('Many things, e.g. cats, matter.')
    expect(firstSentence('No full stop here')).toBe('No full stop here')
    expect(firstSentence('')).toBe('')
    expect(firstSentence('word '.repeat(200)).length).toBeLessThanOrEqual(240)
  })
  it('wikipedia thumbnail is not rendered', () => {
    expect(readFileSync('src/components/SourceCards.tsx', 'utf8')).not.toMatch(/t\.thumb|<img/)
  })
})
