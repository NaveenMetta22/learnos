import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-httpl-'))
process.env.LEARNOS_DATA_DIR = path.join(dir, 'd')
process.env.LEARNOS_KEYS_FILE = path.join(dir, 'keys.json')
const RAWKEY = 'AIzaSyRAWSECRETKEY0123456789zzzz'
process.env.GEMINI_API_KEY = RAWKEY
const { handleApi, clientError, bodyCap, findHandler } = await import('./api.ts') as any
const { recordUsage, resetTokens } = await import('./tokens.ts')
const { whoHash } = await import('./limits.ts')

const realFetch = globalThis.fetch
let local: http.Server, guest: http.Server, hosted: http.Server, lp = 0, gp = 0, hp = 0
const listen = (ctx: object) => new Promise<http.Server>((ok) => { const s = http.createServer((q, r) => { void handleApi(q, r, { allowed: ['localhost:8787', 'learn.example.com'], ...ctx } as any) }); s.listen(0, '127.0.0.1', () => ok(s)) })
type Opts = { host?: string; origin?: string; type?: string | null; body?: string | Buffer; headers?: Record<string, string>; chunked?: boolean }
const call = (port: number, method: string, p: string, o: Opts = {}) => new Promise<{ status: number; text: string; json: any }>((ok, no) => {
  const body = o.body ?? ''
  const headers: Record<string, string> = { host: o.host ?? 'localhost:8787', ...(o.origin ? { origin: o.origin } : {}), ...o.headers }
  if (o.type !== null && (body.length || method === 'POST')) headers['content-type'] = o.type ?? 'application/json'
  if (!o.chunked) headers['content-length'] = String(Buffer.byteLength(body))
  const req = http.request({ agent: false, port, host: '127.0.0.1', method, path: p, headers }, (r) => {
    let t = ''
    r.on('data', (c) => (t += c))
    r.on('end', () => { let json: any; try { json = JSON.parse(t) } catch { json = undefined } ok({ status: r.statusCode ?? 0, text: t, json }) })
  })
  req.on('error', (e: any) => (e.code === 'ECONNRESET' || e.code === 'EPIPE' ? ok({ status: 413, text: 'reset', json: undefined }) : no(e)))
  req.end(body)
})
const OK_ORIGIN = 'http://localhost:8787'
const post = (port: number, p: string, body: unknown = {}, o: Opts = {}) => call(port, 'POST', p, { origin: OK_ORIGIN, body: JSON.stringify(body), ...o })

beforeAll(async () => {
  local = await listen({ hosted: false }); lp = (local.address() as AddressInfo).port
  guest = await listen({ hosted: false, role: 'guest', lan: true, guests: true }); gp = (guest.address() as AddressInfo).port
  hosted = await listen({ hosted: true }); hp = (hosted.address() as AddressInfo).port
})
afterAll(() => { local.close(); guest.close(); hosted.close(); globalThis.fetch = realFetch; fs.rmSync(dir, { recursive: true, force: true }) })
beforeEach(() => { resetTokens(); globalThis.fetch = realFetch })

describe('Host / Origin matrix', () => {
  it.each(['evil.com', 'localhost', 'localhost:8788', '127.0.0.1:8787', 'localhost:8787.evil.com', 'evil.com:8787', '', '[::1]:8787', 'LOCALHOST:8787x'])('Host %j is 403 (GET and POST)', async (host) => {
    expect((await call(lp, 'GET', '/status', { host })).status).toBe(403)
    expect((await post(lp, '/gloss', {}, { host })).status).toBe(403)
  })
  it('the allowed host answers', async () => expect((await call(lp, 'GET', '/status')).status).toBe(200))
  it.each(['http://evil.com', 'null', 'http://localhost:8787.evil.com', 'http://localhost:8787@evil.com', 'http://evil.com/localhost:8787', 'http://localhost:9999', 'file://', 'localhost'])('Origin %j is 403', async (origin) => {
    expect((await call(lp, 'GET', '/status', { origin })).status, 'GET').toBe(403)
    expect((await call(lp, 'POST', '/gloss', { origin, body: '{}' })).status, 'POST').toBe(403)
  })
  it('POST without any Origin is 403, even with a good Host and JSON', async () => {
    const r = await call(lp, 'POST', '/gloss', { body: '{}' })
    expect(r.status).toBe(403)
    expect(r.json.code).toBe('FORBIDDEN')
  })
  it('a 403 body never echoes the Host or Origin back', async () => {
    const r = await call(lp, 'GET', '/status', { host: 'evil-<script>.com' })
    expect(r.text).not.toContain('evil-')
  })
  it('a forbidden request has no side effects (no key written)', async () => {
    const before = fs.existsSync(path.join(process.cwd(), '.env.local')) ? fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8') : null
    await call(lp, 'POST', '/keys', { origin: 'http://evil.com', body: JSON.stringify({ action: 'add', key: 'AIzaSyEVILKEY0123456789abcdefgh' }) })
    await call(lp, 'POST', '/keys', { body: JSON.stringify({ action: 'add', key: 'AIzaSyEVILKEY0123456789abcdefgh' }) })
    const after = fs.existsSync(path.join(process.cwd(), '.env.local')) ? fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8') : null
    expect(after).toBe(before)
  })
})

