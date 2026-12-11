import type { Paper } from './types.ts'

// Escape the characters LaTeX treats as commands. Backslash first-class via a single pass so replacements are never re-escaped.
const TEX: Record<string, string> = { '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', '$': '\\$', '#': '\\#', '_': '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' }
export const texEscape = (s: string): string => s.replace(/[\\&%$#_{}~^]/g, (c) => TEX[c]).replace(/\r?\n/g, '\n')

export interface BookPart { heading: string; meta?: string; paras: string[]; items?: { done: boolean; text: string }[] }

export function buildTex(title: string, subtitle: string, parts: BookPart[]): string {
  const out = ['\\documentclass[11pt]{article}', '\\usepackage[utf8]{inputenc}', '\\usepackage[T1]{fontenc}', '\\usepackage[margin=2.5cm]{geometry}', `\\title{${texEscape(title)}}`, `\\author{${texEscape(subtitle)}}`, '\\date{}', '\\begin{document}', '\\maketitle', '']
  for (const p of parts) {
    out.push(`\\section*{${texEscape(p.heading)}}`)
    if (p.meta) out.push(`\\emph{${texEscape(p.meta)}}`, '')
    for (const t of p.paras) if (t) out.push(texEscape(t).replace(/\n+/g, '\n\n'), '')
    if (p.items?.length) out.push('\\begin{itemize}', ...p.items.map((i) => `  \\item[${i.done ? '$\\times$' : '$\\circ$'}] ${texEscape(i.text)}`), '\\end{itemize}', '')
  }
  out.push('\\end{document}', '')
  return out.join('\n')
}

const bibEsc = (s: string) => s.replace(/[\\{}]/g, (c) => (c === '\\' ? ' ' : '\\' + c)).replace(/[&%$#_]/g, (c) => '\\' + c).replace(/\s+/g, ' ').trim()
const ascii = (s: string) => s.normalize('NFD').replace(/[^\x00-\x7f]/g, '').replace(/[^A-Za-z0-9]/g, '')

// BibTeX for the papers a learner cited. Keys are lastname+year+firstword, made unique.
export function buildBib(papers: Pick<Paper, 'title' | 'authors' | 'year' | 'venue' | 'url'>[]): string {
  const used = new Map<string, number>()
  return papers.map((p) => {
    const last = (p.authors[0] ?? '').trim().split(/\s+/).pop() ?? ''
    const base = (ascii(last) || 'anon') + (p.year ?? '') + (ascii(p.title.split(/\s+/).find((w) => w.length > 3) ?? '').toLowerCase())
    const n = (used.get(base) ?? 0) + 1
    used.set(base, n)
    const f = [['title', `{${bibEsc(p.title)}}`], ['author', p.authors.length ? bibEsc(p.authors.join(' and ')) : ''], ['year', p.year ? String(p.year) : ''], ['journal', bibEsc(p.venue)], ['url', p.url.replace(/[{}\s]/g, '')]].filter(([, v]) => v)
    return `@article{${base}${n > 1 ? String.fromCharCode(95 + n) : ''},\n${f.map(([k, v]) => `  ${k} = {${k === 'title' ? v.slice(1, -1) : v}}`).join(',\n')}\n}\n`
  }).join('\n')
}
