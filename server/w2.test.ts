// W2: real sources in lessons. Fixtures and mocks only: no network.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
process.env.LEARNOS_IP_RATE = '100000'
process.env.LEARNOS_USER_CAP = '100000'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-w2-')), 'keys.json')
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-w2d-'))
process.env.LEARNOS_DATA_DIR = dataDir
vi.mock('./sources.ts', async (orig) => ({ ...(await orig<typeof import('./sources.ts')>()), findRelevantSources: async () => ({ topics: [], papers: [], problems: [] }) }))
const { handleApi, resetModelCache } = await import('./api.ts')
const { createFakeAI, FAKE_HEADERS } = await import('./fakeai.ts')
const { setFinderOverride, localSources, mergeSources } = await import('./grounding.ts')
const { sealConcept } = await import('./seal.ts')
const { runMatch } = await import('./matchroute.ts')
const { createLimiter } = await import('./find/limiter.ts')
const { UA, createCache } = await import('./find/cache.ts')
const { saveSnapshot, backupDir } = await import('./datafile.ts')
const { PROMPT_VERSION, CONCEPT_CORE } = await import('./prompts.ts')

const EXTRACT = 'A larger rate leads to a larger change, because the amount that changes each second adds up. A larger amount leads to a larger total over time.'
const src = (over: Record<string, unknown> = {}) => ({ id: 'S1', key: 'openalex:W1', provider: 'openalex', kind: 'textbook', title: 'Rates and change', authors: ['A. Author'], url: 'https://example.org/rates', licence: { code: 'CC BY' }, extract: EXTRACT, score: 0.9, fetched: '2026-12-12', ...over }) as any
const HOST = 'localhost:5173'
let srv: http.Server, gsrv: http.Server, port = 0, gport = 0
let fake: ReturnType<typeof createFakeAI>
const listen = (o: object) => new Promise<http.Server>((ok) => { const s = http.createServer((q, r) => { void handleApi(q, r, { allowed: [HOST], ...o } as any) }); s.listen(0, '127.0.0.1', () => ok(s)) })
beforeAll(async () => { srv = await listen({ hosted: true }); port = (srv.address() as AddressInfo).port; gsrv = await listen({ hosted: false, role: 'guest', lan: true, guests: true }); gport = (gsrv.address() as AddressInfo).port })
afterAll(() => { srv.close(); gsrv.close() })
beforeEach(() => {
  fake = createFakeAI()
  vi.stubGlobal('fetch', ((url: any, init: any) => fake.fetch(String(url), init)) as typeof fetch)
  resetModelCache()
  setFinderOverride({ cache: null, limiter: createLimiter(), budgetMs: 1500, fetchJson: async () => { throw new Error('offline') }, fetchText: async () => { throw new Error('offline') }, adapters: { openalex: async () => [src()] } })
  for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); setFinderOverride(null) })