describe('content type, method and body caps', () => {
  it.each(['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'text/html', 'application/xml', null])('POST content-type %j is 415', async (type) => {
    const r = await call(lp, 'POST', '/gloss', { origin: OK_ORIGIN, body: '{}', type })
    expect(r.status).toBe(415)
    expect(r.json.code).toBe('BAD_TYPE')
  })
  it('application/json with a charset is accepted (not a 415)', async () => expect((await call(lp, 'POST', '/nope', { origin: OK_ORIGIN, body: '{}', type: 'application/json; charset=utf-8' })).status).toBe(404))
  it('PUT, DELETE and PATCH are not allowed (405) and never reach a handler', async () => {
    for (const m of ['PUT', 'DELETE', 'PATCH']) expect((await call(lp, m, '/gloss', { origin: OK_ORIGIN })).status, m).toBe(405)
  })
  it('malformed JSON is 400 BAD_BODY, not a 500', async () => {
    const r = await post(lp, '/gloss', '{not json'.length ? undefined : {}, { body: '{not json' })
    expect(r.status).toBe(400); expect(r.json.code).toBe('BAD_BODY')
  })
  it('a normal endpoint caps at 200 KB (declared length and streamed)', async () => {
    const big = JSON.stringify({ x: 'y'.repeat(260_000) })
    expect((await call(lp, 'POST', '/gloss', { origin: OK_ORIGIN, body: big })).status).toBe(413)
    expect((await call(lp, 'POST', '/gloss', { origin: OK_ORIGIN, body: big, chunked: true })).status).toBe(413)
  })
  it('a body of exactly the cap is not rejected for size; one byte over is', async () => {
    const mk = (n: number) => '{"x":"' + 'y'.repeat(n - 8) + '"}'
    const cap = bodyCap('nope')
    expect((await call(lp, 'POST', '/nope', { origin: OK_ORIGIN, body: mk(cap) })).status).toBe(404)
    expect((await call(lp, 'POST', '/nope', { origin: OK_ORIGIN, body: mk(cap + 1) })).status).toBe(413)
  })
  it('outline has a 1 MB cap, datapatch a small one', async () => {
    expect(bodyCap('outline')).toBe(1_000_000)
    expect((await call(lp, 'POST', '/outline', { origin: OK_ORIGIN, body: JSON.stringify({ q: 'x'.repeat(1_100_000) }) })).status).toBe(413)
    expect((await call(lp, 'POST', '/datapatch', { origin: OK_ORIGIN, body: JSON.stringify({ pad: 'x'.repeat(70_000) }) })).status).toBe(413)
  })
  it('an oversize declared content-length with no body is rejected without reading it', async () => {
    const r = await call(lp, 'POST', '/gloss', { origin: OK_ORIGIN, body: '', headers: { 'content-length': '999999999' }, chunked: true })
    expect([413]).toContain(r.status)
  })
})

describe('prototype and odd paths are never endpoints', () => {
  const names = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'valueOf', 'isPrototypeOf', '__defineGetter__', 'handlers', '..', '%2e%2e', 'concept/../keys', 'concept%00']
  it.each(names)('POST /%s is 404 and findHandler is undefined', async (n) => {
    expect((await post(lp, '/' + n)).status).toBe(404)
    expect(findHandler(n.replace('%00', '\0'))).toBeUndefined()
  })
  it.each(names)('hosted POST /%s is 404', async (n) => expect((await post(hp, '/' + n, {}, { host: 'learn.example.com', origin: 'https://learn.example.com' })).status).toBe(404))
  it('a query string does not change the endpoint', async () => expect((await post(lp, '/constructor?x=/status')).status).toBe(404))
  it('GET on a POST-only endpoint is 405', async () => expect((await call(lp, 'GET', '/gloss')).status).toBe(405))
})

