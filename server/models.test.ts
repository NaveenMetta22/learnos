import { describe, it, expect } from 'vitest'
import { parseOpenRouter, parseNvidia, parseGemini, rank, cmpVersion, sizeFromName, clampOut, Health, ModelCache, discover, type ModelInfo } from './models.ts'

const mi = (o: Partial<ModelInfo> & { id: string }): ModelInfo => ({ provider: 'openrouter', free: true, context: 128000, maxOut: null, created: 1, jsonOk: null, sizeB: null, ...o })
const or = (data: unknown[]) => ({ data })

describe('parseOpenRouter', () => {
  const j = or([
    { id: 'a/free-one:free', pricing: { prompt: '0.1', completion: '0.1' }, context_length: 65536, supported_parameters: ['response_format'], architecture: { input_modalities: ['text'], output_modalities: ['text'] }, top_provider: { max_completion_tokens: 8192 }, created: 1700000000 },
    { id: 'b/zero-price', pricing: { prompt: '0', completion: '0' }, context_length: 32000, supported_parameters: ['tools'] },
    { id: 'c/paid', pricing: { prompt: '0.000001', completion: '0' }, context_length: 100000 },
    { id: 'd/image-out', architecture: { input_modalities: ['text'], output_modalities: ['image'] } },
    { id: 'e/llama-70b-instruct:free' },
  ])
  const r = parseOpenRouter(j)
  it('detects free by suffix or both prices zero', () => {
    expect(r.find((m) => m.id === 'a/free-one:free')?.free).toBe(true)
    expect(r.find((m) => m.id === 'b/zero-price')?.free).toBe(true)
  })
  it('paid is not free', () => expect(r.find((m) => m.id === 'c/paid')?.free).toBe(false))
  it('reads fields', () => {
    const a = r[0]
    expect(a).toMatchObject({ context: 65536, maxOut: 8192, created: 1700000000, jsonOk: true })
    expect(r.find((m) => m.id === 'b/zero-price')?.jsonOk).toBe(false)
    expect(r.find((m) => m.id === 'c/paid')?.jsonOk).toBeNull()
  })
  it('drops non-text output', () => expect(r.find((m) => m.id === 'd/image-out')).toBeUndefined())
  it('parses size from name', () => expect(r.find((m) => m.id.startsWith('e/'))?.sizeB).toBe(70))
  it('survives garbage', () => {
    for (const g of [null, undefined, 5, 'x', [], {}, { data: 'no' }, { data: [null, 1, 'x', [], { id: 5 }, { id: {} }] }]) expect(parseOpenRouter(g)).toEqual([])
  })
  it('caps at 500 on huge input', () => expect(parseOpenRouter(or(Array.from({ length: 5000 }, (_, i) => ({ id: `m/x${i}` })))).length).toBe(500))
})

describe('id validation', () => {
  it('rejects control chars, long, odd chars', () => {
    const ids = ['bad\nid', 'bad\u0000id', 'x'.repeat(121), 'has space', 'semi;colon', '<script>', '']
    expect(parseOpenRouter(or(ids.map((id) => ({ id }))))).toEqual([])
    expect(parseNvidia({ data: ids.map((id) => ({ id })) })).toEqual([])
  })
  it('accepts normal ids', () => expect(parseNvidia({ data: [{ id: 'meta/llama-3.1-70b-instruct' }, { id: 'a@b+c:d' }] }).length).toBe(2))
})

