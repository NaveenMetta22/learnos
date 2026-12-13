// "Erase all my data" must also erase the copy saved on this computer, or the next start restores everything from it.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-erase-'))
process.env.LEARNOS_DATA_DIR = dir
const { handleApi } = await import('./api.ts')
const { backupDir, dataFile, loadSnapshot, saveSnapshot } = await import('./datafile.ts')

const HOST = 'localhost:8787'
const servers: http.Server[] = []
const listen = (ctx: object) => new Promise<number>((ok) => { const s = http.createServer((q, r) => { void handleApi(q, r, { allowed: [HOST], ...ctx } as any) }); servers.push(s); s.listen(0, '127.0.0.1', () => ok((s.address() as AddressInfo).port)) })
const post = (port: number, body: unknown, headers: Record<string, string> = { origin: `http://${HOST}` }) => new Promise<{ status: number; json: any }>((ok, no) => {
  const data = JSON.stringify(body)
  const req = http.request({ agent: false, port, host: '127.0.0.1', method: 'POST', path: '/dataerase', headers: { host: HOST, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers } }, (r) => { let t = ''; r.on('data', (c) => (t += c)); r.on('end', () => { let j: any = null; try { j = JSON.parse(t) } catch { /* keep null */ } ok({ status: r.statusCode ?? 0, json: j }) }) })
  req.on('error', no); req.end(data)
})
const snap = (n: number) => ({ app: 'learnos', schema: 2, exportedAt: '', tables: { courses: [{ id: `c${n}`, updatedAt: Date.now() + 5000 }] }, local: {} })
let local = 0, hosted = 0, guest = 0
beforeAll(async () => { local = await listen({ hosted: false }); hosted = await listen({ hosted: true }); guest = await listen({ hosted: false, role: 'guest' }) })
afterAll(() => { for (const s of servers) s.close(); fs.rmSync(dir, { recursive: true, force: true }) })

describe('erase the saved copy', () => {
  it('removes the file, its .bak and every backup, so nothing can be restored', async () => {
    saveSnapshot(snap(1), { backupGapMs: 0 }); saveSnapshot(snap(2), { backupGapMs: 0 }); saveSnapshot(snap(3), { backupGapMs: 0 })
    expect(loadSnapshot()).not.toBeNull()
    const r = await post(local, { confirm: 'erase' })
    expect(r.status).toBe(200)
    expect(r.json.erased).toBeGreaterThan(0)
    expect(fs.existsSync(dataFile())).toBe(false)
    expect(fs.existsSync(dataFile() + '.bak')).toBe(false)
    expect(fs.existsSync(backupDir()) ? fs.readdirSync(backupDir()).filter((n) => n.endsWith('.json')) : []).toEqual([])
    expect(loadSnapshot()).toBeNull()
  })
  it('needs the confirm word', async () => {
    saveSnapshot(snap(4), { backupGapMs: 0 })
    expect((await post(local, {})).status).toBe(400)
    expect(loadSnapshot()).not.toBeNull()
  })
  it('guests, hosted mode and other websites cannot erase', async () => {
    saveSnapshot(snap(5), { backupGapMs: 0 })
    expect((await post(guest, { confirm: 'erase' })).status).toBe(403)
    expect((await post(hosted, { confirm: 'erase' })).status).toBe(404)
    expect((await post(local, { confirm: 'erase' }, { origin: 'http://evil.example' })).status).toBe(403)
    expect((await post(local, { confirm: 'erase' }, {})).status).toBe(403)
    expect(loadSnapshot()).not.toBeNull()
  })
})
