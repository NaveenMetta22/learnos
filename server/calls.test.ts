import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-p3-')), 'keys.json')
const { handleApi, conceptUser, fence } = await import('./api.ts')
const { applyPatches, repairLesson, REPAIR_OUT_CAP, teachingSize } = await import('./repair.ts')
const { SCHEMAS, resetRefused, openrouterFormat, geminiSchemaFields } = await import('./schemas.ts')
const { recordUsage, resetTokens } = await import('./tokens.ts')
const { whoHash } = await import('./limits.ts')
const { statsToday, keyHashOf } = await import('./tier.ts')

const KEY = 'AIzaSyTESTKEY0123456789abcdefg'
const realFetch = globalThis.fetch
let srv: http.Server, port = 0
const post = (p: string, body: unknown, headers: Record<string, string> = {}) =>
  new Promise<{ status: number; json: any }>((ok, no) => {
    const b = JSON.stringify(body)
    const req = http.request({ port, host: '127.0.0.1', method: 'POST', path: p, headers: { host: 'learn.example.com', origin: 'https://learn.example.com', 'content-type': 'application/json', 'content-length': Buffer.byteLength(b), 'x-learnos-gemini': KEY, ...headers } }, (r) => {
      let t = ''
      r.on('data', (c) => (t += c))
      r.on('end', () => { let json: any; try { json = JSON.parse(t) } catch { json = t } ok({ status: r.statusCode ?? 0, json }) })
    })
    req.on('error', no)
    req.end(b)
  })
let bodies: any[] = []
const gemini = (answer: (body: any, n: number) => { status: number; text: string }) => {
  bodies = []
  globalThis.fetch = vi.fn(async (url: any, init: any) => {
    if (!String(url).includes(':generateContent')) return new Response('{}', { status: 500 })
    const body = JSON.parse(init.body); bodies.push(body)
    const a = answer(body, bodies.length)
    return new Response(a.text, { status: a.status })
  }) as any
}
const reply = (obj: unknown) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, cachedContentTokenCount: 4 } }) })

beforeAll(async () => {
  srv = http.createServer((q, r) => { void handleApi(q, r, { hosted: true, allowed: ['learn.example.com'] }) })
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()))
  port = (srv.address() as AddressInfo).port
})
afterAll(() => { srv.close(); globalThis.fetch = realFetch })
beforeEach(() => { resetRefused(); resetTokens() })

describe('schemas', () => {
  it('Gemini gets responseJsonSchema; a schema 400 falls back to JSON mode and is remembered', async () => {
    gemini((b, n) => (n === 1 ? { status: 400, text: '{"error":{"message":"Invalid JSON payload: responseJsonSchema is not supported"}}' } : reply({ verdict: 'correct', met: [], feedback: 'ok' })))
    const r = await post('/check', { question: 'q?', referenceAnswer: 'a', learnerAnswer: 'a' })
    expect(r.status).toBe(200)
    expect(bodies[0].generationConfig.responseJsonSchema).toEqual(SCHEMAS.check.schema)
    expect(bodies[0].generationConfig.responseMimeType).toBe('application/json')
    expect(bodies[1].generationConfig.responseJsonSchema).toBeUndefined()
    expect(bodies[1].generationConfig.responseMimeType).toBe('application/json')
    await post('/check', { question: 'q?', referenceAnswer: 'a', learnerAnswer: 'b' })
    expect(bodies[2].generationConfig.responseJsonSchema).toBeUndefined() // remembered for the session
  })
  it('OpenRouter format helper and flat schemas', () => {
    expect(openrouterFormat(SCHEMAS.check)).toEqual({ type: 'json_schema', json_schema: { name: 'check', strict: true, schema: SCHEMAS.check.schema } })
    expect(geminiSchemaFields(SCHEMAS.repair).responseJsonSchema).toBe(SCHEMAS.repair.schema)
    for (const k of ['outline', 'check', 'more', 'compare', 'repair'] as const) expect(JSON.stringify(SCHEMAS[k].schema).length).toBeLessThan(2500)
  })
})

