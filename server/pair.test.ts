import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPairing, isLoopback, isPrivate4, lanAddresses, lanOrigins } from './pair.ts'
import { handleApi } from './api.ts'
import { logCall, recentCalls, resetCalls, CALLS_MAX } from './calllog.ts'
import { recordTokens } from './tokens.ts'
import { putShared, listShared, getShared } from './share.ts'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-net-'))
process.env.LEARNOS_DATA_DIR = path.join(dir, 'd')
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

function ask(p: ReturnType<typeof createPairing>, o: { ip?: string; method?: string; url?: string; cookie?: string; body?: string }) {
  const req: any = new EventEmitter()
  Object.assign(req, { socket: { remoteAddress: o.ip ?? '192.168.1.20' }, method: o.method ?? 'GET', url: o.url ?? '/', headers: o.cookie ? { cookie: o.cookie } : {}, destroy() {} })
  const out: { status: number; headers: Record<string, any>; text: string; pass: boolean; done: Promise<void> } = { status: 0, headers: {}, text: '', pass: false, done: Promise.resolve() }
  let fin: () => void = () => {}
  out.done = new Promise((r) => { fin = r })
  const res: any = { statusCode: 0, setHeader: (k: string, v: any) => { out.headers[k.toLowerCase()] = v }, end: (t?: string) => { out.status = res.statusCode; out.text = t ?? ''; fin() } }
  out.pass = p.handle(req, res)
  if (out.pass) fin()
  if (o.body !== undefined) queueMicrotask(() => { req.emit('data', o.body); req.emit('end') })
  return out
}
const cookieVal = (h: any, name: string) => [].concat(h['set-cookie'] ?? []).map((c: string) => c.split(';')[0]).find((c: string) => c.startsWith(name + '='))

describe('tablet and guest pairing', () => {
  it('lets this computer through without a code', () => { const p = createPairing({ code: '123456' }); expect(ask(p, { ip: '127.0.0.1' }).pass).toBe(true); expect(ask(p, { ip: '::1' }).pass).toBe(true); expect(ask(p, { ip: '::ffff:127.0.0.1' }).pass).toBe(true) })
  it('shows the pairing page to other devices for pages and the API alike', async () => {
    const p = createPairing({ code: '123456' })
    for (const url of ['/', '/assets/app.js', '/api/status', '/api/data']) { const r = ask(p, { url }); await r.done; expect(r.pass).toBe(false); expect(r.status).toBe(401); expect(r.text).toContain('Pair this device') }
  })
  it('turns the right code into an HttpOnly SameSite=Strict cookie with a 32-byte token', async () => {
    const p = createPairing({ code: '123456' })
    const r = ask(p, { method: 'POST', url: '/pair', body: 'code=123456' }); await r.done
    expect(r.status).toBe(303)
    const c = String(r.headers['set-cookie'])
    expect(c).toMatch(/HttpOnly/); expect(c).toMatch(/SameSite=Strict/)
    const tok = cookieVal(r.headers, 'learnos_pair')!.split('=')[1]
    expect(Buffer.from(tok, 'base64url').length).toBe(32)
    expect(ask(p, { cookie: `learnos_pair=${tok}` }).pass).toBe(true)
    expect(ask(p, { cookie: 'learnos_pair=forged' }).pass).toBe(false)
  })
  it('accepts the code in the link and redirects to /', async () => {
    const p = createPairing({ code: '123456' })
    const r = ask(p, { url: '/?pair=123456' }); await r.done
    expect(r.status).toBe(303); expect(r.headers.location).toBe('/')
  })
  it('counts wrong codes and locks for 10 minutes after 5', async () => {
    let t = 1000
    const p = createPairing({ code: '123456', now: () => t })
    for (let i = 0; i < 4; i++) { const r = ask(p, { method: 'POST', url: '/pair', body: 'code=000000' }); await r.done; expect(r.status).toBe(401) }
    const fifth = ask(p, { method: 'POST', url: '/pair', body: 'code=000000' }); await fifth.done; expect(fifth.status).toBe(429)
    const right = ask(p, { method: 'POST', url: '/pair', body: 'code=123456' }); await right.done; expect(right.status).toBe(429) // even the right code
    t += 10 * 60_000 + 1
    const later = ask(p, { method: 'POST', url: '/pair', body: 'code=123456' }); await later.done; expect(later.status).toBe(303)
  })
  it('gives owner and guest separate cookies and roles', async () => {
    const p = createPairing({ code: '111111', guestCode: '222222' })
    const o = ask(p, { method: 'POST', url: '/pair', body: 'code=111111' }); await o.done
    const g = ask(p, { method: 'POST', url: '/pair', body: 'code=222222' }); await g.done
    const oc = cookieVal(o.headers, 'learnos_pair')!, gc = cookieVal(g.headers, 'learnos_guest')!
    expect(oc).toBeTruthy(); expect(gc).toBeTruthy(); expect(cookieVal(g.headers, 'learnos_pair')).toBeUndefined()
    expect(String(g.headers['set-cookie'])).toContain('learnos_role=guest')
    const role = (cookie: string) => { const q: any = ask(p, { cookie }); return q.pass }
    expect(role(oc)).toBe(true); expect(role(gc)).toBe(true)
    expect(role(oc.replace('learnos_pair', 'learnos_guest'))).toBe(false) // an owner token is no guest token and the other way round
    expect(role(gc.replace('learnos_guest', 'learnos_pair'))).toBe(false)
  })
  it('turns guests off with a null guest code', async () => {
    const p = createPairing({ code: '111111', guestCode: null })
    expect(p.guestCode).toBeNull()
    const r = ask(p, { method: 'POST', url: '/pair', body: 'code=222222' }); await r.done; expect(r.status).toBe(401)
  })
  it('makes different owner and guest codes of six digits', () => { const p = createPairing(); expect(p.code).toMatch(/^\d{6}$/); expect(p.guestCode).toMatch(/^\d{6}$/); expect(p.guestCode).not.toBe(p.code) })
})

