// Turns whatever a learner pasted (lines, commas, bullets, numbers, dates between topics) into a clean list of topic names,
// and checks that a generated plan really covers each one. Pure text work, no model.

const DATE = /\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/g
const ADMIN = /^(backup|break|exam|exams|holiday|holidays|lunch|buffer|revision|no class|tba)\b/i
const STOP = new Set(['and', 'of', 'the', 'in', 'to', 'a', 'an', 'for', 'with', 'on', 'at', 'by', 'from'])

export interface TopicItem { title: string; level: number; number?: string; parent?: number } // parent = index of the parent item in the list

const INSTITUTION = /\b(universit(?:y|ies|ät|aet|é|e)|universidad|università|universidade|college|school|institute|institut|academy|polytechnic|politecnico|hochschule|fachhochschule|conservatoire|faculty|department)\b|^(?:TU|UC|UCL|ETH)\b/i
const LEVEL = /^(?:(?:the\s+)?(?:masters?|master['’]s|bachelors?|bachelor['’]s|undergraduate|postgraduate|graduate|msc|bsc|m\.?sc\.?|b\.?sc\.?|mba|llm|llb|phd|beginners?|basic|basics|medium|intermediate|advanced|ultra|introductory|elementary)(?:\s+(?:degree|level|course|programme|program|studies))?|(?:(?:winter|summer|spring|autumn|fall)\s+)?(?:semester|sem|year|grade|level|term|class|trimester|quarter|stage|form)\s*[0-9ivx]{1,2}(?:\s*,?\s*\d{4}(?:\s*\/\s*\d{2,4})?)?|(?:\d+(?:st|nd|rd|th)\s+)(?:semester|year|term)|[a-z]{2,5}-\d{2,4}[a-z]?|[A-Z]{2,5}\s\d{3}[A-Z]?)$/i
const TEACHER = /^(?:prof(?:essor)?\.?|dr\.?|lecturers?|instructors?|teachers?|tutors?|taught by|lecturer in charge|examiner)\b[:.\s]/i
const CAPS = /^[A-Z]{2,6}(?:\s+[A-Z][a-z]+)?$/

const wset = (s: string) => new Set(words(s))
// Share of the longer word list that both lines have: 1 = same words.
export function overlap(a: string, b: string): number {
  const x = wset(a), y = wset(b)
  if (!x.size || !y.size) return 0
  let c = 0
  for (const w of x) if (y.has(w)) c++
  return c / Math.max(x.size, y.size)
}

type Raw = { text: string; level: number; number?: string; indent: number }

function numbering(l: string, heads: Set<string>): { number?: string; level: number; rest: string; roman?: boolean } {
  let m = l.match(/^(\d{1,3}(?:\.\d{1,3})+)\.?\s+(.*)$/) // 1.1  2.3.4
  if (m) return { number: m[1], level: m[1].split('.').length, rest: m[2] }
  m = l.match(/^(\d{1,3})[.)]\s+(.*)$/) // 1. 2)
  if (m) return { number: m[1], level: 1, rest: m[2] }
  m = l.match(/^(\d{1,3})\s+(.*)$/) // a bare "1 Title" counts only when the list also has "1.1" lines
  if (m && heads.has(m[1])) return { number: m[1], level: 1, rest: m[2] }
  m = l.match(/^([IVXLC]{1,6})[.)]\s+(.*)$/) // I. IV)
  if (m) return { number: m[1], level: 1, rest: m[2], roman: true }
  m = l.match(/^([A-Z])[.)]\s+(.*)$/) // A. B)
  if (m) return { number: m[1], level: 1, rest: m[2] }
  m = l.match(/^([a-z])[.)]\s+(.*)$/) // a) b.
  if (m) return { number: m[1], level: 2, rest: m[2] }
  return { level: 1, rest: l }
}

