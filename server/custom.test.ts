import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { backupOrder, customCall, hostedEnv, pickModels, provider } from './api.ts'
import { checkAddrs, checkBase, customPost, setTransport } from './custom.ts'

const KEY = 'sk-TESTCUSTOMKEY0123456789abc'
afterEach(() => setTransport())

describe('custom base URL validator', () => {
  const ok: [string, boolean, string][] = [
    ['https://api.moonshot.ai/v1', true, 'https://api.moonshot.ai/v1/chat/completions'],
    ['https://api.deepseek.com', true, 'https://api.deepseek.com/chat/completions'],
    ['https://api.anthropic.com/v1/', true, 'https://api.anthropic.com/v1/chat/completions'],
    ['https://api.example.com/v1/chat/completions', true, 'https://api.example.com/v1/chat/completions'],
    ['HTTPS://API.EXAMPLE.COM/v1', true, 'https://api.example.com/v1/chat/completions'], // uppercase host
    ['https://api.example.com./v1', true, 'https://api.example.com./v1/chat/completions'], // trailing dot is the same host
    ['https://api.example.com:443/v1', true, 'https://api.example.com/v1/chat/completions'],
    ['http://localhost:11434/v1', false, 'http://localhost:11434/v1/chat/completions'],
    ['http://127.0.0.1:1234/v1', false, 'http://127.0.0.1:1234/v1/chat/completions'],
    ['http://[::1]:1234/v1', false, 'http://[::1]:1234/v1/chat/completions'],
    ['https://api.example.com:8443/v1', false, 'https://api.example.com:8443/v1/chat/completions'], // odd port is fine in dev only
  ]
  it.each(ok)('accepts %s (hosted=%s)', (raw, hosted, want) => {
    expect(checkBase(raw, hosted).url.href).toBe(want)
  })
  const no: [string, boolean][] = [
    ['http://api.example.com/v1', true], // http in hosted mode
    ['http://api.example.com/v1', false], // http to a non-local host in dev
    ['http://localhost:11434/v1', true],
    ['http://127.0.0.1/v1', true],
    ['https://127.0.0.1/v1', true],
    ['https://169.254.169.254/latest', true],
    ['https://169.254.169.254/latest', false],
    ['http://169.254.169.254/latest', false],
    ['https://[::1]/v1', true],
    ['https://[fd00:ec2::254]/v1', false],
    ['https://user:pw@api.example.com/v1', true],
    ['https://user@api.example.com/v1', false],
    ['https://api.example.com:8443/v1', true], // non-443 in hosted mode
    ['https://2130706433/v1', true], // decimal IPv4
    ['https://0x7f000001/v1', true], // hex
    ['https://0177.0.0.1/v1', true], // octal
    ['https://0x7f.1/v1', true], // mixed
    ['https://127.1/v1', true], // short form
    ['https://10.0.0.5/v1', false],
    ['https://[::ffff:127.0.0.1]/v1', true], // IPv4-mapped IPv6
    ['https://[::ffff:7f00:1]/v1', false],
    ['https://localhost/v1', true],
    ['https://metadata.google.internal/v1', true],
    ['https://printer.local/v1', false],
    ['https://intranet/v1', false], // single-label name
    ['https://api.example.com/v1?x=1', true],
    ['https://api.example.com/v1#frag', true],
    ['https://api.example.com/v1 evil', true],
    ['ftp://api.example.com/v1', true],
    ['file:///etc/passwd', false],
    ['javascript:alert(1)', false],
    ['', true],
    ['not a url', false],
  ]
  it.each(no)('rejects %s (hosted=%s)', (raw, hosted) => {
    expect(() => checkBase(raw, hosted)).toThrow()
  })
  it('loopback is not accepted just because the hostname says so when hosted, and dev loopback only allows loopback addresses', () => {
    expect(() => checkBase('http://localhost/v1', true)).toThrow()
    expect(() => checkAddrs([{ address: '127.0.0.1' }, { address: '10.0.0.1' }], true)).toThrow()
    expect(() => checkAddrs([{ address: '::1' }], true)).not.toThrow()
  })
  it('resolved addresses are re-checked: one private answer blocks the host', () => {
    expect(() => checkAddrs([{ address: '93.184.216.34' }], false)).not.toThrow()
    for (const a of ['10.1.1.1', '127.0.0.1', '169.254.169.254', '192.168.1.1', '172.16.0.1', '100.64.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '::7f00:1', '2002:7f00:1::', '0.0.0.0']) {
      expect(() => checkAddrs([{ address: '93.184.216.34' }, { address: a }], false), a).toThrow()
    }
    expect(() => checkAddrs([], false)).toThrow()
  })
})

describe('custom provider call', () => {
  const server = (handler: http.RequestListener) => new Promise<{ s: http.Server; port: number }>((ok) => {
    const s = http.createServer(handler)
    s.listen(0, '127.0.0.1', () => ok({ s, port: (s.address() as AddressInfo).port }))
  })

  it('posts to {base}/chat/completions with a bearer key, no response_format, and picks the strong model for the strong tier', async () => {
    const seen: { url?: string; auth?: string; body?: any }[] = []
    const { s, port } = await server((q, r) => {
      let t = ''
      q.on('data', (c) => (t += c))
      q.on('end', () => { seen.push({ url: q.url, auth: q.headers.authorization, body: JSON.parse(t) }); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ choices: [{ message: { content: '{"ok":1}' } }] })) })
    })
    try {
      const env = { CUSTOM_API_KEY: KEY, CUSTOM_BASE_URL: `http://127.0.0.1:${port}/v1`, CUSTOM_MODEL: 'fast-m', CUSTOM_STRONG_MODEL: 'strong-m' }
      expect(await customCall(env, 'sys', 'usr', 'fast')).toBe('{"ok":1}')
      expect(await customCall(env, 'sys', 'usr', 'strong')).toBe('{"ok":1}')
      expect(seen.map((x) => x.url)).toEqual(['/v1/chat/completions', '/v1/chat/completions'])
      expect(seen.every((x) => x.auth === `Bearer ${KEY}`)).toBe(true)
      expect(seen.map((x) => x.body.model)).toEqual(['fast-m', 'strong-m'])
      for (const x of seen) { expect('response_format' in x.body).toBe(false); expect(x.body.temperature).toBe(0.4); expect(x.body.messages).toHaveLength(2) }
    } finally { s.close() }
  })

  it('never follows a redirect', async () => {
    let hits = 0
    const { s: target, port: tp } = await server((_q, r) => { hits++; r.end('{}') })
    const { s, port } = await server((_q, r) => { r.statusCode = 302; r.setHeader('location', `http://127.0.0.1:${tp}/steal`); r.end() })
    try {
      const r = await customPost(`http://127.0.0.1:${port}/v1`, KEY, {}, false)
      expect(r.status).toBe(302)
      await expect(customCall({ CUSTOM_API_KEY: KEY, CUSTOM_BASE_URL: `http://127.0.0.1:${port}/v1`, CUSTOM_MODEL: 'm' }, 's', 'u', 'fast')).rejects.toThrow()
      expect(hits).toBe(0)
    } finally { s.close(); target.close() }
  })

  it('caps the response at 1 MB', async () => {
    const { s, port } = await server((_q, r) => { r.end('x'.repeat(1_200_000)) })
    try {
      await expect(customPost(`http://127.0.0.1:${port}/v1`, KEY, {}, false)).rejects.toThrow()
    } finally { s.close() }
  })

  it('hosted mode refuses a loopback base before any request', async () => {
    const { s, port } = await server((_q, r) => { r.end('{}') })
    try {
      await expect(customPost(`http://127.0.0.1:${port}/v1`, KEY, {}, true)).rejects.toThrow()
    } finally { s.close() }
  })

  it('the key never reaches logs or errors, even when the provider echoes it', async () => {
    const logs: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')) })
    setTransport(async () => ({ status: 401, body: `bad key ${KEY}` }))
    try {
      const env = hostedEnv({ 'x-learnos-custom-key': KEY, 'x-learnos-custom-base': 'https://api.example.com/v1', 'x-learnos-custom-model': 'mod-1' })
      expect(env.env.CUSTOM_API_KEY).toBe(KEY)
      expect(env.secrets).toContain(KEY)
      const e: any = await customCall(env.env, 's', 'u', 'fast').catch((x) => x)
      expect(String(e.message)).not.toContain(KEY)
      expect(String(e.message)).not.toContain('api.example.com')
      expect(logs.join('\n')).not.toContain(KEY)
    } finally { spy.mockRestore() }
  })
})

