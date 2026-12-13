import { describe, it, expect } from 'vitest'
import { fieldAsk, notationAsk, defConflictAsk, capCodeAsks, mergeAsks, type WireAsk } from './triggers.ts'
import { OUTLINE_SYSTEM, CONCEPT_CORE } from './prompts.ts'

const rungs = (...ms: [string, string][][]) => ms.map((m) => ({ practical: { symbols: m.map(([sym, meaning]) => ({ sym, meaning, unit: '' })) } }))
const mk = (id: string): WireAsk => ({ id, ask: id, why: '', freeText: true, step: 'lesson', source: 'code', blocking: false })

describe('fieldAsk', () => {
  it('asks for a short ambiguous line', () => {
    const a = fieldAsk('mercury', { field: 'Planetary science', alsoFields: ['Chemistry', 'Astronomy'] }, {}, false)
    expect(a?.id).toBe('which-field')
    expect(a?.options).toEqual(['Planetary science', 'Chemistry', 'Astronomy'])
  })
  it('not with a syllabus, a long line, or an answer', () => {
    const i = { field: 'Chemistry', alsoFields: ['Astronomy'] }
    expect(fieldAsk('mercury orbit', i, {}, true)).toBeNull()
    expect(fieldAsk('mercury and its many uses', i, {}, false)).toBeNull()
    expect(fieldAsk('mercury', i, { 'which-field': 'Chemistry' }, false)).toBeNull()
  })
  it('drops alternatives sharing a stem; none left means no ask; max 4 options', () => {
    expect(fieldAsk('mercury', { field: 'Chemistry', alsoFields: ['Organic chemistry'] }, {}, false)).toBeNull()
    expect(fieldAsk('mercury', { field: 'Chemistry', alsoFields: ['Astronomy', 'Astronomy basics'] }, {}, false)?.options).toEqual(['Chemistry', 'Astronomy'])
    expect(fieldAsk('x', { field: 'A', alsoFields: ['B1', 'C1', 'D1', 'E1'] }, {}, false)?.options?.length).toBe(4)
  })
})

describe('notationAsk', () => {
  it('asks once for two meanings of one symbol', () => {
    const a = notationAsk(rungs([['k', 'spring constant']], [['k', 'thermal conductivity'], ['k', 'thermal conductivity']]))
    expect(a?.id).toBe('sym-k')
    expect(a?.options).toEqual(['spring constant', 'thermal conductivity'])
  })
  it('same meaning twice, or answered, does not ask', () => {
    expect(notationAsk(rungs([['k', 'spring constant']], [['k', 'The spring constant']]))).toBeNull()
    expect(notationAsk(rungs([['k', 'spring constant']], [['k', 'conductivity']]), { 'sym-k': 'x' })).toBeNull()
  })
})

describe('defConflictAsk', () => {
  const A = 'A lens is a transparent piece of glass shaped to bend light'
  const B = 'In anatomy a lens is the flexible structure behind the pupil that focuses'
  const src = [{ id: 'S1', title: 'Optics', extract: `Intro. ${A}. More.` }, { id: 'S2', title: 'Eye', extract: `${B}.` }]
  const d = { term: 'lens', a: 'S1', aSays: A, b: 'S2', bSays: B }
  it('asks when quotes are verbatim and differ', () => {
    expect(defConflictAsk([d], src)[0]?.id).toBe('def-lens')
  })
  it('no ask for a missing quote, a single source, short quotes, or an answer', () => {
    expect(defConflictAsk([{ ...d, bSays: 'In anatomy a lens is invented here by me' }], src)).toEqual([])
    expect(defConflictAsk([{ ...d, b: 'S1', bSays: A }], src)).toEqual([])
    expect(defConflictAsk([d], [src[0]])).toEqual([])
    expect(defConflictAsk([{ ...d, aSays: 'A lens is' }], src)).toEqual([])
    expect(defConflictAsk([d], src, { 'def-lens': 'x' })).toEqual([])
  })
})

describe('caps', () => {
  it('two code asks, three in total, answered ids skipped', () => {
    const code = capCodeAsks([mk('nosource'), mk('def-a'), mk('sym-k')], {})
    expect(code.map((x) => x.id)).toEqual(['nosource', 'def-a'])
    expect(mergeAsks(code, [mk('m1'), mk('m2')]).map((x) => x.id)).toEqual(['nosource', 'def-a', 'm1'])
    expect(capCodeAsks([mk('nosource'), mk('def-a')], { nosource: 'x' }).map((x) => x.id)).toEqual(['def-a'])
  })
})

describe('prompt lines (p23)', () => {
  it('are present', () => {
    expect(OUTLINE_SYSTEM).toContain('if the request could belong to clearly different fields, list the other fields in intent.alsoFields')
    expect(CONCEPT_CORE).toContain('"defs"?')
  })
})
