// Checks a worked example's arithmetic in code instead of trusting the model. Only digits, + - * / ^ ( ) . and exponent notation are allowed.
// Also allows a whitelist of one-argument functions (sin cos tan asin acos atan exp ln log sqrt abs) and constants pi, e.
// sin/cos/tan take RADIANS; sind/cosd/tand take degrees, and deg(x) turns x degrees into radians.
// Hand-written parser, no eval/Function. Anything else (unknown names, juxtaposition like 2a or x y, wrong arity) gives null.
const FUNCS = new Map<string, (x: number) => number>([
  ['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['asin', Math.asin], ['acos', Math.acos], ['atan', Math.atan],
  ['sind', (x) => Math.sin((x * Math.PI) / 180)], ['cosd', (x) => Math.cos((x * Math.PI) / 180)], ['tand', (x) => Math.tan((x * Math.PI) / 180)],
  ['deg', (x) => (x * Math.PI) / 180], // deg(30) is 30 degrees as radians, so sin(deg(30)) is 0.5
  ['exp', Math.exp], ['ln', Math.log], ['log', Math.log10], ['sqrt', Math.sqrt], ['abs', Math.abs],
])
// Figure-only functions (waveforms, switching curves): kept apart so typed-answer grading and drills never accept them. step(x)=1 from 0 up, ramp(x)=max(0,x), sign(x), wrap(x)=x mod 2*pi.
const FIG_FUNCS = new Map<string, (x: number) => number>([['step', (x) => (x >= 0 ? 1 : 0)], ['ramp', (x) => Math.max(0, x)], ['sign', Math.sign], ['wrap', (x) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)]])
const CONSTS = new Map<string, number>([['pi', Math.PI], ['e', Math.E]])
const MAX_DEPTH = 20, MAX_CALLS = 8
const TOKEN = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_$][\w$]*)|(.))/gy

function run(src: string, vars: Map<string, number>, fig = false): number | null {
  const toks: Array<number | string> = []
  TOKEN.lastIndex = 0
  for (let m: RegExpExecArray | null; TOKEN.lastIndex < src.length && (m = TOKEN.exec(src)); ) {
    if (m[1] !== undefined) toks.push(Number(m[1]))
    else if (m[2] !== undefined) toks.push('#' + m[2]) // '#' marks a name; operators are single chars
    else if (m[3] !== undefined && '+-*/^()'.includes(m[3])) toks.push(m[3])
    else return null
  }
  let i = 0, depth = 0, calls = 0
  const bad = (): never => { throw 0 }
  const unary = (): number => {
    if (++depth > MAX_DEPTH) bad()
    const t = toks[i]
    let v: number
    if (t === '-' || t === '+') { i++; const u = unary(); v = t === '-' ? -u : u } // -2^2 is -(2^2)
    else {
      v = atom()
      if (toks[i] === '^') { i++; v = v ** unary(); if (!Number.isFinite(v)) bad() }
    }
    depth--
    return v
  }
  const atom = (): number => {
    const t = toks[i++]
    if (typeof t === 'number') return t
    if (t === '(') { const v = sum(); if (toks[i++] !== ')') bad(); return v }
    if (typeof t !== 'string' || t[0] !== '#') return bad()
    const name = t.slice(1), f = FUNCS.get(name) ?? (fig ? FIG_FUNCS.get(name) : undefined)
    if (f && toks[i] === '(') {
      if (++calls > MAX_CALLS) bad()
      i++
      const r = f(sum())
      if (toks[i++] !== ')' || !Number.isFinite(r)) bad() // also catches a second argument (comma) and domain errors
      return r
    }
    const v = vars.get(name) ?? (f ? undefined : CONSTS.get(name)) // a variable beats a constant of the same name
    return v === undefined ? bad() : v
  }
  const term = (): number => {
    let v = unary()
    for (let o = toks[i]; o === '*' || o === '/'; o = toks[i]) { i++; const r = unary(); v = o === '*' ? v * r : v / r; if (!Number.isFinite(v)) bad() } // 1/(1/0) must not become 0
    return v
  }
  const sum = (): number => {
    if (++depth > MAX_DEPTH) bad()
    let v = term()
    for (let o = toks[i]; o === '+' || o === '-'; o = toks[i]) { i++; const r = term(); v = o === '+' ? v + r : v - r; if (!Number.isFinite(v)) bad() }
    depth--
    return v
  }
  try {
    const v = sum()
    return i === toks.length && Number.isFinite(v) ? v : null
  } catch {
    return null
  }
}

export function evalCalc(expr: string): number | null {
  // Commas are only thousands separators (1,200); any other comma is left in and rejected.
  const e = expr.replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/(?<=\d),(?=\d{3}(?!\d))/g, '').trim()
  if (!e || e.length > 120) return null
  return run(e, new Map())
}

// True when the expression evaluates to the stated answer, within 1% of the larger of the two (so tiny numbers are not waved through).
export function calcMatches(expr: string, answer: number): boolean {
  const v = evalCalc(expr)
  if (v === null) return false
  if (answer === 0) return Math.abs(v) < 1e-9
  return Math.abs(v - answer) <= 0.01 * Math.max(Math.abs(answer), Math.abs(v))
}