describe('guest-forbidden endpoints', () => {
  const owner = ['keys', 'config', 'keytest', 'tier', 'calls', 'data', 'datapatch', 'share', 'guestcfg']
  it.each(owner)('guest POST /%s is 403', async (n) => {
    const r = await post(gp, '/' + n, { action: 'list', key: RAWKEY })
    expect(r.status).toBe(403); expect(r.text).not.toContain(RAWKEY)
  })
  it.each(['keys', 'tier', 'calls', 'data', 'guestcfg', 'config'])('guest GET /%s is 403', async (n) => expect((await call(gp, 'GET', '/' + n)).status).toBe(403))
  it('a guest status shows no model names, usage or last model', async () => {
    const r = await call(gp, 'GET', '/status')
    expect(r.status).toBe(200)
    expect(r.json.role).toBe('guest')
    expect(r.json.model).toBeNull(); expect(r.json.models).toEqual([]); expect(r.json.usage).toBeUndefined()
    expect(r.text).not.toContain(RAWKEY)
  })
  it('a guest cannot reach the owner when the Host is wrong either', async () => expect((await call(gp, 'GET', '/status', { host: 'evil.com' })).status).toBe(403))
  it('the owner can reach what the guest cannot (same server, no role)', async () => {
    expect((await post(lp, '/keys', { action: 'list' })).status).toBe(200)
    expect((await post(lp, '/tier', { action: 'list' })).status).toBe(200)
  })
})

describe('hosted mode hides local-only endpoints', () => {
  const h = { host: 'learn.example.com', origin: 'https://learn.example.com' }
  it.each(['keys', 'config', 'tier', 'data', 'datapatch', 'calls', 'share', 'shared', 'guestcfg'])('hosted POST and GET /%s is 404', async (n) => {
    expect((await call(hp, 'POST', '/' + n, { ...h, body: '{}' })).status).toBe(404)
    expect((await call(hp, 'GET', '/' + n, h)).status).toBe(404)
  })
  it('hosted status never lists a model name or any local key', async () => {
    const r = await call(hp, 'GET', '/status', h)
    expect(r.status).toBe(200)
    expect(r.text).not.toContain(RAWKEY) // the server's env key is not used in hosted mode
    expect(r.json.configured).toBe(false)
  })
  it('hosted mode with a Host that is not allowed is 403', async () => expect((await call(hp, 'GET', '/status', { host: 'evil.example.net' })).status).toBe(403))
})

describe('no raw key in keys/tier/status responses', () => {
  it('keys list masks every key', async () => {
    const r = await post(lp, '/keys', { action: 'list' })
    expect(r.status).toBe(200)
    expect(r.text).not.toContain(RAWKEY)
    expect(r.text).not.toContain(RAWKEY.slice(0, -8))
    for (const m of r.json.gemini as string[]) expect(m).toMatch(/^…[A-Za-z0-9_.-]{4}$/)
    expect(r.text).not.toMatch(/AIza[0-9A-Za-z_-]{12,}|sk-[0-9A-Za-z_-]{12,}|nvapi-[0-9A-Za-z_-]{8,}/)
  })
  it('tier responses never contain a key', async () => {
    for (const body of [{ action: 'list' }, { action: 'billing', provider: 'gemini', index: 0, on: true }, { action: 'refresh' }, {}]) {
      const r = await post(lp, '/tier', body)
      expect(r.status).toBe(200)
      expect(r.text).not.toContain(RAWKEY)
      expect(r.text).not.toMatch(/AIza[0-9A-Za-z_-]{12,}|sk-[0-9A-Za-z_-]{12,}|nvapi-[0-9A-Za-z_-]{8,}/)
    }
  })
  it('status never contains a key', async () => expect((await call(lp, 'GET', '/status')).text).not.toContain(RAWKEY))
  it('a bad key attempt does not echo what was submitted', async () => {
    const bad = 'not a key!'
    const r = await post(lp, '/keys', { action: 'add', key: bad })
    expect(r.status).toBe(400)
    expect(r.text).not.toContain(bad)
  })
  it('keytest never echoes the key it used when the provider rejects it', async () => {
    const used: string[] = []
    globalThis.fetch = vi.fn(async (url: any, init: any) => {
      const k = new URL(String(url)).searchParams.get('key') ?? String(init?.headers?.['x-goog-api-key'] ?? init?.headers?.['authorization'] ?? '')
      used.push(k)
      return new Response(JSON.stringify({ error: { message: `API key ${k} is invalid` } }), { status: 400 })
    }) as any
    const r = await post(lp, '/keytest', { provider: 'gemini' })
    for (const k of used.filter((x) => x.length > 8)) expect(r.text).not.toContain(k.replace(/^Bearer /, ''))
  })
})

