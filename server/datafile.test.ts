import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { handleApi } from './api.ts'
import { DATA_MAX, dataFile, loadSnapshot, saveSnapshot } from './datafile.ts'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-data-'))
process.env.LEARNOS_DATA_DIR = path.join(dir, 'nested')
const snap = (n: number) => ({ app: 'learnos', schema: 2, exportedAt: '', tables: { courses: [{ id: `c${n}` }] }, local: {} })
let local: http.Server, hosted: http.Server, lp = 0, hp = 0
const listen = (h: boolean) => new Promise<http.Server>((ok) => { const s = http.createServer((q, r) => { void handleApi(q, r, { hosted: h, allowed: ['localhost:8787'] }) }); s.listen(0, '127.0.0.1', () => ok(s)) })
const call = (port: number, method: string, body?: string, headers: Record<string, string> = {}) => new Promise<{ status: number; text: string }>((ok, no) => {
  const req = http.request({ port, host: '127.0.0.1', method, path: '/data', headers: { host: 'localhost:8787', ...(body !== undefined ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) } : {}), ...headers } }, (r) => { let t = ''; r.on('data', (c) => (t += c)); r.on('end', () => ok({ status: r.statusCode ?? 0, text: t })) })
  req.on('error', no); req.end(body)
})
beforeAll(async () => { local = await listen(false); lp = (local.address() as AddressInfo).port; hosted = await listen(true); hp = (hosted.address() as AddressInfo).port })
afterAll(() => { local.close(); hosted.close(); fs.rmSync(dir, { recursive: true, force: true }) })

describe('local data snapshot', () => {
  it('round-trips over HTTP with a matching Origin', async () => {
    expect(JSON.parse((await call(lp, 'GET')).text).exists).toBe(false)
    expect((await call(lp, 'POST', JSON.stringify(snap(1)), { origin: 'http://localhost:8787' })).status).toBe(200)
    const j = JSON.parse((await call(lp, 'GET')).text)
    expect(j.exists).toBe(true)
    expect(j.snapshot.tables.courses[0].id).toBe('c1')
  })
  it('refuses a POST without Origin or with a foreign one, and changes nothing', async () => {
    expect((await call(lp, 'POST', JSON.stringify(snap(9)))).status).toBe(403)
    expect((await call(lp, 'POST', JSON.stringify(snap(9)), { origin: 'http://evil.test' })).status).toBe(403)
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c1')
  })
  it('keeps the previous copy as .bak and leaves no temp file', () => {
    saveSnapshot(snap(2))
    expect(JSON.parse(fs.readFileSync(dataFile() + '.bak', 'utf8')).tables.courses[0].id).toBe('c1')
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c2')
    expect(fs.readdirSync(path.dirname(dataFile())).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })
  it('falls back to .bak when the main file is damaged', () => {
    fs.writeFileSync(dataFile(), '{broken')
    expect((loadSnapshot()!.snapshot as any).tables.courses[0].id).toBe('c1')
  })
  it('rejects non-snapshots and oversize bodies', async () => {
    expect((await call(lp, 'POST', JSON.stringify({ hello: 1 }), { origin: 'http://localhost:8787' })).status).toBe(400)
    expect((await call(lp, 'POST', '{}', { origin: 'http://localhost:8787', 'content-length': String(DATA_MAX + 5000) })).status).toBe(413)
    expect(() => saveSnapshot({ ...snap(3), pad: 'x'.repeat(DATA_MAX) })).toThrow(/too large/)
  })
  it('is a 404 when hosted', async () => {
    expect((await call(hp, 'GET')).status).toBe(404)
    expect((await call(hp, 'POST', JSON.stringify(snap(5)), { origin: 'http://localhost:8787' })).status).toBe(404)
  })
})

describe('encrypted copy', () => {
  const env = { app: 'learnos', v: 1, kdf: 'PBKDF2-SHA256', iter: 1, salt: 's', rsalt: 'r', iv: 'i', ct: 'c', wrap: { iv: 'i', ct: 'c' }, rwrap: { iv: 'i', ct: 'c' } }
  it('is not replaced by plain content unless allowed', () => {
    saveSnapshot(env)
    expect(() => saveSnapshot(snap(7))).toThrow(/protected/)
    expect(() => saveSnapshot({ ...snap(7), allowPlain: true })).not.toThrow()
    expect(JSON.stringify(loadSnapshot()!.snapshot)).not.toContain('allowPlain')
  })
})
