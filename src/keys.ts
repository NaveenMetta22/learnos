// Hosted build (VITE_HOSTED=1): the learner's own model keys stay in this browser and go to the server only as headers on their own /api requests.
// shortcut: plain localStorage under 'learnos.keys'. Encrypting it at rest is planned; anything running in this page can read it, so a strict CSP matters.
// A guest on someone's home network (cookie set by the server when the guest code is entered) gets the same behaviour: own keys and own data in this browser, nothing from the owner's disk.
export const HOSTED = import.meta.env.VITE_HOSTED === '1' || (typeof document !== 'undefined' && /(?:^|;\s*)learnos_role=guest/.test(document.cookie))
const STORE = 'learnos.keys'
export interface HostedKeys { gemini: string[]; geminiStrong?: string; openrouter: { key: string; model: string; strong?: string } | null; nvidia: { key: string; model: string; strong?: string } | null; custom: { key: string; base: string; model: string; strong?: string } | null; search: { provider: string; key: string } | null }
const empty = (): HostedKeys => ({ gemini: [], openrouter: null, nvidia: null, custom: null, search: null })
export const SEARCH_SERVICES = ['tavily', 'brave', 'exa']

export function loadKeys(): HostedKeys {
  try {
    const j = JSON.parse(localStorage.getItem(STORE) ?? '{}')
    return { gemini: Array.isArray(j.gemini) ? j.gemini.filter((k: unknown) => typeof k === 'string') : [], geminiStrong: typeof j.geminiStrong === 'string' ? j.geminiStrong : '', openrouter: j.openrouter?.key ? j.openrouter : null, nvidia: j.nvidia?.key ? j.nvidia : null, custom: j.custom?.key && j.custom?.base ? j.custom : null, search: j.search?.key && SEARCH_SERVICES.includes(j.search?.provider) ? { provider: j.search.provider, key: j.search.key } : null }
  } catch { return empty() }
}
const saveKeys = (k: HostedKeys) => localStorage.setItem(STORE, JSON.stringify(k))

export const plainAscii = (v: string) => /^[\x20-\x7E]*$/.test(v)
export function keyHeaders(k: HostedKeys = loadKeys()): Record<string, string> {
  const h: Record<string, string> = {}
  if (k.gemini.length) { h['x-learnos-gemini'] = k.gemini.join(','); if (k.geminiStrong) h['x-learnos-gemini-strong-model'] = k.geminiStrong }
  if (k.openrouter) { h['x-learnos-openrouter'] = k.openrouter.key; h['x-learnos-openrouter-model'] = k.openrouter.model; if (k.openrouter.strong) h['x-learnos-openrouter-strong-model'] = k.openrouter.strong }
  if (k.nvidia) { h['x-learnos-nvidia'] = k.nvidia.key; if (k.nvidia.model) h['x-learnos-nvidia-model'] = k.nvidia.model; if (k.nvidia.strong) h['x-learnos-nvidia-strong-model'] = k.nvidia.strong }
  if (k.custom) { h['x-learnos-custom-key'] = k.custom.key; h['x-learnos-custom-base'] = k.custom.base; h['x-learnos-custom-model'] = k.custom.model; if (k.custom.strong) h['x-learnos-custom-strong-model'] = k.custom.strong }
  Object.assign(h, routeHeaders())
  if (k.search) { h['x-learnos-search-provider'] = k.search.provider; h['x-learnos-search-key'] = k.search.key }
  for (const n of Object.keys(h)) if (!plainAscii(h[n])) delete h[n] // a value fetch cannot carry is skipped, never thrown
  return h
}
// Token settings (any mode): a daily limit (0 = none) and saver mode. They travel as headers on every API call.
export interface TokenPrefs { limit: number; saver: boolean; bestLessons: boolean; costCap: number } // costCap: daily USD cap, 0 = off
export const DEFAULT_TOKEN_PREFS: TokenPrefs = { limit: 300000, saver: true, bestLessons: true, costCap: 0 }
export function loadTokenPrefs(): TokenPrefs {
  try {
    const j = JSON.parse(localStorage.getItem('learnos.tokens') ?? '{}')
    return { limit: Number.isFinite(j.limit) && j.limit >= 0 ? Math.floor(j.limit) : DEFAULT_TOKEN_PREFS.limit, saver: j.saver !== false, bestLessons: j.bestLessons !== false, costCap: Number.isFinite(j.costCap) && j.costCap > 0 ? j.costCap : 0 }
  } catch { return DEFAULT_TOKEN_PREFS }
}
export const saveTokenPrefs = (p: TokenPrefs) => { try { localStorage.setItem('learnos.tokens', JSON.stringify(p)) } catch { /* ignore */ } }
// Which provider writes lessons and plans (writer) and which does the quick checks (worker). '' = automatic; sent only when set.
export const ROUTE_CHOICES = ['gemini', 'openrouter', 'nvidia', 'custom']
export interface RoutePrefs { writer: string; worker: string }
export function loadRoutePrefs(): RoutePrefs {
  try {
    const j = JSON.parse(localStorage.getItem('learnos.route') ?? '{}')
    return { writer: ROUTE_CHOICES.includes(j.writer) ? j.writer : '', worker: ROUTE_CHOICES.includes(j.worker) ? j.worker : '' }
  } catch { return { writer: '', worker: '' } }
}
export const saveRoutePrefs = (p: RoutePrefs) => { try { localStorage.setItem('learnos.route', JSON.stringify(p)) } catch { /* ignore */ } }
export function routeHeaders(r: RoutePrefs = loadRoutePrefs()): Record<string, string> {
  return { ...(r.writer ? { 'x-learnos-writer-provider': r.writer } : {}), ...(r.worker ? { 'x-learnos-worker-provider': r.worker } : {}) }
}
export const apiHeaders = (): Record<string, string> => { const t = loadTokenPrefs(); return { ...(HOSTED ? keyHeaders() : {}), ...routeHeaders(), 'x-learnos-token-limit': String(t.limit), 'x-learnos-saver': t.saver ? '1' : '0', 'x-learnos-best-lessons': t.bestLessons ? '1' : '0', 'x-learnos-cost-cap': String(t.costCap) } }

