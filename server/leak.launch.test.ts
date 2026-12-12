import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-leak-')), 'keys.json')
const { handleApi } = await import('./api.ts')
const { gradeSealed, sealConcept, KeyGone, peekKey } = await import('./seal.ts')
const { resetRefused } = await import('./schemas.ts')
const { resetTokens } = await import('./tokens.ts')

const KEY = 'AIzaSyTESTKEY0123456789abcdefg'
const realFetch = globalThis.fetch
let srv: http.Server, port = 0
const post = (p: string, body: unknown) =>
  new Promise<{ status: number; json: any; raw: string }>((ok, no) => {
    const b = JSON.stringify(body)
    const req = http.request({ port, host: '127.0.0.1', method: 'POST', path: p, headers: { host: 'learn.example.com', origin: 'https://learn.example.com', 'content-type': 'application/json', 'content-length': Buffer.byteLength(b), 'x-learnos-gemini': KEY, 'x-learnos-token-limit': '0' } }, (r) => {
      let t = ''
      r.on('data', (c) => (t += c))
      r.on('end', () => { let json: any; try { json = JSON.parse(t) } catch { json = t } ok({ status: r.statusCode ?? 0, json, raw: t }) })
    })
    req.on('error', no); req.end(b)
  })
const gemini = (obj: (n: number) => unknown) => {
  let n = 0
  globalThis.fetch = vi.fn(async (url: any) => {
    if (!String(url).includes(':generateContent')) return new Response('{}', { status: 500 })
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj(++n)) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }), { status: 200 })
  }) as any
}
beforeAll(async () => {
  srv = http.createServer((q, r) => { void handleApi(q, r, { hosted: true, allowed: ['learn.example.com'] }) })
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()))
  port = (srv.address() as AddressInfo).port
})
afterAll(() => { srv.close(); globalThis.fetch = realFetch })
beforeEach(() => { resetRefused(); resetTokens() })

const EXPL = '**What is a catalyst?**\nA catalyst is a substance that speeds up a reaction without being used up. Platinum is a catalyst for hydrogen peroxide breaking down.\n\n**How it works**\nIt gives the reaction an easier path with a lower activation energy, so more collisions succeed.'
const lesson = () => ({
  title: 'Catalysts', buildsOn: [],
  rungs: [{
    rung: 0, label: 'Notice', predict: 'What do you think happens to a reaction when something is added that is not used up?', explanation: EXPL, example: 'Hydrogen peroxide bubbles slowly; add a pinch of manganese dioxide and it fizzes at once, and the powder is still there at the end.',
    terms: [{ term: 'Catalyst', plain: 'a substance that speeds up a reaction and is not used up' }],
    items: [
      { kind: 'core', type: 'mcq', prompt: 'A pinch of powder makes a reaction fizz faster, and the powder is unchanged at the end. What is the powder?', options: ['A catalyst', 'A reactant', 'A product', 'A solvent'], correctIndex: 0, referenceAnswer: 'A catalyst', hints: ['Think about what stays unchanged.', 'The answer is A catalyst.', 'Look at the options again, it is the catalyst.'], afterwards: 'The powder was a catalyst because it sped the reaction up and was not used up.', optionWhy: ['', 'thinks anything added is consumed', 'confuses the added with the made', 'thinks it only dissolves'] },
      { kind: 'transfer', type: 'number', prompt: 'A reaction takes 120 s. With a catalyst it takes 30 s. By what factor is it faster?', answerNumber: 4, answerUnit: null, calc: '120/30', referenceAnswer: '4', hints: ['Divide the old time by the new time.', 'It is 120 divided by 30, which is 4.', 'The factor is 4.'], afterwards: 'Old time over new time: 120/30 = 4.' },
      { kind: 'why', type: 'text', prompt: 'Why do more collisions succeed when a catalyst is present?', referenceAnswer: 'The catalyst gives the reaction an easier path with a lower activation energy.', hints: ['Think about the path the reaction takes.', 'Think about the energy needed to get started.', 'Compare the energy needed with and without it.'], afterwards: 'A lower activation energy means more collisions have enough energy.' },
    ],
  }],
})
const body = { title: 'Chemistry', intent: { subject: 'Chemistry', level: 'Class 11' }, earlier: [], concept: { title: 'Catalysts', term: 'Catalyst', oneLine: 'speeding reactions' }, rungs: [0] }
const FORBIDDEN_KEYS = ['correctIndex', 'referenceAnswer', 'answer', 'answerNumber', 'optionWhy', 'afterwards', 'reference', 'calc', 'read', 'trace', 'regionLabels', 'defects', 'needsRetry']
const keysDeep = (v: any, out: string[] = [], p = ''): string[] => { if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(p + k); keysDeep(x, out, p + k + '.') } return out }

