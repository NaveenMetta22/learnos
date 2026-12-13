// Local types for the open-source finder (server/find). The contracts package may move these to src/types.ts.
export type SourceKind = 'textbook' | 'oa-book' | 'paper' | 'course-page' | 'encyclopedia' | 'book-record'
export type LicenceCode = 'CC0' | 'PD' | 'CC BY' | 'CC BY-SA' | 'CC BY-NC' | 'CC BY-NC-SA' | 'CC BY-ND' | 'publisher' | 'unknown'

export interface Source {
  id: string // S1..
  key: string // provider:nativeId
  provider: string
  kind: SourceKind
  title: string
  authors: string[]
  year?: number
  publisher?: string
  url: string
  pdfUrl?: string
  section?: string
  licence: { code: LicenceCode; url?: string }
  extract?: string // <=600 chars, only when the licence allows display; publisher/unknown: one sentence
  score: number
  fetched: string // ISO date
  doi?: string // additive: used for de-duplication only
  isbn?: string // additive: used for de-duplication only
  tier?: number // 1 best .. 4 unknown, from sources.json
  badge?: string // plain-word label from sources.json
}

export interface PartCite {
  part: string // r2.e3 explanation part, r2.w0 worked, r2.k1 formula, r2.f0 figure, r2.x example
  ids: string[]
  how: 'writer' | 'matched'
  quote?: string
  score: number
}

export type FetchJson = (url: string, init?: { headers?: Record<string, string> }) => Promise<any>
export type FetchText = (url: string, init?: { headers?: Record<string, string> }) => Promise<string>

// Keys the learner supplied. Never logged.
export interface FindKeys { openalex?: string; core?: string; springer?: string; semanticScholar?: string }

export interface AdapterEnv {
  fetchJson: FetchJson
  fetchText: FetchText
  keys?: FindKeys
  allowNc?: boolean
  now?: () => number
  limit?: number
}
export type Adapter = (query: string, env: AdapterEnv) => Promise<Source[]>
