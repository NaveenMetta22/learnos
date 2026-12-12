// Code-made questions for the course intake (not left to the model): which module of a handbook, and what level. Pure; never throws.
import type { Ask } from '../types.ts'
import { STAGE_NAME } from './levels.ts'
import { parseDate } from './intake.ts'

interface ModuleInfo { code: string; title: string } // structural: the module list of docoutline.ts
export const MODULE_ASK_ID = 'which-module'
export const LEVEL_ASK_ID = 'which-level'
export const MAX_ASKS = 3
const norm = (s: string) => s.replace(/[\s-]+/g, '').toLowerCase()

// The label shown as an option, and the way back from it to its module.
export const moduleLabel = (m: ModuleInfo): string => `${m.code}${m.title ? ` ${m.title}` : ''}`.slice(0, 80)

// The material holds several modules and the learner's own words name none of them: ask which one is theirs (blocking; asked before anything is planned).
export function moduleAsk(modules: ModuleInfo[], typed: string, answered: Record<string, string> = {}): Ask | null {
  try {
    if (modules.length < 2 || Object.hasOwn(answered, MODULE_ASK_ID)) return null
    const t = norm(typed)
    const low = typed.toLowerCase()
    if (t && modules.some((m) => t.includes(norm(m.code)) || (m.title.length >= 4 && low.includes(m.title.toLowerCase())))) return null
    return { id: MODULE_ASK_ID, ask: 'Which module is yours?', why: 'Your files hold several modules; the plan follows only the one you pick.', options: modules.slice(0, 8).map(moduleLabel), freeText: true, step: 'outline', source: 'code', blocking: true }
  } catch { return null }
}
// The module an answer points at (an option, a code or a part of a title); null when it is not one of them.
export function moduleOfAnswer<M extends ModuleInfo>(modules: M[], answer: string): M | null {
  const a = answer.trim()
  if (!a) return null
  const n = norm(a), low = a.toLowerCase()
  return modules.find((m) => moduleLabel(m) === a) ?? modules.find((m) => n.includes(norm(m.code))) ?? modules.find((m) => m.title.length >= 4 && (low.includes(m.title.toLowerCase()) || m.title.toLowerCase().includes(low))) ?? null
}

const LEVEL_WORDS = /\b(?:level|semester|term|year\s*\d|\d(?:st|nd|rd|th)\s*(?:year|semester|grade|class|form)|first[- ]year|second[- ]year|third[- ]year|freshman|sophomore|grade\s*\d+|class\s*\d+|form\s*\d|ks[1-5]|gcse|a[- ]levels?|ib\b|abitur|bachelor|master|msc|bsc|ba\b|phd|doctoral|undergrad\w*|postgrad\w*|graduate|high[- ]school|secondary|primary|middle school|kindergarten|university|college|school|beginner|intermediate|advanced|introductory|introduction to|101|professional|bootcamp|certification|lecture|bachelor's|master's)\b/i

// Nothing in the learner's words or the material says what level this is for: ask, but never block (the plan assumes and says so).
export function levelAsk(texts: string[], answered: Record<string, string> = {}): Ask | null {
  try {
    if (Object.hasOwn(answered, LEVEL_ASK_ID)) return null
    if (texts.some((t) => LEVEL_WORDS.test(t.slice(0, 20000)))) return null
    return { id: LEVEL_ASK_ID, ask: 'What level is this for?', why: 'It sets how deep and how fast the lessons go.', options: Object.values(STAGE_NAME), freeText: true, step: 'outline', source: 'code', blocking: false }
  } catch { return null }
}

export const EXAM_DATE_ASK_ID = 'exam-date'
const DATE_IN_TEXT = /\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.]\d{1,2}[/.]\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9},?\s+\d{4}/gi
export const hasDate = (t: string) => (t.match(DATE_IN_TEXT) ?? []).some((m) => parseDate(m))

// Exam mode and no date in the learner's words: ask for it, free text, never blocking.
export function examDateAsk(examMode: boolean, texts: string[], answered: Record<string, string> = {}): Ask | null {
  try {
    if (!examMode || Object.hasOwn(answered, EXAM_DATE_ASK_ID) || texts.some((t) => hasDate(t.slice(0, 20000)))) return null
    return { id: EXAM_DATE_ASK_ID, ask: 'When is the exam?', why: 'It sets how the days before it are paced.', freeText: true, step: 'outline', source: 'code', blocking: false }
  } catch { return null }
}

// Code questions first, then the model's; no repeated id; at most three.
export function mergeAsks(code: Ask[], model: Ask[]): Ask[] {
  const out: Ask[] = []
  for (const a of [...code, ...model]) if (out.length < MAX_ASKS && !out.some((x) => x.id === a.id)) out.push(a)
  return out
}
