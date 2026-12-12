import { describe, it, expect } from 'vitest'
import { remapOutline, type RemapConcept } from './remap.ts'

const c = (id: string, title: string, extra: Partial<RemapConcept> = {}): RemapConcept => ({ id, title, oneLine: '', prereqs: [], ...extra })
const none = () => false
const all = () => true
const run = (o: RemapConcept[], f: RemapConcept[], isPassed: (id: string) => boolean = none, wasValid?: Set<string>) =>
  remapOutline(o, f, { courseId: 'C', isPassed, wasValid })
const ids = (r: { concepts: RemapConcept[] }) => r.concepts.map((x) => x.id)

describe('remapOutline matching', () => {
  const old = [c('C.a', 'Limits'), c('C.b', 'Derivatives')]
  it('was match', () => {
    const r = run(old, [c('N.x', 'Totally different', { was: 'C.b' })])
    expect(ids(r)).toEqual(['C.b'])
    expect(r.idMap['N.x']).toBe('C.b')
  })
  it('was field is stripped from output', () => {
    expect(run(old, [c('N.x', 'Q', { was: 'C.a' })]).concepts[0]).not.toHaveProperty('was')
  })
  it('title match, normalised', () => {
    const r = run(old, [c('N.x', '  LIMITS!  '), c('N.y', 'derivatives')])
    expect(ids(r)).toEqual(['C.a', 'C.b'])
  })
  it('title match collapses whitespace and punctuation', () => {
    expect(ids(run([c('C.a', 'Big-O  notation')], [c('N.x', 'BigO\tnotation')]))).toEqual(['C.a'])
  })
  it('was beats title', () => {
    const r = run(old, [c('N.x', 'Limits', { was: 'C.b' })])
    expect(ids(r)).toEqual(['C.b'])
  })
  it('duplicate was: first wins, second falls back to title or new id', () => {
    const r = run(old, [c('N.x', 'One', { was: 'C.a' }), c('N.y', 'Two', { was: 'C.a' })])
    expect(r.concepts[0].id).toBe('C.a')
    expect(r.concepts[1].id).toBe('C.r1y')
  })
  it('duplicate was second falls to title match', () => {
    const r = run(old, [c('N.x', 'One', { was: 'C.a' }), c('N.y', 'Derivatives', { was: 'C.a' })])
    expect(ids(r)).toEqual(['C.a', 'C.b'])
  })
  it('invented was ignored', () => {
    const r = run(old, [c('N.x', 'Fresh', { was: 'C.zzz' })])
    expect(ids(r)).toEqual(['C.r1x'])
  })
  it('was not in wasValid ignored', () => {
    const r = run(old, [c('N.x', 'Fresh', { was: 'C.a' })], none, new Set(['C.b']))
    expect(ids(r)).toEqual(['C.r1x'])
  })
  it('non-string was ignored', () => {
    const r = run(old, [c('N.x', 'Fresh', { was: 5 as unknown as string })])
    expect(ids(r)).toEqual(['C.r1x'])
  })
  it('id clash avoided', () => {
    const o = [c('C.r1x', 'Old')]
    const r = run(o, [c('N.x', 'New'), c('N.r1x', 'Other')])
    const got = ids(r)
    expect(new Set(got).size).toBe(got.length)
    expect(got).not.toContain('C.r1x')
  })
  it('new ids unique across many fresh', () => {
    const f = Array.from({ length: 50 }, (_, i) => c(`N.k${i % 5}`, `T${i}`))
    const got = ids(run([], f))
    expect(new Set(got).size).toBe(got.length)
  })
  it('title matches only once per old concept', () => {
    const r = run(old, [c('N.x', 'Limits'), c('N.y', 'Limits')])
    expect(ids(r)).toEqual(['C.a', 'C.r1y'])
  })
  it('duplicate old titles map one-to-one', () => {
    const r = run([c('C.a', 'Same'), c('C.b', 'Same')], [c('N.x', 'Same'), c('N.y', 'Same')])
    expect(ids(r)).toEqual(['C.a', 'C.b'])
  })
  it('empty title never matches', () => {
    expect(ids(run([c('C.a', '')], [c('N.x', '')]))).toEqual(['C.r1x'])
  })
})