describe('parseNvidia', () => {
  it('drops embed/rerank/guard and friends', () => {
    const ids = ['nvidia/nv-embedqa-e5', 'nvidia/rerank-qa', 'meta/llama-guard-3-8b', 'nvidia/safety-x', 'x/pii-detect', 'nvidia/reward-model', 'nvidia/parse-x', 'nvidia/retriever-x', 'meta/llama-3.3-70b-instruct', 'mistralai/mixtral-8x22b-instruct']
    expect(parseNvidia({ data: ids.map((id) => ({ id })) }).map((m) => m.id)).toEqual(['meta/llama-3.3-70b-instruct', 'mistralai/mixtral-8x22b-instruct'])
  })
  it('sizes: moe and plain', () => {
    expect(sizeFromName('mixtral-8x22b-instruct')).toBe(176)
    expect(sizeFromName('llama-405b')).toBe(405)
    expect(sizeFromName('gpt-oss-120b')).toBe(120)
    expect(sizeFromName('gemini-2.5-pro')).toBeNull()
  })
  it('garbage', () => { expect(parseNvidia(null)).toEqual([]); expect(parseNvidia({ data: [1, null] })).toEqual([]) })
})

describe('parseGemini', () => {
  const j = { models: [
    { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1048576, outputTokenLimit: 65536 },
    { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.0-flash-image', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-live-2.5', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1048576, outputTokenLimit: 8192 },
    { name: 'models/gemma-3-27b-it', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 131072 },
    { name: 'models/no-methods' },
  ] }
  const r = parseGemini(j)
  it('drops tts/image/live/embedding/no-generateContent', () => expect(r.map((m) => m.id)).toEqual(['gemini-2.5-pro', 'gemini-2.5-flash-lite', 'gemma-3-27b-it']))
  it('families and limits', () => {
    expect(r.map((m) => m.family)).toEqual(['pro', 'lite', 'gemma'])
    expect(r[0]).toMatchObject({ context: 1048576, maxOut: 65536, jsonOk: true })
  })
  it('clamps cap to outputTokenLimit', () => { expect(clampOut(r[1], 20000)).toBe(8192); expect(clampOut(r[2], 20000)).toBe(20000) })
  it('garbage', () => { expect(parseGemini({ models: [null, 'x', { name: 5 }] })).toEqual([]); expect(parseGemini(undefined)).toEqual([]) })
})

describe('rank', () => {
  it('excludes paid unless allowed', () => {
    const m = [mi({ id: 'p', free: false }), mi({ id: 'f' })]
    expect(rank(m).map((x) => x.id)).toEqual(['f'])
    expect(rank(m, { allowPaid: true }).length).toBe(2)
  })
  it('context filter, default 32000, unknown kept', () => {
    const m = [mi({ id: 'small', context: 8000 }), mi({ id: 'ok', context: 32000 }), mi({ id: 'unk', context: null })]
    expect(rank(m).map((x) => x.id).sort()).toEqual(['ok', 'unk'])
    expect(rank(m, { needContext: 4000 }).length).toBe(3)
  })
  it('structured output first, then context', () => {
    const m = [mi({ id: 'big', context: 900000, jsonOk: false }), mi({ id: 'json', context: 40000, jsonOk: true }), mi({ id: 'mid', context: 200000, jsonOk: true })]
    expect(rank(m).map((x) => x.id)).toEqual(['mid', 'json', 'big'])
  })
  it('newer then bigger size as tiebreaks', () => {
    const r = rank([mi({ id: 'a', created: 1, sizeB: 8 }), mi({ id: 'b', created: 1, sizeB: 70 })])
    expect(r.map((x) => x.id)).toEqual(['b', 'a'])
    expect(rank([mi({ id: 'a', created: 1 }), mi({ id: 'b', created: 5 })])[0].id).toBe('b')
  })
  it('numeric version sort', () => {
    expect(cmpVersion('m-3.10', 'm-3.8')).toBeGreaterThan(0)
    expect(rank([mi({ id: 'm-3.8' }), mi({ id: 'm-3.10' })]).map((x) => x.id)).toEqual(['m-3.10', 'm-3.8'])
  })
  it('gemini tier pro > flash > lite, gemma last', () => {
    const g = (id: string) => mi({ id, provider: 'gemini', context: 1000000, jsonOk: true })
    expect(rank([g('gemma-3-27b-it'), g('gemini-2.5-flash-lite'), g('gemini-2.5-flash'), g('gemini-2.5-pro')]).map((x) => x.id)).toEqual(['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemma-3-27b-it'])
  })
})