const isContextLine = (t: string, title: string | undefined, rawIdx: number, total: number, all: string[]): boolean => {
  const line = t.replace(/[()[\],:;]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!line) return true
  if (title && words(title).length > 0 && overlap(line, title) >= 0.8) return true
  if (TEACHER.test(line + ' ') && line.split(' ').length <= 6) return true
  if (LEVEL.test(line)) return true
  if (INSTITUTION.test(line) && line.split(' ').length <= 6) return true
  if (CAPS.test(line) && line.split(' ').length <= 3 && total >= 6 && rawIdx < 3) {
    // a short all-caps line at the top of a longer list names a place, unless the same token is also part of another topic line
    const tok = line.split(' ')[0]
    const elsewhere = all.some((o, i) => i !== rawIdx && new RegExp(`\\b${tok}\\b`).test(o))
    return !elsewhere
  }
  return false
}

// Splits what a learner pasted into topics (with their numbering/indent hierarchy) and context lines (course title, institution, level, teacher).
export function splitTopics(text: string, courseTitle?: string): { topics: string[]; items: TopicItem[]; context: string[] } {
  const lines = text.replace(/\r/g, '').replace(/\t/g, '    ').split('\n').filter((l) => l.trim())
  const raws: Raw[] = []
  const heads = new Set<string>()
  for (const l of lines) { const m = l.trim().match(/^(\d{1,3})\.\d{1,3}\b/); if (m) heads.add(m[1]) }
  const indents = [...new Set(lines.map((l) => l.match(/^ */)![0].length))].sort((a, b) => a - b)
  for (const line of lines) {
    const indent = line.match(/^ */)![0].length
    let l = line.trim().replace(/^[-*•–·▪◦]\s+/, '')
    const dates = l.match(DATE)?.length ?? 0
    let parts: string[]
    if (dates >= 2) parts = l.split(DATE)
    else {
      l = l.replace(/^\(?(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})\)?\s*[-–:]?\s*/, '') // a leading date is not a number
      if ((l.match(/;/g)?.length ?? 0) >= 2) parts = l.split(';')
      else if ((l.match(/,/g)?.length ?? 0) >= 3) parts = l.split(',')
      else parts = [l]
    }
    const first = numbering(parts[0].trim(), heads)
    const indentLevel = indents.indexOf(indent) // 0 for the shallowest
    parts.forEach((p, k) => {
      const n = k === 0 ? first : { level: first.level, rest: p.trim(), number: undefined }
      const level = Math.max(n.level, indentLevel + 1)
      raws.push({ text: n.rest, level: k === 0 ? level : first.level, number: k === 0 ? n.number : undefined, indent })
    })
  }
  const clean = (t: string) => t.replace(DATE, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–:•*.,;]+|[\s\-–:•*.,;]+$/g, '')
  const cleaned = raws.map((r) => ({ ...r, text: clean(r.text) })).filter((r) => r.text.length >= 3 && r.text.length <= 120 && !ADMIN.test(r.text))
  const all = cleaned.map((r) => r.text)
  const seen = new Set<string>()
  const items: TopicItem[] = []
  const context: string[] = []
  const stack: { idx: number; level: number }[] = []
  cleaned.forEach((r, i) => {
    if (isContextLine(r.text, courseTitle, i, cleaned.length, all)) { if (!context.includes(r.text) && context.length < 12) context.push(r.text); return }
    const k = r.text.toLowerCase()
    if (seen.has(k) || items.length >= 60) return
    seen.add(k)
    while (stack.length && stack[stack.length - 1].level >= r.level) stack.pop()
    const item: TopicItem = { title: r.text, level: stack.length + 1, ...(r.number ? { number: r.number } : {}), ...(stack.length ? { parent: stack[stack.length - 1].idx } : {}) }
    items.push(item)
    stack.push({ idx: items.length - 1, level: r.level })
  })
  return { topics: items.map((i) => i.title), items, context }
}

export const isList = (text: string) => splitTopics(text).topics.length >= 3

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w))

// A topic counts as covered when most of its words appear in some concept title.
export function missingTopics(titles: string[], topics: string[]): string[] {
  const sets = titles.map((t) => new Set(words(t)))
  return topics.filter((t) => {
    const w = words(t)
    return w.length > 0 && !sets.some((s) => w.filter((x) => s.has(x)).length / w.length >= 0.75)
  })
}
