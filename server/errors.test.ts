import http from 'node:http'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { errorHandler, shellStatus } from './errors.ts'
import { handleApi } from './api.ts'

let server: http.Server
let base = ''
let port = 0
beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const app = express()
  app.use('/api/boom', () => { throw new Error('secret stack detail at /srv/learnos/server/api.ts') })
  app.get('/boom', () => { throw new Error('secret stack detail at /srv/learnos/server/api.ts') })
  app.use('/api', (req, res) => { void handleApi(req, res, { hosted: false, allowed: [`127.0.0.1:${port}`] }) })
  app.use(errorHandler)
  server = app.listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  port = (server.address() as AddressInfo).port
  base = `http://127.0.0.1:${port}`
})
afterAll(() => { server.close(); vi.restoreAllMocks() })

for (const env of ['production', 'development']) {
  it(`hides stacks on a plain 500 (NODE_ENV=${env})`, async () => {
    const old = process.env.NODE_ENV
    process.env.NODE_ENV = env
    const r = await fetch(`${base}/boom`)
    process.env.NODE_ENV = old
    const t = await r.text()
    expect(r.status).toBe(500)
    expect(r.headers.get('content-type')).toContain('text/plain')
    expect(t).toBe('Something went wrong on the server.')
  })
}
it('returns JSON {error, code:SERVER} for /api paths without a stack', async () => {
  const r = await fetch(`${base}/api/boom`)
  const j = await r.json()
  expect(r.status).toBe(500)
  expect(j).toEqual({ error: 'Something went wrong on the server.', code: 'SERVER' })
})
it('answers a malformed JSON body with a 400 JSON error', async () => {
  const r = await fetch(`${base}/api/keytest`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: '{not json' })
  const j = await r.json()
  expect(r.status).toBe(400)
  expect(typeof j.error).toBe('string')
  expect(j.code).toBe('BAD_BODY')
})
it('serves the shell with 200 only for / and /index.html', () => {
  expect(shellStatus('/')).toBe(200)
  expect(shellStatus('/index.html')).toBe(200)
  expect(shellStatus('/nope')).toBe(404)
})
