// Licence mapping and the display gate. A false licence claim is worse than "unknown", so anything unclear maps to unknown.
import type { LicenceCode, Source } from './types.ts'

export function mapLicence(raw: unknown): { code: LicenceCode; url?: string } {
  const s = String(raw ?? '').trim()
  if (!s) return { code: 'unknown' }
  const t = s.toLowerCase().replace(/[_\s]+/g, '-')
  const url = /^https?:\/\//i.test(s) ? s : undefined
  const u = (code: LicenceCode) => (url ? { code, url } : { code })
  if (/publicdomain\/zero|(^|[^a-z])cc0|cc-?zero/.test(t)) return u('CC0')
  if (/publicdomain\/mark|public-?domain/.test(t) || t === 'pd') return u('PD')
  if (/attribution/.test(t) && /creative-?commons|cc-/.test(t)) {
    const k = [/non-?commercial/.test(t) && 'nc', /share-?alike/.test(t) && 'sa', /no-?deriv/.test(t) && 'nd'].filter(Boolean).join('-')
    const map: Record<string, LicenceCode> = { '': 'CC BY', sa: 'CC BY-SA', nc: 'CC BY-NC', 'nc-sa': 'CC BY-NC-SA', nd: 'CC BY-ND' }
    return u(map[k] ?? 'unknown')
  }
  const m = /(?:cc|creativecommons\.org\/licenses)[-/]by(?:[-/](nc|sa|nd))?(?:[-/](sa|nd))?(?:[-/]|$)/.exec(t.replace('creative-commons', 'cc'))
  if (m) {
    const k = [m[1], m[2]].filter(Boolean).join('-')
    const map: Record<string, LicenceCode> = { '': 'CC BY', sa: 'CC BY-SA', nc: 'CC BY-NC', 'nc-sa': 'CC BY-NC-SA', nd: 'CC BY-ND' }
    if (k in map) return u(map[k])
    return { code: 'unknown' }
  }
  if (/all-?rights|copyright|publisher|elsevier|springer|wiley/.test(t)) return { code: 'publisher' }
  return { code: 'unknown' }
}

export const isNc = (c: LicenceCode) => c === 'CC BY-NC' || c === 'CC BY-NC-SA'
export const isNd = (c: LicenceCode) => c === 'CC BY-ND'
// Licences that allow showing a longer extract (with attribution). NC and ND give title and link only.
export const displayOk = (c: LicenceCode) => c === 'CC0' || c === 'PD' || c === 'CC BY' || c === 'CC BY-SA'

export const tidy = (s: string, n: number): string => {
  const t = s.replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t
}
// Only the first sentence of an abstract is stored or shown (hard cap 240). Full stops after Dr., e.g., vs. etc. do not end it.
export function firstSentence(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim()
  const re = /[.!?](?=\s+["“(]?[A-Z0-9]|$)/g
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const head = t.slice(0, m.index)
    if (m[0] === '.' && /(?:^|[\s(])(?:Dr|Mr|Mrs|Ms|Prof|St|Jr|Sr|Fig|Eq|vs|cf|al|e\.g|i\.e)$/.test(head)) continue
    return tidy(t.slice(0, m.index + 1), 240)
  }
  return tidy(t, 240)
}
// Extract used for ranking: <=600 chars if displayable, one sentence otherwise. NC and ND text is dropped at the end by stripLinkOnly.
export function gateExtract(code: LicenceCode, text: string | undefined): string | undefined {
  if (!text) return undefined
  const t = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return undefined
  return displayOk(code) ? tidy(t, 600) : tidy(firstSentence(t), 300)
}

// Applies the NC switch (LEARNOS_ALLOW_NC, default on) and re-trims extracts. Pure.
export const allowNcFromEnv = (env: NodeJS.ProcessEnv = process.env) => env.LEARNOS_ALLOW_NC !== '0'
export function gate(list: Source[], allowNc: boolean): Source[] {
  return list
    .filter((s) => allowNc || !isNc(s.licence.code))
    .map((s) => ({ ...s, extract: gateExtract(s.licence.code, s.extract) }))
}

// NC and ND sources show title and link only: the last step before a source leaves the finder.
export const stripLinkOnly = (s: Source): Source => (isNc(s.licence.code) || isNd(s.licence.code) ? { ...s, extract: undefined } : s)
