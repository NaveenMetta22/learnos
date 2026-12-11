// Web reader agent. Reads any public web page and returns clean text. Quality is judged by the caller (api.ts), not here.
// Safety rules, in code: https only; public-looking host names only (re-checked after every redirect, max 3); the IP actually connected to
// must not be private or local (checked inside the connection itself, so DNS cannot change between check and use);
// robots.txt is obeyed; size, time and redirect limits; no cookies or credentials sent.
// Copyright rule: callers show a short excerpt and the link, never the whole page.
import dns from 'node:dns/promises'
import https from 'node:https'
import net from 'node:net'

const UA = 'learnos-dev/0.1 (open-source learning tool)'
const MAX_BYTES = 1_500_000
const MAX_HTML = 500_000 // the text cleaner only ever sees this much

export interface Page { url: string; host: string; title: string; text: string; note: string }
export class ReadError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

// Obviously-not-public-web names: single label, odd TLDs, non-DNS characters, numeric last label.
export const publicName = (h: string) => /^[a-z0-9.-]+$/.test(h) && h.includes('.') && !/\.(local|localhost|internal|test|invalid|lan|home|corp|intranet|arpa)$/.test(h) && !/\.\d+$/.test(h) && !h.includes('..')

export function privateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split('.').map(Number)
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && c <= 2) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113) || a >= 224
  }
  const v = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]
  if (!net.isIPv6(v)) return true // not an address we understand: refuse
  const mapped = v.match(/^(?:::ffff:|64:ff9b::)(.+)$/) // IPv4-mapped / NAT64, dotted or hex
  if (mapped) {
    const t = mapped[1]
    if (net.isIPv4(t)) return privateIp(t)
    const h = t.split(':').map((x) => parseInt(x, 16))
    return h.length === 2 && h.every((n) => n >= 0 && n <= 0xffff) ? privateIp(`${h[0] >> 8}.${h[0] & 255}.${h[1] >> 8}.${h[1] & 255}`) : true
  }
  return v === '::1' || v === '::' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith('ff') || v.startsWith('2001:db8')
}

// Fetch for the fixed public APIs: https only, redirects followed by hand, and every hop (including the first) must resolve to a public address.
export async function safeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let u = new URL(url)
  for (let hop = 0; hop < 4; hop++) {
    if (u.protocol !== 'https:') throw new Error('blocked: https only')
    const addrs = net.isIP(u.hostname.replace(/^\[|\]$/g, '')) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true })
    if (addrs.length === 0 || addrs.some((a) => privateIp(a.address))) throw new Error('blocked: private address')
    const r = await fetch(u, { ...init, redirect: 'manual' })
    const loc = r.headers.get('location')
    if (r.status < 300 || r.status >= 400 || !loc) return r
    u = new URL(loc, u)
  }
  throw new Error('too many redirects')
}

// Runs at connect time: the address it returns is the address the socket uses.
function safeLookup(host: string, opts: any, cb: any) {
  dns.lookup(host, { all: true }).then(
    (addrs) => {
      if (addrs.length === 0 || addrs.some((a) => privateIp(a.address))) return cb(new ReadError('BLOCKED', 'That address points to a private network and is blocked.'))
      return opts?.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family)
    },
    (e) => cb(e),
  )
}

function checkUrl(u: URL): void {
  if (u.protocol !== 'https:') throw new ReadError('BAD_URL', 'Only https links can be read.')
  if (u.port && u.port !== '443') throw new ReadError('BAD_URL', 'Unusual ports are not allowed.')
  if (u.username || u.password) throw new ReadError('BAD_URL', 'Links with a login are not allowed.')
  const host = u.hostname.toLowerCase()
  if (net.isIP(host)) throw new ReadError('BAD_URL', 'Use a normal web address, not an IP number.')
  if (!publicName(host.replace(/\.$/, ''))) throw new ReadError('BAD_URL', 'That is not a public web address.')
}

