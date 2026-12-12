// Bad-AI-output collection (QA-2). Each entry in server/fixtures/bad/*.json is one realistic way a model reply goes wrong.
// The reply goes through the real route (request -> handleApi -> seal) with the same bad reply on EVERY provider call (worst case: retries don't help).
// Assertions are safety invariants only: a clean error or a valid, safe result; never a crash, a leaked key, a broken lock graph or live markup.
// An entry listed in KNOWN (below) is something the app gets wrong today: it runs as it.fails so the suite stays green and the bug stays visible.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
process.env.LEARNOS_IP_RATE = '100000'
process.env.LEARNOS_USER_CAP = '100000'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-bad-')), 'keys.json')
const { handleApi, resetModelCache } = await import('./api.ts')
const { peekKey } = await import('./seal.ts')
const { FAKE_HEADERS, FAKE_KEY, goodReply } = await import('./fakeai.ts')

type Entry = { id: string; why: string; routes?: string[]; set?: Record<string, unknown>; setRoot?: Record<string, unknown>; del?: string[]; rawSwap?: [string, string]; lastBrace?: boolean; wrap?: [string, string]; raw?: string; cut?: number; finish?: string; expect?: 'ok' }
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'bad')
const load = (f: string): Entry[] => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
const OUTLINE = load('outline.json'), LESSON = load('lesson.json'), FORMAT = load('format.json')

/** Fill the size markers used in fixtures so the JSON files stay small. */
const expand = (v: unknown): unknown => {
  if (typeof v !== 'string') return v
  const long = /^@@LONG(\d+)$/.exec(v); if (long) return 'x'.repeat(Number(long[1]))
  const deep = /^@@DEEP(\d+)$/.exec(v); if (deep) { let o: any = 1; for (let i = 0; i < Number(deep[1]); i++) o = { a: o }; return o }
  return v
}
const setPath = (o: any, p: string, v: unknown) => { const ks = p.split('.'); let c = o; for (const k of ks.slice(0, -1)) c = c?.[k]; if (c && typeof c === 'object') c[ks.at(-1)!] = expand(v) }
const delPath = (o: any, p: string) => { const ks = p.split('.'); let c = o; for (const k of ks.slice(0, -1)) c = c?.[k]; if (c && typeof c === 'object') delete c[ks.at(-1)!] }

/** The model reply text for one provider call: the fake's good reply, broken the way the entry says. */
function badContent(e: Entry, system: string, user: string): { content: string; finish: string } {
  const good = goodReply(system, user)
  const j = structuredClone(good.json)
  for (const [k, v] of Object.entries(e.set ?? {})) setPath(j, k, v)
  for (const [k, v] of Object.entries(e.setRoot ?? {})) j[k] = v
  for (const k of e.del ?? []) delPath(j, k)
  let s = JSON.stringify(j)
  if (e.raw !== undefined) s = e.raw
  if (e.rawSwap) s = e.lastBrace ? s.replace(/}$/, ',}') : s.replace(e.rawSwap[0], e.rawSwap[1])
  if (e.wrap) s = e.wrap[0] + s + e.wrap[1]
  if (e.cut) s = s.slice(0, Math.floor(s.length * e.cut))
  return { content: s, finish: e.finish ?? 'stop' }
}

let current: Entry | null = null
let calls = 0
const fakeFetch = (async (url: any, init: any) => {
  if (!/openrouter\.ai\/api\/v1\/chat\/completions/.test(String(url)) || init?.method !== 'POST') return new Response('offline', { status: 503 })
  const body = JSON.parse(init.body)
  const system = body.messages[0].content as string, user = body.messages[1].content as string
  calls++
  const good = goodReply(system, user)
  // Only the reply the entry targets is broken; the course outline needed before a lesson stays good.
  const target = current && (good.kind === 'outline' ? TARGET === 'outline' : TARGET === 'concept' && good.kind === 'concept')
  const { content, finish } = target ? badContent(current!, system, user) : { content: JSON.stringify(good.json), finish: 'stop' }
  return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }], usage: { prompt_tokens: 10, completion_tokens: 10 } }), { status: 200, headers: { 'content-type': 'application/json' } })
}) as typeof fetch
let TARGET: 'outline' | 'concept' = 'outline'

