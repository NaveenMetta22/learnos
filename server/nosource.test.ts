// No open source for a lesson: a non-blocking ask for the learner's own material. Real handlers, fake model.
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
process.env.LEARNOS_IP_RATE = '100000'
process.env.LEARNOS_USER_CAP = '100000'
const { handleApi, resetModelCache } = await import('./api.ts')
const { noSourceAsk, weakSources, WEAK_BELOW, NO_SOURCE_LINK, NO_SOURCE_FILE, NO_SOURCE_SKIP } = await import('./nosource.ts')
const { wikiSources } = await import('./grounding.ts')
const { createFakeAI, FAKE_HEADERS } = await import('./fakeai.ts')

const HOST = 'localhost:5173'
let srv: http.Server, port = 0
let fake: ReturnType<typeof createFakeAI>
beforeAll(async () => { srv = http.createServer((q, r) => { void handleApi(q, r, { hosted: true, allowed: [HOST] }) }); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); port = (srv.address() as AddressInfo).port })
afterAll(() => { srv.close() })
beforeEach(() => {
  fake = createFakeAI()
  vi.stubGlobal('fetch', ((url: any, init: any) => fake.fetch(String(url), init)) as typeof fetch)
  resetModelCache()
  for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
const api = (path: string, body: unknown) => new Promise<{ status: number; json: any }>((ok, no) => {
  const data = JSON.stringify(body)
  const req = http.request({ port, host: '127.0.0.1', method: 'POST', path, headers: { host: HOST, origin: `http://${HOST}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...FAKE_HEADERS } }, (res) => { let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => ok({ status: res.statusCode ?? 0, json: s ? JSON.parse(s) : {} })) })
  req.on('error', no); req.end(data)
})
const SY = { institution: 'Some University', code: 'X101', name: 'Signals and Systems', topics: ['Convolution', 'Fourier series', 'Sampling'], subtopics: [], outcomes: [{ id: 'LO1', text: 'Compute the convolution of two signals' }, { id: 'LO2', text: 'Explain aliasing' }], examFormat: 'written, 90 minutes', examDates: ['2027-02-14'], excerpt: '' }

const BODY = { intent: { level: 'x', stage: 'undergrad', subject: 'S', region: 'general', topic: 't', goal: 'g' }, title: 'T', concept: { id: 'c1', title: 'Rates', oneLine: 'o', outcomes: ['Explain a rate'] }, earlier: [], rungs: [0, 1] }

describe('lesson with no open source', () => {
  it('zero sources: a non-blocking lesson ask offers link / upload / continue', async () => {
    const r = await api('/concept', BODY)
    expect(r.status).toBe(200)
    const a = (r.json.asks ?? []).find((x: any) => x.id === 'nosource')
    expect(a).toMatchObject({ step: 'lesson', blocking: false, conceptId: 'c1', source: 'code' })
    expect(a.options).toHaveLength(3)
  })
  it('the learner own file excerpt counts as a source: no ask', async () => {
    const r = await api('/concept', { ...BODY, localExtracts: [{ file: 'book.pdf', page: 3, text: 'Own book says a larger rate gives a larger change in the amount over time.' }] })
    expect(r.status).toBe(200)
    expect((r.json.asks ?? []).some((x: any) => x.id === 'nosource')).toBe(false)
  })
})

describe('answer options', () => {
  it('the three options are the named constants, in order', () => {
    expect(noSourceAsk('c').options).toEqual([NO_SOURCE_LINK, NO_SOURCE_FILE, NO_SOURCE_SKIP])
  })
})

describe('weak sources', () => {
  it('weakSources: none is not weak, all below threshold is, one good source is not', () => {
    expect(weakSources([])).toBe(false)
    expect(weakSources([{ score: 0.4 }, { score: 0.6 }])).toBe(true)
    expect(weakSources([{ score: 0.4 }, { score: 0.9 }])).toBe(false)
    expect(weakSources([{ score: 0.8 }])).toBe(true)
    expect(weakSources([{ score: 0.9 }])).toBe(false)
    expect(weakSources([{ score: WEAK_BELOW }])).toBe(false)
    expect(weakSources([{ score: 0.2, provider: 'your files' }])).toBe(false)
  })
  it('the weak ask says so, and keeps the same shape', () => {
    const a = noSourceAsk('c1', true)
    expect(a.ask).toContain('I only found weak sources for this topic')
    expect(a).toMatchObject({ id: 'nosource', blocking: false, conceptId: 'c1', source: 'code' })
    expect(a.options).toHaveLength(3)
    expect(noSourceAsk('c1').ask).toContain("couldn't find")
  })
})

describe('wikiSources score', () => {
  const t = { title: 'Rate', extract: 'A rate is a ratio.', url: 'https://en.wikipedia.org/wiki/Rate' }
  it('uses the real relevance, falls back to 0.8', () => {
    expect(wikiSources([{ ...t, relevance: { score: 0.77 } }])[0].score).toBe(0.77)
    expect(wikiSources([t])[0].score).toBe(0.8)
  })
})
