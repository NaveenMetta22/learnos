// Turns whatever a learner pasted (lines, commas, bullets, numbers, dates between topics) into a clean list of topic names,
// and checks that a generated plan really covers each one. Pure text work, no model.

const DATE = /\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/g
const ADMIN = /^(backup|break|exam|exams|holiday|holidays|lunch|buffer|revision|no class|tba)\b/i
const STOP = new Set(['and', 'of', 'the', 'in', 'to', 'a', 'an', 'for', 'with', 'on', 'at', 'by', 'from'])

export function splitTopics(text: string): string[] {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').trim()).filter(Boolean)
  const parts: string[] = []
  for (const l of lines) {
    const dates = l.match(DATE)?.length ?? 0
    if (dates >= 2) parts.push(...l.split(DATE)) // one line, many dated topics
    else if ((l.match(/;/g)?.length ?? 0) >= 2) parts.push(...l.split(';'))
    else if ((l.match(/,/g)?.length ?? 0) >= 3) parts.push(...l.split(','))
    else parts.push(l)
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of parts) {
    const t = p.replace(DATE, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–:•*.,;]+|[\s\-–:•*.,;]+$/g, '')
    if (t.length < 3 || t.length > 120 || ADMIN.test(t)) continue
    const k = t.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(t)
    if (out.length >= 60) break
  }
  return out
}

export const isList = (text: string) => splitTopics(text).length >= 3

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w))

// A topic counts as covered when most of its words appear in some concept title.
export function missingTopics(titles: string[], topics: string[]): string[] {
  const sets = titles.map((t) => new Set(words(t)))
  return topics.filter((t) => {
    const w = words(t)
    return w.length > 0 && !sets.some((s) => w.filter((x) => s.has(x)).length / w.length >= 0.75)
  })
}
