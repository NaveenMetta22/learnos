import { describe, expect, it } from 'vitest'
import { carry, carrySteps, cleanWorkedSteps } from './workedcarry.ts'
import { cleanWorked } from '../../server/sealmore.ts'

const raw = [
  { do: 'Find the area.', why: 'w', expr: '3*4', result: 12, unit: 'm2' },
  { do: 'Say what we need.', why: 'w' },
  { do: 'Multiply by the rate.', why: 'w', expr: 's1*5', result: 60, unit: 'N' },
  { do: 'Halve it.', why: 'w', expr: 's3/2', result: 30 },
]
describe('worked step carry-through', () => {
  it('keeps exprs that recompute and drops the ones that disagree, keeping the text', () => {
    const s = cleanWorkedSteps([...raw.slice(0, 1), { do: 'Bad.', why: 'w', expr: 's1*2', result: 99 }, { do: 'Uses bad.', why: 'w', expr: 's2+1', result: 100 }, { do: 'Latex.', why: 'w', expr: '\\frac{1}{2}', result: 0.5 }])
    expect(s[0]).toMatchObject({ expr: '3*4', result: 12, unit: 'm2' })
    for (const x of s.slice(1)) { expect(x.expr).toBeUndefined(); expect(x.result).toBeUndefined(); expect(x.do).toBeTruthy() }
  })
  it('propagates a change through computed steps, skipping text-only ones', () => {
    const w = { steps: cleanWorkedSteps(raw) }
    expect(carrySteps(w)!.computed).toEqual([0, 2, 3])
    const r = carry(w, 0, 0.1)
    expect(r).not.toBeNull()
    if (r && r !== 'not reused later') {
      expect(r.rows.map((x) => x.step)).toEqual([0, 2, 3])
      expect(r.final.before).toBe(30)
      expect(r.final.after).toBeCloseTo(33)
    }
    expect(carry(w, 1, 0.1)).toBeNull() // a text step cannot be changed
    expect(carry(w, 3, 0.1)).toBe('not reused later')
  })
  it('needs at least two computed steps', () => {
    expect(carrySteps({ steps: cleanWorkedSteps([raw[0], raw[1]]) })).toBeNull()
    expect(carrySteps({ steps: cleanWorkedSteps([{ do: 'a', why: 'w' }]) })).toBeNull()
  })
  it('cleanWorked applies it and old text-only steps still pass', () => {
    const w = (steps: unknown[]) => cleanWorked([{ problem: 'p', steps, answer: '30', writeAs: '30' }], 3).worked[0]
    expect(w(raw).steps[3].expr).toBe('s3/2')
    expect(w([{ do: 'a', why: 'b' }, 'plain']).steps).toEqual([{ do: 'a', why: 'b' }, { do: 'plain', why: '' }])
  })
  it('marks a step whose expr fails the recompute as unchecked, keeping its text', () => {
    const s = cleanWorkedSteps([{ do: 'ok', why: 'w', expr: '2*3', result: 6 }, { do: 'bad', why: 'w', expr: 's1*2', result: 99 }, { do: 'plain', why: 'w' }])
    expect(s[0].unchecked).toBeUndefined()
    expect(s[1]).toMatchObject({ do: 'bad', unchecked: true })
    expect(s[1].expr).toBeUndefined()
    expect(s[2].unchecked).toBeUndefined()
  })
})
