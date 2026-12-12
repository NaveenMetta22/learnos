// W1: writer/worker routing, no hardcoded model names, caps, gap repair, outline shape, fenced concept text.
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
process.env.LEARNOS_IP_RATE = '100000'
process.env.LEARNOS_USER_CAP = '100000'
const { handleApi, geminiChain, GEMINI_LAST_RESORT, providerFor, outlineProblem, conceptUser, resetModelCache } = await import('./api.ts')
const { createFakeAI, FAKE_KEY } = await import('./fakeai.ts')
const { sealConcept } = await import('./seal.ts')
const { repairLesson, gapDefects, applyPatches } = await import('./repair.ts')
const { CAPS } = await import('./schemas.ts')

const HOST = 'localhost:5173'
const NV = 'nvapi-FAKEKEY0123456789abcdefQA'
let srv: http.Server, port = 0
let fake: ReturnType<typeof createFakeAI>
const hits: string[] = []
beforeAll(async () => { srv = http.createServer((q, r) => { void handleApi(q, r, { hosted: true, allowed: [HOST] }) }); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); port = (srv.address() as AddressInfo).port })
afterAll(() => { srv.close() })
beforeEach(() => {
  fake = createFakeAI(); hits.length = 0
  vi.stubGlobal('fetch', ((url: any, init: any) => { const u = String(url); hits.push(/nvidia/.test(u) ? 'nvidia' : /openrouter/.test(u) ? 'openrouter' : 'other'); return fake.fetch(u.replace('integrate.api.nvidia.com/v1', 'openrouter.ai/api/v1'), init) }) as typeof fetch)
  resetModelCache()
  for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
const api = (path: string, body: unknown, headers: Record<string, string>) => new Promise<{ status: number; json: any }>((ok, no) => {
  const data = JSON.stringify(body)
  const req = http.request({ port, host: '127.0.0.1', method: 'POST', path, headers: { host: HOST, origin: `http://${HOST}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers } }, (r) => { let t = ''; r.on('data', (c) => (t += c)); r.on('end', () => { let j: any = null; try { j = JSON.parse(t) } catch { /* null */ } ok({ status: r.statusCode ?? 0, json: j }) }) })
  req.on('error', no); req.end(data)
})
const BOTH = { 'x-learnos-openrouter': FAKE_KEY, 'x-learnos-openrouter-model': 'fake/a-free', 'x-learnos-nvidia': NV, 'x-learnos-nvidia-model': 'nvidia/fake-model' }

describe('writer / worker provider setting', () => {
  it('providerFor: default unchanged; writer for lessons; worker for cheap kinds; a provider with no key is ignored', () => {
    const env = { OPENROUTER_API_KEY: 'k'.repeat(20), OPENROUTER_MODEL: 'a/b', NVIDIA_API_KEY: 'n'.repeat(20) }
    expect(providerFor(env, 'concept')).toBe('openrouter')
    expect(providerFor({ ...env, LEARNOS_WRITER_PROVIDER: 'nvidia' }, 'concept')).toBe('nvidia')
    expect(providerFor({ ...env, LEARNOS_WRITER_PROVIDER: 'nvidia' }, 'check')).toBe('openrouter')
    expect(providerFor({ ...env, LEARNOS_WORKER_PROVIDER: 'nvidia' }, 'judge')).toBe('nvidia')
    expect(providerFor({ ...env, LEARNOS_WORKER_PROVIDER: 'nvidia' }, 'outline')).toBe('openrouter')
    expect(providerFor({ ...env, LEARNOS_WRITER_PROVIDER: 'gemini' }, 'concept')).toBe('openrouter') // no Gemini key
  })
  it('through the API: writer goes to the writer provider, the check goes to the other', async () => {
    await api('/outline', { query: 'Algebra basics' }, BOTH)
    expect(new Set(hits)).toEqual(new Set(['openrouter'])) // default: today's behaviour
    hits.length = 0
    const h = { ...BOTH, 'x-learnos-writer-provider': 'nvidia' }
    await api('/outline', { query: 'Algebra basics' }, h)
    expect(new Set(hits)).toEqual(new Set(['nvidia']))
    hits.length = 0
    await api('/check', { question: 'q', referenceAnswer: 'r', learnerAnswer: 'a' }, h)
    expect(new Set(hits)).toEqual(new Set(['openrouter']))
  })
})

describe('no hardcoded model names', () => {
  it('with a model list, names come from it', () => {
    const c = geminiChain({}, 'fast', ['gemini-9-flash', 'gemini-9-flash-lite', 'gemini-9-pro', 'gemma-3-27b-it'])
    expect(c.slice(0, 3)).toEqual(['gemini-9-flash-lite', 'gemini-9-flash', 'gemini-9-pro'])
    expect(c).not.toContain(GEMINI_LAST_RESORT)
  })
  it('with no list and no learner model, only the last resort; a learner model replaces it', () => {
    expect(geminiChain({}, 'fast', [])).toEqual([GEMINI_LAST_RESORT])
    expect(geminiChain({ GEMINI_MODEL: 'my-model' }, 'fast', [])).toEqual(['my-model'])
  })
})

describe('caps in code', () => {
  const item = (i: number) => ({ id: `i${i}`, kind: 'core', type: 'text', prompt: `Question number ${i} about rates?`, referenceAnswer: 'a rate is a change per unit' })
  it('items per rung and total are capped; a rung with no items is flagged', () => {
    const r = sealConcept({ title: 'T', rungs: [{ rung: 0, explanation: 'x', items: Array.from({ length: 500 }, (_, i) => item(i)) }, { rung: 1, explanation: 'y' }] })
    expect(r.rungs[0].items.length).toBeLessThanOrEqual(CAPS.itemsPerRung)
    expect(r.defects.some((d: any) => d.code === 'TOO_FEW_ITEMS' && d.rung === 1)).toBe(true)
  })
  it('an mcq with more than 6 options is dropped', () => {
    const r = sealConcept({ title: 'T', rungs: [{ rung: 0, explanation: 'x', items: [{ id: 'm', kind: 'core', type: 'mcq', prompt: 'Pick one of many?', options: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7'], correctIndex: 0, referenceAnswer: 'a1' }] }] })
    expect(r.rungs[0].items.length).toBe(0)
  })
})

describe('outline shape', () => {
  it('flags wrong types and empty plans, accepts a clarifying question', () => {
    expect(outlineProblem({ ok: true, title: 7, concepts: [{ title: 'a' }] })).toMatch(/title/)
    expect(outlineProblem({ ok: true, concepts: 'x' })).toMatch(/concepts/)
    expect(outlineProblem({ ok: true, concepts: [] })).toMatch(/empty/)
    expect(outlineProblem({ ok: true, title: 'T', concepts: [{ id: 'c1', title: 'a' }] })).toBe('')
    expect(outlineProblem({ ok: false, clarify: 'Which level?' })).toBe('')
  })
  it('through the API: bad twice is a 502 BAD_SHAPE after one retry; bad once then good is a 200', async () => {
    fake.rule = () => 'wrongTypes'
    const r = await api('/outline', { query: 'Algebra basics' }, BOTH)
    expect(r.status).toBe(502); expect(r.json.code).toBe('BAD_SHAPE'); expect(fake.calls.length).toBe(2)
    fake.rule = undefined; fake.script = ['missingRungs']
    expect((await api('/outline', { query: 'Algebra basics' }, BOTH)).status).toBe(200)
  })
})

describe('concept text is fenced', () => {
  it('title, oneLine, term and course text sit inside fences; controls stay plain', () => {
    const u = conceptUser({ course: { course: 'EVIL title' }, learned: '', concept: { concept: { title: 'EVIL concept', oneLine: 'EVIL line' }, rungsRequested: [0, 1] }, sources: '', asked: { alreadyAsked: [] }, taught: '', weak: '' })
    const spans = [...u.matchAll(/<<<([A-Z]+)\n([\s\S]*?)\n\1>>>/g)].map((m) => m[0])
    for (const w of ['EVIL title', 'EVIL concept', 'EVIL line']) expect(spans.some((s) => s.includes(w))).toBe(true)
    expect(spans.some((s) => s.includes('rungsRequested'))).toBe(false)
  })
})

describe('completeness gaps ride in the one repair call', () => {
  const raw = () => ({ title: 'T', rungs: [{ rung: 4, label: 'L', explanation: 'word '.repeat(80), terms: [], practical: { latex: 'F = m a', symbols: [], why: '', derivation: [], factors: [] }, items: [{ id: 'i1', kind: 'core', type: 'text', prompt: 'p', referenceAnswer: 'r' }] }] })
  it('a missing derivation and assumptions give GAP defects and one targeted repair, teaching never shorter', async () => {
    const sealed = { rungs: raw().rungs.map((r) => ({ ...r })), defects: [] }
    expect(gapDefects(sealed).map((d) => d.ref)).toEqual(expect.arrayContaining(['no-derivation', 'no-assumptions']))
    let calls = 0, seen = ''
    const res = await repairLesson(raw(), sealed, {
      ask: async (_s, user) => { calls++; seen = user; return { patches: [{ op: 'addPractical', rung: 4, derivation: ['$F = m a$ from Newton'], assumptions: ['Assumes: constant mass'] }] } },
      seal: (x) => ({ rungs: x.rungs.map((r: any) => ({ ...r })), defects: [] }), fence: (t) => t, saver: false,
    })
    expect(calls).toBe(1); expect(seen).toContain('GAP'); expect(res.ok).toBe(true)
    expect(res.raw.rungs[0].practical.derivation.length).toBe(1)
    expect(res.raw.rungs[0].explanation.length).toBeGreaterThanOrEqual(raw().rungs[0].explanation.length)
    expect(gapDefects(res.sealed).map((d) => d.ref)).toEqual(['no-example']) // the two filled gaps are gone
  })
  it('addPractical never replaces what is there', () => {
    const base = raw(); base.rungs[0].practical.derivation = ['kept'] as any
    const { raw: out } = applyPatches(base, [{ op: 'addPractical', rung: 4, derivation: ['new'], assumptions: ['a'] }])
    expect(out.rungs[0].practical.derivation).toEqual(['kept']); expect(out.rungs[0].practical.assumptions).toEqual(['a'])
  })
})