describe('cost cap', () => {
  it('COST_CAP answers 429 with its code before any model call', async () => {
    recordUsage(whoHash(KEY), 'gemini', 'x', 'gemini-2.5-pro', { usageMetadata: { promptTokenCount: 5_000_000, candidatesTokenCount: 5_000_000 } })
    gemini(() => reply({ verdict: 'correct', met: [], feedback: 'ok' }))
    const r = await post('/check', { question: 'q?', referenceAnswer: 'a', learnerAnswer: 'a' }, { 'x-learnos-cost-cap': '0.01', 'x-learnos-token-limit': '0' })
    expect(r.status).toBe(429)
    expect(r.json.code).toBe('COST_CAP')
    expect(r.json.error).toMatch(/cap/i)
    expect(bodies.length).toBe(0)
  })
})

describe('payload order', () => {
  it('two concepts of one course: same system prompt and same course-prefix bytes', async () => {
    gemini(() => reply({ rungs: [] }))
    const c = (title: string) => ({ title: 'Physics 9', intent: { subject: 'Physics', level: 'Class 9' }, earlier: ['Motion'], concept: { title, term: title, oneLine: 'x' }, rungs: [0] })
    await post('/concept', c('Speed'))
    await post('/concept', c('Force'))
    const [a, b] = bodies.filter((x) => x.systemInstruction)
    expect(a.systemInstruction.parts[0].text).toBe(b.systemInstruction.parts[0].text)
    const ua = a.contents[0].parts[0].text as string, ub = b.contents[0].parts[0].text as string
    const prefix = ua.slice(0, ua.indexOf('"earlierConcepts"'))
    expect(prefix.length).toBeGreaterThan(20)
    const cut = ua.indexOf('\n{"concept"')
    expect(cut).toBeGreaterThan(0)
    expect(ub.startsWith(ua.slice(0, cut))).toBe(true)
  })
  it('volatile parts come last', () => {
    const u = conceptUser({ course: { intent: 1, course: 'c', earlierConcepts: [] }, learned: '\n<<<LEARNED x LEARNED>>>', concept: { concept: { t: 1 }, rungsRequested: [0] }, sources: '\n<<<SOURCES s SOURCES>>>', asked: { alreadyAsked: ['q'] }, variation: { instruction: 'v' }, taught: '\n<<<TAUGHT t TAUGHT>>>', weak: '\n<<<LEARNER w LEARNER>>>', retry: 'again' })
    const at = (s: string) => u.indexOf(s)
    expect(at('"course"')).toBeLessThan(at('LEARNED'))
    expect(at('LEARNED')).toBeLessThan(at('"concept"'))
    expect(at('"concept"')).toBeLessThan(at('SOURCES'))
    expect(at('SOURCES')).toBeLessThan(at('alreadyAsked'))
    expect(at('alreadyAsked')).toBeLessThan(at('variation'))
    expect(at('variation')).toBeLessThan(at('retryNote'))
    expect(at('retryNote')).toBeLessThan(at('LEARNER'))
  })
})