const mask = (k: string) => '…' + k.slice(-4)
const hostOf = (u: string) => { try { return new URL(u).host } catch { return '' } }
// Same request shape as the dev /api/keys endpoint, answered locally. Returns the masked view the Settings list shows.
export function hostedKeys(body: any): HostedKeys {
  const k = loadKeys()
  const key = String(body.key ?? '').trim()
  if (body.action === 'add') {
    if (!/^[A-Za-z0-9_\-.]{15,300}$/.test(key)) throw new Error('That does not look like an API key.')
    if (![body.key, body.model, body.strongModel, body.base].every((v) => plainAscii(String(v ?? '')))) throw new Error('Use only plain letters, digits and symbols.')
    const model = String(body.model ?? '').trim().replace(/\s*,\s*/g, ',')
    const strong = String(body.strongModel ?? '').trim().replace(/\s*,\s*/g, ',')
    if (strong && !/^[A-Za-z0-9_\-.:/,]{3,300}$/.test(strong)) throw new Error('The strong model name does not look right.')
    if (body.provider === 'openrouter') {
      if (!/^[A-Za-z0-9_\-.:/,]{3,300}$/.test(model)) throw new Error('Enter the OpenRouter model names, like vendor/model-name, separated by commas.')
      k.openrouter = { key, model, strong }
    } else if (body.provider === 'nvidia') {
      if (model && !/^[A-Za-z0-9_\-.:/]{3,100}$/.test(model)) throw new Error('Enter the NVIDIA model name, like nvidia/model-name.')
      k.nvidia = { key, model, strong }
    } else if (body.provider === 'search') {
      if (!SEARCH_SERVICES.includes(body.service)) throw new Error('Pick Tavily, Brave Search or Exa.')
      k.search = { provider: body.service, key }
    } else if (body.provider === 'custom') {
      const base = String(body.base ?? '').trim()
      if (!/^https:\/\/[^\s?#]{3,190}$/i.test(base)) throw new Error('The address must start with https:// and have no spaces, ? or #.')
      if (!/^[A-Za-z0-9_\-.:/]{3,300}$/.test(model)) throw new Error('Enter the model name exactly as the provider lists it.')
      k.custom = { key, base, model, strong }
    } else {
      if (k.gemini.includes(key)) throw new Error('That key is already added.')
      k.gemini.push(key)
      if (strong) k.geminiStrong = strong.split(',')[0]
    }
    saveKeys(k)
  } else if (body.action === 'remove') {
    if (body.provider === 'openrouter') k.openrouter = null
    else if (body.provider === 'nvidia') k.nvidia = null
    else if (body.provider === 'custom') k.custom = null
    else if (body.provider === 'search') k.search = null
    else { k.gemini.splice(Number(body.index), 1); if (!k.gemini.length) k.geminiStrong = '' }
    saveKeys(k)
  }
  return { gemini: k.gemini.map(mask), geminiStrong: k.geminiStrong ?? '', openrouter: k.openrouter && { key: mask(k.openrouter.key), model: k.openrouter.model, strong: k.openrouter.strong }, nvidia: k.nvidia && { key: mask(k.nvidia.key), model: k.nvidia.model || 'default model', strong: k.nvidia.strong }, custom: k.custom && { key: mask(k.custom.key), base: hostOf(k.custom.base), model: k.custom.model, strong: k.custom.strong }, search: k.search && { provider: k.search.provider, key: mask(k.search.key) } }
}
