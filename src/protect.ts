// Optional passphrase protection for every copy of the data that leaves the browser (disk snapshot, downloaded backup, Drive backup).
// A random data key encrypts the snapshot (AES-256-GCM). The data key is wrapped twice, by a key from the passphrase and by a key from
// a one-time recovery code (both PBKDF2-SHA256), so either one opens it. The passphrase never leaves the browser; only the CryptoKey is kept, in memory.
// IndexedDB itself stays unencrypted.
const ITER = 600000
const LS = 'protect.learnos' // not under the learnos. prefix, so it is never part of a backup
export class NeedSecret extends Error { constructor() { super('This saved copy is protected. Enter your passphrase or recovery code.') } }
export const WRONG = 'That passphrase or recovery code does not open this copy, or the file has been changed. Nothing was imported.'

export interface Wrap { iv: string; ct: string }
export interface Envelope { app: 'learnos'; v: 1; kdf: 'PBKDF2-SHA256'; iter: number; salt: string; wrap: Wrap; rsalt: string; rwrap: Wrap; iv: string; ct: string; device?: string; savedAt?: string; savedBy?: string }
type Head = Pick<Envelope, 'iter' | 'salt' | 'wrap' | 'rsalt' | 'rwrap'>

const subtle = () => globalThis.crypto.subtle
const rnd = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n))
const b64 = (u: ArrayBuffer | Uint8Array) => { const a = u instanceof Uint8Array ? u : new Uint8Array(u); let s = ''; for (const x of a) s += String.fromCharCode(x); return btoa(s) }
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const enc = (s: string) => new TextEncoder().encode(s)

export const isEnvelope = (v: any): v is Envelope =>
  !!v && typeof v === 'object' && !Array.isArray(v) && v.v === 1 && v.kdf === 'PBKDF2-SHA256' && Number.isInteger(v.iter) && v.iter >= 1 && v.iter <= 10_000_000 &&
  ['salt', 'rsalt', 'iv', 'ct'].every((k) => typeof v[k] === 'string') && [v.wrap, v.rwrap].every((w) => !!w && typeof w.iv === 'string' && typeof w.ct === 'string')

async function kek(secret: string, salt: string, iter: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', enc(secret), 'PBKDF2', false, ['deriveKey'])
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'])
}
const wrapKey = async (dk: CryptoKey, k: CryptoKey): Promise<Wrap> => {
  const iv = rnd(12)
  return { iv: b64(iv), ct: b64(await subtle().wrapKey('raw', dk, k, { name: 'AES-GCM', iv })) }
}
const unwrap = (w: Wrap, k: CryptoKey, ex = false) => subtle().unwrapKey('raw', unb64(w.ct), k, { name: 'AES-GCM', iv: unb64(w.iv) }, { name: 'AES-GCM' }, ex, ['encrypt', 'decrypt'])

export const normalizeCode = (c: string) => c.replace(/[^0-9a-f]/gi, '').toUpperCase()
export const newRecoveryCode = () => (normalizeCode(Array.from(rnd(16), (x) => x.toString(16).padStart(2, '0')).join('')).match(/.{4}/g) as string[]).join('-')

// ---- Session: the data key (non-extractable) and the wraps it travels with, memory only ----
let session: { dk: CryptoKey; head: Head } | null = null
export const isUnlocked = () => session !== null
export const lock = () => { session = null }
export const protectionOn = () => { try { return localStorage.getItem(LS) !== null } catch { return false } }
const remember = (head: Head | null) => { try { head ? localStorage.setItem(LS, JSON.stringify(head)) : localStorage.removeItem(LS) } catch { /* private mode */ } }
export const storedHead = (): Head | null => { try { const h = JSON.parse(localStorage.getItem(LS) ?? 'null'); return h && isEnvelope({ ...h, v: 1, kdf: 'PBKDF2-SHA256', iv: '', ct: '' }) ? h : null } catch { return null } }

