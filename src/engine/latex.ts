// Model-written LaTeX is untrusted: strip delimiters, cap the length, and refuse anything that could do more than typeset a formula.
// KaTeX also runs with trust:false and throwOnError:false; this is the first gate and the source of the plain-text fallback.
const BAD = /\\(?:href|url|includegraphics|input|include|write|def|gdef|edef|xdef|let|newcommand|renewcommand|providecommand|catcode|html\w*|style|class|id|data|read|csname|expandafter|verb)\b/i
export function cleanLatex(v: unknown): string {
  if (typeof v !== 'string') return ''
  const t = v.trim().replace(/^\$\$?|\$\$?$/g, '').replace(/^\\\[|\\\]$/g, '').replace(/^\\\(|\\\)$/g, '').trim()
  if (!t || t.length > 300 || BAD.test(t) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(t)) return ''
  let depth = 0
  for (const c of t.replace(/\\[{}]/g, '')) { if (c === '{') depth++; else if (c === '}') depth--; if (depth < 0) return '' }
  return depth === 0 ? t : ''
}

// Plain text shown when LaTeX is missing, rejected, or KaTeX cannot load: the model's own plain formula.
export const formulaText = (p: { formula: string; latex?: string }): string => p.formula || p.latex || ''