describe('the concept response never carries an answer key', () => {
  it('no key fields anywhere (deep scan) and defects never reach the client', async () => {
    gemini(() => lesson())
    const r = await post('/concept', body)
    expect(r.status).toBe(200)
    const names = keysDeep(r.json).map((k) => k.split('.').pop()!)
    for (const f of FORBIDDEN_KEYS) {
      // `answerUnit` is allowed; `answer` as an exact field name is not (worked solutions are teaching and live under worked, not on items)
      const bad = keysDeep(r.json).filter((k) => k.split('.').pop() === f && /items\./.test(k))
      expect(bad, f).toEqual([])
    }
    expect(names).not.toContain('defects')
    expect(r.json.rungs[0].items.length).toBeGreaterThan(0)
    for (const it of r.json.rungs[0].items) { expect(it.keyId).toBeTruthy(); expect(peekKey(it.keyId)).toBeDefined() }
  })
  it('hints never contain the correct option text or the numeric answer', async () => {
    gemini(() => lesson())
    const r = await post('/concept', body)
    const items = r.json.rungs[0].items
    const mcq = items.find((i: any) => i.type === 'mcq'), num = items.find((i: any) => i.type === 'number')
    if (mcq) for (const h of mcq.hints) expect(h.toLowerCase()).not.toContain('a catalyst')
    if (num) for (const h of num.hints) expect(h).not.toMatch(/\b4\b/)
  })
  it('the stem, labels and options of an MCQ never name the key as a separate field or mark', async () => {
    gemini(() => lesson())
    const r = await post('/concept', body)
    const s = JSON.stringify(r.json.rungs[0].items)
    expect(s).not.toMatch(/optionWhy|thinks anything added|confuses the added/)
    expect(s).not.toContain('easier path at the end')
    expect(s).not.toContain('120/30')
  })
  it('a teaching part that states the answer is kept byte-identical', async () => {
    gemini(() => lesson())
    const r = await post('/concept', body)
    expect(r.json.rungs[0].explanation).toBe(EXPL)
    expect(r.json.rungs[0].example).toBe(lesson().rungs[0].example)
    expect(r.json.rungs[0].terms).toEqual(lesson().rungs[0].terms)
  })
  it('sealConcept leaves the teaching byte-identical even when an explanation states a later question\'s answer', () => {
    const l = lesson(); l.rungs[0].explanation += '\n\nSo a reaction that takes 120 s and then 30 s is 4 times faster.'
    const before = l.rungs[0].explanation
    const out = sealConcept(l)
    expect(out.rungs[0].explanation).toBe(before)
  })
})

describe('gradeSealed timing', () => {
  const sealed = () => { const out = sealConcept(lesson()); return out.rungs[0].items as any[] }
  const never = async () => { throw new Error('no model') }
  it('a wrong MCQ answer returns no afterwards and no reference; the second miss releases both', async () => {
    const m = sealed().find((i) => i.type === 'mcq')
    const a = await gradeSealed(m.keyId, 1, undefined, never)
    expect(a).toMatchObject({ ok: false, afterwards: '', reference: '' })
    const b = await gradeSealed(m.keyId, 2, undefined, never)
    expect(b.ok).toBe(false)
    expect(b.afterwards).not.toBe(''); expect(b.reference).toBe('A catalyst')
  })
  it('a right answer releases both at once', async () => {
    const m = sealed().find((i) => i.type === 'mcq')
    const a = await gradeSealed(m.keyId, 0, undefined, never)
    expect(a.ok).toBe(true); expect(a.afterwards).not.toBe(''); expect(a.reference).toBe('A catalyst')
  })
  it('a number question: wrong first, nothing leaked; exact value in the reference after 2 misses', async () => {
    const n = sealed().find((i) => i.type === 'number')
    const a = await gradeSealed(n.keyId, undefined, '5', never)
    expect(JSON.stringify(a)).not.toMatch(/\b4\b/)
    const b = await gradeSealed(n.keyId, undefined, 'nope', never)
    expect(b.reference).toMatch(/^4\b/)
  })
  it('number answers: "4", "4.0", "4 times", scientific forms are right; empty and junk are wrong and never throw', async () => {
    for (const [a, ok] of [['4', true], ['4.0', true], ['4 times', true], ['0.4e1', true], ['', false], ['abc', false], ['NaN', false], ['Infinity', false], ['−4', false]] as const) {
      const n = sealed().find((i) => i.type === 'number')
      expect((await gradeSealed(n.keyId, undefined, a, never)).ok, a).toBe(ok)
    }
  })
  it('MCQ choice that is out of range, fractional, a string, null or NaN is never right and never throws', async () => {
    for (const c of [-1, 4, 99, 0.5, '0', null, undefined, NaN, {}, [0]]) {
      const m = sealed().find((i) => i.type === 'mcq')
      const g = await gradeSealed(m.keyId, c, undefined, never)
      expect(g.ok, String(c)).toBe(false)
    }
  })
  it('a free-text grader that returns junk, an unknown verdict, or leaks the reference in feedback cannot leak or mark right', async () => {
    const t = sealed().find((i) => i.type === 'text')
    const junk = await gradeSealed(t.keyId, undefined, 'x', async () => ({ verdict: 'excellent!!', feedback: 'Not quite.' }))
    expect(junk.ok).toBe(false)
    expect(junk.afterwards).toBe('')
    const t2 = sealed().find((i) => i.type === 'text')
    const nul = await gradeSealed(t2.keyId, undefined, 'x', async () => null)
    expect(nul.ok).toBe(false)
  })
  it('a free-text answer that is only the reference prompt echo is still graded by the model, not by the server', async () => {
    const t = sealed().find((i) => i.type === 'text')
    let seenRef = ''
    await gradeSealed(t.keyId, undefined, 'a'.repeat(5000), async (_q, ref, ans) => { seenRef = ref; expect(ans.length).toBeLessThanOrEqual(800); return { verdict: 'incorrect', feedback: '' } })
    expect(seenRef).toContain('easier path')
  })
  it('an unknown keyId throws KeyGone', async () => {
    await expect(gradeSealed('nope', 0, '', never)).rejects.toBeInstanceOf(KeyGone)
  })
})

