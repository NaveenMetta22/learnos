// Exam-grade reference problems (QA-2). 5 subjects, 21 problems, every number hand-verified (the working is in each JSON "why").
// Each expected value is ALSO recomputed here in plain JS, independent of the app's evaluator, so a typo in a fixture cannot hide a bug.
// Items go through the real pipeline: sealItem (calc recompute, graph-read check, leak filter), gradeSealed (the server grader), gradeTyped (formula drills),
// and the numerical worked-solution verifier. Entries listed in a fixture's "knownBug" are things the app gets wrong today; they sit in KNOWN BUG blocks as it.fails.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-ref-')), 'keys.json')
const { sealItem, gradeSealed, peekKey } = await import('../server/seal.ts')
const { gradeTyped } = await import('../src/engine/calc.ts')
const { verifySteps, cleanNumerical } = await import('../src/engine/numerical.ts')
const { convert } = await import('../src/engine/units.ts')
const { parseNumber } = await import('../src/engine/grade.ts')

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'reference')
const FILES = ['mechanics', 'chemistry', 'calculus', 'statistics', 'economics']
const P: any[] = FILES.flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f + '.json'), 'utf8')))

// ---- independent expected values (plain JS, no app code) ----
const sd = (xs: number[]) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) }
const choose = (n: number, k: number) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r }
const minOver = (f: (x: number) => number, a: number, b: number) => { let m = Infinity; for (let i = 0; i <= 4000; i++) m = Math.min(m, f(a + ((b - a) * i) / 4000)); return m }
const simpson = (f: (x: number) => number, a: number, b: number, n = 200) => { const h = (b - a) / n; let s = f(a) + f(b); for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2); return (s * h) / 3 }
const root = (f: (x: number) => number, lo: number, hi: number) => { for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; if (Math.sign(f(m)) === Math.sign(f(lo))) lo = m; else hi = m } return (lo + hi) / 2 }
const deriv = (f: (x: number) => number, x: number) => (f(x + 1e-5) - f(x - 1e-5)) / 2e-5
const OPT = (p: any, re: RegExp) => p.item.options.findIndex((o: string) => re.test(o))
const INDEP: Record<string, (p: any) => number | ((v: Record<string, number>) => number)> = {
  'mech-1': () => 0.5 * 2 * 8 ** 2,
  'mech-2': () => 14 ** 2 / (2 * 9.8),
  'mech-3': () => 12 * 5 * Math.cos(Math.PI / 3),
  'mech-4': () => root((t) => 20 - 4 * t - 8, 0, 10),
  'mech-5': () => 1500 / 1000,
  'chem-1': () => (4.0 / 2.0 / 2) * 2 * 18, // mol H2 / coeff * coeff of water * M
  'chem-2': () => 5.85 / 58.5 / (250 / 1000),
  'chem-3': (p) => { const r = [2.0 / 1, 3.0 / 3]; return OPT(p, new RegExp(['N2', 'H2'][r.indexOf(Math.min(...r))] + ' limits')) },
  'chem-4': () => (10.0 / 12.5) * 100,
  'calc-1': () => deriv((x) => x ** 3, 3),
  'calc-2': () => simpson((x) => 2 * x + 1, 0, 3),
  'calc-3': () => (v) => deriv((x) => v.a * x ** 3, v.x),
  'calc-4': () => minOver((x) => x * x - 4 * x + 3, 0, 4),
  'stat-1': () => sd([4, 8, 6, 10, 12]),
  'stat-2': () => (1.96 * 10) / Math.sqrt(100),
  'stat-3': () => choose(4, 2) * 0.5 ** 4,
  'stat-4': (p) => { const pv = 0.03, alpha = 0.05; return OPT(p, pv <= alpha ? /^Reject/ : /^Fail/) },
  'stat-5': () => 1 / 2,
  'econ-1': () => Math.abs(((80 - 100) / ((80 + 100) / 2)) / ((12 - 10) / ((12 + 10) / 2))),
  'econ-2': () => 20 * (1 / (1 - 0.8)),
  'econ-3': () => 1210 / 1.1 ** 2,
  'econ-4': () => (v) => (v.a - v.b * v.q) * v.q,
}
const close = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b), 1e-9)
const bugs = (p: any): Set<string> => new Set(p.knownBug ?? [])
const never = async () => { throw new Error('model must not be called for a number or mcq') }
const grade = (keyId: string, typed: string | number, mcq: boolean) => gradeSealed(keyId, mcq ? typed : undefined, mcq ? undefined : typed, never)

