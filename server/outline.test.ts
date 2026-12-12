import { describe, expect, it, vi } from 'vitest'
import { chainOpen, cleanPrereqs, extrasLast, fallbackQuery, fileTopics, fillFromResearch, finishOutline, isJoined, mergeDuplicates, parseModules, repairCourse, repairOutline, splitJoined, topoSort, uncoveredModules, type PlanConcept } from './outline.ts'
import { splitTopics } from '../src/engine/topics.ts'

const c = (id: string, title: string, prereqs: string[] = [], more: object = {}): PlanConcept => ({ id, title, oneLine: '', prereqs, ...more })
const ids = (l: PlanConcept[]) => l.map((x) => x.id)

describe('prerequisite cleaning', () => {
  it('drops missing, self and later prerequisites', () => {
    const l = cleanPrereqs([c('a', 'A', ['a', 'zz', 'b']), c('b', 'B', ['a']), c('d', 'D', ['b', 'a'])])
    expect(l.map((x) => x.prereqs)).toEqual([[], ['a'], ['b', 'a']])
  })
  it('adds a valid motive source to the prerequisites and drops an invalid one', () => {
    const l = cleanPrereqs([c('a', 'A'), c('b', 'B', [], { motive: { from: 'a', limit: 'x'.repeat(300) } }), c('d', 'D', ['b'], { motive: { from: 'nope', limit: 'x' } }), c('e', 'E', [], { motive: { from: 'f', limit: 'later' } }), c('f', 'F')])
    expect(l[1].prereqs).toEqual(['a'])
    expect(l[1].motive!.limit).toHaveLength(160)
    expect(l[2].motive).toBeUndefined()
    expect(l[3].motive).toBeUndefined()
  })
})

describe('topoSort, duplicates, extras, chain', () => {
  it('sorts stably by prerequisites', () => {
    expect(ids(topoSort([c('a', 'A'), c('c', 'C', ['d']), c('b', 'B'), c('d', 'D')]))).toEqual(['a', 'b', 'd', 'c'])
    expect(ids(topoSort([c('a', 'A'), c('b', 'B'), c('d', 'D')]))).toEqual(['a', 'b', 'd'])
  })
  it('merges plural and term duplicates and remaps prerequisites', () => {
    const l = mergeDuplicates([c('a', 'Atom'), c('b', 'Atoms', ['a']), c('d', 'Bond', [], { term: 'Covalent bond' }), c('e', 'Sharing electrons', ['b'], { term: 'covalent bonds' }), c('f', 'Next', ['b', 'e'])])
    expect(ids(l)).toEqual(['a', 'd', 'f'])
    expect(l[2].prereqs).toEqual(['a', 'd'])
  })
  it('moves extras behind the syllabus', () => {
    expect(ids(extrasLast([c('a', 'A'), c('h', 'History', [], { extra: true }), c('b', 'B')]))).toEqual(['a', 'b', 'h'])
  })
  it('every concept but the first gets an earlier prerequisite, its own module first', () => {
    const mod = new Map([['a', 'm1'], ['b', 'm2'], ['d', 'm1'], ['e', 'm2']])
    const l = chainOpen([c('a', 'A'), c('b', 'B'), c('d', 'D'), c('e', 'E'), c('f', 'F')], mod)
    expect(l.map((x) => x.prereqs)).toEqual([[], ['a'], ['a'], ['b'], ['e']])
  })
  it('repairs a saved course without touching other fields', () => {
    const r = repairOutline([{ id: 'a', title: 'A', oneLine: '', prereqs: [], x: 1 }, { id: 'b', title: 'B', oneLine: '', prereqs: [], x: 2 }])
    expect(r[1]).toMatchObject({ prereqs: ['a'], x: 2 })
  })
})

