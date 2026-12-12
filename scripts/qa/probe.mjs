// Security probes against a RUNNING local learnos server (fake AI recommended: see docs/RELEASE-CHECK.md).
// Usage: node scripts/qa/probe.mjs --base http://localhost:8787 [--metrics-token TOKEN] [--tablet http://127.0.0.1:PORT --owner 123456 --guest 654321]
// --tablet is a test harness that honours an x-fake-ip header (a real tablet server only sees the real source address).
// WARNING: the key test ADDS a fake key to the server's key store and removes it again. Use a scratch server, not your real one.
import http from 'node:http'
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d }
const base = new URL(arg('base', 'http://localhost:8787'))
const metricsToken = arg('metrics-token', '')
const tablet = arg('tablet', '')
const HOST = base.host
const ORIGIN = `http://${HOST}`
const FAKE = 'sk-or-v1-PROBEFAKEKEY0123456789abcdefZZ'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`) }

function req(u, { method = 'GET', path = '/', headers = {}, body, raw } = {}) {
  return new Promise((resolve) => {
    const data = body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)
    const r = http.request({ host: u.hostname, port: u.port, method, path, headers: { host: u.host, ...(data !== undefined ? { 'content-length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
      const ch = []; res.on('data', (c) => ch.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(ch).toString('utf8') }))
    })
    r.on('error', (e) => resolve({ status: 0, headers: {}, text: '', err: e.code || String(e) }))
    r.end(data)
  })
}
const J = { 'content-type': 'application/json', origin: ORIGIN }

// 0. server up
const h = await req(base, { path: '/healthz' })
check('healthz answers ok', h.status === 200 && h.text === 'ok', String(h.status))
const shell = await req(base, { path: '/' })

// 1. host / origin / content-type / size
check('bad Host header -> 403', (await req(base, { path: '/api/status', headers: { host: 'evil.example' } })).status === 403)
check('bad Origin on POST -> 403', (await req(base, { method: 'POST', path: '/api/status', headers: { ...J, origin: 'http://evil.example' }, body: '{}' })).status === 403)
check('POST without Origin -> 403', (await req(base, { method: 'POST', path: '/api/outline', headers: { 'content-type': 'application/json' }, body: '{}' })).status === 403)
check('POST text/plain -> 415', (await req(base, { method: 'POST', path: '/api/outline', headers: { 'content-type': 'text/plain', origin: ORIGIN }, body: '{}' })).status === 415)
const big = await req(base, { method: 'POST', path: '/api/concept', headers: J, body: '{"x":"' + 'a'.repeat(1_000_000) + '"}' })
check('oversize body (1 MB to /api/concept) -> 413', big.status === 413 || big.err === 'ECONNRESET', String(big.status || big.err))
for (const n of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) check(`/api/${n} -> 404`, (await req(base, { method: 'POST', path: '/api/' + n, headers: J, body: '{}' })).status === 404 && (await req(base, { path: '/api/' + n })).status !== 200)

// 2. traversal
for (const p of ['/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fetc/passwd', '/assets/..%2f..%2fpackage.json', '/assets/%2e%2e/%2e%2e/package.json', '/%00', '/..\\..\\package.json', '/.env.local', '/.learnos-keys.json', '/data/learnos-data.json', '/server/main.ts']) {
  const r = await req(base, { path: p })
  const leaked = /root:.*:0:0|"dependencies"|OPENROUTER_API_KEY|GEMINI_API_KEY/.test(r.text)
  const isShell = r.text === shell.text
  check(`not served: ${p}`, !leaked && (r.status === 404 || r.status === 400 || r.status === 403 || isShell), `${r.status}${isShell ? ' (app shell)' : ''}`)
}

// 3. metrics
check('/metrics without token -> 404', (await req(base, { path: '/metrics' })).status === 404)
check('/metrics wrong-length token -> 404 (no crash)', (await req(base, { path: '/metrics', headers: { 'x-metrics-token': 'x' } })).status === 404)
check('/metrics very long token -> 404', (await req(base, { path: '/metrics', headers: { 'x-metrics-token': 'x'.repeat(5000) } })).status === 404)
if (metricsToken) {
  check('/metrics same-length wrong token -> 404', (await req(base, { path: '/metrics', headers: { 'x-metrics-token': 'x'.repeat(metricsToken.length) } })).status === 404)
  check('/metrics right token -> 200 (positive control)', (await req(base, { path: '/metrics', headers: { 'x-metrics-token': metricsToken } })).status === 200)
} else console.log('SKIP  metrics positive control (no --metrics-token)')
check('/healthz exposes nothing but "ok"', h.text === 'ok')

// 4. headers
const hd = shell.headers
const want = { 'content-security-policy': /default-src 'self'/, 'x-content-type-options': /^nosniff$/, 'referrer-policy': /no-referrer/, 'permissions-policy': /.*/ }
console.log('Security headers on /:'); for (const k of Object.keys(want)) console.log(`  ${k}: ${hd[k] ?? '(missing)'}`)
for (const [k, re] of Object.entries(want)) check(`header ${k}`, k in hd && re.test(String(hd[k])))
const csp = String(hd['content-security-policy'] ?? '')
check('CSP: frame-ancestors none, no unsafe-eval, no wildcard script-src', /frame-ancestors 'none'/.test(csp) && !/unsafe-eval/.test(csp) && !/script-src[^;]*\*/.test(csp))
console.log(`  strict-transport-security: ${hd['strict-transport-security'] ?? '(off unless HSTS=1; correct for plain http)'}`)
check('no x-powered-by', !('x-powered-by' in hd))
check('API responses also carry nosniff', (await req(base, { path: '/api/status' })).headers['x-content-type-options'] === 'nosniff')
check('POST to a static path -> 405', (await req(base, { method: 'POST', path: '/index.html', headers: J, body: '{}' })).status === 405)

// 5. no raw key in responses
const add = await req(base, { method: 'POST', path: '/api/keys', headers: J, body: { action: 'add', provider: 'openrouter', key: FAKE, model: 'fake/alpha-free' } })
check('fake key added (setup)', add.status === 200, String(add.status))
const probes = [['GET', '/api/status'], ['POST', '/api/tier', {}], ['POST', '/api/keys', { action: 'list' }], ['GET', '/api/calls'], ['GET', '/api/data'], ['GET', '/api/guestcfg'], ['POST', '/api/keytest', { provider: 'openrouter' }], ['POST', '/api/config', {}]]
const bodiesAll = [add.text]
for (const [m, p, b] of probes) {
  const r = await req(base, { method: m, path: p, headers: m === 'POST' ? J : {}, body: b })
  bodiesAll.push(r.text, JSON.stringify(r.headers))
  const tail = FAKE.slice(-14)
  check(`no raw key in ${m} ${p}`, !r.text.includes(FAKE) && !r.text.includes(tail) && !r.text.includes(FAKE.slice(0, 22)), String(r.status))
}
const m = await req(base, { path: '/metrics', headers: { 'x-metrics-token': metricsToken } })
if (metricsToken) check('no raw key in /metrics', !m.text.includes(FAKE.slice(-14)))
await req(base, { method: 'POST', path: '/api/keys', headers: J, body: { action: 'remove', provider: 'openrouter' } })

// 6. tablet pairing (harness)
if (tablet) {
  const T = new URL(tablet), ownerC = arg('owner', '123456'), guestC = arg('guest', '654321')
  const TO = `http://${T.host}`, TJ = { 'content-type': 'application/json', origin: TO }
  const ip = (n) => ({ 'x-fake-ip': n })
  const noCookie = await req(T, { path: '/', headers: ip('192.168.1.50') })
  check('unpaired LAN device gets the pairing page (401)', noCookie.status === 401 && /Pair this device/.test(noCookie.text))
  check('unpaired LAN device cannot reach /api/status', (await req(T, { path: '/api/status', headers: ip('192.168.1.50') })).status === 401)
  const form = (code, a) => req(T, { method: 'POST', path: '/pair', headers: { 'content-type': 'application/x-www-form-urlencoded', ...ip(a) }, body: 'code=' + code })
  const codes = []; let lockedAt = 0
  for (let i = 0; i < 12; i++) { const r = await form(String(100000 + i * 7919).slice(0, 6), '192.168.1.60'); codes.push(r.status); if (r.status === 429 && !lockedAt) lockedAt = i + 1 }
  check('brute force locked out after 5 wrong codes (429)', lockedAt === 5, `statuses ${codes.join(',')}`)
  const afterLock = await form(ownerC, '192.168.1.60')
  check('locked address is refused even with the right code', afterLock.status === 429, String(afterLock.status))
  // global pause: many addresses failing together must not lock out the real code
  for (let n = 0; n < 40; n++) await form('000000', `192.168.2.${n + 1}`)
  const stillOk = await form(guestC, '192.168.1.71')
  check('right code still works after 40 wrong tries from many addresses', stillOk.status === 303, String(stillOk.status))
  const cookieOf = (r) => (r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ')
  const guestCookie = cookieOf(stillOk)
  check('pairing cookie is HttpOnly + SameSite=Strict', /HttpOnly/.test(String(stillOk.headers['set-cookie'])) && /SameSite=Strict/.test(String(stillOk.headers['set-cookie'])))
  const own = await form(ownerC, '192.168.1.72'); const ownerCookie = cookieOf(own)
  check('owner code pairs (303)', own.status === 303)
  check('cookie from another address is refused', (await req(T, { path: '/api/status', headers: { cookie: ownerCookie, ...ip('192.168.1.99') } })).status === 401)
  check('owner device reaches /api/status', (await req(T, { path: '/api/status', headers: { cookie: ownerCookie, ...ip('192.168.1.72') } })).status === 200)
  const gh = { cookie: guestCookie, ...ip('192.168.1.71') }
  check('guest device reaches /api/status', (await req(T, { path: '/api/status', headers: gh })).status === 200)
  for (const [m2, p, b] of [['POST', '/api/keys', { action: 'add', provider: 'openrouter', key: FAKE, model: 'a/b' }], ['POST', '/api/config', {}], ['POST', '/api/tier', {}], ['POST', '/api/keytest', { provider: 'openrouter' }], ['GET', '/api/data'], ['POST', '/api/data', {}], ['POST', '/api/datapatch', {}], ['GET', '/api/calls'], ['POST', '/api/guestcfg', {}], ['POST', '/api/share', {}]]) {
    const r = await req(T, { method: m2, path: p, headers: { ...(m2 === 'POST' ? TJ : {}), ...gh }, body: b })
    check(`guest forbidden: ${m2} ${p} -> 403`, r.status === 403, String(r.status))
  }
  const ownerKeys = await req(T, { method: 'POST', path: '/api/keys', headers: { ...TJ, cookie: ownerCookie, ...ip('192.168.1.72') }, body: { action: 'list' } })
  check('owner device may use /api/keys (positive control)', ownerKeys.status === 200, String(ownerKeys.status))
  await req(T, { method: 'POST', path: '/api/keys', headers: { ...TJ, cookie: ownerCookie, ...ip('192.168.1.72') }, body: { action: 'remove', provider: 'openrouter' } })
} else console.log('SKIP  tablet pairing probes (no --tablet harness URL)')

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
