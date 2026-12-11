import { beforeEach, describe, expect, it, vi } from 'vitest'
import { webSearch, parseHits, safeUrl, resetSearchState, DAILY_SEARCHES, SearchError } from './agents/websearch.ts'
import { hostedEnv, keepWebHits, resetGateCache } from './api.ts'

const KEY = 'sk-test-ABCDEFGHIJKLMNOP123456'
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status })
const TAV = { results: [{ title: 'Photosynthesis', url: 'https://en.wikipedia.org/wiki/Photosynthesis', content: 'Plants turn light\nand water into sugar.', published_date: '2024-05-01T10:00:00Z' }, { title: 'IP', url: 'https://127.0.0.1/x', content: 'bad' }] }
const BRAVE = { web: { results: [{ title: 'Cells', url: 'https://example.org/cells', description: 'About cells', page_age: '2023-01-02T00:00:00' }, { title: 'HTTP', url: 'http://example.org/a', description: 'no' }] } }
const EXA = { results: [{ title: 'Light', url: 'https://physics.example.edu/light', highlights: ['Light is a wave.', 'It is also a particle.'], publishedDate: '2022-03-04' }, { title: 'Internal', url: 'https://wiki.internal/a', text: 'no' }] }

beforeEach(() => { resetSearchState(); resetGateCache() })

describe('parseHits', () => {
  it('parses Tavily', () => { const h = parseHits('tavily', TAV); expect(h).toEqual([{ title: 'Photosynthesis', url: 'https://en.wikipedia.org/wiki/Photosynthesis', snippet: 'Plants turn light and water into sugar.', published: '2024-05-01' }]) })
  it('parses Brave', () => { expect(parseHits('brave', BRAVE)).toEqual([{ title: 'Cells', url: 'https://example.org/cells', snippet: 'About cells', published: '2023-01-02' }]) })
  it('parses Exa', () => { expect(parseHits('exa', EXA)).toEqual([{ title: 'Light', url: 'https://physics.example.edu/light', snippet: 'Light is a wave. It is also a particle.', published: '2022-03-04' }]) })
  it('survives junk', () => { expect(parseHits('tavily', null)).toEqual([]); expect(parseHits('brave', { web: 5 })).toEqual([]) })
  it('caps results, snippet length and strips control characters', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ title: 'T' + i, url: `https://s${i}.example.com/`, content: 'x'.repeat(2000) + '\u0007' }))
    const h = parseHits('tavily', { results: rows })
    expect(h).toHaveLength(8); expect(h[0].snippet).toHaveLength(500); expect(h[0].snippet).not.toMatch(/[\u0000-\u001f]/)
  })
})

describe('safeUrl', () => {
  it('keeps public https hosts only', () => {
    expect(safeUrl('https://example.com/a#frag')).toBe('https://example.com/a')
    for (const u of ['http://example.com', 'https://10.0.0.1/', 'https://[::1]/', 'https://localhost/', 'https://box.local/', 'https://a.internal/', 'https://user:pw@example.com/', 'https://example.com:8443/', 'javascript:alert(1)', 'nonsense', 'https://1.2.3.4/']) expect(safeUrl(u), u).toBeNull()
  })
})

