import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { handleApi, hostedEnv } from './api.ts'
import { ipLimited, keyCapHit } from './limits.ts'

const KEY = 'AIzaSyTESTKEY0123456789abcdefg'
const realFetch = globalThis.fetch
let hostedSrv: http.Server, devSrv: http.Server, hp = 0, dp = 0
const listen = (hosted: boolean) => new Promise<http.Server>((ok) => {
  const s = http.createServer((q, r) => { void handleApi(q, r, { hosted, allowed: ['localhost:5173', 'learn.example.com'] }) })
  s.listen(0, '127.0.0.1', () => ok(s))
})
// Raw request so the Host header can be chosen (fetch forbids it).
const call = (port: number, method: string, path: string, opts: { host?: string; origin?: string; headers?: Record<string, string>; body?: unknown } = {}) =>
  new Promise<{ status: number; text: string }>((ok, no) => {
    const body = opts.body === undefined ? '' : JSON.stringify(opts.body)
    const req = http.request({ port, host: '127.0.0.1', method, path, headers: { host: opts.host ?? 'learn.example.com', ...(opts.origin ? { origin: opts.origin } : {}), ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}), ...opts.headers } }, (r) => {
      let t = ''
      r.on('data', (c) => (t += c))
      r.on('end', () => ok({ status: r.statusCode ?? 0, text: t }))
    })
    req.on('error', no)
    req.end(body)
  })

beforeAll(async () => {
  hostedSrv = await listen(true); hp = (hostedSrv.address() as AddressInfo).port
  devSrv = await listen(false); dp = (devSrv.address() as AddressInfo).port
})
afterAll(() => { hostedSrv.close(); devSrv.close() })

describe('hosted mode', () => {
  it('disables /api/keys and /api/config', async () => {
    for (const n of ['keys', 'config']) {
      expect((await call(hp, 'POST', `/${n}`, { origin: 'https://learn.example.com', body: { action: 'list' } })).status).toBe(404)
      expect((await call(hp, 'GET', `/${n}`)).status).toBe(404)
    }
  })
  it('keeps dev behaviour: /api/keys answers', async () => {
    const r = await call(dp, 'POST', '/keys', { host: 'localhost:5173', origin: 'http://localhost:5173', body: { action: 'list' } })
    expect(r.status).toBe(200)
  })
  it('allow-list: wrong host, missing origin, foreign origin are 403', async () => {
    expect((await call(hp, 'GET', '/status', { host: 'evil.test' })).status).toBe(403)
    expect((await call(hp, 'POST', '/outline', { body: {} })).status).toBe(403)
    expect((await call(hp, 'POST', '/outline', { origin: 'https://evil.test', body: {} })).status).toBe(403)
    expect((await call(hp, 'GET', '/status', { origin: 'https://learn.example.com' })).status).toBe(200)
  })
  it('status reports configured only from the request headers', async () => {
    expect(JSON.parse((await call(hp, 'GET', '/status')).text).configured).toBe(false)
    const j = JSON.parse((await call(hp, 'GET', '/status', { headers: { 'x-learnos-gemini': KEY } })).text)
    expect(j.configured).toBe(true)
    expect(JSON.stringify(j)).not.toContain(KEY)
  })
  it('header keys are per request: two callers never see each other', () => {
    const a = hostedEnv({ 'x-learnos-gemini': KEY })
    const b = hostedEnv({ 'x-learnos-nvidia': 'nvapi-OTHERKEY0123456789' })
    expect(a.env.GEMINI_API_KEY).toBe(KEY)
    expect(a.env.NVIDIA_API_KEY).toBeUndefined()
    expect(b.env.GEMINI_API_KEY).toBeUndefined()
    expect(hostedEnv({ 'x-learnos-gemini': 'bad key!' }).env.GEMINI_API_KEY).toBeUndefined()
  })
  it('a header key is never logged, echoed or written to disk', async () => {
    const logs: string[] = []
    const out = (...a: unknown[]) => { logs.push(a.join(' ')) }
    const spies = [vi.spyOn(console, 'log').mockImplementation(out), vi.spyOn(console, 'error').mockImplementation(out), vi.spyOn(console, 'warn').mockImplementation(out)]
    const writes: string[] = []
    const w = (_f: unknown, d: unknown) => { writes.push(String(d)) }
    const fsSpies = [vi.spyOn(fs, 'writeFileSync').mockImplementation(w as never), vi.spyOn(fs, 'appendFileSync').mockImplementation(w as never)]
    // The provider "errors" and echoes the key back in its message: the worst case for a leak.
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (String(url).startsWith('http://127.0.0.1') ? realFetch(url, init) : Promise.resolve(new Response(`invalid key nvapi-${KEY}`, { status: 500 }))))
    try {
      const nv = 'nvapi-' + KEY
      const r = await call(hp, 'POST', '/outline', { origin: 'https://learn.example.com', headers: { 'x-learnos-nvidia': nv }, body: { query: 'photosynthesis' } })
      expect(r.status).toBeGreaterThanOrEqual(500)
      for (const t of [r.text, ...logs, ...writes]) { expect(t).not.toContain(KEY); expect(t).not.toContain(nv) }
      expect(logs.some((l) => l.includes('[llm]'))).toBe(true) // the failure was logged, just without the key
    } finally {
      vi.unstubAllGlobals()
      for (const s of [...spies, ...fsSpies]) s.mockRestore()
    }
  })
})

describe('limits', () => {
  it('per-key daily cap trips after the cap and keys count separately', () => {
    expect([1, 2, 3].map(() => keyCapHit('cap-test-A', 3))).toEqual([false, false, false])
    expect(keyCapHit('cap-test-A', 3)).toBe(true)
    expect(keyCapHit('cap-test-B', 3)).toBe(false)
    expect(keyCapHit('', 0)).toBe(false) // no key: not counted
  })
  it('per-IP rate limit trips and the window resets', () => {
    const t = 1_000_000
    expect([1, 2].map(() => ipLimited('203.0.113.9', 2, t))).toEqual([false, false])
    expect(ipLimited('203.0.113.9', 2, t + 1)).toBe(true)
    expect(ipLimited('203.0.113.10', 2, t + 1)).toBe(false)
    expect(ipLimited('203.0.113.9', 2, t + 61_000)).toBe(false)
  })
})