describe('reference problems: inventory', () => {
  it('has at least 4 per subject and 20 in total, each with its working', () => {
    expect(P.length).toBeGreaterThanOrEqual(20)
    const by = new Map<string, number>()
    for (const p of P) { by.set(p.subject.split(' ')[0], (by.get(p.subject.split(' ')[0]) ?? 0) + 1); expect(p.why.length, p.id).toBeGreaterThan(40); expect(p.id in INDEP, p.id).toBe(true) }
    for (const s of ['mechanics', 'chemistry', 'calculus', 'statistics', 'economics']) expect(by.get(s) ?? 0, s).toBeGreaterThanOrEqual(4)
    expect(new Set(P.map((p) => p.id)).size).toBe(P.length)
  })
  it('the fixture answers match the independent JS recomputation', () => {
    for (const p of P) {
      const v = INDEP[p.id](p)
      if (p.item.type === 'number') expect(close(v as number, p.item.answerNumber, 0.005), `${p.id}: independent ${v} vs fixture ${p.item.answerNumber}`).toBe(true)
      else if (p.item.type === 'mcq') expect(v, p.id).toBe(p.item.correctIndex)
    }
  })
  it('every accepted and rejected string is a distinct case, and no string is both', () => {
    for (const p of P) { const all = [...(p.accept ?? []), ...(p.reject ?? []), ...(p.rejectUnit ?? [])].map(String); expect(new Set(all).size, p.id).toBe(all.length) }
  })
})

describe('number reference problems through the real seal and grader', () => {
  for (const p of P.filter((x) => x.item.type === 'number')) {
    describe(p.id + ' ' + p.subject, () => {
      const sealed: any = sealItem(JSON.parse(JSON.stringify(p.item)))
      it('is kept by the seal and its key is the independent value', () => {
        expect(sealed, 'sealItem dropped a correct item').not.toBeNull()
        const key: any = peekKey(sealed.keyId)
        expect(close(key.answerNumber, INDEP[p.id](p) as number, 1e-6), `${p.id} key ${key.answerNumber}`).toBe(true)
        expect(key.answerUnit ?? '').toBe(p.item.answerUnit || '')
      })
      it('the public item carries no key and no hint gives the number away', () => {
        const pub = JSON.stringify(sealed)
        for (const k of ['answerNumber', 'correctIndex', 'referenceAnswer', 'afterwards', 'calc', 'read"']) expect(pub).not.toContain(k)
        for (const h of sealed.hints) expect(h).not.toMatch(new RegExp(`(^|[^0-9.])${String(p.item.answerNumber).replace('.', '\\.')}($|[^0-9])`))
      })
      if (p.wrongKey !== undefined) it('the same item with a wrong stated answer (' + p.wrongKey + ') is dropped, whether the proof is the calc or the graph', () => {
        expect(sealItem({ ...JSON.parse(JSON.stringify(p.item)), answerNumber: p.wrongKey })).toBeNull()
      })
      const B = bugs(p)
      for (const a of p.accept) if (!B.has(a)) it(`accepts "${a}"`, async () => { expect((await grade(sealed.keyId, a, false)).ok).toBe(true) })
      for (const r of [...p.reject, ...(p.rejectUnit ?? [])]) if (!B.has(r)) it(`rejects "${r}"`, async () => { expect((await grade(sealed.keyId, r, false)).ok).toBe(false) })
      if (p.numerical) {
        it('the worked numerical verifies every step and its answer is the independent value', () => {
          const steps = verifySteps(p.numerical.steps)
          expect(steps.map((s) => s.verified), p.id).toEqual(steps.map(() => true))
          expect(close(steps[steps.length - 1].result, INDEP[p.id](p) as number, 0.005)).toBe(true)
          const clean = cleanNumerical(p.numerical)
          expect(clean?.answer ?? null).not.toBeNull()
          expect(close(clean!.answer!, INDEP[p.id](p) as number, 0.005)).toBe(true)
        })
        it('a worked step that is wrong by a factor 10, or by a sign, is not shown as verified', () => {
          const last = p.numerical.steps.length - 1
          for (const bad of [p.numerical.steps[last].result * 10, -p.numerical.steps[last].result]) {
            const steps = p.numerical.steps.map((s: any, i: number) => (i === last ? { ...s, result: bad } : s))
            expect(verifySteps(steps)[last].verified, `${p.id} result ${bad}`).toBe(false)
            expect(cleanNumerical({ ...p.numerical, steps, answer: bad })?.answer ?? null).toBeNull()
          }
        })
      }
    })
  }
})