describe('reference rewriting', () => {
  it('prereqs, links, motive rewritten', () => {
    const o = [c('C.a', 'A'), c('C.b', 'B')]
    const f = [
      c('N.1', 'A'),
      c('N.2', 'B', { prereqs: ['N.1'], links: [{ to: 'N.1', kind: 'uses' }], motive: { from: 'N.1', limit: 'x' } }),
      c('N.3', 'New', { prereqs: ['N.2', 'N.1'] }),
    ]
    const r = run(o, f)
    expect(r.concepts[1].prereqs).toEqual(['C.a'])
    expect(r.concepts[1].links).toEqual([{ to: 'C.a', kind: 'uses' }])
    expect(r.concepts[1].motive).toEqual({ from: 'C.a', limit: 'x' })
    expect(r.concepts[2].prereqs).toEqual(['C.b', 'C.a'])
  })
  it('unknown references dropped', () => {
    const r = run([], [c('N.1', 'A', { prereqs: ['N.nope'], links: [{ to: 'N.nope', kind: 'uses' }], motive: { from: 'N.nope', limit: 'l' } })])
    expect(r.concepts[0].prereqs).toEqual([])
    expect(r.concepts[0].links).toBeUndefined()
    expect(r.concepts[0].motive).toBeUndefined()
  })
  it('self prereq/link/motive dropped', () => {
    const r = run([], [c('N.1', 'A', { prereqs: ['N.1'], links: [{ to: 'N.1', kind: 'uses' }], motive: { from: 'N.1', limit: 'l' } })])
    expect(r.concepts[0].prereqs).toEqual([])
    expect(r.concepts[0].links).toBeUndefined()
    expect(r.concepts[0].motive).toBeUndefined()
  })
  it('duplicate prereqs collapsed', () => {
    const r = run([], [c('N.1', 'A'), c('N.2', 'B', { prereqs: ['N.1', 'N.1'] })])
    expect(r.concepts[1].prereqs).toHaveLength(1)
  })
  it('cycle guard drops closing edge', () => {
    const r = run([], [c('N.1', 'A', { prereqs: ['N.2'] }), c('N.2', 'B', { prereqs: ['N.1'] })])
    const [a, b] = r.concepts
    expect(a.prereqs.length + b.prereqs.length).toBe(1)
  })
  it('cycle guard longer loop', () => {
    const r = run([], [c('N.1', 'A', { prereqs: ['N.3'] }), c('N.2', 'B', { prereqs: ['N.1'] }), c('N.3', 'C', { prereqs: ['N.2'] })])
    expect(r.concepts.reduce((s, x) => s + x.prereqs.length, 0)).toBe(2)
  })
  it('cycle created by id reuse is cut', () => {
    // old A requires B; fresh swaps roles so reuse would loop
    const o = [c('C.a', 'A'), c('C.b', 'B', { prereqs: ['C.a'] })]
    const r = run(o, [c('N.1', 'B', { prereqs: ['N.2'] }), c('N.2', 'A', { prereqs: ['N.1'] })])
    expect(r.concepts.reduce((s, x) => s + x.prereqs.length, 0)).toBe(1)
  })
  it('other fields preserved', () => {
    const r = run([], [c('N.1', 'A', { term: 't', extra: true, stage: 's', visual: 'curve', linked: 'X > Y' })])
    expect(r.concepts[0]).toMatchObject({ term: 't', extra: true, stage: 's', visual: 'curve', linked: 'X > Y' })
  })
})

