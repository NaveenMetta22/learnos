// Shared setup: the app's /api calls are answered in Node by handleApi (hosted mode) running against the fake AI. No network, no real key.
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
process.env.LEARNOS_IP_RATE = '100000'
process.env.LEARNOS_USER_CAP = '100000'
process.env.LEARNOS_KEYS_FILE = path.join(os.tmpdir(), 'learnos-pw-keys.json')
const { handleApi } = await import('../../server/api.ts')
const { createFakeAI, FAKE_HEADERS } = await import('../../server/fakeai.ts')

export const HOST = '127.0.0.1:5173'
export const fake = createFakeAI() // tests may set fake.tweak (reset it in beforeEach)
globalThis.fetch = fake.fetch // the server's outgoing provider calls; Playwright's browser traffic does not use it
const srv = http.createServer((q, r) => { void handleApi(q, r, { hosted: true, allowed: [HOST] }) })
await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok))
const port = (srv.address() as AddressInfo).port
srv.unref()

export const FAKE_KEY_TEXT = 'sk-or-v1-FAKEKEY0123456789abcdefQA'
export const bodies: string[] = [] // every API response body, for leak checks

const call = (p: string, body: string) => new Promise<{ status: number; text: string }>((ok, no) => {
  const req = http.request({ port, host: '127.0.0.1', method: 'POST', path: p, headers: { host: HOST, origin: `http://${HOST}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...FAKE_HEADERS } }, (r) => {
    let t = ''
    r.on('data', (c) => (t += c)); r.on('end', () => ok({ status: r.statusCode ?? 0, text: t }))
  })
  req.on('error', no); req.end(body)
})

export async function setup(page: Page, seed: Record<string, string> = {}, opts: { keyed?: boolean } = {}) {
  // the owner-mode key store (a file on the real server) is faked in memory; the list shows the key masked, like the real one
  let or: { key: string; model: string } | null = opts.keyed === false ? null : { key: 'sk-o…bQA', model: 'fake/alpha-free' }
  const list = () => ({ gemini: [], openrouter: or, nvidia: null, custom: null, search: null })
  await page.addInitScript((s) => { if (!sessionStorage.getItem('pw-seeded')) { sessionStorage.setItem('pw-seeded', '1'); localStorage.setItem('learnos.age13', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v) } }, seed)
  await page.route('**/api/**', async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname.replace(/^\/api/, '')
    if (p === '/keys') { const b = JSON.parse(req.postData() ?? '{}'); if (b.action === 'add' && b.provider === 'openrouter') or = { key: 'sk-o…' + String(b.key).slice(-3), model: b.model === 'auto' ? 'fake/alpha-free' : b.model }; if (b.action === 'remove') or = null; return route.fulfill({ json: list() }) }
    if (p === '/config') { const b = JSON.parse(req.postData() ?? '{}'); or = { key: 'sk-o…' + String(b.key).slice(-3), model: 'fake/alpha-free' }; return route.fulfill({ json: { ok: true } }) }
    if (p === '/status') return route.fulfill({ json: { configured: !!or, provider: or ? 'openrouter' : null, model: or ? 'fake/alpha-free' : null, models: ['fake/alpha-free'] } })
        // the on-disk copy is faked as "none yet, saves accepted": the browser database (IndexedDB) stays the real working copy
    if (p === '/data' || p === '/datapatch') return route.fulfill({ json: req.method() === 'GET' ? { exists: false } : { ok: true, synced: true, savedAt: new Date().toISOString() } })
    if (p === '/guestcfg') return route.fulfill({ json: {} })
    if (req.method() !== 'POST') { console.log('UNFAKED', req.method(), p); return route.fulfill({ status: 404, json: { error: 'not faked' } }) }
    const r = await call(p, req.postData() ?? '{}')
    if (p === '/concept' && r.status === 200) { // the real model still writes a minimal (unshown) explanation for More questions; the fake omits it and the client drops such rungs
      const j = JSON.parse(r.text); for (const g of j.rungs ?? []) g.explanation ||= 'Minimal.'; r.text = JSON.stringify(j)
    }
    bodies.push(r.text)
    return route.fulfill({ status: r.status, contentType: 'application/json', body: r.text })
  })
}