// robots.txt per RFC 9309: groups by user-agent; the group that names us replaces the "*" group; the longest matching
// rule wins and Allow beats Disallow on a tie; "*" and "$" work as wildcards.
export function robotsAllows(robots: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; pat: string }[] }[] = []
  let cur: (typeof groups)[number] | null = null
  let lastWasAgent = false
  for (const raw of robots.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, '').trim().match(/^([A-Za-z-]+)\s*:\s*(.*)$/)
    if (!m) continue
    const k = m[1].toLowerCase(), v = m[2].trim()
    if (k === 'user-agent') {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], rules: [] }))
      cur.agents.push(v.toLowerCase())
      lastWasAgent = true
    } else {
      lastWasAgent = false
      if (cur && (k === 'allow' || k === 'disallow') && v) cur.rules.push({ allow: k === 'allow', pat: v })
    }
  }
  const ours = groups.filter((g) => g.agents.some((a) => a !== '*' && 'learnos-dev'.startsWith(a.split('/')[0])))
  const use = ours.length ? ours : groups.filter((g) => g.agents.includes('*'))
  let best = -1
  let allowed = true
  for (const g of use) {
    for (const r of g.rules) {
      const re = new RegExp('^' + r.pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'))
      if (re.test(path) && (r.pat.length > best || (r.pat.length === best && r.allow))) {
        best = r.pat.length
        allowed = r.allow
      }
    }
  }
  return allowed
}

export type Getter = (u: URL, accept: string, signal: AbortSignal, typeOk?: RegExp) => Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>
export interface Io { lookup: (host: string) => Promise<{ address: string }[]>; get: Getter }
const TEXTY = /^(text\/(html|plain)|application\/xhtml\+xml)/i

const get: Getter = (u, accept, signal, typeOk) => {
  return new Promise((resolve, reject) => {
    const req = https.request({ hostname: u.hostname, port: 443, path: u.pathname + u.search, method: 'GET', headers: { 'user-agent': UA, accept }, lookup: safeLookup as any, signal }, (res) => {
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400) {
        res.resume()
        return resolve({ status, headers: res.headers, body: '' })
      }
      if (typeOk && !typeOk.test(String(res.headers['content-type'] ?? ''))) {
        res.destroy()
        return reject(new ReadError('TYPE', 'Only web pages and plain text can be read here (not PDFs or files).'))
      }
      let got = 0
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => {
        got += c.length
        if (got > MAX_BYTES) {
          res.destroy()
          reject(new ReadError('TOO_BIG', 'That page is too large to read.'))
        } else chunks.push(c)
      })
      res.on('end', () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
      res.on('error', () => reject(new ReadError('NET', 'The connection dropped while reading.')))
    })
    req.on('error', (e) => reject(e instanceof ReadError ? e : (e as any)?.cause instanceof ReadError ? (e as any).cause : new ReadError('NET', 'Could not reach that site.')))
    req.end()
  })
}

const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))

// Remove <tag ...> ... </tag> blocks with plain index searches, so unclosed tags cost nothing extra (linear, no regex backtracking).
function dropBlocks(html: string, tag: string): string {
  const low = html.toLowerCase()
  let out = ''
  let i = 0
  for (;;) {
    const s = low.indexOf('<' + tag, i)
    if (s < 0) break
    const e = low.indexOf('</' + tag, s)
    if (e < 0) break // unclosed: keep the rest as it is
    out += html.slice(i, s) + ' '
    const close = low.indexOf('>', e)
    i = close < 0 ? html.length : close + 1
  }
  return out + html.slice(i)
}