describe('Health', () => {
  const ms = ['a', 'b', 'c'].map((id) => mi({ id }))
  const mk = () => { const t = { v: 1000 }; return { t, h: new Health(() => t.v) } }
  it('writer = first ranked; worker = fastest; roles differ', () => {
    const { h } = mk()
    h.record('a', 'ok', 900); h.record('b', 'ok', 300); h.record('c', 'ok', 600)
    expect(h.pick(ms, 'writer')[0]).toBe('a')
    expect(h.pick(ms, 'worker')).toEqual(['b', 'c', 'a'])
  })
  it('worker ties and unknown keep rank order', () => expect(mk().h.pick(ms, 'worker')).toEqual(['a', 'b', 'c']))
  it('typical ms is median of last 5', () => {
    const { h } = mk()
    for (const v of [9000, 100, 200, 300, 400, 500]) h.record('a', 'ok', v)
    expect(h.typicalMs('a')).toBe(300)
  })
  it('strong override always wins writer, not worker', () => {
    const { h } = mk()
    expect(h.pick(ms, 'writer', 'paid/strong')).toEqual(['paid/strong', 'a', 'b', 'c'])
    expect(h.pick(ms, 'worker', 'paid/strong')).toEqual(['a', 'b', 'c'])
    h.record('paid/strong', '429')
    expect(h.pick(ms, 'writer', 'paid/strong')[0]).toBe('paid/strong')
  })
  it('429 cools 60s by default and honours Retry-After up to 600', () => {
    const { t, h } = mk()
    h.record('a', '429')
    expect(h.healthy('a')).toBe(false)
    t.v += 59_000; expect(h.healthy('a')).toBe(false)
    t.v += 2_000; expect(h.healthy('a')).toBe(true)
    h.record('b', '429', 0, 120); t.v += 119_000; expect(h.healthy('b')).toBe(false); t.v += 2_000; expect(h.healthy('b')).toBe(true)
    h.record('c', '429', 0, 99999); t.v += 599_000; expect(h.healthy('c')).toBe(false); t.v += 2_000; expect(h.healthy('c')).toBe(true)
  })
  it('404 cools 1h', () => {
    const { t, h } = mk()
    h.record('a', '404')
    t.v += 3_599_000; expect(h.healthy('a')).toBe(false)
    t.v += 2_000; expect(h.healthy('a')).toBe(true)
  })
  it('json_fail twice drops 24h; ok in between resets', () => {
    const { t, h } = mk()
    h.record('a', 'json_fail'); expect(h.healthy('a')).toBe(true)
    h.record('a', 'json_fail'); expect(h.healthy('a')).toBe(false)
    t.v += 23 * 3_600_000; expect(h.healthy('a')).toBe(false)
    t.v += 2 * 3_600_000; expect(h.healthy('a')).toBe(true)
    h.record('b', 'json_fail'); h.record('b', 'ok', 5); h.record('b', 'json_fail'); expect(h.healthy('b')).toBe(true)
  })
  it('cooled models are excluded from the chain', () => {
    const { h } = mk()
    h.record('a', '429')
    expect(h.pick(ms, 'writer')).toEqual(['b', 'c'])
  })
  it('chain max 6, no duplicates', () => {
    const many = Array.from({ length: 20 }, (_, i) => mi({ id: `m${i}` }))
    const { h } = mk()
    expect(h.pick(many, 'writer')).toHaveLength(6)
    expect(h.pick(many, 'writer', 'm3')).toEqual(['m3', 'm0', 'm1', 'm2', 'm4', 'm5'])
  })
  it('survives JSON round trip', () => {
    const { t, h } = mk()
    h.record('a', '404')
    const h2 = Health.fromJSON(JSON.parse(JSON.stringify(h)), () => t.v)
    expect(h2.healthy('a')).toBe(false)
  })
})

