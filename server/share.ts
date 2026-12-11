import fs from 'node:fs'
import path from 'node:path'
import { dataDir } from './datafile.ts'

// "Share on your network" (local mode only): study packs the owner chose to show, kept here so guests can read them with the owner's browser closed,
// and the guest-access settings. A shared item is rebuilt from a whitelist, so nothing but outline and lesson text can ever be stored or shown:
// no questions, answers, hints, notes, evidence, keys or place.
export const SHARE_MAX = 5 * 1024 * 1024
export const GUEST_CAP_DEFAULT = 50_000
const file = () => path.join(dataDir(), 'shared.json')
const cfgFile = () => path.join(dataDir(), 'guests.json')
interface Item { id: string; title: string; at: string; pack: any }
const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '').replace(/<\/?[a-zA-Z!?][^>]*>/g, '').trim().slice(0, n) : '')
const strs = (v: unknown, n: number, len: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => clean(x, len)).filter(Boolean) : [])
const link = (v: any) => { try { const u = new URL(String(v?.url)); return u.protocol === 'https:' && !u.username && !u.password ? { title: clean(v.title, 200), url: u.href } : null } catch { return null } }
const links = (v: unknown) => (Array.isArray(v) ? v.slice(0, 20).map(link).filter((x): x is { title: string; url: string } => !!x) : [])

// Rebuild a pack with only the fields a reader needs.
export function sanitizePack(p: any): any {
  if (!p || typeof p !== 'object' || p.app !== 'learnos-pack' || !Array.isArray(p.concepts)) throw Object.assign(new Error('Not a study pack.'), { status: 400, code: 'BAD_PACK' })
  const concepts = p.concepts.slice(0, 200).map((k: any) => ({ id: clean(k?.id, 80), title: clean(k?.title, 200), oneLine: clean(k?.oneLine, 400), ...(k?.term ? { term: clean(k.term, 100) } : {}), prereqs: strs(k?.prereqs, 20, 80) })).filter((k: any) => k.id && k.title)
  const ids = new Set(concepts.map((k: any) => k.id))
  const lessons: Record<string, any> = {}
  for (const [id, l] of Object.entries<any>(p.lessons && typeof p.lessons === 'object' ? p.lessons : {})) {
    if (!ids.has(id) || !l || typeof l !== 'object') continue
    lessons[id] = {
      context: clean(l.context, 3000), needsFirst: strs(l.needsFirst, 20, 80), wonder: clean(l.wonder, 600), readNext: strs(l.readNext, 10, 300),
      rungs: (Array.isArray(l.rungs) ? l.rungs.slice(0, 8) : []).map((r: any) => ({ rung: Number(r?.rung) || 0, label: clean(r?.label, 100), predict: clean(r?.predict, 800), explanation: clean(r?.explanation, 6000), example: clean(r?.example, 3000), ...(r?.why ? { why: clean(r.why, 1500) } : {}) })),
      misconceptions: (Array.isArray(l.misconceptions) ? l.misconceptions.slice(0, 8) : []).map((m: any) => ({ wrong: clean(m?.wrong, 500), fix: clean(m?.fix, 800) })),
      grounding: links(l.grounding),
    }
  }
  const i = p.intent ?? {}
  return { app: 'learnos-pack', version: 1, createdAt: clean(p.createdAt, 10), title: clean(p.title, 200), intent: { level: clean(i.level, 80), stage: clean(i.stage, 20), subject: clean(i.subject, 120), ...(i.field ? { field: clean(i.field, 120) } : {}), region: clean(i.region, 60), topic: clean(i.topic, 200), goal: clean(i.goal, 400) }, basis: links(p.basis), concepts, lessons }
}

interface Store { by: string; items: Item[] }
const read = (): Store => { try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); return { by: clean(j.by, 40), items: Array.isArray(j.items) ? j.items : [] } } catch { return { by: '', items: [] } } }
const write = (s: Store) => { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(s)) }

export function putShared(id: string, by: string, pack: unknown): void {
  const key = clean(id, 80)
  if (!key) throw Object.assign(new Error('Missing id.'), { status: 400, code: 'BAD_PACK' })
  const p = sanitizePack(pack)
  const s = read()
  s.by = clean(by, 40).split(/\s+/)[0] || s.by
  s.items = [...s.items.filter((x) => x.id !== key), { id: key, title: p.title, at: new Date().toISOString(), pack: p }].slice(-50)
  write(s)
}
export function removeShared(id: string): void { const s = read(); s.items = s.items.filter((x) => x.id !== clean(id, 80)); write(s) }
export const listShared = () => { const s = read(); return { by: s.by || 'the host', items: s.items.map((x) => ({ id: x.id, title: x.title, at: x.at })) } }
export const getShared = (id: string) => read().items.find((x) => x.id === id)?.pack ?? null

export interface GuestCfg { keys: boolean; cap: number }
export function guestCfg(): GuestCfg {
  try { const j = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); return { keys: j.keys === true, cap: Number.isFinite(j.cap) && j.cap >= 1000 ? Math.floor(j.cap) : GUEST_CAP_DEFAULT } } catch { return { keys: false, cap: GUEST_CAP_DEFAULT } }
}
export function setGuestCfg(b: any): GuestCfg {
  const c = { keys: b?.keys === true, cap: Number.isFinite(Number(b?.cap)) && Number(b.cap) >= 1000 ? Math.min(10_000_000, Math.floor(Number(b.cap))) : GUEST_CAP_DEFAULT }
  fs.mkdirSync(path.dirname(cfgFile()), { recursive: true }); fs.writeFileSync(cfgFile(), JSON.stringify(c))
  return c
}