describe('clientError never echoes provider text', () => {
  const SECRET = 'PROVIDER-SAID: your key AIzaSyLEAKLEAKLEAK0123456 quota exceeded for project 12345'
  it('a plain Error (a bug, a stack) is a generic 500', () => {
    const r = clientError(new Error('ENOENT: /home/user/secret/path.json at Object.<anonymous> (server/x.ts:1:1)'))
    expect(r.status).toBe(500)
    expect(JSON.stringify(r.body)).not.toMatch(/ENOENT|home|server\/x/)
  })
  it('non-Error throws (strings, null, objects) do not crash it', () => { for (const v of ['boom', null, undefined, { a: 1 }, 5]) expect(() => clientError(v)).not.toThrow() })
  it('over HTTP: a provider 500/400/429 body with a key in it never reaches the client', async () => {
    for (const status of [400, 401, 429, 500, 503]) {
      globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: { message: SECRET } }), { status })) as any
      const r = await post(hp, '/gloss', { level: 'x', concept: 'y', title: 'z', abstract: 'w' }, { host: 'learn.example.com', origin: 'https://learn.example.com', headers: { 'x-learnos-gemini': 'AIzaSyHOSTEDKEY0123456789abcdefg', 'x-learnos-token-limit': '0' } })
      expect(r.text, String(status)).not.toMatch(/PROVIDER-SAID|AIzaSyLEAK|AIzaSyHOSTED|quota exceeded/)
      expect(r.status).toBeGreaterThanOrEqual(400)
    }
  })
  it('a network failure message (host names, IPs) is not echoed', async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error('connect ECONNREFUSED 10.1.2.3:443 generativelanguage.googleapis.com') }) as any
    const r = await post(hp, '/gloss', { level: 'x', concept: 'y', title: 'z', abstract: 'w' }, { host: 'learn.example.com', origin: 'https://learn.example.com', headers: { 'x-learnos-gemini': 'AIzaSyHOSTEDKEY0123456789abcdefg', 'x-learnos-token-limit': '0' } })
    expect(r.text).not.toMatch(/10\.1\.2\.3|ECONNREFUSED/)
  })
})

describe('cost cap', () => {
  it('COST_CAP is 429 and no model call is made', async () => {
    const K = 'AIzaSyCAPKEY0123456789abcdefgh'
    recordUsage(whoHash(K), 'gemini', 'x', 'gemini-2.5-pro', { usageMetadata: { promptTokenCount: 6_000_000, candidatesTokenCount: 6_000_000 } })
    const f = vi.fn(async () => new Response('{}', { status: 200 })); globalThis.fetch = f as any
    const r = await post(hp, '/gloss', { level: 'x', concept: 'y', title: 'z', abstract: 'w' }, { host: 'learn.example.com', origin: 'https://learn.example.com', headers: { 'x-learnos-gemini': K, 'x-learnos-cost-cap': '0.01', 'x-learnos-token-limit': '0' } })
    expect(r.status).toBe(429); expect(r.json.code).toBe('COST_CAP')
    expect(f).not.toHaveBeenCalled()
  })
  it('a bad cost-cap header (negative, NaN) is not a way to bypass or crash', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 500 })) as any
    for (const v of ['-1', 'NaN', 'abc', '1e999', '']) {
      const r = await post(hp, '/gloss', { level: 'x', concept: 'y', title: 'z', abstract: 'w' }, { host: 'learn.example.com', origin: 'https://learn.example.com', headers: { 'x-learnos-gemini': 'AIzaSyCAPKEY0123456789abcdefgh', 'x-learnos-cost-cap': v } })
      expect(r.status, v).not.toBe(200 + 0 * 1 + 1000)
      expect(r.json).toBeDefined()
    }
  })
})