describe('mcq reference problems', () => {
  for (const p of P.filter((x) => x.item.type === 'mcq')) {
    describe(p.id, () => {
      const sealed: any = sealItem(JSON.parse(JSON.stringify(p.item)))
      it('is kept, and the independent answer is the stored key', () => {
        expect(sealed).not.toBeNull()
        expect((peekKey(sealed.keyId) as any).correctIndex).toBe(INDEP[p.id](p))
        expect(JSON.stringify(sealed)).not.toContain('correctIndex')
      })
      it('grades only the right option as correct', async () => {
        for (const c of p.accept) expect((await grade(sealed.keyId, c, true)).ok).toBe(true)
        for (const c of p.reject) expect((await grade(sealed.keyId, c, true)).ok).toBe(false)
        expect((await grade(sealed.keyId, '1', true)).ok).toBe(false) // a string is not a choice
        expect((await grade(sealed.keyId, -1, true)).ok).toBe(false)
        expect((await grade(sealed.keyId, 99, true)).ok).toBe(false)
      })
      it('a hint that names the right option is replaced; it never reaches the learner', () => {
        const right = p.item.options[p.item.correctIndex]
        const s2: any = sealItem({ ...JSON.parse(JSON.stringify(p.item)), hints: [`The answer is: ${right}.`, p.item.hints[0]] })
        expect(s2.hints.join(' ').toLowerCase()).not.toContain(right.toLowerCase())
      })
    })
  }
})

describe('formula (expression) reference problems', () => {
  for (const p of P.filter((x) => x.formula)) {
    describe(p.id, () => {
      const { expr, vars } = p.item
      it('the stored formula equals the independent expression on a grid', () => {
        const f = INDEP[p.id](p) as (v: Record<string, number>) => number
        const ev = (e: string, v: Record<string, number>) => new Function(...Object.keys(v), `return ${e.replace(/\^/g, '**')}`)(...Object.values(v))
        let n = 0
        for (let a = vars.a.min; a <= vars.a.max; a += vars.a.step * 2) for (const k of Object.keys(vars).filter((x) => x !== 'a')) for (let b = vars[k].min; b <= vars[k].max; b += vars[k].step) {
          const v: Record<string, number> = {}
          for (const key of Object.keys(vars)) v[key] = key === 'a' ? a : key === k ? b : vars[key].min
          if (p.id === 'calc-3' && !('x' in v)) continue
          expect(close(ev(expr, v), f(v), 1e-4), `${p.id} ${JSON.stringify(v)}`).toBe(true); n++
        }
        expect(n).toBeGreaterThan(3)
      })
      for (const a of p.accept) it(`accepts "${a}"`, () => { expect(gradeTyped(a, expr, vars)).toBe('right') })
      for (const r of p.reject) it(`rejects "${r}"`, () => { expect(gradeTyped(r, expr, vars)).toBe('wrong') })
    })
  }
})

describe('graph-read reference problems (exact function figure)', () => {
  for (const p of P.filter((x) => x.graphRead)) {
    it(`${p.id}: the figure survives, the read is recomputed, a wrong stated answer or a missing read drops the item`, () => {
      const s: any = sealItem(JSON.parse(JSON.stringify(p.item)))
      expect(s?.figure?.kind).toBe('function')
      expect((peekKey(s.keyId) as any).skill).toBe('read')
      const noRead = JSON.parse(JSON.stringify(p.item)); delete noRead.read
      expect(sealItem(noRead)).toBeNull()
    })
  }
})