// A drill is a template: a formula over single-letter variables with allowed ranges. The letter `e` is never a variable (it is Euler's constant).
export type VarRange = { min: number; max: number; step: number }
const VAR = /^[a-df-z]$/
export function evalWith(expr: string, vals: Record<string, number>, fig = false): number | null {
  const names = Object.keys(vals)
  if (names.length > 4 || !names.every((n) => VAR.test(n) && Number.isFinite(vals[n]))) return null
  // No implicit multiplication (2a, ab, x y) and no undeclared letters: the parser rejects them. Names are whitelisted functions, pi, e, or declared variables.
  if (expr.length > 120) return null
  return run(expr.replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').trim(), new Map(names.map((n) => [n, vals[n]])), fig)
}
// Drill question placeholders. {{name}} is the real syntax (it can never be mistaken for TeX). The old single-brace {name} still works for stored
// drills, but only when it is unambiguous: not an argument of a TeX command or script (\frac{v}{t}, \mathrm{s}, x^{t}, x_{t}) and not part of {{ }}.
const SLOT = /\{\{([a-z])\}\}/g
const LEGACY = /(?<![A-Za-z\\^_{}])\{([a-z])\}(?!\})/g
export function drillSlots(q: string): string[] {
  const names = new Set<string>()
  for (const m of q.matchAll(SLOT)) names.add(m[1])
  for (const m of q.replace(SLOT, '\u0000').matchAll(LEGACY)) names.add(m[1])
  return [...names]
}
// Replaces ONLY the placeholders; every other brace in the text is left alone.
export function fillDrill(q: string, vals: Record<string, number | string>): string {
  const val = (k: string, whole: string) => (k in vals ? String(vals[k]) : whole)
  const marked = q.replace(SLOT, (w, k) => '\u0001' + val(k, w) + '\u0002')
  return marked.replace(LEGACY, (w, k) => val(k, w)).replace(/\u0001|\u0002/g, '')
}
export function validRanges(vars: Record<string, VarRange>): boolean {
  const ks = Object.keys(vars)
  return ks.length >= 1 && ks.length <= 4 && ks.every((k) => { const r = vars[k]; return VAR.test(k) && [r?.min, r?.max, r?.step].every(Number.isFinite) && Math.abs(r.min) <= 1e6 && Math.abs(r.max) <= 1e6 && r.step > 0 && r.max > r.min && (r.max - r.min) / r.step <= 1000 })
}
// Random values on each variable's grid, rounded to 3 significant figures so the learner sees exactly what the code computes with.
export function drawVars(vars: Record<string, VarRange>, rnd: () => number = Math.random): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, r] of Object.entries(vars)) out[k] = Number((r.min + Math.floor(rnd() * (Math.floor((r.max - r.min) / r.step) + 1)) * r.step).toPrecision(3))
  return out
}

// Seeded from the text, so the same pair always gets the same 5 draws and the same answer.
function seeded(text: string): () => number {
  let h = 2166136261
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

// Two formulas are the same when they agree (within 1%) on 5 valid draws. A draw where BOTH are undefined (1/(a-b) at a=b) is skipped and redrawn;
// a draw where only one is undefined means they differ.
export function sameExpr(a: string, b: string, vars: Record<string, VarRange>, rnd: () => number = seeded(a + '|' + b)): boolean {
  let valid = 0
  for (let tries = 0; tries < 60 && valid < 5; tries++) {
    const v = drawVars(vars, rnd), x = evalWith(a, v), y = evalWith(b, v)
    if (x === null && y === null) continue
    if (x === null || y === null || Math.abs(x - y) > 0.01 * Math.max(Math.abs(x), Math.abs(y))) return false
    valid++
  }
  return valid >= 3
}

// Grades what a learner typed against a drill formula. Strips a leading "v=", reads 2a as 2*a, and matches variable names ignoring case
// (declared names are lowercase, so that is never ambiguous). Anything still unreadable is 'unreadable': the caller must record nothing.
export function gradeTyped(text: string, expr: string, vars: Record<string, VarRange>): 'right' | 'wrong' | 'unreadable' {
  const t = text.trim().replace(/^[A-Za-z]\s*=(?!=)/, '').replace(/[A-Za-z]/g, (l) => (vars[l.toLowerCase()] ? l.toLowerCase() : l)).replace(/(\d)\s*(?=[a-df-z])/g, '$1*')
  const rnd = seeded(t)
  let sawKey = false, sawTyped = false
  for (let k = 0; k < 20; k++) {
    const v = drawVars(vars, rnd)
    if (evalWith(expr, v) === null) continue
    sawKey = true
    if (evalWith(t, v) !== null) { sawTyped = true; break }
  }
  if (sawKey && !sawTyped) return 'unreadable'
  return sameExpr(t, expr, vars) ? 'right' : 'wrong'
}