describe('joined titles', () => {
  it('splits a title joining three items, but never the learner\'s own wording', () => {
    expect(isJoined('Mass, length and time')).toBe(true)
    expect(isJoined('Supply and demand')).toBe(false)
    const l = splitJoined([c('a', 'Basics'), c('b', 'Mass, length and time', ['a']), c('d', 'Next', ['b'])])
    expect(l.map((x) => x.title)).toEqual(['Basics', 'Mass', 'Length', 'Time', 'Next'])
    expect(l[4].prereqs).toEqual([l[3].id])
    expect(splitJoined([c('b', 'Mass, length and time')], ['Mass, length and time'])).toHaveLength(1)
  })
})

// The reported bug: modules plus numbered sub-topics, plus course title / university / level lines.
const PASTE = 'Digital Signal Processing\nRWTH Aachen University\nMasters\n1 Sampling\n1.1 Aliasing\n1.2 Quantisation\n2 Filters\n2.1 FIR filters\n2.2 IIR filters\n2.3 Filter design\n3 Transforms\n3.1 Discrete Fourier transform\n3.2 Fast algorithms'
describe('learner list filed inside its modules', () => {
  const parsed = splitTopics(PASTE, 'Digital Signal Processing')
  it('keeps context out and the hierarchy in', () => {
    expect(parsed.context).toEqual(['Digital Signal Processing', 'RWTH Aachen University', 'Masters'])
    expect(parsed.items).toHaveLength(10)
  })
  it('inserts children after their module, chained, nothing open and nothing at the end', () => {
    const model = [c('c1', 'Sampling', []), c('c2', 'Filters', ['c1']), c('c3', 'Transforms', ['c2']), c('c4', 'History of the field', ['c3'], { extra: true }), c('c5', 'State of the art', ['c4'], { extra: true }), c('c6', 'Future directions', ['c5'], { extra: true })]
    const out = finishOutline(model, { items: parsed.items, depth: 'ultra' })
    expect(out.map((x) => x.title)).toEqual(['Sampling', 'Aliasing', 'Quantisation', 'Filters', 'FIR filters', 'IIR filters', 'Filter design', 'Transforms', 'Discrete Fourier transform', 'Fast algorithms', 'History of the field', 'State of the art', 'Future directions'])
    out.forEach((x, i) => { if (i > 0) expect(x.prereqs.length, x.title).toBeGreaterThan(0) })
    const at = (t: string) => out.find((x) => x.title === t)!
    expect(at('Aliasing').prereqs).toEqual(['c1'])
    expect(at('Quantisation').prereqs).toEqual([at('Aliasing').id])
    expect(at('FIR filters').prereqs).toContain('c2')
    expect(out.some((x) => /university|masters/i.test(x.title))).toBe(false)
  })
  it('does not duplicate topics the model already split', () => {
    const model = [c('c1', 'Sampling'), c('c2', 'Aliasing', ['c1']), c('c3', 'Quantisation', ['c2'])]
    const out = finishOutline(model, { items: splitTopics('1 Sampling\n1.1 Aliasing\n1.2 Quantisation').items })
    expect(out.map((x) => x.title)).toEqual(['Sampling', 'Aliasing', 'Quantisation'])
  })
  it('files a flat list in the learner order with chained prerequisites', () => {
    const items = splitTopics('Contracts\nTorts\nProperty\nTrusts').items
    const out = finishOutline([c('c1', 'Contracts'), c('c2', 'Property', ['c1'])], { items })
    expect(out.map((x) => x.title)).toEqual(['Contracts', 'Torts', 'Property', 'Trusts'])
    expect(out.slice(1).every((x) => x.prereqs.length > 0)).toBe(true)
  })
  it('fileTopics alone never leaves an empty prerequisite on an inserted concept', () => {
    const out = fileTopics([c('a', 'Cells')], splitTopics('Cells\nMitosis\nMeiosis').items, new Map())
    expect(out.slice(1).every((x) => x.prereqs.length === 1)).toBe(true)
  })
})

