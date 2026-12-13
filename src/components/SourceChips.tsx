import type { Source } from '../types.ts'

// Licence wording shared by the Sources panel.
export const licenceLabel = (s: Source): string => {
  const c = s.licence.code
  if (c === 'publisher') return 'publisher copyright'
  if (c === 'unknown') return 'licence not stated'
  if (c === 'PD') return 'public domain'
  return c
}
export const isNonCommercial = (s: Source): boolean => /NC/.test(s.licence.code)