const api = (p: number, path: string, body: unknown, headers: Record<string, string> = FAKE_HEADERS) => new Promise<{ status: number; json: any }>((ok, no) => {
  const data = JSON.stringify(body)
  const req = http.request({ port: p, host: '127.0.0.1', method: 'POST', path, headers: { host: HOST, origin: `http://${HOST}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers } }, (res) => { let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => ok({ status: res.statusCode ?? 0, json: s ? JSON.parse(s) : {} })) })
  req.on('error', no); req.end(data)
})
const LESSON = { intent: { level: 'x', stage: 'undergrad', subject: 'S', region: 'general', topic: 't', goal: 'g' }, title: 'Rates and change', concept: { id: 'c1', title: 'Rates and change', term: 'rates', oneLine: 'How a rate changes a total' }, earlier: [], rungs: [0] }
const EXPL = '**Rate** A larger rate leads to a larger change, because the amount that changes each second adds up. [S1]\n\n**Total** A larger amount leads to a larger total over time. [S1,S99]\n\n**Unrelated** Whales sing songs across the ocean basin every winter season. [S1]'
const withText = (json: any) => ({ ...json, rungs: json.rungs.map((r: any) => ({ ...r, explanation: EXPL + '\n\n' + r.explanation })) })

describe('concept route with sources', () => {
  it('sends SOURCES with [S1] ids; drops [S99]; strips markers; keeps only supported writer cites', async () => {
    fake.tweak = (kind, json) => (kind === 'concept' ? withText(json) : json)
    const r = await api(port, '/concept', LESSON)
    expect(r.status).toBe(200)
    const u = fake.calls.filter((c) => c.kind === 'concept').map((c) => c.user).join('\n')
    expect(u).toMatch(/<<<SOURCES[\s\S]*\[S1\] \(textbook, CC BY/)
    expect(u.length).toBeGreaterThan(0)
    const text = JSON.stringify(r.json.rungs)
    expect(text).not.toMatch(/\[S\d+/)
    expect(r.json.sources.map((s: any) => s.id)).toEqual(['S1'])
    const cites = r.json.cites as any[]
    expect(cites.find((c) => c.part === 'r0.e0')).toMatchObject({ ids: ['S1'], how: 'writer' })
    expect(cites.find((c) => c.part === 'r0.e1')).toMatchObject({ ids: ['S1'] }) // S99 gone, S1 kept
    expect(cites.some((c) => c.part === 'r0.e2')).toBe(false) // [S1] on an unrelated part: demoted
    expect(r.json.grounded.parts).toBeGreaterThanOrEqual(3)
    expect(r.json.grounded.cited).toBe(2)
  })
  it('local extracts become fenced "your files" sources, at most 2, 700 characters', async () => {
    const big = 'x'.repeat(2000) + ' words'
    const s = localSources([{ file: 'book.pdf', page: 3, text: big }, { file: 'b.pdf', page: 1, text: 'short but long enough text here' }, { file: 'c.pdf', text: 'third one is dropped from the list' }])
    expect(s).toHaveLength(2)
    expect(s[0].extract!.length).toBeLessThanOrEqual(600)
    expect(s[0]).toMatchObject({ provider: 'your files', kind: 'textbook' })
    const m = mergeSources({ local: s, finder: [src({ id: '' }), src({ id: '', url: 'https://example.org/2', score: 0.8 })], wiki: [], saver: true })
    expect(m).toHaveLength(3)
    expect(m.map((x) => x.id)).toEqual(['S1', 'S2', 'S3'])
    fake.tweak = undefined as any
    const r = await api(port, '/concept', { ...LESSON, localExtracts: [{ file: 'book.pdf', page: 3, text: 'Own book says a larger rate gives a larger change in the amount over time.' }] })
    const u = fake.calls.filter((c) => c.kind === 'concept').map((c) => c.user).join('\n')
    expect(u).toContain('book.pdf')
    expect(r.json.sources[0].provider).toBe('your files')
  })
})

describe('seal', () => {
  it('COPIES_SOURCE when 8 words in a row come from an extract; markers do not hide it', () => {
    const lesson = { rungs: [{ rung: 0, explanation: 'Note that a larger rate leads to a larger change, because the amount that changes each second adds up [S1].', items: [] }] }
    const out = sealConcept(lesson, undefined, '', { sources: [src()] })
    expect(out.defects.some((d: any) => d.code === 'COPIES_SOURCE' && d.rung === 0 && d.idx === 0)).toBe(true)
    expect(out.rungs[0].explanation).not.toContain('[S1]')
  })
  it('no copy, no defect', () => {
    const out = sealConcept({ rungs: [{ rung: 0, explanation: 'Think of filling a bath: the faster the tap runs, the sooner the water rises.', items: [] }] }, undefined, '', { sources: [src()] })
    expect(out.defects.some((d: any) => d.code === 'COPIES_SOURCE')).toBe(false)
  })
})

describe('/api/match', () => {
  const parts = [{ part: 'r0.e0', text: 'A larger rate gives a larger change because the amount that changes each second adds up over time.' }, { part: 'r0.e1', text: 'Whales sing across the ocean every winter.' }]
  const fence = (t: string) => t
  it('matches a part, leaves the unrelated one unmatched', async () => {
    const r = await runMatch({ parts, sources: [src()], fence, system: 's', maxRounds: 1 })
    expect(r.cites.map((c) => c.part)).toEqual(['r0.e0'])
    expect(r.cites[0].how).toBe('matched')
    expect(r.grounded).toEqual({ parts: 2, cited: 1 })
  })
  it('rejects a judge quote that is not in the extract; accepts a real one', async () => {
    const bad = await runMatch({ parts, sources: [src()], fence, system: 's', maxRounds: 1, ask: async () => ({ results: [{ part: 'r0.e0', id: 'S1', quote: 'this sentence was invented by the judge' }] }) })
    expect(bad.cites).toHaveLength(0)
    const good = await runMatch({ parts, sources: [src()], fence, system: 's', maxRounds: 1, ask: async () => ({ results: [{ part: 'r0.e0', id: 'S1', quote: 'a larger rate leads to a larger change' }] }) })
    expect(good.cites[0]).toMatchObject({ part: 'r0.e0', ids: ['S1'], quote: 'a larger rate leads to a larger change' })
  })
  it('one finder round per rung, at most 3; new sources get new ids', async () => {
    const findMore = vi.fn(async () => [src({ id: 'S1', key: 'x:2', url: 'https://example.org/other', extract: 'Whales sing across the ocean basin every winter season and the songs carry far.' })])
    const many = ['r0', 'r1', 'r2', 'r3'].map((r) => ({ part: `${r}.e0`, text: 'Whales sing across the ocean basin every winter season.' }))
    const r = await runMatch({ parts: many, sources: [], fence, system: 's', maxRounds: 3, findMore })
    expect(findMore.mock.calls.length).toBeLessThanOrEqual(3)
    expect(r.sources.some((s) => s.id === 'S1')).toBe(true)
  })
  it('route: hosted and guest are allowed like the lesson; bad input is clipped', async () => {
    const body = { parts, sources: [src()], concept: { title: 'Rates' }, intent: {}, title: 'T' }
    const h = await api(port, '/match', body)
    expect(h.status).toBe(200)
    expect(h.json.cites[0].part).toBe('r0.e0')
    const g = await api(gport, '/match', body)
    expect(g.status).toBe(200)
    expect((await api(gport, '/keys', {})).status).toBe(403) // the owner-only list still holds
    const junk = await api(port, '/match', { parts: [{ part: 'bad', text: 'x' }], sources: [{ id: 'nope' }] })
    expect(junk.json.cites).toEqual([])
  })
})

describe('privacy and storage', () => {
  it('fixed client name with no personal data', () => {
    expect(UA).toMatch(/^learnos \(\+https:\/\/github\.com\/mettanaveen\/learnos\)$/)
    expect(fs.readFileSync(path.join(__dirname, 'sources.ts'), 'utf8')).not.toContain('learnos-dev')
    expect(fs.readFileSync(path.join(__dirname, 'grounding.ts'), 'utf8')).toContain("'user-agent': UA")
  })
  it('the finder cache lives under data/cache and never enters a snapshot or its backups', () => {
    const c = createCache()
    c.set('k', [{ secret: 'CACHE-MARKER' }])
    expect(c.dir.startsWith(path.join(dataDir, 'cache'))).toBe(true)
    const snap = { app: 'learnos', schema: 1, tables: { x: [] } }
    saveSnapshot(snap, { backupGapMs: 0 }); saveSnapshot(snap, { backupGapMs: 0 })
    for (const n of fs.readdirSync(backupDir())) { expect(n).toMatch(/^learnos-data-.*\.json$/); expect(fs.readFileSync(path.join(backupDir(), n), 'utf8')).not.toContain('CACHE-MARKER') }
    expect(fs.readFileSync(path.join(dataDir, 'learnos-data.json'), 'utf8')).not.toContain('CACHE-MARKER')
  })
  it('p19 rule is in the core prompt', () => {
    expect(PROMPT_VERSION).toBe('p23')
    expect(CONCEPT_CORE).toContain('SOURCES items carry ids [S1]')
    expect(CONCEPT_CORE).toContain('never invent an id')
  })
})