describe('chain order and models', () => {
  const all = { GEMINI_API_KEY: 'g', OPENROUTER_API_KEY: 'o', OPENROUTER_MODEL: 'a/b', NVIDIA_API_KEY: 'n', CUSTOM_API_KEY: KEY, CUSTOM_BASE_URL: 'https://api.example.com/v1', CUSTOM_MODEL: 'm' }
  it('chosen primary first, then the rest that are configured', () => {
    expect(provider(all)).toBe('gemini')
    expect(provider({ ...all, LLM_PROVIDER: 'custom' })).toBe('custom')
    expect(backupOrder(all, 'custom')).toEqual(['custom', 'openrouter', 'nvidia'])
    expect(backupOrder(all, 'nvidia')).toEqual(['nvidia', 'openrouter', 'custom'])
    expect(backupOrder(all, 'gemini')).toEqual(['openrouter', 'nvidia', 'custom'])
    expect(backupOrder({ CUSTOM_API_KEY: KEY, CUSTOM_BASE_URL: 'https://x.example.com', CUSTOM_MODEL: 'm' }, 'custom')).toEqual(['custom'])
    expect(provider({ CUSTOM_API_KEY: KEY, CUSTOM_BASE_URL: 'https://x.example.com' })).toBe('') // a model name is required
  })
  it('strong tier uses the strong model first, fast tier ignores it', () => {
    expect(pickModels('f1,f2', 's1', 'strong')).toEqual(['s1', 'f1', 'f2'])
    expect(pickModels('f1,f2', 's1', 'fast')).toEqual(['f1', 'f2'])
    expect(pickModels('f1', undefined, 'strong')).toEqual(['f1'])
    expect(pickModels('f1', 'f1', 'strong')).toEqual(['f1'])
  })
  it('hosted headers: strong models for openrouter and nvidia, bad values dropped', () => {
    const e = hostedEnv({ 'x-learnos-openrouter': KEY, 'x-learnos-openrouter-model': 'a/b', 'x-learnos-openrouter-strong-model': 'c/d', 'x-learnos-nvidia': KEY, 'x-learnos-nvidia-strong-model': 'bad model!' }).env
    expect(e.OPENROUTER_STRONG_MODEL).toBe('c/d')
    expect(e.NVIDIA_STRONG_MODEL).toBeUndefined()
    expect(hostedEnv({ 'x-learnos-custom-key': KEY, 'x-learnos-custom-model': 'mod-1' }).env.CUSTOM_API_KEY).toBeUndefined() // no base
  })
  it('hosted headers refuse comma model lists; pickModels caps at 6', () => {
    const e = hostedEnv({ 'x-learnos-custom-key': KEY, 'x-learnos-custom-base': 'https://a.example/v1', 'x-learnos-custom-model': 'a1,b2' }).env
    expect(e.CUSTOM_API_KEY).toBeUndefined()
    expect(pickModels('m1,m2,m3,m4,m5,m6,m7,m8', undefined, 'fast')).toHaveLength(6)
  })
})