describe('webSearch', () => {
  it('sends the documented request for each service', async () => {
    const f = vi.fn(async () => json(TAV))
    await webSearch('tavily', KEY, 'photosynthesis', { doFetch: f as any })
    const [url, init]: any = f.mock.calls[0]
    expect(url).toBe('https://api.tavily.com/search'); expect(init.headers.authorization).toBe(`Bearer ${KEY}`); expect(init.redirect).toBe('manual'); expect(JSON.parse(init.body).query).toBe('photosynthesis')
    const g = vi.fn(async () => json(BRAVE))
    await webSearch('brave', KEY, 'cells', { doFetch: g as any })
    const [bu, bi]: any = g.mock.calls[0]
    expect(bu).toMatch(/^https:\/\/api\.search\.brave\.com\/res\/v1\/web\/search\?q=cells/); expect(bi.headers['X-Subscription-Token']).toBe(KEY)
    const e = vi.fn(async () => json(EXA))
    await webSearch('exa', KEY, 'light', { doFetch: e as any })
    const [eu, ei]: any = e.mock.calls[0]
    expect(eu).toBe('https://api.exa.ai/search'); expect(ei.headers['x-api-key']).toBe(KEY)
  })
  it('caches by provider and query, not by key, and fresh skips the cache', async () => {
    const f = vi.fn(async () => json(TAV))
    await webSearch('tavily', KEY, 'Photosynthesis', { doFetch: f as any })
    await webSearch('tavily', KEY + 'other', 'photosynthesis', { doFetch: f as any })
    expect(f).toHaveBeenCalledTimes(1)
    await webSearch('tavily', KEY, 'photosynthesis', { doFetch: f as any, fresh: true })
    expect(f).toHaveBeenCalledTimes(2)
    await webSearch('exa', KEY, 'photosynthesis', { doFetch: (async () => json(EXA)) as any })
  })
  it('does not cache an empty result', async () => {
    const f = vi.fn(async () => json({ results: [] }))
    await webSearch('tavily', KEY, 'nothing here', { doFetch: f as any })
    await webSearch('tavily', KEY, 'nothing here', { doFetch: f as any })
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('expires cache after 24 hours', async () => {
    const f = vi.fn(async () => json(TAV)); let t = 1_700_000_000_000
    await webSearch('tavily', KEY, 'q', { doFetch: f as any, now: () => t })
    t += 86_400_000 + 1
    await webSearch('tavily', KEY, 'q', { doFetch: f as any, now: () => t })
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('stops at the daily cap per key, and resets the next day', async () => {
    const f = vi.fn(async () => json(TAV)); let t = 1_700_000_000_000
    for (let i = 0; i < DAILY_SEARCHES; i++) await webSearch('tavily', KEY, 'q' + i, { doFetch: f as any, now: () => t })
    await expect(webSearch('tavily', KEY, 'one more', { doFetch: f as any, now: () => t })).rejects.toMatchObject({ code: 'SEARCH_CAP' })
    await expect(webSearch('tavily', KEY, 'q1', { doFetch: f as any, now: () => t })).resolves.toHaveLength(1) // cached: free
    await webSearch('tavily', KEY + 'x', 'one more', { doFetch: f as any, now: () => t }) // another key is separate
    t += 86_400_000
    await expect(webSearch('tavily', KEY, 'one more', { doFetch: f as any, now: () => t })).resolves.toBeDefined()
  })
  it('never leaks the key in errors', async () => {
    for (const make of [() => json({ error: KEY }, 401), () => json({ detail: KEY }, 429), () => json({ x: KEY }, 500)]) {
      resetSearchState()
      const err: any = await webSearch('exa', KEY, 'q', { doFetch: (async () => make()) as any }).catch((e) => e)
      expect(err).toBeInstanceOf(SearchError); expect(String(err.message) + err.code).not.toContain(KEY)
    }
    const net: any = await webSearch('brave', KEY, 'q', { doFetch: (async () => { throw new Error('boom ' + KEY) }) as any }).catch((e) => e)
    expect(net.message).not.toContain(KEY)
    expect(await webSearch('brave', KEY, 'q2', { doFetch: (async () => json({ error: 1 }, 200)) as any })).toEqual([])
  })
  it('does not follow redirects: a 3xx is a failure', async () => {
    await expect(webSearch('tavily', KEY, 'q', { doFetch: (async () => new Response('', { status: 302, headers: { location: 'https://evil.example.com' } })) as any })).rejects.toMatchObject({ code: 'SEARCH_FAIL' })
  })
  it('rejects a body over 1 MB', async () => {
    await expect(webSearch('tavily', KEY, 'q', { doFetch: (async () => new Response('{"results":[],"pad":"' + 'a'.repeat(1_100_000) + '"}')) as any })).rejects.toMatchObject({ code: 'SEARCH_FAIL' })
  })
})

describe('hostedEnv search headers', () => {
  it('accepts a valid provider and key and treats the key as a secret', () => {
    const r = hostedEnv({ 'x-learnos-search-provider': 'Brave', 'x-learnos-search-key': KEY })
    expect(r.env.SEARCH_PROVIDER).toBe('brave'); expect(r.env.SEARCH_API_KEY).toBe(KEY); expect(r.secrets).toContain(KEY)
  })
  it('ignores unknown providers and malformed keys', () => {
    expect(hostedEnv({ 'x-learnos-search-provider': 'evil', 'x-learnos-search-key': KEY }).env.SEARCH_API_KEY).toBeUndefined()
    expect(hostedEnv({ 'x-learnos-search-provider': 'exa', 'x-learnos-search-key': 'short' }).env.SEARCH_PROVIDER).toBeUndefined()
    expect(hostedEnv({ 'x-learnos-search-provider': 'exa', 'x-learnos-search-key': 'has space in the key 12345' }).env.SEARCH_API_KEY).toBeUndefined()
  })
})

describe('keepWebHits (relevance + quality)', () => {
  const concept = { title: 'Introduction to Variables', term: 'variable', oneLine: 'A letter that stands for a number that can change.' }
  const course = { courseTitle: 'Class 7 Algebra', subject: 'Algebra', field: 'Mathematics', level: 'Class 7' }
  const on = { title: 'Variable (mathematics)', url: 'https://en.wikipedia.org/wiki/Variable_(mathematics)', snippet: 'In mathematics, a variable is a symbol that represents a number or quantity that can change. In algebra a variable is a letter such as x used in an expression or equation.' }
  const off = { title: 'Environment variable', url: 'https://blog.example.com/env', snippet: 'An environment variable is a user-definable value that can affect the way running processes will behave on a computer.' }
  it('drops results below the relevance threshold', async () => {
    const judge = vi.fn(async () => ({ quality: 'ok' }))
    expect(await keepWebHits([off, on], concept, course, judge)).toEqual([on])
  })
  it('trusted hosts need no model call; others are judged and junk is dropped', async () => {
    const judge = vi.fn(async () => ({ quality: 'junk', reason: 'ad farm' }))
    expect(await keepWebHits([on], concept, course, judge)).toEqual([on]); expect(judge).not.toHaveBeenCalled()
    const blog = { ...on, url: 'https://spam.example.com/v' }
    expect(await keepWebHits([blog], concept, course, judge)).toEqual([]); expect(judge).toHaveBeenCalledTimes(1)
    resetGateCache(); expect(await keepWebHits([blog], concept, course, async () => ({ quality: 'ok' }))).toEqual([blog])
    resetGateCache(); expect(await keepWebHits([blog], concept, course, async () => { throw new Error('x') })).toEqual([]) // unchecked: not used
  })
  it('passes at most 3', async () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ ...on, url: `https://en.wikipedia.org/wiki/V${i}` }))
    expect(await keepWebHits(many, concept, course, async () => ({ quality: 'ok' }))).toHaveLength(3)
  })
})

describe('quality verdict cache', () => {
  it('judges a URL once within a day', async () => {
    resetGateCache()
    const hit = { title: 'Variable (mathematics)', url: 'https://blog.example.com/v', snippet: 'In mathematics, a variable is a symbol that represents a number or quantity that can change. In algebra a variable is a letter such as x used in an expression or equation.' }
    const judge = vi.fn(async () => ({ quality: 'ok', reason: '' }))
    const c = { title: 'Variable (mathematics)' }, k = { subject: 'math' }
    await keepWebHits([hit], c, k, judge); await keepWebHits([hit], c, k, judge)
    expect(judge.mock.calls.length).toBeLessThanOrEqual(1)
  })
})
