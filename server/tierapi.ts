import { keyHashOf, observe, refreshOpenRouter, setBilling, tierOf, type FetchLike, type TierView } from './tier.ts'

// POST /api/tier (local mode, owner only). Body {action:'list'} or {action:'billing', provider:'gemini'|'custom', index?, on:boolean} or {action:'refresh'}.
// Reply {tiers:[{index, ...TierView}]}. Keys are found in env and identified by hash; the reply never carries a key.
const geminiKeys = (env: Record<string, string>) => [env.GEMINI_API_KEY, ...(env.GEMINI_API_KEYS ?? '').split(',')].map((k) => (k ?? '').trim()).filter(Boolean)
export function configured(env: Record<string, string>): { provider: string; index: number; id: string; key: string }[] {
  const out: { provider: string; index: number; id: string; key: string }[] = []
  geminiKeys(env).forEach((key, index) => out.push({ provider: 'gemini', index, id: keyHashOf('gemini', key), key }))
  if (env.OPENROUTER_API_KEY) out.push({ provider: 'openrouter', index: 0, id: keyHashOf('openrouter', env.OPENROUTER_API_KEY), key: env.OPENROUTER_API_KEY })
  if (env.NVIDIA_API_KEY) out.push({ provider: 'nvidia', index: 0, id: keyHashOf('nvidia', env.NVIDIA_API_KEY), key: env.NVIDIA_API_KEY })
  if (env.CUSTOM_API_KEY) out.push({ provider: 'custom', index: 0, id: keyHashOf('custom', env.CUSTOM_API_KEY), key: env.CUSTOM_API_KEY })
  return out
}
export async function tierHandler(env: Record<string, string>, body: any, o: { fetchImpl?: FetchLike } = {}): Promise<{ tiers: (TierView & { index: number })[] }> {
  const ks = configured(env)
  if (body?.action === 'billing') {
    const k = ks.find((x) => x.provider === body.provider && x.index === (Number(body.index) || 0))
    if (k && (k.provider === 'gemini' || k.provider === 'custom')) setBilling(k.provider, k.id, body.on === true)
  }
  const or = ks.find((x) => x.provider === 'openrouter')
  if (or) await refreshOpenRouter(or.key, { force: body?.action === 'refresh', fetchImpl: o.fetchImpl })
  return { tiers: ks.map((k) => ({ index: k.index, ...tierOf(k.provider, k.id) })) }
}
export { observe, keyHashOf }
