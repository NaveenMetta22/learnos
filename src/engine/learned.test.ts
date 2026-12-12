import { describe, expect, it } from 'vitest'
import type { ConceptPack, Course, Evidence } from '../types.ts'
import { buildLearned, type LearnedInput } from './learned.ts'
import { loadLearned } from '../profile.ts'

const course = (id: string, n: number, field = 'Physics'): Course => ({
  id, subject: field, field, query: '', title: `Course ${id}`, intent: {} as Course['intent'], addedFromClass: {}, createdAt: 0, lastActiveAt: 0,
  concepts: Array.from({ length: n }, (_, i) => ({ id: `${id}.${i}`, title: `Idea ${id} ${i}`, oneLine: '', prereqs: [] })),
})
const ev = (conceptId: string, rung: number, at = 1000): Evidence[] =>
  (['core', 'core', 'transfer', 'why'] as const).map((kind, i) => ({ itemId: `${conceptId}:${rung}:${i}`, conceptId, rung, kind, correct: true, hintsUsed: 0, session: 's', at: at + i }))
const passAll = (id: string, rungs = [0, 1, 2], at = 1000) => rungs.flatMap((r) => ev(id, r, at))
const pack = (id: string, p: Partial<ConceptPack['rungs'][0]> = {}): ConceptPack => ({
  id, title: id, context: '', needsFirst: [], misconceptions: [], wonder: '', readNext: [],
  rungs: [0, 1, 2].map((rung) => ({ rung, label: '', predict: '', explanation: '', example: '', items: [], ...(rung === 0 ? p : {}) })),
})
const base = (courses: Course[], evidence: Evidence[], packs: ConceptPack[] = [], testedOut: string[] = []): LearnedInput =>
  ({ courses, evidence, packs: new Map(packs.map((p) => [p.id, p])), testedOut: new Set(testedOut) })

describe('buildLearned', () => {
  it('returns [] with no learned data', () => expect(buildLearned(base([], []), {})).toEqual([]))

  it('excludes the current course and unpassed concepts, keeps archived ones with depth', () => {
    const a = course('a', 1), b = { ...course('b', 2), archived: true }
    const e = [...passAll('a.0'), ...passAll('b.0', [0, 1, 2, 3]), ...ev('b.1', 0)]
    const r = buildLearned(base([a, b], e), { currentCourseId: 'a' })
    expect(r.map((x) => x.concept)).toEqual(['Idea b 0'])
    expect(r[0].depth).toBe(3)
  })

  it('takes results only from passed rungs, with the derived prefix, terms and assumptions', () => {
    const p = pack('a.0', { practical: { formula: 'F=ma', latex: 'F = ma', derivation: ['x'], assumptions: ['a1', 'a2', 'a3'], symbols: [], why: '', factors: [] }, terms: [{ term: 'force', plain: 'a push' }] })
    const r = buildLearned(base([course('a', 1)], passAll('a.0'), [p]), { currentCourseId: 'z' })
    expect(r[0].results).toEqual(['derived: F = ma', 'force: a push'])
    expect(r[0].assumes).toEqual(['a1', 'a2'])
    const none = buildLearned(base([course('a', 1)], passAll('a.0', [0, 1, 2]).filter((x) => x.rung !== 0 || false), [p]), {})
    expect(none).toEqual([])
  })

  it('lists a tested-out concept with no results', () => {
    const r = buildLearned(base([course('a', 1)], [], [pack('a.0', { terms: [{ term: 't', plain: 'p' }] })], ['a.0']), {})
    expect(r).toEqual([{ course: 'Course a', concept: 'Idea a 0', depth: 0, results: [], assumes: [], testedOut: true }])
  })

  it('caps entries, clips results and keeps JSON under 2000', () => {
    const cs = course('a', 9)
    const long = 'x'.repeat(500)
    const packs = cs.concepts.map((k) => pack(k.id, { terms: [1, 2, 3].map((n) => ({ term: `t${n}`, plain: long })) }))
    const e = cs.concepts.flatMap((k) => passAll(k.id))
    const r = buildLearned(base([cs], e, packs), {})
    expect(r.length).toBeLessThanOrEqual(8)
    expect(r.every((x) => x.results.every((s) => s.length <= 120))).toBe(true)
    expect(JSON.stringify(r).length).toBeLessThanOrEqual(2000)
    expect(buildLearned(base([cs], e), {}).length).toBe(8)
  })

  it('ranks same field first, then overlap, then recency', () => {
    const cs = [course('a', 1, 'Biology'), course('b', 1, 'Physics'), course('c', 1, 'Physics')]
    cs[1].concepts[0].title = 'Gravity waves'
    cs[2].concepts[0].title = 'Optics'
    const e = [...passAll('a.0', [0, 1, 2], 9000), ...passAll('b.0', [0, 1, 2], 1000), ...passAll('c.0', [0, 1, 2], 5000)]
    expect(buildLearned(base(cs, e), { field: 'physics', query: 'gravity' }).map((x) => x.concept)).toEqual(['Gravity waves', 'Optics', 'Idea a 0'])
    expect(buildLearned(base(cs, e), { query: 'optics' }).map((x) => x.concept)[0]).toBe('Optics')
  })

  it('dedupes the same concept title', () => {
    const cs = [course('a', 1), course('b', 1)]
    cs[1].concepts[0].title = cs[0].concepts[0].title
    expect(buildLearned(base(cs, [...passAll('a.0'), ...passAll('b.0')]), {})).toHaveLength(1)
  })
})

describe('loadLearned', () => {
  it('is empty when the flag is off', async () => {
    const store: Record<string, string> = { 'learnos.link': '0' }
    ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store[k] ?? null }
    expect(await loadLearned({})).toEqual([])
  })
})
