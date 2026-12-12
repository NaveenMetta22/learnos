import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attemptMs, geminiAvailable, geminiChain, modelCacheJson, nvidiaCall, openrouterCall, resetModelCache } from './api.ts'

const KEY = 'sk-or-SECRETKEY0123456789'
const orList = { data: [
  { id: 'a/big:free', context_length: 128000, created: 2, supported_parameters: ['response_format'] },
  { id: 'b/small:free', context_length: 64000, created: 1, supported_parameters: ['response_format'] },
  { id: 'c/paid', context_length: 200000, pricing: { prompt: '0.1', completion: '0.1' } },
] }
const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"a":1}' }, finish_reason: 'stop' }] }), { status: 200 })
type Chat = { model: string; max_tokens: number; response_format?: unknown }
let chats: Chat[]
let listCalls: { url: string; key: string }[]
let chatReply: (c: Chat, n: number) => Response
let listReply: (url: string) => Response

beforeEach(() => {
  resetModelCache()
  chats = []; listCalls = []
  chatReply = () => ok()
  listReply = (url) => new Response(JSON.stringify(url.includes('openrouter') ? orList : { data: [{ id: 'nvidia/auto-pick', context_length: 131072 }] }), { status: 200 })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    if (init?.method === 'POST') { const c = JSON.parse(init.body); chats.push(c); return chatReply(c, chats.length) }
    listCalls.push({ url, key: init?.headers?.['x-goog-api-key'] ?? init?.headers?.Authorization ?? '' })
    return listReply(url)
  }))
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

const or = (extra: Record<string, string> = {}) => ({ OPENROUTER_API_KEY: KEY, OPENROUTER_MODEL: 'auto', ...extra })

describe('auto model selection', () => {
  it('auto picks the best ranked free model', async () => {
    await openrouterCall(or(), 's', 'u', 'fast')
    expect(chats.map((c) => c.model)).toEqual(['a/big:free']) // paid c/paid never chosen
  })
  it('typed names work as before, with no discovery', async () => {
    await openrouterCall(or({ OPENROUTER_MODEL: 'x/one,y/two' }), 's', 'u', 'fast')
    expect(chats.map((c) => c.model)).toEqual(['x/one'])
    expect(listCalls).toHaveLength(0)
  })
  it('a learner-set strong model leads a strong call', async () => {
    await openrouterCall(or({ OPENROUTER_STRONG_MODEL: 'my/strong' }), 's', 'u', 'strong')
    expect(chats[0].model).toBe('my/strong')
  })
  it('a 429 cools the model and the next one is used; Retry-After is honoured', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); resetModelCache() // Health captures Date.now at construction
    chatReply = (c) => (c.model === 'a/big:free' ? new Response('slow down', { status: 429, headers: { 'retry-after': '120' } }) : ok())
    await openrouterCall(or(), 's', 'u', 'fast')
    expect(chats.map((c) => c.model)).toEqual(['a/big:free', 'b/small:free'])
    chats.length = 0
    vi.advanceTimersByTime(119_000)
    await openrouterCall(or(), 's', 'u', 'fast')
    expect(chats.map((c) => c.model)).toEqual(['b/small:free']) // still cooling
    chats.length = 0
    vi.advanceTimersByTime(2_000)
    await openrouterCall(or(), 's', 'u', 'strong')
    expect(chats[0].model).toBe('a/big:free') // back after 120s
  })
  it('discovery failure falls back to today (NVIDIA default; OpenRouter needs a name)', async () => {
    listReply = () => new Response('no', { status: 500 })
    await nvidiaCall({ NVIDIA_API_KEY: KEY }, 's', 'u', 'fast')
    expect(chats[0].model).toBe('nvidia/nemotron-3-ultra-550b-a55b')
    await expect(openrouterCall(or(), 's', 'u', 'fast')).rejects.toMatchObject({ code: 'NO_MODEL' })
  })
  it('a 400 about max_tokens shrinks the cap and keeps JSON mode', async () => {
    chatReply = (_c, n) => (n === 1 ? new Response('{"error":"max_tokens is too large for this model"}', { status: 400 }) : ok())
    await openrouterCall(or({ OPENROUTER_MODEL: 'x/one' }), 's', 'u', 'fast')
    expect(chats).toHaveLength(2)
    expect(chats[1].max_tokens).toBe(Math.floor(chats[0].max_tokens / 2))
    expect(chats[1].response_format).toBeDefined()
  })
  it('another 400 still retries without JSON mode', async () => {
    chatReply = (_c, n) => (n === 1 ? new Response('{"error":"response_format unsupported"}', { status: 400 }) : ok())
    await openrouterCall(or({ OPENROUTER_MODEL: 'x/one' }), 's', 'u', 'fast')
    expect(chats[1].response_format).toBeUndefined()
    expect(chats[1].max_tokens).toBe(chats[0].max_tokens)
  })
  it('the cache never contains the key', async () => {
    await openrouterCall(or(), 's', 'u', 'fast')
    const j = modelCacheJson()
    expect(j).not.toContain(KEY)
    expect(j).toContain('openrouter:')
  })
})

describe('gemini selection', () => {
  const gl = { models: [
    { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1000000, outputTokenLimit: 8192 },
    { name: 'models/gemini-3.10-flash', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1000000, outputTokenLimit: 8192 },
    { name: 'models/gemini-4-flash', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1000000, outputTokenLimit: 8192 },
    { name: 'models/gemma-3-27b-it', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 128000, outputTokenLimit: 8192 },
    { name: 'models/text-embedding-9', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-3-flash-tts', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 8000 },
  ] }
  it('lists only generateContent models without the drop-list, per key', async () => {
    listReply = () => new Response(JSON.stringify(gl), { status: 200 })
    const a = await geminiAvailable({ GEMINI_API_KEY: 'AIzaKEYONE0123456789' })
    expect(a).not.toContain('text-embedding-9')
    expect(a).not.toContain('gemini-3-flash-tts')
    await geminiAvailable({ GEMINI_API_KEY: 'AIzaKEYONE0123456789' })
    expect(listCalls).toHaveLength(1)
    await geminiAvailable({ GEMINI_API_KEY: 'AIzaKEYTWO0123456789' })
    expect(listCalls).toHaveLength(2) // a second key has its own cache
    expect(modelCacheJson()).not.toContain('KEYONE')
  })
  it('sorts versions numerically (3.10 above 3.8), accepts gemini-4, gemma last', () => {
    const chain = geminiChain({}, 'fast', ['gemma-3-27b-it', 'gemini-3.8-flash', 'gemini-3.10-flash', 'gemini-4-flash'])
    expect(chain.indexOf('gemini-4-flash')).toBeLessThan(chain.indexOf('gemini-3.10-flash'))
    expect(chain).not.toContain('gemini-3.8-flash') // only the two newest
    expect(chain[chain.length - 1]).toBe('gemma-3-27b-it')
  })
})

describe('attempt timeout', () => {
  it('is bounded by the remaining budget and by 90s', () => {
    expect(attemptMs(Date.now() + 5000)).toBeLessThanOrEqual(5000)
    expect(attemptMs(Date.now() + 500_000)).toBe(90_000)
    expect(attemptMs(Date.now() - 10)).toBe(1000)
  })
})
