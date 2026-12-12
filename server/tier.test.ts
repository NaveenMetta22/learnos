import { describe, it, expect, beforeEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { tierOf, tierPolicy, setBilling, observe, keyHashOf, refreshOpenRouter, resetTier, OR_LIMITS } from './tier.ts'
import { tierHandler } from './tierapi.ts'
import { checkCostCap, recordUsage, resetTokens, parseCached, prefsOf } from './tokens.ts'
import { parseOpenRouter, priceOf, supportsJsonSchema } from './models.ts'

let dir = ''
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tier-')); process.env.LEARNOS_DATA_DIR = dir; resetTier(); resetTokens() })
const orFetch = (free: boolean) => vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data: { is_free_tier: free, limit: null, usage: 1.5 } }) }))
const KEY = 'sk-or-v1-abcdefghijklmnop'

describe('tier', () => {
  it('OpenRouter is labelled from /api/v1/key and cached for a day', async () => {
    const f = orFetch(true)
    await refreshOpenRouter(KEY, { fetchImpl: f as any, now: 1000 })
    await refreshOpenRouter(KEY, { fetchImpl: f as any, now: 2000 })
    expect(f).toHaveBeenCalledTimes(1)
    const t = tierOf('openrouter', keyHashOf('openrouter', KEY))
    expect(t).toMatchObject({ paid: false, source: 'reported' })
    expect(t.limits).toBe(OR_LIMITS)
    await refreshOpenRouter(KEY, { fetchImpl: orFetch(false) as any, force: true })
    expect(tierOf('openrouter', keyHashOf('openrouter', KEY))).toMatchObject({ paid: true, source: 'reported' })
  })
  it('a failed OpenRouter call stays unknown and is not retried for an hour', async () => {
    const f = vi.fn(async () => { throw new Error('x') })
    await refreshOpenRouter(KEY, { fetchImpl: f as any, now: 0 })
    await refreshOpenRouter(KEY, { fetchImpl: f as any, now: 1000 })
    expect(f).toHaveBeenCalledTimes(1)
    expect(tierOf('openrouter', keyHashOf('openrouter', KEY)).source).toBe('unknown')
  })
  it('the Gemini toggle persists per key and survives a reload', () => {
    const a = keyHashOf('gemini', 'AIza-aaaaaaaaaaaaaaaa'), b = keyHashOf('gemini', 'AIza-bbbbbbbbbbbbbbbb')
    expect(tierOf('gemini', a)).toMatchObject({ paid: false, source: 'unknown' })
    setBilling('gemini', a, true)
    resetTier()
    expect(tierOf('gemini', a)).toMatchObject({ paid: true, source: 'user' })
    expect(tierOf('gemini', b).paid).toBe(false)
    expect(tierPolicy('gemini', a)).toMatchObject({ strongModelAllowed: true, concurrency: 4, extendedOutput: true })
    expect(tierPolicy('gemini', b)).toMatchObject({ strongModelAllowed: false, concurrency: 2, extendedOutput: false })
  })
  it('observed inference needs the toggle on and 3 quota 429s', () => {
    const a = keyHashOf('gemini', 'AIza-aaaaaaaaaaaaaaaa')
    for (let i = 0; i < 5; i++) observe('gemini', a, { status: 429, model: 'gemini-x' })
    expect(tierOf('gemini', a).source).toBe('unknown') // toggle off: no inference
    setBilling('gemini', a, true)
    expect(tierOf('gemini', a)).toMatchObject({ source: 'observed', paid: false })
    expect(tierOf('gemini', a).inference).toMatch(/Inference/)
    const c = keyHashOf('gemini', 'AIza-cccccccccccccccc')
    setBilling('gemini', c, true)
    observe('gemini', c, { status: 429 }); observe('gemini', c, { status: 429 }); observe('gemini', c, { status: 200 })
    expect(tierOf('gemini', c).source).toBe('user')
  })
  it('NVIDIA is always a trial key', () => {
    const id = keyHashOf('nvidia', 'nvapi-xxxxxxxxxxxxxxxx')
    setBilling('nvidia', id, true)
    expect(tierOf('nvidia', id)).toMatchObject({ source: 'trial', paid: false })
  })
  it('the persisted file has no raw key and is mode 600', async () => {
    const env = { GEMINI_API_KEY: 'AIza-secretsecretsecret', OPENROUTER_API_KEY: KEY }
    await tierHandler(env, { action: 'billing', provider: 'gemini', index: 0, on: true }, { fetchImpl: orFetch(true) as any })
    const f = path.join(dir, 'learnos-tier.json'), txt = fs.readFileSync(f, 'utf8')
    expect(txt).not.toContain('secretsecret'); expect(txt).not.toContain(KEY)
    if (process.platform !== 'win32') expect(fs.statSync(f).mode & 0o777).toBe(0o600)
    const r = await tierHandler(env, { action: 'list' }, { fetchImpl: orFetch(true) as any })
    expect(JSON.stringify(r)).not.toContain('secretsecret')
    expect(r.tiers.map((t) => t.provider)).toEqual(['gemini', 'openrouter'])
  })
})

describe('cost cap and prices', () => {
  it('throws COST_CAP once priced spend reaches the cap; off at 0', () => {
    const raw = { usageMetadata: { promptTokenCount: 1_000_000, candidatesTokenCount: 100_000, cachedContentTokenCount: 500 } }
    const c = recordUsage('local', 'gemini', 'x', 'gemini-2.5-flash', raw)
    expect(c).toBeCloseTo(0.55, 5)
    expect(() => checkCostCap('local', 0)).not.toThrow()
    expect(() => checkCostCap('local', 5)).not.toThrow()
    try { checkCostCap('local', 0.5); throw new Error('no') } catch (e: any) { expect(e.code).toBe('COST_CAP'); expect(e.status).toBe(429) }
  })
  it('unknown price counts tokens only', () => {
    recordUsage('local', 'gemini', 'x', 'gemini-flash-latest', { usageMetadata: { promptTokenCount: 9e6, candidatesTokenCount: 1 } })
    expect(() => checkCostCap('local', 0.01)).not.toThrow()
  })
  it('reads cached tokens in both formats; header parses', () => {
    expect(parseCached({ usageMetadata: { cachedContentTokenCount: 7 } })).toBe(7)
    expect(parseCached({ usage: { prompt_tokens_details: { cached_tokens: 9 } } })).toBe(9)
    expect(prefsOf({ 'x-learnos-cost-cap': '2.5' }).costCap).toBe(2.5)
    expect(prefsOf({}).costCap).toBe(0)
  })
  it('OpenRouter discovery keeps supported_parameters and price', () => {
    const ms = parseOpenRouter({ data: [{ id: 'a/b', pricing: { prompt: '0.000001', completion: '0.000002' }, supported_parameters: ['structured_outputs'] }, { id: 'a/c', supported_parameters: ['temperature'] }] })
    expect(priceOf(ms[0])).toEqual({ in: 1, out: 2 })
    expect(supportsJsonSchema(ms[0])).toBe(true)
    expect(supportsJsonSchema(ms[1])).toBe(false)
    expect(supportsJsonSchema('gemini-2.5-pro')).toBe(true)
  })
})