describe('unmatched old concepts', () => {
  it('passed unmatched appended with earlier', () => {
    const o = [c('C.a', 'A'), c('C.b', 'B', { prereqs: ['C.a'] })]
    const r = run(o, [c('N.1', 'A')], (id) => id === 'C.b')
    expect(ids(r)).toEqual(['C.a', 'C.b'])
    expect(r.concepts[1]).toMatchObject({ earlier: true, title: 'B', prereqs: ['C.a'] })
    expect(r.concepts[0].earlier).toBeUndefined()
  })
  it('unpassed unmatched dropped', () => {
    expect(ids(run([c('C.a', 'A'), c('C.b', 'B')], [c('N.1', 'A')]))).toEqual(['C.a'])
  })
  it('earlier prereqs pointing at nothing are filtered', () => {
    const o = [c('C.b', 'B', { prereqs: ['C.gone'] })]
    expect(run(o, [], all).concepts[0].prereqs).toEqual([])
  })
  it('earlier prereq to another earlier kept', () => {
    const o = [c('C.a', 'A'), c('C.b', 'B', { prereqs: ['C.a'] })]
    expect(run(o, [], all).concepts[1].prereqs).toEqual(['C.a'])
  })
  it('fresh prereq cannot point to dropped old', () => {
    const o = [c('C.a', 'A')]
    const r = run(o, [c('N.1', 'B', { prereqs: ['C.a'] })])
    expect(r.concepts[0].prereqs).toEqual([])
  })
  it('order: fresh first then earlier', () => {
    const o = [c('C.z', 'Z'), c('C.a', 'A')]
    expect(ids(run(o, [c('N.1', 'New'), c('N.2', 'A')], all))).toEqual(['C.r1' + '1', 'C.a', 'C.z'])
  })
  it('does not mutate inputs', () => {
    const o = [c('C.b', 'B', { prereqs: ['C.gone'] })]
    const f = [c('N.1', 'X', { prereqs: ['N.9'] })]
    const snap = JSON.stringify([o, f])
    run(o, f, all)
    expect(JSON.stringify([o, f])).toBe(snap)
  })
})

describe('edges and robustness', () => {
  it('empty old: all new ids', () => {
    const r = run([], [c('N.1', 'A'), c('N.2', 'B')])
    expect(ids(r)).toEqual(['C.r11', 'C.r22'])
    expect(r.idMap).toEqual({ 'N.1': 'C.r11', 'N.2': 'C.r22' })
  })
  it('empty fresh: passed old kept as earlier', () => {
    const r = run([c('C.a', 'A'), c('C.b', 'B')], [], (id) => id === 'C.a')
    expect(ids(r)).toEqual(['C.a'])
    expect(r.concepts[0].earlier).toBe(true)
    expect(r.idMap).toEqual({})
  })
  it('both empty', () => {
    expect(run([], []).concepts).toEqual([])
  })
  it('never throws on garbage', () => {
    expect(() => remapOutline(null as never, undefined as never, { courseId: 'C', isPassed: () => { throw new Error('x') } })).not.toThrow()
    expect(() => run([null as never, c('C.a', 'A')], [null as never, { id: 'N.1' } as never])).not.toThrow()
  })
  it('isPassed throwing yields empty result without throwing', () => {
    const r = remapOutline([c('C.a', 'A')], [], { courseId: 'C', isPassed: () => { throw new Error('x') } })
    expect(r.concepts).toEqual([])
  })
  it('hostile ids', () => {
    const huge = 'x'.repeat(100000)
    const o = [c('__proto__', 'P'), c('constructor', 'K'), c(`C.${huge}`, 'H')]
    const f = [c('__proto__', 'P', { prereqs: ['constructor'] }), c('constructor', 'K', { was: 'constructor' }), c(`N.${huge}`, 'H', { prereqs: ['__proto__'] })]
    const r = run(o, f)
    expect(ids(r)).toEqual(['__proto__', 'constructor', `C.${huge}`])
    expect(r.concepts[0].prereqs).toEqual(['constructor'])
    expect(r.concepts[2].prereqs).toEqual(['__proto__'])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.getPrototypeOf({})).toBe(Object.prototype)
  })
  it('hostile fresh ids with no old', () => {
    const r = run([], [c('__proto__', 'A'), c('constructor.x', 'B')])
    expect(ids(r)).toEqual(['C.r1__proto__', 'C.r2x'])
    expect(r.idMap['__proto__']).toBe('C.r1__proto__')
  })
  it('duplicate fresh ids yield one concept', () => {
    const r = run([], [c('N.1', 'A'), c('N.1', 'B')])
    expect(r.concepts).toHaveLength(1)
  })
  it('deterministic', () => {
    const o = [c('C.a', 'A'), c('C.b', 'B', { prereqs: ['C.a'] })]
    const f = [c('N.1', 'B', { prereqs: ['N.2'] }), c('N.2', 'A'), c('N.3', 'Q', { prereqs: ['N.1'] })]
    const a = JSON.stringify(run(o, f, all))
    expect(JSON.stringify(run(o, f, all))).toBe(a)
  })
})
