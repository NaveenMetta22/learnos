// Fixed intake questions for a university or school course, and a pure converter from the answers to a syllabus. Never throws.
import { cleanMaterial, MATERIAL_CAP } from '../material.ts'

export interface IntakeItem { id: string; question: string; options?: string[]; why?: string; kind?: 'choice' | 'text' | 'file' | 'date'; optional?: boolean; long?: boolean }

export const INTAKE_ITEMS: IntakeItem[] = [
  { id: 'institution', question: 'Which university or school is this course from?', kind: 'text', why: 'It helps match the way your course is usually taught.' },
  { id: 'course-code', question: 'Course code or module number', kind: 'text', optional: true, why: 'It lets you tell similar courses apart.' },
  { id: 'course-name', question: 'What is the course called?', kind: 'text', why: 'It sets the title and the subject of your study plan.' },
  { id: 'handbook', question: 'Upload the module handbook or syllabus (PDF, PPTX or text), or paste the text below', kind: 'file', optional: true, why: 'Your own handbook is the best guide to what you must learn.' },
  { id: 'handbook-text', question: 'Paste the handbook or syllabus text here', kind: 'text', long: true, optional: true, why: 'Use this if you have no file to upload.' },
  { id: 'handbook-link', question: 'If it is a web page, paste the link; for a PDF, download it and upload the file instead', kind: 'text', optional: true, why: 'The link is kept as a reference for you.' },
  { id: 'topics', question: 'List the topics and subtopics, one per line', kind: 'text', long: true, optional: true, why: 'They become the units you study and are tested on.' },
  { id: 'outcomes', question: 'Learning outcomes, one per line', kind: 'text', long: true, optional: true, why: 'They show what you should be able to do at the end.' },
  { id: 'exam-format', question: 'How is the exam run? For example written, open book, 90 minutes', kind: 'text', optional: true, why: 'Practice can then look like the real exam.' },
  { id: 'exam-date', question: 'When is the exam?', kind: 'date', optional: true, why: 'It lets the plan count the days you have left.' },
  { id: 'privacy-note', question: 'Do not paste student IDs or names.', kind: 'text', optional: true, why: 'Only course content is needed, not personal details.' },
]

export interface Syllabus { institution: string; code: string; name: string; link?: string; topics: string[]; subtopics: string[]; outcomes: { id: string; text: string }[]; examFormat: string; examDates: string[]; excerpt: string }

const CAP = { topics: 60, subtopics: 120, outcomes: 40, line: 200 }
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]|[\u{E0000}-\u{E007F}]/gu

// Own answer value: ignores inherited keys and the "__best__" (unknown) marker; keeps newlines and indentation.
function val(a: unknown, k: string): string {
  if (!a || typeof a !== 'object' || !Object.hasOwn(a, k)) return ''
  const v = (a as Record<string, unknown>)[k]
  if (typeof v !== 'string') return ''
  const s = v.slice(0, 100_000).replace(CTRL, '')
  return s.trim() === '__best__' ? '' : s
}
const one = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n)

const BULLET = /^(?:[-*+•–—·▪◦]|\(?\d{1,3}[.):]|\(?[a-z][.)])\s+/i

function parseLines(raw: string, outcomes: boolean): { text: string; indent: number }[] {
  const rows: { text: string; indent: number }[] = []
  for (const l of raw.replace(/\t/g, '    ').split(/\r?\n/)) {
    if (!l.trim()) continue
    const indent = l.length - l.trimStart().length
    let t = l.trim().replace(BULLET, '')
    if (outcomes) t = t.replace(/^(?:[CI]?LO|outcome)\s*\d+\s*[:.)\-–]\s*/i, '')
    t = one(t, CAP.line)
    if (t) rows.push({ text: t, indent })
  }
  return rows
}

export function parseDate(s: string): string | null {
  const t = s.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/, '$1')
  let y: number, m: number, d: number
  let r: RegExpMatchArray | null
  if ((r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +r[1]; m = +r[2]; d = +r[3] }
  else if ((r = t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/))) { d = +r[1]; m = +r[2]; y = +r[3] }
  else if ((r = t.match(/^(\d{1,2})\s+([a-z]{3,9}),?\s+(\d{4})$/)) && MONTHS.includes(r[2].slice(0, 3))) { d = +r[1]; m = MONTHS.indexOf(r[2].slice(0, 3)) + 1; y = +r[3] }
  else return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (y < 1900 || y > 2200 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

function link(s: string): string | undefined {
  const t = s.trim()
  if (!t || t.length > 500 || /\s/.test(t)) return undefined
  try { const u = new URL(t); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined } catch { return undefined }
}

const EMPTY: Syllabus = { institution: '', code: '', name: '', topics: [], subtopics: [], outcomes: [], examFormat: '', examDates: [], excerpt: '' }

export function toSyllabus(answers: Record<string, string>, materialText?: string): Syllabus {
  try {
    const topics: string[] = [], subtopics: string[] = []
    const rows = parseLines(val(answers, 'topics'), false)
    const base = rows.length ? Math.min(...rows.map(r => r.indent)) : 0
    for (const r of rows) {
      if (r.indent - base >= 2) { if (subtopics.length < CAP.subtopics) subtopics.push(r.text) }
      else if (topics.length < CAP.topics) topics.push(r.text)
    }
    const outcomes = parseLines(val(answers, 'outcomes'), true).slice(0, CAP.outcomes).map((r, i) => ({ id: `LO${i + 1}`, text: r.text }))
    const examDates = [...new Set(val(answers, 'exam-date').split(/[\n;]/).map(parseDate).filter((x): x is string => !!x))].slice(0, 10)
    const l = link(val(answers, 'handbook-link'))
    const text = [typeof materialText === 'string' ? materialText.slice(0, 100_000) : '', val(answers, 'handbook-text'), val(answers, 'handbook')].filter(Boolean).join('\n\n')
    return {
      institution: one(val(answers, 'institution'), 120), code: one(val(answers, 'course-code'), 40), name: one(val(answers, 'course-name'), 160),
      ...(l ? { link: l } : {}), topics, subtopics, outcomes, examFormat: one(val(answers, 'exam-format'), 500), examDates,
      excerpt: cleanMaterial(text, MATERIAL_CAP),
    }
  } catch { return { ...EMPTY } }
}

export function intakeComplete(answers: Record<string, string>): boolean {
  const s = toSyllabus(answers)
  return !!s.institution && !!s.name
}

const n = (c: number, w: string) => `${c} ${w}${c === 1 ? '' : 's'}`
export function summaryLine(s: Syllabus): string {
  return [s.institution, [s.code, s.name].filter(Boolean).join(' '), s.topics.length && n(s.topics.length, 'topic'), s.outcomes.length && n(s.outcomes.length, 'outcome'), s.examDates[0] && `exam ${s.examDates[0]}`].filter(Boolean).join(', ')
}