describe('HTTP /grade', () => {
  it('unknown keyId is 410 KEY_GONE; missing or wrong-typed keyId too', async () => {
    gemini(() => ({}))
    for (const keyId of ['does-not-exist', '', undefined, 5, null, '__proto__', 'constructor']) {
      const r = await post('/grade', { keyId, choice: 0 })
      expect(r.status, String(keyId)).toBe(410)
      expect(r.json.code).toBe('KEY_GONE')
    }
  })
  it('real round trip: concept, then wrong, wrong, right; payload carries no key before it is due', async () => {
    gemini(() => lesson())
    const c = await post('/concept', body)
    const m = c.json.rungs[0].items.find((i: any) => i.type === 'mcq')
    expect(m).toBeTruthy()
    const w1 = await post('/grade', { keyId: m.keyId, choice: 3 })
    expect(w1.status).toBe(200)
    expect(w1.json.ok).toBe(false)
    expect(w1.raw).not.toMatch(/A catalyst|unchanged at the end/)
    expect(w1.json.afterwards).toBe(''); expect(w1.json.reference).toBe('')
    const w2 = await post('/grade', { keyId: m.keyId, choice: 2 })
    expect(w2.json.reference).toBe('A catalyst')
    const ok = await post('/grade', { keyId: m.keyId, choice: 0 })
    expect(ok.json.ok).toBe(true)
  })
  it('a text grade call returns only whitelisted fields', async () => {
    gemini((n) => (n === 1 ? lesson() : { verdict: 'correct', met: [], feedback: 'Good.', secret: 'x', referenceAnswer: 'LEAK' }))
    const c = await post('/concept', body)
    const t = c.json.rungs[0].items.find((i: any) => i.type === 'text')
    expect(t).toBeTruthy()
    gemini(() => ({ verdict: 'correct', met: [], feedback: 'Good.', secret: 'x', referenceAnswer: 'LEAK' }))
    const g = await post('/grade', { keyId: t.keyId, answer: 'it is easier path' })
    expect(Object.keys(g.json).sort()).toEqual(['afterwards', 'feedback', 'ok', 'reference', 'verdict'])
    expect(g.raw).not.toContain('LEAK')
  })
})

describe("answer leaks the leak filter used to miss", () => {
  // src/engine/leak.ts leaks(): the correct option "A catalyst" is matched only as a whole phrase, so the bare noun with another article gets through.
  it('a hint that names the correct option without its article is replaced by a generic hint', async () => {
    gemini(() => lesson())
    const r = await post('/concept', body)
    const mcq = r.json.rungs[0].items.find((i: any) => i.type === 'mcq')
    for (const h of mcq.hints) expect(h.toLowerCase()).not.toMatch(/\bcatalyst\b/) // hint 3 was "Look at the options again, it is the catalyst."
  })
  // server/seal.ts sealItem(): options = strs(raw.options) is shown to the learner verbatim, so a model label like "(correct)" marks the key.
  it('an option the model labelled "(correct)" or "*" is not shown with that mark', async () => {
    const l = lesson(); (l.rungs[0].items[0] as any).options = ['A catalyst (correct)', 'A reactant', 'A product', 'A solvent']
    gemini(() => l)
    const r = await post('/concept', body)
    const m = r.json.rungs[0].items.find((i: any) => i.type === 'mcq')
    expect(m.options.join('|').toLowerCase()).not.toMatch(/correct|answer|\*/)
  })
})

describe("free-text feedback never carries the reference before release", () => {
  // src/engine/leak.ts leaks(): the reference check is skipped for type 'text' (`item.type !== 'text'`), so gradeSealed (server/seal.ts) passes a wrong-answer
  // feedback that quotes the whole reference straight through, before the 2-miss release.
  it('a grader reply that quotes the reference on a first miss is replaced', async () => {
    const t = (sealConcept(lesson()).rungs[0].items as any[]).find((i) => i.type === 'text')
    const g = await gradeSealed(t.keyId, undefined, 'no idea', async () => ({ verdict: 'incorrect', feedback: 'The catalyst gives the reaction an easier path with a lower activation energy.' }))
    expect(g.feedback).not.toMatch(/lower activation energy/)
  })
})