describe('pairing across restarts, per-address lockout and address binding', () => {
  const tdir = fs.mkdtempSync(path.join(dir, 'tok-'))
  const pairOn = async (p: ReturnType<typeof createPairing>, ip: string, code = '123456') => { const r = ask(p, { ip, method: 'POST', url: '/pair', body: `code=${code}` }); await r.done; return r }
  it('keeps paired devices after a restart, stores only hashes, with owner-only file mode', async () => {
    const file = path.join(tdir, 'pairing-tokens.json')
    const a = createPairing({ code: '123456', tokenFile: file })
    const r = await pairOn(a, '192.168.1.20')
    const tok = cookieVal(r.headers, 'learnos_pair')!.split('=')[1]
    expect(fs.readFileSync(file, 'utf8')).not.toContain(tok)
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    const b = createPairing({ code: '999999', tokenFile: file }) // a new start, new codes
    expect(b.paired()).toBe(1)
    expect(ask(b, { ip: '192.168.1.20', cookie: `learnos_pair=${tok}` }).pass).toBe(true)
  })
  it('forgets a device after 30 days', async () => {
    const file = path.join(tdir, 'exp.json')
    let t = 1_000_000
    const a = createPairing({ code: '123456', tokenFile: file, now: () => t })
    const tok = cookieVal((await pairOn(a, '192.168.1.20')).headers, 'learnos_pair')!.split('=')[1]
    t += 29 * 24 * 3600_000
    expect(ask(a, { ip: '192.168.1.20', cookie: `learnos_pair=${tok}` }).pass).toBe(true)
    t += 2 * 24 * 3600_000
    expect(ask(a, { ip: '192.168.1.20', cookie: `learnos_pair=${tok}` }).pass).toBe(false)
    expect(createPairing({ code: '1', tokenFile: file, now: () => t }).paired()).toBe(0)
  })
  it('refuses a token used from another address', async () => {
    const p = createPairing({ code: '123456' })
    const tok = cookieVal((await pairOn(p, '192.168.1.20')).headers, 'learnos_pair')!.split('=')[1]
    expect(ask(p, { ip: '192.168.1.20', cookie: `learnos_pair=${tok}` }).pass).toBe(true)
    expect(ask(p, { ip: '192.168.1.99', cookie: `learnos_pair=${tok}` }).pass).toBe(false)
  })
  it('locks only the address that guessed wrong, not the owner on another address', async () => {
    const p = createPairing({ code: '123456' })
    for (let i = 0; i < 5; i++) await pairOn(p, '192.168.1.66', '000000')
    expect((await pairOn(p, '192.168.1.66')).status).toBe(429)
    expect((await pairOn(p, '192.168.1.20')).status).toBe(303)
  })
  it('pauses everyone briefly when many addresses fail together', async () => {
    let t = 5000
    const p = createPairing({ code: '123456', now: () => t })
    for (let i = 0; i < 30; i++) await pairOn(p, `192.168.2.${i + 1}`, '000000')
    expect((await pairOn(p, '192.168.1.21', '000000')).status).toBe(429) // more guessing is paused for everyone
    expect((await pairOn(p, '192.168.1.20')).status).toBe(303) // but the right code from an address that is not locked still works
    t += 61_000
    expect((await pairOn(p, '192.168.1.20')).status).toBe(303)
  })
})

