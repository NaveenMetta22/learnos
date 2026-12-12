import { describe, expect, it } from 'vitest'
import { privateIp, publicName, readPage, ReadError, type Io } from './agents/webreader.ts'

const BODY = '<html><head><title>T</title></head><body><main><p>' + 'Plants make sugar from light, water and air. '.repeat(5) + '</p></main></body></html>'
const ok = (body = BODY, type = 'text/html') => ({ status: 200, headers: { 'content-type': type } as any, body })
const redir = (to: string, status = 302) => ({ status, headers: { location: to } as any, body: '' })
function io(pages: Record<string, any>, dns: Record<string, string | string[]> = {}): Io & { seen: string[] } {
  const seen: string[] = []
  return {
    seen,
    lookup: async (h) => [dns[h] ?? '93.184.216.34'].flat().map((address) => ({ address })),
    get: async (u) => { seen.push(u.toString()); if (u.pathname === '/robots.txt') return ok('', 'text/plain') as any && { status: 404, headers: {} as any, body: '' }; return pages[u.toString()] ?? ok() },
  }
}
const blocked = async (p: Promise<unknown>) => { const e = await p.then(() => null, (x) => x); expect(e).toBeInstanceOf(ReadError); expect(['BAD_URL', 'BLOCKED']).toContain(e.code) }

describe('privateIp', () => {
  it.each(['127.0.0.1', '127.1.2.3', '10.0.0.1', '10.255.255.255', '172.16.0.1', '172.31.9.9', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a00:1', '::ffff:169.254.169.254', '64:ff9b::7f00:1', 'ff02::1', 'garbage', ''])('%j is private', (ip) => expect(privateIp(ip)).toBe(true))
  it.each(['93.184.216.34', '8.8.8.8', '172.15.0.1', '172.32.0.1', '2606:4700:4700::1111'])('%s is public', (ip) => expect(privateIp(ip)).toBe(false))
})

describe('publicName', () => {
  it.each(['localhost', 'a.localhost', 'printer.local', 'x.internal', 'x.home', 'intranet', '1.2.3.4', 'a..b.com', 'ex ample.com', 'a.b.0'])('%j is not public', (h) => expect(publicName(h)).toBe(false))
  it('a normal name is', () => expect(publicName('en.wikipedia.org')).toBe(true))
})

describe('readPage refuses', () => {
  it('literal private and loopback addresses', async () => {
    for (const u of ['https://127.0.0.1/', 'https://[::1]/', 'https://10.0.0.1/', 'https://169.254.169.254/latest/meta-data/', 'https://192.168.0.1/', 'https://0.0.0.0/', 'https://localhost/', 'https://2130706433/', 'https://0x7f000001/', 'https://017700000001/', 'https://[::ffff:127.0.0.1]/', 'https://[fe80::1]/'])
      await blocked(readPage(u, io({})))
  })
  it('file:, ftp:, data:, javascript: and http:', async () => {
    for (const u of ['file:///etc/passwd', 'ftp://example.org/', 'data:text/html,hi', 'javascript:alert(1)', 'http://example.org/', 'gopher://example.org/']) await blocked(readPage(u, io({})))
  })
  it('a public name that resolves to a private address (DNS rebinding), including a mixed answer', async () => {
    for (const a of ['10.1.1.1', '127.0.0.1', '169.254.169.254', '::1', ['93.184.216.34', '10.0.0.5']]) await blocked(readPage('https://example.org/', io({}, { 'example.org': a })))
  })
  it('a redirect to a private literal, to a private-resolving name, to file:, and to http:', async () => {
    for (const to of ['https://127.0.0.1/', 'https://169.254.169.254/', 'https://[::1]/', 'file:///etc/passwd', 'http://example.org/b', 'https://evil.example.net/']) {
      const t = io({ 'https://example.org/a': redir(to) }, { 'evil.example.net': '192.168.1.1' })
      await blocked(readPage('https://example.org/a', t))
      expect(t.seen.some((s) => s.startsWith('https://127.0.0.1') || s.startsWith('https://169.254') || s.startsWith('file:'))).toBe(false)
    }
  })
  it('a redirect via 301, 303, 307, 308 is checked the same', async () => {
    for (const st of [301, 303, 307, 308]) await blocked(readPage('https://example.org/a', io({ 'https://example.org/a': redir('https://10.0.0.1/', st) })))
  })
  it('a relative redirect stays on the same public host', async () => {
    const t = io({ 'https://example.org/a': redir('/b') })
    expect((await readPage('https://example.org/a', t)).url).toBe('https://example.org/b')
  })
  it('userinfo tricks and odd ports', async () => {
    for (const u of ['https://example.org@127.0.0.1/', 'https://user:pw@example.org/', 'https://example.org:22/', 'https://example.org:8080/']) await blocked(readPage(u, io({})))
  })
  it('redirect loops end', async () => {
    const e = await readPage('https://example.org/a', io({ 'https://example.org/a': redir('https://example.org/a') })).then(() => null, (x) => x)
    expect(e).toBeInstanceOf(ReadError)
  })
})
