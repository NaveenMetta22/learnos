// Model-written LaTeX is untrusted: strip delimiters, cap the length, and refuse anything that could do more than typeset a formula.
// KaTeX also runs with trust:false and throwOnError:true (an error falls back to plain text); this is the first gate and the source of the plain-text fallback.
const BAD = /\\(?:href|url|includegraphics|input|include|write|def|gdef|edef|xdef|let|newcommand|renewcommand|providecommand|catcode|html\w*|style|class|id|data|read|csname|expandafter|verb|color|textcolor|colorbox|fcolorbox|pagecolor)\b/i
const ENVS = new Set(['bmatrix', 'pmatrix', 'vmatrix', 'matrix', 'cases', 'aligned', 'gathered', 'array', 'align', 'align*', 'gather', 'gather*', 'equation', 'equation*', 'split'])
// KaTeX draws aligned/gathered inside display maths; the starred and numbered forms are mapped to them (equation just loses its wrapper).
const mapEnvs = (t: string): string => t
  .replace(/\\(begin|end)\s*\{(?:align|align\*|split)\}/g, '\\$1{aligned}')
  .replace(/\\(begin|end)\s*\{gather\*?\}/g, '\\$1{gathered}')
  .replace(/\\(?:begin|end)\s*\{equation\*?\}/g, '')
  .replace(/\\(?:nonumber|notag)(?![a-zA-Z])/g, '')
  .trim()
const badEnv = (t: string) => [...t.matchAll(/\\(?:begin|end)\s*\{([^}]*)\}/g)].some((m) => !ENVS.has(m[1]))
export function cleanLatex(v: unknown, max = 600): string {
  if (typeof v !== 'string') return ''
  let t = v.trim().replace(/^\$\$?|\$\$?$/g, '').replace(/^\\\[|\\\]$/g, '').replace(/^\\\(|\\\)$/g, '').trim()
  if (!t || t.length > max || BAD.test(t) || badEnv(t) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(t)) return ''
  t = mapEnvs(t)
  if (!t) return ''
  let depth = 0
  for (const c of t.replace(/\\[{}]/g, '')) { if (c === '{') depth++; else if (c === '}') depth--; if (depth < 0) return '' }
  return depth === 0 ? t : ''
}

// Plain text shown when LaTeX is missing, rejected, or KaTeX cannot load: the model's own plain formula.
export const formulaText = (p: { formula: string; latex?: string }): string => p.formula || plainMath(p.latex ?? '')