describe('LAN addresses and origins', () => {
  it('knows loopback and private ranges', () => {
    expect(isLoopback('127.0.0.1') && isLoopback('::1')).toBe(true); expect(isLoopback('192.168.1.2')).toBe(false)
    for (const a of ['10.0.0.5', '192.168.1.9', '172.16.0.1', '172.31.255.1']) expect(isPrivate4(a)).toBe(true)
    for (const a of ['8.8.8.8', '172.32.0.1', '169.254.1.1', '100.64.0.1']) expect(isPrivate4(a)).toBe(false)
  })
  it('lists only private non-internal IPv4 addresses and builds the allow-list', () => {
    const ifs: any = { lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }], eth0: [{ family: 'IPv4', address: '192.168.1.7', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }], wan: [{ family: 'IPv4', address: '203.0.113.9', internal: false }] }
    expect(lanAddresses(ifs)).toEqual(['192.168.1.7'])
    expect(lanOrigins(['192.168.1.7'], 8787)).toEqual(['192.168.1.7:8787'])
  })
})

describe('the AI call list', () => {
  it('keeps sizes only, newest first, bounded', () => {
    resetCalls()
    logCall({ type: 'concept', provider: 'gemini', model: 'm', tokensIn: 10, tokensOut: 5, charsIn: 40, charsOut: 20, ms: 12, ok: true, ...({ prompt: 'SECRET TEXT', url: 'https://x/?q=secret' } as any) })
    logCall({ type: 'grade', provider: 'gemini', ok: false, code: 'RETRY' })
    const rows = recentCalls()
    expect(rows[0].type).toBe('grade'); expect(rows[0].code).toBe('RETRY'); expect(rows[1].tokensIn).toBe(10)
    expect(JSON.stringify(rows)).not.toMatch(/SECRET|https/)
    expect(fs.readFileSync(path.join(process.env.LEARNOS_DATA_DIR!, 'calls.jsonl'), 'utf8')).not.toMatch(/SECRET/)
    for (let i = 0; i < CALLS_MAX + 20; i++) logCall({ type: 'x', ok: true })
    expect(recentCalls().length).toBe(CALLS_MAX)
  })
  it('does not repeat rows that are both in memory and in the file', () => {
    resetCalls()
    logCall({ type: 'a', ok: true }); logCall({ type: 'b', ok: true })
    const t = recentCalls().map((r) => r.type)
    expect(t.slice(0, 2)).toEqual(['b', 'a'])
    expect(t.filter((x) => x === 'a').length).toBe(1)
  })
})

// ---- roles over HTTP ----
let srv: http.Server, port = 0
const call = (role: 'owner' | 'guest' | undefined, method: string, p: string, body?: unknown, headers: Record<string, string> = {}, hostedFlag = false) => new Promise<{ status: number; json: any }>((ok, no) => {
  const s = http.createServer((q, r) => { void handleApi(q, r, { hosted: hostedFlag, allowed: ['localhost:8787'], role, lan: true, guests: true }) })
  s.listen(0, '127.0.0.1', () => {
    const data = body === undefined ? undefined : JSON.stringify(body)
    const req = http.request({ port: (s.address() as AddressInfo).port, host: '127.0.0.1', method, path: p, headers: { host: 'localhost:8787', origin: 'http://localhost:8787', ...(data ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(data)) } : {}), ...headers } }, (r) => { let t = ''; r.on('data', (c) => (t += c)); r.on('end', () => { s.close(); ok({ status: r.statusCode ?? 0, json: t ? JSON.parse(t) : null }) }) })
    req.on('error', no); req.end(data)
  })
})
beforeAll(() => { srv = http.createServer(); port = 0 }) // keeps the lint rule about unused imports quiet
afterAll(() => { srv.close(); void port })

