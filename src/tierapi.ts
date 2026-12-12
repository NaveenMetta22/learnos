// Client side of POST /api/tier (local mode only). Never carries a key: keys are identified by provider and position.
export interface TierRow { index: number; provider: string; paid: boolean | null; source: string; label: string; inference?: string; billing?: boolean; limits?: string; or?: { limit: number | null; usage: number | null }; today: { calls: number; q429: number; refused: string[] } }
async function post(body: unknown): Promise<TierRow[]> {
  try {
    const r = await fetch('/api/tier', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    return r.ok && Array.isArray(j?.tiers) ? j.tiers : []
  } catch { return [] }
}
export const getTiers = () => post({ action: 'list' })
export const setBilling = (provider: string, index: number, on: boolean) => post({ action: 'billing', provider, index, on })

export const SOURCE_TEXT: Record<string, string> = { reported: 'reported by OpenRouter', user: 'you said', observed: 'observed, an inference', trial: 'trial', unknown: 'not known' }
export const DATA_USE: Record<string, (paid: boolean | null) => string> = {
  gemini: (paid) => (paid === true ? "Not used to improve Google's products; kept for a limited time for abuse checks." : "Google may use what you send and receive to improve its products, and human reviewers may read it. Don't paste private material."),
  openrouter: () => "Depends on the model's provider — check your OpenRouter privacy settings.",
  nvidia: () => 'Trial key: for trying out, not for production; limits not published.',
}
