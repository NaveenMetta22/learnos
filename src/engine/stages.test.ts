import { describe, expect, it } from 'vitest'
import { buildStages, chunkSizes, nameFrom, stagesOf, EXTRAS_TITLE } from './stages.ts'

const mk = (titles: string[], extra: Partial<{ stage: (i: number) => string | undefined; extra: (i: number) => boolean }> = {}) =>
  titles.map((t, i) => ({ id: `c${i + 1}`, title: t, ...(extra.stage?.(i) ? { stage: extra.stage(i)! } : {}), ...(extra.extra?.(i) ? { extra: true } : {}) }))
const check = (cs: { id: string }[], st: { conceptIds: string[] }[]) => {
  expect(st.flatMap((s) => s.conceptIds)).toEqual(cs.map((c) => c.id)) // every concept once, in order
}
const history = ['Early maps', 'Trade routes', 'Trade goods', 'Trade cities', 'City walls', 'City law', 'Law courts', 'Courts and judges', 'Judges and juries', 'Juries today', 'Modern states', 'State budgets', 'Budget deficits', 'Deficits and debt', 'Debt markets']
const cooking = Array.from({ length: 20 }, (_, i) => `${['Knife', 'Knife', 'Heat', 'Heat', 'Heat', 'Sauce', 'Sauce', 'Dough', 'Dough', 'Dough'][i % 10]} skill ${i}`)
const physics = ['Units', 'Vectors', 'Speed', 'Acceleration', 'Force', 'Mass', 'Momentum', 'Energy', 'Work', 'Power', 'Waves', 'Light']

describe('stages', () => {
  it('short courses are one stage', () => {
    const cs = mk(physics.slice(0, 8))
    const st = buildStages(cs)
    expect(st).toHaveLength(1)
    check(cs, st)
  })
  it('fallback chunks are 4 to 8, contiguous, for several subjects', () => {
    for (const titles of [history, cooking, physics, [...history, ...physics, ...cooking]]) {
      const cs = mk(titles)
      const st = buildStages(cs)
      check(cs, st)
      expect(st.length).toBeGreaterThan(1)
      for (const s of st) { expect(s.conceptIds.length).toBeGreaterThanOrEqual(4); expect(s.conceptIds.length).toBeLessThanOrEqual(8) }
    }
  })
  it('cuts where neighbouring titles share the fewest words', () => {
    const t = ['Knife grip', 'Knife care', 'Knife cuts', 'Knife safety', 'Heat control', 'Heat zones', 'Heat timing', 'Heat safety', 'Heat limits', 'Sauce bases']
    expect(chunkSizes(t)).toEqual([4, 6])
    expect(nameFrom(t.slice(0, 4))).toBe('Knife')
  })
  it('uses planner stage names and marks a returning name', () => {
    const cs = mk(history, { stage: (i) => (i < 5 ? 'Foundations' : i < 11 ? 'Law' : i < 13 ? 'Foundations' : 'Money') })
    const st = buildStages(cs)
    check(cs, st)
    expect(st[0].title).toBe('Foundations')
    expect(st.map((s) => s.title)).toContain('Foundations (continued)')
  })
  it('merges single-concept stages and splits those above 10', () => {
    const cs = mk(cooking, { stage: (i) => (i === 3 ? 'Odd' : i < 15 ? 'Big' : 'Rest') })
    const st = buildStages(cs)
    check(cs, st)
    expect(st.every((s) => s.conceptIds.length > 1 && s.conceptIds.length <= 10)).toBe(true)
  })
  it('research extras form a final Going further stage', () => {
    const cs = mk([...physics, 'Past', 'Future'], { extra: (i) => i >= physics.length })
    const st = buildStages(cs)
    check(cs, st)
    expect(st[st.length - 1]).toMatchObject({ title: EXTRAS_TITLE, conceptIds: ['c13', 'c14'] })
  })
  it('saved stages are used only when they still fit; computed ones are memoised', () => {
    const concepts = mk(physics)
    const saved = [{ id: 'x', title: 'All', conceptIds: concepts.map((c) => c.id) }]
    expect(stagesOf({ concepts, stages: saved })).toBe(saved)
    const bad = [{ id: 'x', title: 'All', conceptIds: ['c1'] }]
    const a = stagesOf({ concepts, stages: bad })
    expect(a).not.toBe(bad)
    expect(stagesOf({ concepts })).toBe(a)
  })
})
