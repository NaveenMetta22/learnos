// LaTeX is the source of truth for a formula. This converts a conservative subset of LaTeX to the calc.ts expression language and
// checks a drill's separate plain expr against it. Hand-written tokenizer + recursive descent, no code execution of any kind.
// Anything unsupported or ambiguous gives null (or 'unchecked'): never a guess, never a throw.
import { evalWith } from './calc.ts'

const GREEK = new Set(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'vartheta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'rho', 'sigma', 'tau', 'phi', 'varphi', 'chi', 'psi', 'omega'])
const FUNCS = new Map([['sin', 'sin'], ['cos', 'cos'], ['tan', 'tan'], ['arcsin', 'asin'], ['arccos', 'acos'], ['arctan', 'atan'], ['exp', 'exp'], ['ln', 'ln'], ['log', 'log']])
const RESERVED = /^(?:pi|e|sin|cos|tan|asin|acos|atan|exp|ln|log|sqrt|abs|sind|cosd|tand|deg)$/
// Whole-input rejects, checked before the left side of '=' is dropped so a bad symbol anywhere makes the formula unreadable.
const DENY = /\\(?:sum|prod|int|oint|lim|partial|nabla|pm|mp|vec|dot|ddot|hat|bar|begin|end|approx|propto|sim|simeq|cong|equiv|leq?|geq?|neq?|ll|gg|prime|infty|cdots|ldots)(?![a-zA-Z])|[|<>'!]/
const MAX_LEN = 300, MAX_DEPTH = 40

type Tok = { t: 'num' | 'name' | 'pi' | 'cmd' | 'sym'; v: string }
type R = { s: string; p: number; g: boolean } // p: 0 neg, 1 sum, 2 product, 3 power, 4 atom; g: whole string is one bracketed group

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  const sub = (i: number): [string, number] => { // optional _x or _{xy} folded into the name
    if (src[i] !== '_') return ['', i]
    const m = /^_(?:\{([A-Za-z0-9]+)\}|([A-Za-z0-9]))/.exec(src.slice(i))
    if (!m) throw new Error('sub')
    return [m[1] ?? m[2], i + m[0].length]
  }
  let i = 0
  while (i < src.length) {
    const c = src[i]
    let m: RegExpExecArray | null
    if (c === ' ') i++
    else if ((m = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(src.slice(i)))) { out.push({ t: 'num', v: m[0] }); i += m[0].length }
    else if (/[A-Za-z]/.test(c)) {
      const [s, j] = sub(i + 1)
      out.push({ t: 'name', v: c + s }); i = j
    } else if (c === '\\') {
      m = /^\\([a-zA-Z]+)/.exec(src.slice(i))
      if (!m) throw new Error('cmd')
      i += m[0].length
      if (m[1] === 'log' && src[i] === '_') { // \log_2 x, \log_{10} x
        const b = /^_(?:\{([A-Za-z0-9]+)\}|([A-Za-z0-9]))/.exec(src.slice(i))
        if (!b) throw new Error('logbase')
        out.push({ t: 'cmd', v: 'logb:' + (b[1] ?? b[2]) }); i += b[0].length
      } else if (GREEK.has(m[1])) { const [s, j] = sub(i); out.push({ t: 'name', v: m[1] + s }); i = j }
      else out.push({ t: m[1] === 'pi' ? 'pi' : 'cmd', v: m[1] })
    } else if ('+-*/^(){}[]'.includes(c)) { out.push({ t: 'sym', v: c }); i++ }
    else throw new Error('char')
  }
  return out
}

function parse(toks: Tok[]): { expr: string; names: string[] } {
  let i = 0, depth = 0
  const names: string[] = []
  const fail = (): never => { throw new Error('parse') }
  const isSym = (v: string): boolean => toks[i]?.t === 'sym' && toks[i].v === v
  const isSymAt = (k: number, v: string): boolean => toks[k]?.t === 'sym' && toks[k].v === v
  const isCmd = (v: string): boolean => toks[i]?.t === 'cmd' && toks[i].v === v
  const w = (r: R, below: number): string => (r.p < below && !r.g ? '(' + r.s + ')' : r.s)
  const atomStart = (): boolean => {
    const t = toks[i]
    if (!t) return false
    if (t.t === 'num' || t.t === 'name' || t.t === 'pi') return true
    if (t.t === 'sym') return '([{'.includes(t.v)
    return ['frac', 'dfrac', 'tfrac', 'sqrt'].includes(t.v) || FUNCS.has(t.v) || t.v.startsWith('logb:')
  }
  const brace = (): R => { if (!isSym('{')) return fail(); return atom() }
  const mul = (a: R, b: R): R => ({ s: w(a, 2) + '*' + w(b, 2), p: 2, g: false })

  const expr = (): R => {
    if (++depth > MAX_DEPTH) fail()
    let left = term()
    while (isSym('+') || isSym('-')) {
      const op = toks[i++].v
      const right = term()
      left = { s: left.s + op + right.s, p: 1, g: false }
    }
    depth--
    return left
  }
  const term = (): R => {
    let left = unary()
    for (;;) {
      if (isCmd('cdot') || isCmd('times') || isSym('*')) { i++; left = mul(left, unary()) }
      else if (isCmd('div') || isSym('/')) { i++; const r = unary(); left = { s: w(left, 2) + '/' + (r.p <= 2 && !r.g ? '(' + r.s + ')' : r.s), p: 2, g: false } }
      else if (atomStart()) left = mul(left, power())
      else return left
    }
  }
  const unary = (): R => {
    if (isSym('-')) { i++; const r = unary(); return { s: '-' + w(r, 3), p: 0, g: false } }
    if (isSym('+')) { i++; return unary() }
    return power()
  }
  const exponent = (): R => {
    if (isSym('{')) return atom()
    const t = toks[i]
    if (!t) return fail()
    if (t.t === 'num') { // TeX takes one digit: x^23 is x^2 then 3
      if (t.v[0] === '.') return fail()
      if (t.v.length > 1) toks[i] = { t: 'num', v: t.v.slice(1) }; else i++
      return { s: t.v[0], p: 4, g: false }
    }
    if (t.t === 'name' && /^[A-Za-z]$/.test(t.v) || t.t === 'pi') return atom()
    return fail()
  }
  const power = (): R => {
    const base = atom()
    if (!isSym('^')) return base
    const deg = toks[i + 1]?.t === 'cmd' && toks[i + 1].v === 'circ' ? 2 : isSymAt(i + 1, '{') && toks[i + 2]?.t === 'cmd' && toks[i + 2].v === 'circ' && isSymAt(i + 3, '}') ? 4 : 0
    if (deg) { i += deg; return { s: w(base, 2) + '*(pi/180)', p: 2, g: false } } // 30^\circ is 30 degrees, held as radians
    i++
    const e = exponent()
    if (isSym('^')) fail()
    return { s: w(base, 4) + '^' + w(e, 4), p: 3, g: false }
  }
  const atom = (): R => {
    const t = toks[i++]
    if (!t) return fail()
    if (t.t === 'num') return { s: t.v, p: 4, g: false }
    if (t.t === 'pi') return { s: 'pi', p: 4, g: false }
    if (t.t === 'name') {
      if (t.v === 'e') return { s: 'e', p: 4, g: false }
      if (RESERVED.test(t.v)) return fail()
      if (!names.includes(t.v)) names.push(t.v)
      return { s: t.v, p: 4, g: false }
    }
    if (t.t === 'sym') {
      if (t.v === '{') { const r = expr(); if (!isSym('}')) fail(); i++; return r }
      if (t.v === '(' || t.v === '[') {
        const r = expr()
        if (!isSym(t.v === '(' ? ')' : ']')) fail()
        i++
        return { s: '(' + (r.g ? r.s.slice(1, -1) : r.s) + ')', p: 4, g: true }
      }
      return fail()
    }
    if (t.v === 'frac' || t.v === 'dfrac' || t.v === 'tfrac') {
      const a = brace(), b = brace()
      return { s: '(' + w(a, 2) + '/' + (b.p <= 2 && !b.g ? '(' + b.s + ')' : b.s) + ')', p: 4, g: true }
    }
    if (t.v === 'sqrt') {
      let n: R | null = null
      if (isSym('[')) { i++; n = expr(); if (!isSym(']')) fail(); i++ }
      const x = brace()
      if (!n) return { s: 'sqrt' + (x.g ? x.s : '(' + x.s + ')'), p: 4, g: false }
      return { s: w(x, 4) + '^(1/' + w(n, 4) + ')', p: 3, g: false }
    }
    const base = t.v.startsWith('logb:') ? t.v.slice(5) : null
    const f = base !== null ? 'ln' : FUNCS.get(t.v)
    if (!f || isSym('^')) return fail() // \sin^2 x is ambiguous: refuse
    let arg: R
    if (isSym('(') || isSym('[')) arg = atom()
    else { // \sin 2x is sin(2x): the argument is the implicit product that follows, up to + - / or a relation
      arg = power()
      while (atomStart() && !FUNCS.has(toks[i].v) && !(toks[i].t === 'cmd' && toks[i].v.startsWith('logb:'))) arg = mul(arg, power())
    }
    const call = f + (arg.g ? arg.s : '(' + arg.s + ')')
    if (base === null) return { s: call, p: 4, g: false }
    if (!/^\d+$/.test(base) || Number(base) < 2) return fail()
    return { s: '(' + call + '/ln(' + base + '))', p: 4, g: true }
  }
  const r = expr()
  if (i !== toks.length) fail()
  return { expr: r.s, names }
}

export function latexToCalc(tex: string): { expr: string; names: string[] } | null {
  try {
    if (typeof tex !== 'string' || tex.length > MAX_LEN || !/^[\x20-\x7E]+$/.test(tex)) return null
    let s = tex
      .replace(/\\(?:left|right|[bB]ig{1,2}[lr]?)(?![a-zA-Z])/g, '')
      .replace(/\\(?:quad|qquad)(?![a-zA-Z])|\\[,;:! ]|~/g, ' ')
      .replace(/\\\(/g, '(').replace(/\\\)/g, ')')
    if (DENY.test(s)) return null
    s = s.slice(s.lastIndexOf('=') + 1)
    for (let k = 0; k < 4; k++) s = s.replace(/\s*\\(?:mathrm|text|textrm|mbox)\s*\{(?:[^{}]|\{[^{}]*\})*\}\s*$/, '') // trailing unit
    if (!s.trim()) return null
    return parse(tokenize(s))
  } catch {
    return null
  }
}

// Evaluates a calc-language expression whose variable names may be longer than one letter (v0, theta), by renaming to the letters calc.ts allows.
export function evalNamed(expr: string, values: Record<string, number>): number | null {
  const keys = Object.keys(values)
  const pool = 'abcdfghi'
  if (keys.length > 4 || !keys.every((k) => /^[A-Za-z][A-Za-z0-9]*$/.test(k) && !RESERVED.test(k))) return null
  const map = new Map(keys.map((k, n) => [k, pool[n]]))
  const vals: Record<string, number> = {}
  for (const k of keys) vals[map.get(k) as string] = values[k]
  return evalWith(expr.replace(/[A-Za-z_$][\w$]*/g, (m) => map.get(m) ?? m), vals)
}

function seeded(text: string): () => number {
  let h = 2166136261
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

function perms(a: string[]): string[][] {
  if (a.length <= 1) return [a]
  return a.flatMap((x, k) => perms([...a.slice(0, k), ...a.slice(k + 1)]).map((p) => [x, ...p]))
}

// Does the drill's plain expr agree with the LaTeX? 'unchecked' when we cannot tell (parse failure, name count mismatch, too few usable points).
export function consistent(tex: string, expr: string, vars: Record<string, unknown>): 'ok' | 'disagree' | 'unchecked' {
  try {
    const r = latexToCalc(tex)
    const letters = Object.keys(vars ?? {})
    if (!r || r.names.length === 0 || r.names.length !== letters.length || letters.length > 4) return 'unchecked'
    if (!letters.every((l) => /^[a-df-z]$/.test(l))) return 'unchecked'
    const rnd = seeded(tex + '|' + expr)
    const pts: Array<{ pt: Record<string, number>; want: number }> = []
    for (let tries = 0; tries < 60 && pts.length < 5; tries++) {
      const pt: Record<string, number> = {}
      for (const l of letters) pt[l] = 0.5 + rnd() * 7.5
      const want = evalWith(expr, pt)
      if (want !== null) pts.push({ pt, want })
    }
    if (pts.length < 3) return 'unchecked'
    const close = (x: number, y: number): boolean => Math.abs(x - y) <= 0.01 * Math.max(Math.abs(x), Math.abs(y))
    const ok = perms(letters).some((perm) => pts.every(({ pt, want }) => {
      const got = evalNamed(r.expr, Object.fromEntries(r.names.map((n, k) => [n, pt[perm[k]]])))
      return got !== null && close(got, want)
    }))
    return ok ? 'ok' : 'disagree'
  } catch {
    return 'unchecked'
  }
}