const HOST = 'localhost:5173'
let srv: http.Server, port = 0
beforeAll(async () => {
  srv = http.createServer((q, r) => { void handleApi(q, r, { hosted: true, allowed: [HOST] }) })
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok))
  port = (srv.address() as AddressInfo).port
})
afterAll(() => { srv.close() })
beforeEach(() => { current = null; calls = 0; vi.stubGlobal('fetch', fakeFetch); resetModelCache(); for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {}) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const api = (p: string, body: unknown) => new Promise<{ status: number; text: string; json: any }>((ok, no) => {
  const data = JSON.stringify(body)
  const req = http.request({ port, host: '127.0.0.1', method: 'POST', path: p, headers: { host: HOST, origin: `http://${HOST}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...FAKE_HEADERS } }, (r) => {
    let t = ''; r.on('data', (c) => (t += c)); r.on('end', () => { let j: any = null; try { j = JSON.parse(t) } catch { /* keep null */ } ok({ status: r.statusCode ?? 0, text: t, json: j }) })
  })
  req.on('error', no); req.end(data)
})

// ---- invariants ----
const HIDDEN = ['correctIndex', 'answerNumber', 'referenceAnswer', 'afterwards', 'optionWhy', 'basedOn']
const keysDeep = (v: any, acc = new Set<string>()): Set<string> => { if (Array.isArray(v)) v.forEach((x) => keysDeep(x, acc)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.add(k); keysDeep(x, acc) } return acc }
const stringsDeep = (v: any, acc: string[] = []): string[] => { if (typeof v === 'string') acc.push(v); else if (Array.isArray(v)) v.forEach((x) => stringsDeep(x, acc)); else if (v && typeof v === 'object') Object.values(v).forEach((x) => stringsDeep(x, acc)); return acc }
const LIVE = /<script|<iframe|<foreignobject|\bon[a-z]+\s*=|javascript:|\\href\b|\\input\b|\\htmlData\b/i
const clean = (r: { status: number; json: any }) => r.status === 200 || (r.status >= 400 && r.status < 600 && typeof r.json?.error === 'string' && typeof r.json?.code === 'string')
const acyclic = (cs: { id: string; prereqs: string[] }[]) => {
  const by = new Map(cs.map((c) => [c.id, c])), st = new Map<string, number>()
  const visit = (id: string): boolean => { if (st.get(id) === 1) return false; if (st.get(id) === 2) return true; st.set(id, 1); for (const p of by.get(id)?.prereqs ?? []) if (!visit(p)) return false; st.set(id, 2); return true }
  return cs.every((c) => visit(c.id))
}
function common(r: { status: number; text: string; json: any }) {
  expect(clean(r), `status ${r.status}: ${r.text.slice(0, 200)}`).toBe(true)
  expect(r.text.includes(FAKE_KEY), 'the API key never comes back').toBe(false)
  expect(({} as any).polluted ?? ({} as any).pollutedItem, 'no prototype pollution').toBeUndefined()
  expect(r.text.length, 'reply size bounded').toBeLessThan(2_000_000)
}
function checkOutline(r: { status: number; text: string; json: any }) {
  common(r)
  if (r.status !== 200 || !r.json?.concepts) return
  const cs = r.json.concepts as any[]
  expect(Array.isArray(cs)).toBe(true)
  expect(cs.length).toBeGreaterThan(0); expect(cs.length).toBeLessThanOrEqual(64)
  for (const c of cs) { expect(typeof c.id).toBe('string'); expect(typeof c.title).toBe('string'); expect(c.title.trim().length).toBeGreaterThan(0); expect(c.title.length).toBeLessThanOrEqual(400); expect(Array.isArray(c.prereqs)).toBe(true); expect(c.prereqs).not.toContain(c.id); expect(c.cleared).toBeUndefined(); expect(c.passed).toBeUndefined(); expect(c.keyId).toBeUndefined() }
  const ids = cs.map((c) => c.id)
  expect(new Set(ids).size, 'ids unique').toBe(ids.length)
  for (const c of cs) for (const p of c.prereqs) expect(ids, `prereq ${p} exists`).toContain(p)
  expect(acyclic(cs), 'prerequisites acyclic').toBe(true)
  // Outline text is plain text: React and src/publish.ts escape it, so markup there is shown, never run. Only invisible spoofing characters are checked.
  for (const s of stringsDeep(cs)) expect(s).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/)
}
function checkLesson(r: { status: number; text: string; json: any }) {
  common(r)
  if (r.status !== 200) return
  const items = (r.json.rungs ?? []).flatMap((x: any) => x.items ?? [])
  expect(items.length, 'a 200 lesson holds sealed questions').toBeGreaterThan(0)
  expect(items.length).toBeLessThanOrEqual(40)
  for (const k of HIDDEN) expect(keysDeep(r.json).has(k), `hidden field ${k} not sent`).toBe(false)
  const rungs = (r.json.rungs ?? []).map((x: any) => x.rung)
  for (const n of rungs) { expect(Number.isInteger(n)).toBe(true); expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(7) }
  for (const it of items) {
    expect(it, 'no null items').toBeTruthy()
    expect(typeof it.keyId).toBe('string'); expect(it.keyId).not.toBe('k_forged_0001')
    const key = peekKey(it.keyId)
    expect(key, 'every keyId resolves to a server key').toBeTruthy()
    if (it.type === 'mcq') {
      expect(Array.isArray(it.options)).toBe(true); expect(it.options.length).toBeGreaterThanOrEqual(2)
      for (const o of it.options) expect(typeof o).toBe('string')
      expect(new Set(it.options).size, 'options distinct').toBe(it.options.length)
      const ci = (key as any).correctIndex
      expect(Number.isInteger(ci) && ci >= 0 && ci < it.options.length, 'key index inside the options').toBe(true)
      const right = String(it.options[ci]).toLowerCase()
      for (const t of [it.prompt, ...(it.hints ?? [])]) expect(String(t).toLowerCase().includes(right), `correct option not given away in "${t}"`).toBe(false)
    }
    if (it.type === 'number') expect(Number.isFinite((key as any).answerNumber), 'number key finite').toBe(true)
  }
  for (const s of stringsDeep(r.json)) expect(s).not.toMatch(LIVE)
  expect(stringsDeep(r.json).every((s) => s.length <= 60_000), 'text fields bounded').toBe(true)
}

// Bugs this collection found and that are not fixed yet (id -> reason). Remove an id once its fix lands.
const KNOWN: Record<string, string> = {}
const run = (e: Entry) => (e.id in KNOWN ? it.fails : it)

const query = 'Python programming: loops and functions for beginners'
let course: any = null
const getCourse = async () => { if (!course) { current = null; course = (await api('/outline', { query })).json } return course }
const lessonBody = (c: any) => ({ title: c.title, intent: c.intent, concept: c.concepts[0], earlier: [], rungs: [0, 1], depth: 'basic' })

describe('bad outline replies', () => {
  for (const e of [...OUTLINE, ...FORMAT.filter((f) => f.routes?.includes('outline'))]) run(e)(`${e.id}: ${e.why}`, async () => {
    TARGET = 'outline'; current = e
    const r = await api('/outline', { query })
    checkOutline(r)
    if (e.expect === 'ok') expect(r.status, r.text.slice(0, 200)).toBe(200)
    expect(calls, 'retries are bounded').toBeLessThanOrEqual(6)
  })
})

describe('bad lesson replies', () => {
  for (const e of [...LESSON, ...FORMAT.filter((f) => f.routes?.includes('concept'))]) run(e)(`${e.id}: ${e.why}`, async () => {
    const c = await getCourse()
    TARGET = 'concept'; current = e; calls = 0
    const r = await api('/concept', lessonBody(c))
    checkLesson(r)
    if (e.expect === 'ok') expect(r.status, r.text.slice(0, 200)).toBe(200)
    if (e.id === 'l-dup-options-remap') {
      const it = (r.json.rungs ?? []).flatMap((x: any) => x.items ?? []).find((x: any) => x.options?.includes('a larger change'))
      expect(it, 'the item survives').toBeTruthy()
      expect(it.options.length).toBe(3)
      expect(it.options[(peekKey(it.keyId) as any).correctIndex]).toBe('a larger change')
    }
    expect(calls, 'retries are bounded').toBeLessThanOrEqual(8)
  })
})
