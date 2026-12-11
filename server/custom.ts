// "Another provider": any OpenAI-compatible Chat Completions endpoint the learner names.
// The base URL is user-supplied, so this is an SSRF door. Controls, all in code:
// https only (dev adds http for localhost/127.0.0.1/[::1]); no login in the URL, no IP numbers (any spelling), no query/hash,
// plain path only, port 443 only when hosted; DNS is resolved INSIDE the connection and the checked address is the one used
// (no re-resolve, so no DNS rebinding); private, loopback, link-local and metadata ranges refused; redirects never followed;
// 60 s timeout; 1 MB response cap. The key and the full URL are never logged and provider text is never returned.
import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { privateIp } from './agents/webreader.ts'

export class CustomError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export interface Target { url: URL; host: string; loop: boolean }
const LOOP = new Set(['localhost', '127.0.0.1', '::1'])
const MAX_BYTES = 1_000_000
const bad = (m: string): never => { throw new CustomError('BAD_BASE', m) }

// Beyond webreader's privateIp: IPv4-compatible (::x), 6to4 (2002::) and Teredo (2001:0::) can smuggle an IPv4 address.
export const blockedAddr = (ip: string) => privateIp(ip) || (net.isIPv6(ip.replace(/^\[|\]$/g, '')) && /^(::|2002:|2001:0*:)/i.test(ip.replace(/^\[|\]$/g, '')))
const isLoopAddr = (ip: string) => /^127\./.test(ip) || ip === '::1'

// Throws if any resolved address is not allowed. `loop`: dev loopback target, where only loopback addresses are fine.
export function checkAddrs(addrs: { address: string }[], loop: boolean): void {
  if (!addrs.length || addrs.some((a) => (loop ? !isLoopAddr(a.address) : blockedAddr(a.address)))) throw new CustomError('BLOCKED', 'That address points to a private network and is blocked.')
}

export function checkBase(raw: string, hosted: boolean): Target {
  const s = String(raw ?? '').trim()
  if (!s || s.length > 200 || /[\s\x00-\x1f\\?#]/.test(s)) bad('Enter the provider web address, like https://api.example.com/v1 (no spaces, no ? or #).')
  let u: URL
  try { u = new URL(s) } catch { return bad('That does not look like a web address.') }
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  const loop = !hosted && LOOP.has(host)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loop)) bad(hosted ? 'The address must start with https://.' : 'The address must start with https:// (http:// only for localhost).')
  if (u.username || u.password) bad('The address must not contain a login.')
  if (!loop) {
    if (net.isIP(host)) bad('Use the provider name, not an IP number.')
    if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.') || /\.(local|localhost|internal|lan|home|corp|intranet)$/.test(host)) bad('That address is not a public provider name.')
  }
  if (hosted && u.port) bad('Only the standard port is allowed.')
  let p = u.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
  if (!/^(\/[A-Za-z0-9._~-]+){0,6}$/.test(p) || p.split('/').includes('..')) bad('The address path may only contain letters, numbers and dashes, like /v1.')
  return { url: new URL(`${u.protocol}//${u.host}${p}/chat/completions`), host: u.host, loop }
}

// The lookup runs at connect time and its answer is the address the socket uses.
const pinned = (loop: boolean) => (host: string, opts: any, cb: any) => {
  dns.lookup(host, { all: true }).then(
    (addrs) => {
      try { checkAddrs(addrs, loop) } catch (e) { return cb(e) }
      return opts?.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family)
    },
    (e) => cb(e),
  )
}

export interface Resp { status: number; body: string }
export type Transport = (t: Target, headers: Record<string, string>, body: string) => Promise<Resp>

const netTransport: Transport = (t, headers, body) => new Promise((resolve, reject) => {
  const lib = t.url.protocol === 'https:' ? https : http
  const req = lib.request({
    hostname: t.url.hostname.replace(/^\[|\]$/g, ''), port: t.url.port || (t.url.protocol === 'https:' ? 443 : 80), path: t.url.pathname, method: 'POST',
    headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) }, lookup: pinned(t.loop) as any, agent: false, signal: AbortSignal.timeout(60_000),
  }, (res) => {
    const status = res.statusCode ?? 0
    if (status >= 300 && status < 400) { res.resume(); return resolve({ status, body: '' }) } // redirects are never followed
    let got = 0
    const chunks: Buffer[] = []
    res.on('data', (c: Buffer) => {
      got += c.length
      if (got > MAX_BYTES) { res.destroy(); reject(new CustomError('TOO_BIG', 'The provider answer was too large.')) } else chunks.push(c)
    })
    res.on('end', () => resolve({ status, body: Buffer.concat(chunks).toString('utf8') }))
    res.on('error', () => reject(new CustomError('NET', 'The connection to the provider dropped.')))
  })
  req.on('error', (e: any) => reject(e instanceof CustomError ? e : e?.cause instanceof CustomError ? e.cause : new CustomError('NET', 'Could not reach the provider.')))
  req.end(body)
})

let transport: Transport = netTransport
export const setTransport = (t?: Transport) => { transport = t ?? netTransport } // tests only

export async function customPost(base: string, key: string, payload: object, hosted: boolean): Promise<Resp> {
  const t = checkBase(base, hosted)
  return transport(t, { 'content-type': 'application/json', authorization: `Bearer ${key}` }, JSON.stringify(payload))
}

export const baseHost = (base: string) => { try { return new URL(base).host } catch { return '' } }
