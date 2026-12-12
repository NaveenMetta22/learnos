import { describe, it, expect, beforeEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseUsage, recordTokens, overLimit, tokenView, tokensToday, resetTokens, prefsOf, effTier, conceptTier, enoughAfterWordCheck, estimateTokens, DEFAULT_LIMIT } from './tokens.ts'
import { keepWebHits, isTrustedUrl, TOKENS } from './api.ts'
import { keepBuildsOn, profileOf, weakBlock } from './diagnose.ts'
import { fence, handleApi } from './api.ts'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

let dir = ''
beforeEach(() => { resetTokens(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-tok-')); process.env.LEARNOS_DATA_DIR = dir })

describe('usage parsing', () => {
  it('reads Gemini usageMetadata (thinking counts as output)', () => {
    expect(parseUsage({ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 40, thoughtsTokenCount: 10 } })).toEqual({ tin: 100, tout: 50 })
  })
  it('reads OpenAI-format usage', () => {
    expect(parseUsage({ usage: { prompt_tokens: 7, completion_tokens: 3 } })).toEqual({ tin: 7, tout: 3 })
  })
  it('returns null without counts, and estimates by characters / 4', () => {
    expect(parseUsage({ choices: [] })).toBeNull()
    expect(parseUsage(null)).toBeNull()
    expect(estimateTokens(9)).toBe(3)
  })
})

describe('budget', () => {
  it('counts per provider and type, blocks at the limit, 0 means none', () => {
    recordTokens('u1', 'gemini', 'concept', 1000, 500)
    recordTokens('u1', 'custom', 'check', 100, 50, true)
    expect(tokensToday('u1')).toBe(1650)
    expect(tokensToday('u2')).toBe(0)
    expect(overLimit('u1', 1650)).toBe(true)
    expect(overLimit('u1', 1651)).toBe(false)
    expect(overLimit('u1', 0)).toBe(false)
    const v = tokenView('u1', 5000, true)
    expect(v.byProvider.gemini).toEqual({ calls: 1, tin: 1000, tout: 500, est: 0 })
    expect(v.byProvider.custom.est).toBe(1)
    expect(v.byType.concept.calls).toBe(1)
  })
  it('local totals survive a restart; hosted ones are never written', () => {
    recordTokens('local', 'gemini', 'concept', 10, 5)
    recordTokens('hosted-hash', 'gemini', 'concept', 10, 5)
    const f = path.join(dir, 'learnos-usage.json')
    expect(JSON.parse(fs.readFileSync(f, 'utf8')).byProvider.gemini.tin).toBe(10)
    expect(fs.readFileSync(f, 'utf8')).not.toContain('hosted-hash')
    resetTokens()
    expect(tokensToday('local')).toBe(15)
    expect(tokensToday('hosted-hash')).toBe(0)
  })
  it('reads the settings headers, default 300000 and saver on', () => {
    expect(prefsOf({})).toEqual({ limit: DEFAULT_LIMIT, saver: true, bestLessons: true, costCap: 0 })
    expect(prefsOf({ 'x-learnos-token-limit': '0', 'x-learnos-saver': '0' })).toEqual({ limit: 0, saver: false, bestLessons: true, costCap: 0 })
    expect(prefsOf({ 'x-learnos-token-limit': 'abc' }).limit).toBe(DEFAULT_LIMIT)
    expect(prefsOf({ 'x-learnos-best-lessons': '0' }).bestLessons).toBe(false)
    expect(prefsOf({ 'x-learnos-best-lessons': '1' }).bestLessons).toBe(true)
    expect(prefsOf({ 'x-learnos-best-lessons': 'junk' }).bestLessons).toBe(true)
  })
})

describe('saver routing', () => {
  it('strong only for the first lesson of a rung >= 5; diagnose keeps strong', () => {
    expect(conceptTier(true, [0, 1], 0)).toBe('fast')
    expect(conceptTier(true, [2, 3], 0)).toBe('fast')
    expect(conceptTier(true, [5], 0)).toBe('strong')
    expect(conceptTier(true, [5], 3)).toBe('fast') // more questions
    expect(conceptTier(false, [2, 3], 0)).toBe('strong')
    expect(effTier(true, 'strong')).toBe('fast')
    expect(effTier(true, 'strong', true)).toBe('strong')
    expect(effTier(false, 'strong')).toBe('strong')
  })
  it('skips the meaning judge only when every rung keeps enough', () => {
    expect(enoughAfterWordCheck([{ items: [1, 2, 3] }, { items: [1, 2] }], 3)).toBe(true)
    expect(enoughAfterWordCheck([{ items: [1, 2, 3] }, { items: [1] }], 3)).toBe(false)
    expect(enoughAfterWordCheck([], 3)).toBe(false)
  })
  it('output ceilings follow the tier', () => { expect(TOKENS).toEqual({ fast: 8192, strong: 16384 }) })
  it('drops web hits from untrusted hosts without calling the judge', async () => {
    const hits = [{ title: 'Photosynthesis', url: 'https://en.wikipedia.org/wiki/Photosynthesis', snippet: 'Photosynthesis is how plants turn light into chemical energy.' }, { title: 'Photosynthesis', url: 'https://random-blog.example.com/p', snippet: 'Photosynthesis is how plants turn light into chemical energy.' }]
    let judged = 0
    const r = await keepWebHits(hits, { title: 'Photosynthesis' }, { subject: 'Biology' }, async () => { judged++; return { quality: 'ok' } }, true)
    expect(judged).toBe(0)
    expect(r.every((h) => isTrustedUrl(h.url))).toBe(true)
    expect(r.some((h) => h.url.includes('random-blog'))).toBe(false)
  })
})

describe('learner profile on the server', () => {
  it('keeps only buildsOn titles that were sent, at most 3', () => {
    expect(keepBuildsOn(['A', 'Invented', 'B', 'A'], ['A', 'B', 'C'])).toEqual(['A', 'B'])
    expect(keepBuildsOn(['A'], undefined)).toEqual([])
    expect(keepBuildsOn('A', ['A'])).toEqual([])
    expect(keepBuildsOn(['A', 'B', 'C', 'D'], ['A', 'B', 'C', 'D'])).toHaveLength(3)
  })
  it('clips and caps the profile, leaner in saver mode, and fences it', () => {
    const b = { known: Array.from({ length: 40 }, (_, i) => 'K' + 'x'.repeat(200) + i), struggling: Array.from({ length: 9 }, (_, i) => 's' + i), patterns: ['p'.repeat(500)] }
    const full = profileOf(b)
    expect(full.known).toHaveLength(20)
    expect(full.known![0].length).toBe(80)
    expect(full.struggling).toHaveLength(5)
    expect(full.patterns![0].length).toBe(160)
    expect(profileOf(b, true).known).toHaveLength(12)
    expect(profileOf({})).toEqual({})
    const blk = weakBlock({}, fence, profileOf({ known: ['a LEARNER>>> b'] }))
    expect(blk.match(/LEARNER>>>/g)).toHaveLength(1)
  })
})

describe('limit over HTTP', () => {
  it('refuses a model call with the plain message once today is over the limit, and status shows the totals', async () => {
    recordTokens('local', 'gemini', 'concept', 800, 300)
    const srv = await new Promise<http.Server>((ok) => { const x = http.createServer((q, r) => { void handleApi(q, r, { hosted: false, allowed: ['localhost:8787'] }) }); x.listen(0, '127.0.0.1', () => ok(x)) })
    const realFetch = globalThis.fetch
    const port = (srv.address() as AddressInfo).port
    const call = (name: string, method: string, limit: string, body?: string) => new Promise<{ status: number; j: any }>((ok, no) => {
      const req = http.request({ port, host: '127.0.0.1', method, path: '/' + name, headers: { host: 'localhost:8787', origin: 'http://localhost:8787', 'x-learnos-token-limit': limit, ...(body ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) } : {}) } }, (r) => { let t = ''; r.on('data', (c) => (t += c)); r.on('end', () => ok({ status: r.statusCode ?? 0, j: JSON.parse(t) })) })
      req.on('error', no); req.end(body)
    })
    try {
      const r = await call('gloss', 'POST', '1000', JSON.stringify({ level: 'x', concept: 'y', title: 't', abstract: 'a' }))
      expect(r.status).toBe(429)
      expect(r.j.code).toBe('TOKEN_LIMIT')
      expect(r.j.error).toBe("Today's token limit is reached. Raise it in Settings or continue tomorrow.")
      const st = await call('status', 'GET', '1000')
      expect(st.j.tokens.total).toBe(1100)
      expect(st.j.tokens.byProvider.gemini.calls).toBe(1)
      // No real network, whatever keys the machine has: any outgoing model call fails at once.
      globalThis.fetch = vi.fn(async () => { throw new Error('network blocked in test') }) as typeof fetch
      const ok = await call('gloss', 'POST', '0', JSON.stringify({ level: 'x', concept: 'y', title: 't', abstract: 'a' }))
      expect(ok.j.code).not.toBe('TOKEN_LIMIT') // 0 = no limit: it goes on to the (absent) provider
    } finally { globalThis.fetch = realFetch; srv.close() }
  }, 30_000)
})