describe('repair', () => {
  const item = (id: string) => ({ id, kind: 'core', type: 'text', prompt: 'p' + id, referenceAnswer: 'r' })
  const raw = () => ({ title: 'T', rungs: [{ rung: 1, label: 'L', explanation: 'x'.repeat(2000), terms: [{ term: 'a', plain: 'b' }], items: [item('i1')] }] })
  const sealer = (need = 2) => (r: any) => ({ ...r, defects: r.rungs.filter((x: any) => x.items.length < need).map((x: any) => ({ code: 'TOO_FEW_ITEMS', rung: x.rung, have: x.items.length, need })) })
  const patch = (n: number) => ({ patches: [{ op: 'addItems', rung: 1, items: Array.from({ length: n }, (_, i) => item('n' + Math.random() + i)) }, { op: 'addTeachingPart', rung: 1, part: 'More teaching.' }] })

  it('one repair call, output cap 4096, teaching never shorter', async () => {
    const seal = sealer(), r0 = raw(), sealed = seal(r0)
    const ask = vi.fn(async (_s: string, user: string, o: { cap: number }) => { expect(user.length).toBeLessThan(14001); expect(user).toContain('<<<LESSON'); return patch(2) })
    const res = await repairLesson(r0, sealed, { ask, seal, fence, saver: false })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0][2].cap).toBe(REPAIR_OUT_CAP)
    expect(REPAIR_OUT_CAP).toBe(4096)
    expect(res.ok).toBe(true)
    expect(res.remaining).toEqual([])
    expect(teachingSize(res.raw)).toBeGreaterThanOrEqual(teachingSize(r0))
    expect(res.raw.rungs[0].explanation.length).toBeGreaterThan(2000)
  })
  it('patches cannot shorten teaching (no op touches it but adds)', () => {
    const r0 = raw()
    const { raw: after } = applyPatches(r0, [{ op: 'replaceItem', rung: 1, itemId: 'i1', item: item('zz') }, { op: 'addTeachingPart', rung: 1, part: 'y' }])
    expect(after.rungs[0].explanation.length).toBeGreaterThanOrEqual(r0.rungs[0].explanation.length)
    expect(r0.rungs[0].items[0].id).toBe('i1') // the input is untouched
  })
  it('saver mode skips the second repair; otherwise a second one runs when under half were fixed', async () => {
    const mk = () => { const r = raw(); r.rungs.push({ rung: 2, label: 'M', explanation: 'y', terms: [], items: [item('j1')] }); return r }
    const seal = sealer(), partial = { patches: [{ op: 'addItems', rung: 1, items: [item('k1')] }] }
    for (const saver of [true, false]) {
      const r0 = mk(), ask = vi.fn(async () => partial)
      await repairLesson(r0, seal(r0), { ask, seal, fence, saver })
      // 2 defects, 1 fixed = exactly half: no second call in either mode
      expect(ask).toHaveBeenCalledTimes(1)
    }
    const r1 = mk(); r1.rungs.push({ rung: 3, label: 'N', explanation: 'z', terms: [], items: [item('m1')] })
    const none = { patches: [{ op: 'addTeachingPart', rung: 1, part: 'plus' }] } // fixes nothing (3 open)
    const askA = vi.fn(async () => none)
    await repairLesson(r1, seal(r1), { ask: askA, seal, fence, saver: false })
    expect(askA).toHaveBeenCalledTimes(2)
    const askB = vi.fn(async () => none)
    await repairLesson(r1, seal(r1), { ask: askB, seal, fence, saver: true })
    expect(askB).toHaveBeenCalledTimes(1)
    const askC = vi.fn(async () => none)
    await repairLesson(r1, seal(r1), { ask: askC, seal, fence, saver: false, nearCap: () => true })
    expect(askC).toHaveBeenCalledTimes(1)
  })
  it('a failing repair reports ok=false so retryThin takes over', async () => {
    const r0 = raw(), seal = sealer()
    const res = await repairLesson(r0, seal(r0), { ask: async () => { throw new Error('x') }, seal, fence, saver: false })
    expect(res.ok).toBe(false)
  })
})

describe('tier observation', () => {
  it('a success is credited to the key that answered, not the first one', async () => {
    const K1 = 'AIzaSyFIRSTKEY0123456789abcdefg', K2 = 'AIzaSySECONDKEY012345678abcdefg'
    bodies = []
    globalThis.fetch = vi.fn(async (url: any, init: any) => {
      if (!String(url).includes(':generateContent')) return new Response('{}', { status: 500 })
      bodies.push(1)
      return init.headers['x-goog-api-key'] === K1 ? new Response('{"error":{"message":"quota"}}', { status: 429 }) : new Response(reply({ verdict: 'correct', met: [], feedback: 'ok' }).text, { status: 200 })
    }) as any
    const before = statsToday('gemini', keyHashOf('gemini', K2)).calls
    const r = await post('/check', { question: 'q?', referenceAnswer: 'a', learnerAnswer: 'a' }, { 'x-learnos-gemini': `${K1},${K2}` })
    expect(r.status).toBe(200)
    expect(statsToday('gemini', keyHashOf('gemini', K2)).calls).toBeGreaterThan(before)
    expect(statsToday('gemini', keyHashOf('gemini', K1)).q429).toBeGreaterThan(0)
  })
})