describe('owner and guest roles', () => {
  it('blocks a guest from keys, config, calls, data, share and guest settings', async () => {
    for (const [m, n] of [['POST', 'keys'], ['POST', 'config'], ['POST', 'keytest'], ['GET', 'calls'], ['GET', 'data'], ['POST', 'data'], ['POST', 'share'], ['GET', 'guestcfg'], ['POST', 'guestcfg']] as const) {
      const r = await call('guest', m, '/' + n, m === 'POST' ? { action: 'x' } : undefined)
      expect(r.status, n).toBe(403)
    }
  })
  it('lets the owner reach them', async () => {
    expect((await call('owner', 'GET', '/calls')).status).toBe(200)
    expect((await call('owner', 'GET', '/guestcfg')).json.guests).toBe(true)
    expect((await call(undefined, 'GET', '/data')).status).toBe(200)
  })
  it('shows a guest no model names and the status role', async () => {
    const r = await call('guest', 'GET', '/status')
    expect(r.json.role).toBe('guest'); expect(r.json.models).toEqual([]); expect(r.json.usage).toBeUndefined()
  })
  it('stops guests at the shared daily cap when they use the owner keys', async () => {
    expect((await call('owner', 'POST', '/guestcfg', { keys: true, cap: 2000 })).json).toEqual({ keys: true, cap: 2000 })
    recordTokens('guest', 'gemini', 'gloss', 1500, 600)
    const r = await call('guest', 'POST', '/gloss', { level: 'x', concept: 'x', title: 'x', abstract: 'x' })
    expect(r.status).toBe(429); expect(r.json.code).toBe('TOKEN_LIMIT')
  })
  it('does not use the owner keys for guests unless allowed', async () => {
    await call('owner', 'POST', '/guestcfg', { keys: false, cap: 50000 })
    const r = await call('guest', 'POST', '/gloss', { level: 'x', concept: 'x', title: 'x', abstract: 'x' })
    expect(r.json.code).not.toBe('TOKEN_LIMIT'); expect(r.status).toBeGreaterThanOrEqual(400)
  })
  it('hides the sharing endpoints when hosted', async () => {
    for (const n of ['shared', 'guestcfg', 'calls']) expect((await call(undefined, 'GET', '/' + n, undefined, {}, true)).status).toBe(404)
  })
})

describe('what is shared', () => {
  const pack: any = {
    app: 'learnos-pack', version: 1, title: 'Plants', notes: { c1: 'MY PRIVATE NOTE' }, evidence: [{ answer: 'x' }], apiKey: 'AIza-SECRETKEY',
    intent: { level: 'high', stage: 'high', subject: 'Biology', region: 'general', topic: 't', goal: 'g', place: 'My House Street' },
    concepts: [{ id: 'c1', title: 'Leaf', oneLine: 'A leaf', prereqs: [], items: [{ answer: 'ANSWER KEY' }] }],
    lessons: { c1: { context: 'ctx', needsFirst: [], wonder: 'w', readNext: [], misconceptions: [], rungs: [{ rung: 0, label: 'L', predict: 'p', explanation: 'e', example: 'x', items: [{ prompt: 'q', referenceAnswer: 'ANSWER KEY' }], hints: ['HINT'], afterwards: 'AFTER' }] }, zzz: { context: 'orphan' } },
  }
  it('stores and serves only whitelisted lesson text, with the owner first name', async () => {
    expect((await call('owner', 'POST', '/share', { id: 'course1', by: 'Ada Lovelace', pack })).status).toBe(200)
    const list = (await call('guest', 'GET', '/shared')).json
    expect(list.by).toBe('Ada'); expect(list.items).toHaveLength(1)
    const got = (await call('guest', 'GET', '/shared?id=course1')).json
    const text = JSON.stringify(got)
    for (const bad of ['PRIVATE NOTE', 'ANSWER KEY', 'HINT', 'AFTER', 'SECRETKEY', 'My House', 'orphan', 'evidence']) expect(text).not.toContain(bad)
    expect(got.lessons.c1.rungs[0].explanation).toBe('e')
    expect(fs.readFileSync(path.join(process.env.LEARNOS_DATA_DIR!, 'shared.json'), 'utf8')).not.toMatch(/ANSWER KEY|PRIVATE NOTE/)
  })
  it('is read-only for guests: no write, and removing is the owner only', async () => {
    expect((await call('guest', 'POST', '/share', { id: 'course1', remove: true })).status).toBe(403)
    expect(listShared().items).toHaveLength(1)
    expect((await call('owner', 'POST', '/share', { id: 'course1', remove: true })).status).toBe(200)
    expect(getShared('course1')).toBeNull()
    expect(() => putShared('a', '', { app: 'other' })).toThrow()
  })
})