async function makeHead(dk: CryptoKey, pass: string, code: string, iter: number): Promise<Head> {
  const salt = b64(rnd(16)), rsalt = b64(rnd(16))
  return { iter, salt, wrap: await wrapKey(dk, await kek(pass, salt, iter)), rsalt, rwrap: await wrapKey(dk, await kek(normalizeCode(code), rsalt, iter)) }
}

// Turn protection on: returns the recovery code, shown once.
export async function setup(pass: string, iter = ITER): Promise<string> {
  if (pass.length < 8) throw new Error('Use a passphrase of at least 8 characters.')
  const gen = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
  const code = newRecoveryCode()
  const head = await makeHead(gen, pass, code, iter)
  const raw = await subtle().exportKey('raw', gen)
  const dk = await subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']) // the in-memory copy cannot be exported again
  session = { dk, head }
  remember(head)
  return code
}

// Open a key from a passphrase or recovery code using the wraps in `h`.
async function openHead(h: Head, secret: string, ex = false): Promise<CryptoKey> {
  try { return await unwrap(h.wrap, await kek(secret, h.salt, h.iter), ex) } catch { /* maybe a recovery code */ }
  try { return await unwrap(h.rwrap, await kek(normalizeCode(secret), h.rsalt, h.iter), ex) } catch { throw new Error(WRONG) }
}

// Unlock this session with the stored wraps (after a reload).
export async function unlock(secret: string): Promise<void> {
  const head = storedHead()
  if (!head) throw new Error('Protection is not set up on this browser.')
  session = { dk: await openHead(head, secret), head }
}

// Change the passphrase (needs the current one or the recovery code). The recovery code stays valid.
export async function changePassphrase(current: string, next: string): Promise<void> {
  if (next.length < 8) throw new Error('Use a passphrase of at least 8 characters.')
  const head = session?.head ?? storedHead()
  if (!head) throw new Error('Protection is not set up on this browser.')
  const ex = await openHead(head, current, true) // extractable only for this call, so it can be wrapped again
  const salt = b64(rnd(16))
  const nh: Head = { ...head, salt, wrap: await wrapKey(ex, await kek(next, salt, head.iter)) }
  session = { dk: await openHead(nh, next), head: nh }
  remember(nh)
}

// After restoring an encrypted disk copy: keep protection on (locked) so autosave never writes plain JSON over it.
export const adoptHead = (e: Head) => remember({ iter: e.iter, salt: e.salt, wrap: e.wrap, rsalt: e.rsalt, rwrap: e.rwrap })
// Why protection cannot be used here: crypto.subtle exists only on https or localhost, so a tablet on plain http has no passphrase protection.
export const canProtect = () => !!globalThis.crypto?.subtle

export function turnOff() { session = null; remember(null) }

// ---- Seal and open ----
export async function sealObject(snap: Record<string, unknown>): Promise<string> {
  if (!session) return JSON.stringify(snap)
  const { device, ...rest } = snap
  const iv = rnd(12)
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, session.dk, enc(JSON.stringify(rest)))
  const env: Envelope = { app: 'learnos', v: 1, kdf: 'PBKDF2-SHA256', ...session.head, iv: b64(iv), ct: b64(ct) }
  return JSON.stringify(typeof device === 'string' ? { ...env, device } : env)
}

// Plain text of a snapshot, decrypting an envelope. Throws NeedSecret when a passphrase or recovery code is required.
export async function openText(text: string, secret?: string): Promise<string> {
  let j: unknown
  try { j = JSON.parse(text) } catch { return text } // not JSON: let the caller's own parser report it
  return JSON.stringify(await openValue(j, secret))
}
export async function openValue(j: unknown, secret?: string): Promise<unknown> {
  if (!isEnvelope(j)) return j
  let dk: CryptoKey | null = null
  const tryDecrypt = async (k: CryptoKey) => {
    try { return JSON.parse(new TextDecoder().decode(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(j.iv) }, k, unb64(j.ct)))) } catch { throw new Error(WRONG) }
  }
  if (secret === undefined) {
    if (!session) throw new NeedSecret()
    try { return await tryDecrypt(session.dk) } catch { throw new NeedSecret() } // made with another passphrase
  }
  dk = await openHead(j, secret)
  return tryDecrypt(dk)
}