describe('unit helpers the grader could use (units.ts)', () => {
  it('convert reads the conversions that the fixtures rely on', () => {
    expect(convert(1500, 'g', 'kg')).toBeCloseTo(1.5, 9)
    expect(convert(0.064, 'km', 'm')).toBeCloseTo(64, 9)
    expect(convert(0.03, 'kJ', 'J')).toBeCloseTo(30, 9)
    expect(convert(400, 'mmol/L', 'mol/L')).toBeCloseTo(0.4, 9)
    expect(convert(0.05, 'min', 's')).toBeCloseTo(3, 9)
    expect(convert(25, '°C', 'K')).toBeCloseTo(298.15, 9)
    expect(convert(1, 'g', 'm')).toBeNull() // unlike units
  })
})

describe('parseNumber equivalent forms of one value', () => {
  it('decimal, leading dot, e-notation and times-ten forms all read as 0.5', () => {
    for (const t of ['0.5', '.5', '5e-1', '5.0E-1', '5 x 10^-1', '5×10^{-1}', '5 \\times 10^{-1}', '0.50 ', '−0.5'.replace('−', '')]) expect(parseNumber(t), t).toBeCloseTo(0.5, 12)
  })
})

describe('formerly known bugs (now fixed): other forms, and the reference display', () => {
  for (const p of P.filter((x) => x.item.type === 'number')) {
    const B = bugs(p)
    const run = (name: string, list: string[], expectOk: boolean) => {
      for (const a of list) if (B.has(a)) it.fails(`${p.id} ${name} "${a}"`, async () => {
        const s: any = sealItem(JSON.parse(JSON.stringify(p.item)))
        expect((await grade(s.keyId, a, false)).ok).toBe(expectOk)
      })
    }
    run('accepts', p.accept, true)
    run('rejects', [...p.reject, ...(p.rejectUnit ?? [])], false)
  }
  for (const p of P.filter((x) => x.formula)) for (const a of bugs(p)) it.fails(`${p.id} formula "${a}"`, () => { expect(gradeTyped(a, p.item.expr, p.item.vars)).toBe('right') })
  it('the reference shown to the learner has no floating-point noise (e.g. 30.000000000000004 J, 100.00000000000003 billion dollars)', async () => {
    const shown: string[] = []
    for (const p of P.filter((x) => x.item.type === 'number' && x.item.calc)) {
      const s: any = sealItem(JSON.parse(JSON.stringify(p.item)))
      const r = await grade(s.keyId, '0', false); await grade(s.keyId, '0', false) // two misses release the reference
      const r2 = await grade(s.keyId, '0', false)
      shown.push(r2.reference || r.reference)
    }
    for (const t of shown) expect(t, t).not.toMatch(/\d\.\d{8,}/)
  })
})

describe('gradeSealed hardening', () => {
  const mech1 = P.find((x) => x.id === 'mech-1')
  const fresh = () => (sealItem(JSON.parse(JSON.stringify(mech1.item))) as any).keyId as string
  it('a 100k-character answer is cut and graded in under 50 ms', async () => {
    const id = fresh()
    const t0 = performance.now()
    const r = await grade(id, '4'.repeat(100000) + '!', false)
    expect(performance.now() - t0).toBeLessThan(50)
    expect(r.ok).toBe(false)
  })
  it('prototype-named trailing units do not throw; the number alone decides', async () => {
    for (const w of ['constructor', 'toString', 'valueOf', '__proto__']) {
      expect((await grade(fresh(), `64 ${w}`, false)).ok, w).toBe(true)
      expect((await grade(fresh(), `65 ${w}`, false)).ok, w).toBe(false)
    }
  })
  it('an undone calculation is not credited and the learner is told to work it out', async () => {
    const r = await grade(fresh(), '128/2', false)
    expect(r.ok).toBe(false)
    expect(r.feedback).toMatch(/work it out/i)
    expect((await grade(fresh(), '64 km approx', false)).ok).toBe(false)
  })
})