describe('ModelCache', () => {
  const KEY = 'sk-super-secret-KEY-1234567890'
  it('never contains the key', () => {
    const c = new ModelCache()
    c.set('openrouter', KEY, [mi({ id: 'x/y' })])
    c.health('openrouter', KEY).record('x/y', '429')
    const s = JSON.stringify(c)
    expect(s).not.toContain(KEY)
    expect(s).not.toContain('super-secret')
    expect(s).toMatch(/openrouter:[0-9a-f]{16}/)
  })
  it('lists expire after 6h, stale still readable', () => {
    const t = { v: 0 }; const c = new ModelCache(() => t.v)
    c.set('gemini', KEY, [mi({ id: 'g' })])
    t.v += 5 * 3_600_000; expect(c.get('gemini', KEY)).toHaveLength(1)
    t.v += 2 * 3_600_000; expect(c.get('gemini', KEY)).toBeNull(); expect(c.getStale('gemini', KEY)).toHaveLength(1)
  })
  it('health resets after 24h', () => {
    const t = { v: 1 }; const c = new ModelCache(() => t.v)
    c.health('nvidia', KEY).record('a', '404'); expect(c.health('nvidia', KEY).healthy('a')).toBe(false)
    t.v += 25 * 3_600_000; expect(c.health('nvidia', KEY).healthy('a')).toBe(true)
  })
  it('LRU evicts at 50, recently used survives', () => {
    const c = new ModelCache()
    for (let i = 0; i < 50; i++) c.set('nvidia', `k${i}`, [mi({ id: 'a' })])
    c.get('nvidia', 'k0')
    c.set('nvidia', 'k50', [mi({ id: 'a' })])
    expect(c.size()).toBe(50)
    expect(c.getStale('nvidia', 'k0')).toHaveLength(1)
    expect(c.getStale('nvidia', 'k1')).toHaveLength(0)
  })
  it('round trips through JSON and rejects junk', () => {
    const c = new ModelCache(); c.set('gemini', KEY, [mi({ id: 'g' })])
    const c2 = ModelCache.fromJSON(JSON.parse(JSON.stringify(c)))
    expect(c2.get('gemini', KEY)).toHaveLength(1)
    expect(ModelCache.fromJSON({ entries: [{ id: 'evil:../x' }, null] }).size()).toBe(0)
    expect(ModelCache.fromJSON('x').size()).toBe(0)
  })
})

describe('discover', () => {
  const KEY = 'sk-test-abc'
  const good = async () => or([{ id: 'a/m:free', context_length: 64000 }])
  it('parses, caches, and sends the key only as a header for non-openrouter', async () => {
    const c = new ModelCache(); const seen: string[] = []
    const f = async (u: string, h: Record<string, string>) => { seen.push(u, JSON.stringify(h)); return { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] } }
    expect((await discover('gemini', KEY, { fetchJson: f, cache: c }))[0].id).toBe('gemini-2.5-flash')
    expect(seen[0]).not.toContain(KEY)
    await discover('gemini', KEY, { fetchJson: f, cache: c })
    expect(seen).toHaveLength(2)
  })
  it('failing fetch returns last cache or []', async () => {
    const t = { v: 0 }; const c = new ModelCache(() => t.v)
    const bad = async () => { throw new Error('boom') }
    expect(await discover('openrouter', KEY, { fetchJson: bad, cache: c })).toEqual([])
    await discover('openrouter', KEY, { fetchJson: good, cache: c })
    t.v += 7 * 3_600_000
    expect((await discover('openrouter', KEY, { fetchJson: bad, cache: c }))[0].id).toBe('a/m:free')
  })
  it('garbage or empty listing counts as failure', async () => {
    expect(await discover('nvidia', KEY, { fetchJson: async () => 'nope', cache: new ModelCache() })).toEqual([])
  })
})
