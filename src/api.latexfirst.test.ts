import { describe, expect, it, vi } from 'vitest'
import { getConcept } from './api.ts'

const drill = { question: 'Find it for {a} and {b}', expr: 'a*b', vars: { a: { min: 1, max: 9, step: 1 }, b: { min: 1, max: 9, step: 1 } }, unit: '' }
async function run(practical: object) {
  const body = { title: 'T', rungs: [{ rung: 3, label: 'L', predict: 'Hook', why: 'w', explanation: 'e', example: 'x', practical, items: [{ keyId: 'k', kind: 'core', type: 'text', prompt: 'Q?' }] }] }
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => body }))
  const p = await getConcept({ level: 'Class 7', stage: 'middle', subject: 'S', region: 'general', topic: 'S', goal: 'understand' }, 'T', { id: 'c1', title: 'T', oneLine: '', term: 'T', prereqs: [] }, [], [3])
  vi.unstubAllGlobals()
  return p.rungs[0].practical
}
describe('practical: LaTeX first', () => {
  it('latex alone is enough; formula falls back to plain text', async () => {
    const r = await run({ latex: 'F = \\frac{a}{b}' })
    expect(r?.latex).toBe('F = \\frac{a}{b}')
    expect(r?.formula).toBe('F = (a)/(b)')
  })
  it('old payload (formula + latex + drill) unchanged', async () => {
    const r = await run({ formula: 'F = a*b', latex: 'F = ab', drill })
    expect(r?.formula).toBe('F = a*b')
    expect(r?.drill?.expr).toBe('a*b')
  })
  it('a drill that disagrees with the latex is dropped, latex kept', async () => {
    const r = await run({ formula: 'F = a*b', latex: 'F = a + b', drill })
    expect(r?.drill).toBeUndefined()
    expect(r?.latex).toBe('F = a + b')
  })
  it('an unchecked drill is kept', async () => {
    const r = await run({ formula: 'F = a*b', latex: 'F = \\sum_i a_i b', drill })
    expect(r?.drill).toBeTruthy()
  })
  it('no formula and no latex gives no practical', async () => expect(await run({ why: 'x' })).toBeUndefined())
})
describe('practical: drills and long formulas', () => {
  const dv = { a: { min: 1, max: 9, step: 1 }, t: { min: 2, max: 9, step: 1 } }
  it('keeps a drill whose question has TeX braces and {{name}} placeholders', async () => {
    const r = await run({ latex: 'v = \\frac{a}{t}', drill: { question: 'Find $v=\\frac{a}{t}$ with $a={{a}}\\ \\mathrm{m}$ and $t={{t}}\\ \\mathrm{s}$', expr: 'a/t', vars: dv, unit: 'm/s', units: { a: 'm', t: 's' } } })
    expect(r?.drill?.expr).toBe('a/t')
  })
  it('still accepts the old {a} form when unambiguous', async () => {
    expect((await run({ latex: 'p = a t', drill: { question: 'Find it for {a} and {t}', expr: 'a*t', vars: dv, unit: '' } }))?.drill).toBeTruthy()
  })
  it('an align* formula is mapped and kept; an oversize one keeps the practical with a plain formula', async () => {
    const a = await run({ latex: '\\begin{align*} v &= u + a t \\\\ s &= u t \\end{align*}', why: 'w' })
    expect(a?.latex).toContain('\\begin{aligned}')
    const huge = 'a t + '.repeat(500) + '1' // shares a and t with the drill below
    const b = await run({ latex: huge, why: 'kept', drill: { question: 'Find it for {{a}} and {{t}}', expr: 'a*t', vars: dv, unit: '' } })
    expect(b).toBeTruthy()
    expect(b?.latex).toBeUndefined()
    expect(b?.formula.length).toBeGreaterThan(10)
    expect(b?.drill).toBeTruthy()
  })
})