// Inline maths in prose: $...$ and $$...$$. A pair counts as maths only when the inside looks like it, so "costs $5 and $10" stays text.
export type MathSeg = { math: boolean; s: string; display?: boolean }
// Maths: a backslash, ^ _ = braces, 1-3 letters (one optional digit), digit+letter, or an operator beside letters. Digits/punctuation alone (prices) never.
const LOOKS = (t: string) => !/^[\d.,\s]*$/.test(t) && (/[\\^_={}]|\d[a-zA-Z]|[a-zA-Z]\d/.test(t) || /^[A-Za-z]{1,3}\d?$/.test(t) || (/[+\-*/<>]/.test(t) && /[A-Za-z]/.test(t)))
// Inner LaTeX as readable plain text: no $, no backslash commands, no braces. \frac{a}{b} -> (a)/(b), \sqrt{x} -> √(x), rows -> lines, Greek -> letters.
const SYM: Record<string, string> = { cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', circ: '°', degree: '°', sum: '∑', prod: '∏', int: '∫', partial: '∂', nabla: '∇', propto: '∝', ldots: '...', cdots: '...', dots: '...', ell: 'ℓ', hbar: 'ħ' }
const GREEK: Record<string, string> = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' }
export const plainMath = (t: string): string => {
  let s = t.replace(/\\begin\s*\{[^}]*\}(\{[^}]*\})?|\\end\s*\{[^}]*\}/g, '').replace(/\\\\/g, '\n')
  for (let k = 0; k < 12; k++) { // innermost groups first
    const n = s
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
      .replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, '$1√($2)')
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
      .replace(/\\(?:mathrm|text|textrm|textbf|mathbf|mathit|mathbb|mathcal|boldsymbol|operatorname|mbox|ce|pu|vec|hat|bar|overline)\s*\{([^{}]*)\}/g, '$1')
      .replace(/\^\{([^{}]*)\}/g, (_m, a: string) => '^' + (a.length > 1 && !/^-?\w$/.test(a) ? `(${a})` : a))
      .replace(/_\{([^{}]*)\}/g, (_m, a: string) => '_' + (a.length > 1 ? `(${a})` : a))
    if (n === s) break
    s = n
  }
  return s
    .replace(/\\(?:left|right|big|Big|bigg|Bigg)(?![a-zA-Z])/g, '')
    .replace(/\\(?:quad|qquad)(?![a-zA-Z])|\\[,;:! ]|~/g, ' ')
    .replace(/\\([a-zA-Z]+)/g, (_m, c: string) => SYM[c] ?? GREEK[c] ?? c)
    .replace(/\\([%&_#{}$])/g, '$1').replace(/\\./g, '')
    .replace(/&/g, ' ').replace(/[{}$]/g, '')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim()
}
export function splitMath(text: string): MathSeg[] {
  const out: MathSeg[] = []
  let buf = '', i = 0
  const flush = () => { if (buf) out.push({ math: false, s: buf }); buf = '' }
  while (i < text.length) {
    if (text.startsWith('\\$', i)) { buf += '$'; i += 2; continue }
    if ((text.startsWith('\\(', i) || text.startsWith('\\[', i))) { // \( ... \) inline, \[ ... \] display
      const dsp = text[i + 1] === '[', end = dsp ? '\\]' : '\\)'
      const j = text.indexOf(end, i + 2)
      const inner = j < 0 ? '' : text.slice(i + 2, j)
      if (inner.trim() && inner.length <= 2000) { flush(); out.push({ math: true, s: inner, display: dsp }); i = j + 2; continue }
    }
    if (text[i] === '$') {
      const dbl = text.startsWith('$$', i), n = dbl ? 2 : 1
      let j = i + n
      while (j < text.length && !(text.startsWith(dbl ? '$$' : '$', j) && text[j - 1] !== '\\')) j++
      const inner = text.slice(i + n, j)
      if (j < text.length && inner.trim() && (dbl || (!/^\s|\s$|\n/.test(inner))) && LOOKS(inner)) {
        flush(); out.push({ math: true, s: inner, display: dbl }); i = j + n; continue
      }
    }
    const bare = bareCommand(text, i)
    if (bare) { flush(); out.push({ math: true, s: text.slice(i, bare) }); i = bare; continue }
    if (/^\\[,; ]/.test(text.slice(i, i + 2))) { buf += ' '; i += 2; continue } // a spacing command outside maths
    buf += text[i++]
  }
  flush()
  return out
}
// A model sometimes writes a unit or fraction as LaTeX without the dollars ("16\ \mathrm{s^{-1}}"). Treat one such command, with its braces, as maths. Returns the end index or 0.
const ARGS: Record<string, number> = { mathrm: 1, text: 1, mathbf: 1, sqrt: 1, frac: 2, dfrac: 2 }
function bareCommand(text: string, at: number): number {
  const m = /^\\([a-z]+)(?=\{)/.exec(text.slice(at, at + 12))
  const need = m ? ARGS[m[1]] : 0
  if (!m || !need) return 0
  let i = at + m[0].length
  const group = (): boolean => { // one balanced {...} at i, inside the 400-char cap
    if (text[i] !== '{') return false
    let depth = 0
    do { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; i++ } while (depth > 0 && i < text.length && i - at < 400)
    return depth === 0
  }
  for (let g = 0; g < need; g++) if (!group()) return 0
  const end = i // trailing ^{..} / _{..} (max 2) belong to the command, so no raw exponent shows
  for (let k = 0; k < 2 && (text[i] === '^' || text[i] === '_') && text[i + 1] === '{'; k++) { i++; if (!group()) return end }
  return i
}
// A unit written plainly ("s^-1", "m/s^2") as maths for display; one already in LaTeX is wrapped as it is. Empty stays empty.
export const unitMath = (u: string): string => {
  const t = u.trim()
  if (!t || t.includes('$')) return t
  if (t.includes('\\')) return `$${t}$`
  return /[\^_]/.test(t) ? `$\\mathrm{${t.replace(/\^(-?\d+)/g, '^{$1}').replace(/[*\s]+/g, '\\,')}}$` : t
}
export const stripMath = (text: string): string => splitMath(text).map((g) => (g.math ? plainMath(g.s) : g.s)).join('')