describe('finishOutline guards', () => {
  it('survives junk and keeps visual and extra only when valid', () => {
    const out = finishOutline([null, { title: '' }, { id: 1, title: 'X', prereqs: 'a', visual: 'curve' }, { id: 2, title: 'Y', visual: 'banana', extra: true }, { id: 3, title: 'Z' }] as any)
    expect(out.map((x) => x.id)).toEqual(['1', '3', '2'])
    expect(out[0].visual).toBe('curve')
    expect(out[2].visual).toBeUndefined()
    expect(out[1].prereqs).toEqual(['1'])
  })
  it('uses a title pattern for extras only at ultra and not for the learner\'s own topics', () => {
    const m = [{ id: 'a', title: 'Basics' }, { id: 'h', title: 'History of the discipline' }, { id: 'b', title: 'Applications' }]
    expect(finishOutline(m, { depth: 'ultra' }).map((x) => x.id)).toEqual(['a', 'b', 'h'])
    expect(finishOutline(m, { depth: 'basic' }).map((x) => x.id)).toEqual(['a', 'h', 'b'])
    expect(finishOutline(m, { depth: 'ultra', listed: ['History of the discipline'] }).map((x) => x.id)).toEqual(['a', 'h', 'b'])
  })
})

describe('coverage against researched modules', () => {
  const MODS = 'MODULE: Fluid statics | Pressure in a resting fluid\nMODULE: Heat transfer | Conduction, convection and radiation\nnoise'
  const plan = [c('a', 'Pressure and fluid statics', [], { oneLine: 'Pressure in a resting fluid' }), c('b', 'Basics', ['a'])]
  it('detects the missing module', () => {
    expect(parseModules(MODS)).toHaveLength(2)
    expect(uncoveredModules(parseModules(MODS), plan).map((m) => m.name)).toEqual(['Heat transfer'])
  })
  it('makes one call when something is missing and inserts it after the named concept', async () => {
    const call = vi.fn(async () => ({ missing: [{ title: 'Heat transfer', oneLine: 'How heat moves', term: 'Heat transfer', prereqs: ['a'], after: 'a' }] }))
    const r = await fillFromResearch(plan, MODS, call)
    expect(call).toHaveBeenCalledTimes(1)
    expect(r.list.map((x) => x.title)).toEqual(['Pressure and fluid statics', 'Heat transfer', 'Basics'])
    expect(r.list[1].prereqs).toEqual(['a'])
  })
  it('a fully covered plan makes no extra call', async () => {
    const call = vi.fn(async () => ({ missing: [] }))
    const full = [...plan, c('d', 'Heat transfer: conduction, convection and radiation', ['b'])]
    const r = await fillFromResearch(full, MODS, call)
    expect(call).not.toHaveBeenCalled()
    expect(r.called).toBe(false)
  })
  it('builds a syllabus search query', () => expect(fallbackQuery('Thermodynamics')).toBe('Thermodynamics syllabus pdf learning outcomes'))
})

describe('rebuild of a saved course', () => {
  it('removes context-line concepts the learner never opened and chains open ones', () => {
    const saved = [c('a', 'Sampling', []), c('b', 'Digital Signal Processing', [], { oneLine: 'From your list' }), c('d', 'RWTH Aachen University', [], { oneLine: 'From your list' }), c('e', 'Masters', [], { oneLine: 'From your list' }), c('f', 'Aliasing', [], { oneLine: 'From your list' }), c('g', 'Opened one', ['d'], { oneLine: 'From your list' })]
    const r = repairCourse(saved, 'Digital Signal Processing', new Set(['g']))
    expect(r.map((x) => x.title)).toEqual(['Sampling', 'Aliasing', 'Opened one'])
    expect(r.slice(1).every((x) => x.prereqs.length > 0)).toBe(true)
  })
})

describe('mergeDuplicates keeps was', () => {
  it('takes the first non-empty was', () => {
    expect(mergeDuplicates([c('a', 'Limits'), c('b', 'Limits', [], { was: 'old' }), c('d', 'Limits', [], { was: 'newer' })])[0].was).toBe('old')
    expect(mergeDuplicates([c('a', 'Limits', [], { was: 'first' }), c('b', 'Limits', [], { was: 'second' })])[0].was).toBe('first')
  })
})