// Hidden text is where prompt injections live: drop elements a person cannot see (with their children) before extracting text.
const HIDDEN = /\shidden(?=[\s=>/])|aria-hidden\s*=\s*["']?true/i
const HIDDEN_CSS = /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d]*[1-9])|opacity\s*:\s*0(?![.\d]*[1-9])|(?:left|top|right|text-indent|margin-left)\s*:\s*-\d{3,}|(?:width|height)\s*:\s*0(?:px|em|%)?\s*(?:;|"|'|$)|clip\s*:\s*rect\(\s*0|clip-path\s*:\s*inset\(\s*(?:100|50)%|(?:^|[\s;"'])color\s*:\s*transparent/i
// Text coloured like its own background (inline styles only) cannot be read either.
const WHITE = /^(?:#f{3}(?:f{3})?|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|#f{3}f{3}f{2})$/i
function sameColour(sty: string): boolean {
  const get = (re: RegExp) => sty.match(re)?.[1]?.trim().replace(/\s*!important$/i, '')
  const fg = get(/(?:^|[\s;"'])color\s*:\s*([^;"']+)/i)
  const bg = get(/background(?:-color)?\s*:\s*([^;"']+)/i)
  return !!fg && !!bg && (fg.toLowerCase() === bg.toLowerCase() || (WHITE.test(fg) && WHITE.test(bg)))
}
const VOID = /^(br|hr|img|input|meta|link|source|area|base|col|embed|param|track|wbr)$/i
function dropHidden(html: string): string {
  const open = /<([a-z][a-z0-9]*)\b[^>]*>/gi
  let out = ''
  let i = 0
  let m: RegExpExecArray | null
  while ((m = open.exec(html))) {
    const t = m[0]
    const sty = decode(t.match(/style\s*=\s*("[^"]*"|'[^']*'|[^\s>"']+)/i)?.[1] ?? '')
    if (!HIDDEN.test(t) && !HIDDEN_CSS.test(sty) && !sameColour(sty)) continue
    let end = m.index + t.length
    if (!VOID.test(m[1]) && !t.endsWith('/>')) {
      const re = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, 'gi')
      re.lastIndex = end
      let depth = 1
      let x: RegExpExecArray | null
      end = html.length // unclosed: the rest is treated as hidden
      while ((x = re.exec(html))) {
        depth += x[1] ? -1 : 1
        if (depth === 0) { end = x.index + x[0].length; break }
      }
    }
    out += html.slice(i, m.index) + ' '
    i = open.lastIndex = end
  }
  return out + html.slice(i)
}

export function mainText(htmlIn: string): { title: string; text: string } {
  const html = htmlIn.slice(0, MAX_HTML)
  const title = decode((html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim())
  let h = dropHidden(html.replace(/<!--[\s\S]*?-->/g, ' '))
  for (const t of ['script', 'style', 'noscript', 'template', 'svg', 'nav', 'header', 'footer', 'aside', 'form', 'iframe']) h = dropBlocks(h, t)
  const a = h.search(/<(article|main)\b/i)
  const text = decode(h.slice(a >= 0 ? a : 0).replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim()
  return { title, text }
}

export async function readPage(input: string, io: Io = { lookup: (h) => dns.lookup(h, { all: true }), get }): Promise<Page> {
  let u: URL
  try { u = new URL(input.trim()) } catch { throw new ReadError('BAD_URL', 'That does not look like a web address.') }
  const signal = AbortSignal.timeout(10000) // one deadline for the whole read, not per request
  for (let hop = 0; hop < 4; hop++) {
    checkUrl(u)
    const addrs = await io.lookup(u.hostname).catch(() => [])
    if (addrs.length === 0) throw new ReadError('DNS', 'That address could not be found.')
    if (addrs.some((a) => privateIp(a.address))) throw new ReadError('BLOCKED', 'That address points to a private network and is blocked.')
    // robots.txt: a missing file (404 and other 4xx) means allowed; anything we cannot read cleanly means we do not read.
    const robots = await io.get(new URL('/robots.txt', u), 'text/plain', signal).catch(() => null)
    if (!robots || (robots.status >= 500 || (robots.status >= 300 && robots.status < 400))) throw new ReadError('ROBOTS', 'Could not check what that site allows, so the page was not read.')
    if (robots.status === 200 && !robotsAllows(robots.body, u.pathname + u.search)) throw new ReadError('ROBOTS', 'That site asks automated tools not to read this page.')
    const { status, headers, body } = await io.get(u, 'text/html,text/plain', signal, TEXTY)
    if (status >= 300 && status < 400) {
      const loc = headers.location
      if (!loc || Array.isArray(loc)) throw new ReadError('REDIRECT', 'The page redirected without saying where.')
      u = new URL(loc, u)
      continue
    }
    if (status !== 200) throw new ReadError('HTTP', `The site answered ${status}.`)
    if (!TEXTY.test(String(headers['content-type'] ?? ''))) throw new ReadError('TYPE', 'Only web pages and plain text can be read here (not PDFs or files).')
    if (body.length > MAX_BYTES) throw new ReadError('TOO_BIG', 'That page is too large to read.')
    const html = /html/i.test(String(headers['content-type']))
    const { title, text } = html ? mainText(body) : { title: u.pathname, text: body }
    if (text.length < 80) throw new ReadError('EMPTY', 'There was not enough readable text on that page.')
    return { url: u.toString(), host: u.hostname, title: title.slice(0, 200), text: text.slice(0, 8000), note: 'Read from the open web. Only a short excerpt is shown; open the link for the full page and check its licence.' }
  }
  throw new ReadError('REDIRECT', 'Too many redirects.')
}
