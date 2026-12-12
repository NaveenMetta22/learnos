import { describe, expect, it } from 'vitest'
import { groundShare, keyStems, lowGrounding, parseCites, splitParts, stripCites, supports, validIds } from './cites.ts'
import type { Rung } from '../types.ts'

describe('cites', () => {
  it('parses single and grouped markers', () => {
    const c = parseCites('Entropy rises [S1]. Heat flows [S1,S3] and [S2, S4]. Not [S] or [1] or [S1x].')
    expect(c.map((x) => x.ids)).toEqual([['S1'], ['S1', 'S3'], ['S2', 'S4']])
  })
  it('drops unknown ids', () => {
    expect(validIds(['S1', 'S99', 'S1', 'S2'], [{ id: 'S1' }, { id: 'S2' }])).toEqual(['S1', 'S2'])
    expect(validIds(['S99'], ['S1'])).toEqual([])
  })
  it('strips markers and tidy spacing', () => {
    expect(stripCites('Entropy rises [S1] . Heat flows [S1,S3], then stops.')).toBe('Entropy rises. Heat flows, then stops.')
  })
  it('splits a rung into parts with ids', () => {
    const rung = {
      rung: 2, label: 'l', predict: 'p', explanation: '**Idea** Entropy counts states.\n\n**Law** It never decreases.', example: 'A box of gas expands.',
      worked: [{ problem: 'Find dS', steps: [{ do: 'use formula', why: 'defn' }], answer: '5 J/K', writeAs: '' }],
      practical: { formula: 'dS = dQ/T', why: 'defines entropy', derivation: ['start from Carnot'], symbols: [], factors: [] },
      figures: [{ title: 'PV diagram', caption: 'cycle' }], items: [],
    } as unknown as Rung
    expect(splitParts(rung).map((p) => p.part)).toEqual(['r2.e0', 'r2.e1', 'r2.w0', 'r2.k0', 'r2.k1', 'r2.f0', 'r2.x'])
  })
  it('keyStems / supports use word overlap of at least 0.25', () => {
    expect(keyStems('Entropy measures entropy of systems')[0]).toMatch(/^entrop/)
    const part = 'Entropy counts the microstates of an isolated thermodynamic system.'
    expect(supports(part, 'Entropy measures microstates in a thermodynamic system.')).toBe(true)
    expect(supports(part, 'Medieval farmers rotated wheat and barley.')).toBe(false)
    expect(supports(part, '')).toBe(false)
  })
  it('groundShare and lowGrounding', () => {
    const parts = [{ part: 'r1.e0' }, { part: 'r1.e1' }, { part: 'r1.e2' }, { part: 'r1.f0' }]
    const cites = [{ part: 'r1.e0', ids: ['S1'], score: 0.5 }, { part: 'r1.e1', ids: [], score: 0.9 }, { part: 'r1.f0', ids: ['S1'], score: 0.5 }]
    expect(groundShare({ parts, cites })).toBeCloseTo(1 / 3)
    expect(lowGrounding({ parts, cites, sources: [{ kind: 'paper' }] })).toBe(true)
    expect(lowGrounding({ parts, cites, sources: [{ kind: 'textbook' }] })).toBe(false)
    expect(lowGrounding({ parts, cites: [...cites, { part: 'r1.e2', ids: ['S1'], score: 0.4 }], sources: [] })).toBe(false)
    expect(groundShare({ parts: [], cites: [] })).toBe(0)
  })
})
