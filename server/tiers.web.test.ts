// Web-side use of the source tiers: deny drops hits and refuses reads, .gov.in is trusted, lesson sources carry a tier.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
process.env.LEARNOS_IP_RATE = '100000'
process.env.LEARNOS_USER_CAP = '100000'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-tw-')), 'keys.json')
process.env.LEARNOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-twd-'))
vi.mock('./sources.ts', async (orig) => ({ ...(await orig<typeof import('./sources.ts')>()), findRelevantSources: async () => ({ topics: [], papers: [], problems: [] }) }))
// A deny rule for one test host, put in front of the shipped rules.
vi.mock('./find/tiers.ts', async (orig) => {
  const m = await orig<typeof import('./find/tiers.ts')>()
  const rules = () => [{ match: { host: 'spam.example.net' }, tier: 4, use: 'deny' as const }, ...m.loadRules()]
  return { ...m, tierOf: (s: any) => m.tierOf(s, rules()), tierOfUrl: (u: string) => m.tierOfUrl(u, rules()) }
})
const { handleApi, resetModelCache, keepWebHits, isTrustedUrl } = await import('./api.ts')
const { createFakeAI, FAKE_HEADERS } = await import('./fakeai.ts')
const { setFinderOverride } = await import('./grounding.ts')
const { createLimiter } = await import('./find/limiter.ts')

const HOST = 'localhost:5173'
let srv: http.Server, port = 0
let fake: ReturnType<typeof createFakeAI>
beforeAll(async () => { srv = http.createServer((q, r) => { void handleApi(q, r, { hosted: true, allowed: [HOST] }) }); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); port = (srv.address() as AddressInfo).port })
afterAll(() => { srv.close() })
beforeEach(() => {
  fake = createFakeAI()
  vi.stubGlobal('fetch', ((url: any, init: any) => fake.fetch(String(url), init)) as typeof fetch)
  resetModelCache()
  const s = { id: 'S1', key: 'openalex:W1', provider: 'openalex', kind: 'textbook', title: 'Rates and change', authors: [], url: 'https://example.org/rates', licence: { code: 'CC BY' }, extract: 'A larger rate leads to a larger change, because the amount that changes each second adds up.', score: 0.9, fetched: '2026-12-12' }
  setFinderOverride({ cache: null, limiter: createLimiter(), budgetMs: 1500, fetchJson: async () => { throw new Error('offline') }, fetchText: async () => { throw new Error('offline') }, adapters: { openalex: async () => [s as any] } })
  for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); setFinderOverride(null) })
const api = (p: string, body: unknown) => new Promise<{ status: number; json: any }>((ok, no) => {
  const data = JSON.stringify(body)
  const req = http.request({ port, host: '127.0.0.1', method: 'POST', path: p, headers: { host: HOST, origin: `http://${HOST}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...FAKE_HEADERS } }, (res) => { let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => ok({ status: res.statusCode ?? 0, json: s ? JSON.parse(s) : {} })) })
  req.on('error', no); req.end(data)
})
const concept = { title: 'Introduction to Variables', term: 'variable', oneLine: 'A letter that stands for a number that can change.' }
const course = { courseTitle: 'Class 7 Algebra', subject: 'Algebra', field: 'Mathematics', level: 'Class 7' }
const hit = (url: string) => ({ title: 'Variable (mathematics)', url, snippet: 'In mathematics, a variable is a symbol that represents a number or quantity that can change. In algebra a variable is a letter such as x used in an expression or equation.' })

describe('source tiers on the web side', () => {
  it('saver mode keeps a trusted hit and drops an untrusted one (deny rules are tested in tiers.test.ts: the shipped list is empty)', async () => {
    const r = await keepWebHits([hit('https://spam.example.net/a'), hit('https://www.nic.gov.in/v')], concept, course, async () => ({ quality: 'ok' }), true)
    expect(r.map((h) => new URL(h.url).hostname)).toEqual(['www.nic.gov.in'])
  })
  it('counts .gov.in as trusted and an unknown host as not', () => {
    expect(isTrustedUrl('https://x.gov.in/a')).toBe(true)
    for (const u of ['https://x.gov.au/a', 'https://x.edu.br/a', 'https://wikipedia.org/a', 'https://en.wikipedia.org/a', 'https://x.mit.edu/a', 'https://x.ac.il/a']) expect(isTrustedUrl(u)).toBe(true)
    expect(isTrustedUrl('https://some-blog.example.org/a')).toBe(false)
  })
  it('/read refuses a denied host with a plain reason', async () => {
    const r = await api('/read', { url: 'https://spam.example.net/page' })
    expect(r.status).toBe(400)
    expect(r.json.code).toBe('DENIED')
    expect(r.json.error).toBe('That site is not used as a source.')
  })
  it('a lesson returns sources that carry a tier and badge', async () => {
    const r = await api('/concept', { intent: { level: 'x', stage: 'undergrad', subject: 'S', region: 'general', topic: 't', goal: 'g' }, title: 'Rates and change', concept: { id: 'c1', title: 'Rates and change', term: 'rates', oneLine: 'How a rate changes a total' }, earlier: [], rungs: [0], localExtracts: [{ file: 'book.pdf', page: 3, text: 'Own book says a larger rate gives a larger change in the amount over time.' }] })
    expect(r.status).toBe(200)
    expect(r.json.sources.length).toBeGreaterThan(1)
    for (const s of r.json.sources) { expect(typeof s.tier).toBe('number'); expect(typeof s.badge).toBe('string') }
    expect(r.json.sources[0]).toMatchObject({ provider: 'your files', tier: 1, badge: 'your file' })
  })
})
