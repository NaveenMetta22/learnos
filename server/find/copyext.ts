// Copy check: flags any run of >= N consecutive words copied from a source extract (case, punctuation and spacing ignored).
export const RUN = 8
export const normWords = (t: string): string[] => (t.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? [])

export interface CopyHit { run: string; extractIndex: number }
export function findCopied(text: string, extracts: string[], n = RUN): CopyHit[] {
  const grams = new Map<string, number>()
  extracts.forEach((e, i) => { const w = normWords(e); for (let k = 0; k + n <= w.length; k++) { const g = w.slice(k, k + n).join(' '); if (!grams.has(g)) grams.set(g, i) } })
  if (!grams.size) return []
  const w = normWords(text)
  const hits: CopyHit[] = []
  for (let k = 0; k + n <= w.length; k++) {
    const i = grams.get(w.slice(k, k + n).join(' '))
    if (i === undefined) continue
    let end = k + n
    while (end < w.length && grams.has(w.slice(end - n + 1, end + 1).join(' '))) end++
    hits.push({ run: w.slice(k, end).join(' '), extractIndex: i })
    k = end - 1
  }
  return hits
}
export const copiesExtract = (text: string, extracts: string[], n = RUN): boolean => findCopied(text, extracts, n).length > 0
