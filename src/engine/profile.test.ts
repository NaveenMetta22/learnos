import { describe, it, expect } from 'vitest'
import { classify, pickProfile, CAPS } from './profile.ts'
import type { Course, Evidence } from '../types.ts'

const course = (id: string, field: string, titles: string[]): Course => ({ id, subject: field, field, query: '', title: 'Course ' + id, intent: { level: 'x', stage: 'high', subject: field, field, region: 'g', topic: '', goal: '' }, concepts: titles.map((t, i) => ({ id: `${id}.${i}`, title: t, oneLine: '', prereqs: [] })), addedFromClass: {}, createdAt: 0, lastActiveAt: 0 })
let n = 0
const H = 3600e3
// enough good evidence for a mastered rung 0
const mastered = (conceptId: string, at = 1e9): Evidence[] => (['core', 'transfer', 'why'] as const).flatMap((kind, i) => [0, 1].map((s) => ({ itemId: 'i' + n++, conceptId, rung: 0, kind, correct: true, hintsUsed: 0, session: 's' + s, at: at + s * 48 * H + i })))
const wrong = (conceptId: string, k = 4): Evidence[] => Array.from({ length: k }, (_, i) => ({ itemId: 'w' + n++, conceptId, rung: 0, kind: 'core' as const, correct: false, hintsUsed: 0, session: 's', at: 5e8 + i }))

describe('classify', () => {
  it('sorts concepts across courses', () => {
    const rows = classify([course('a', 'Physics', ['Force', 'Energy']), course('b', 'Maths', ['Vectors'])], [...mastered('a.0'), ...wrong('b.0')])
    expect(rows.map((r) => r.standing)).toEqual(['understood', 'new', 'struggling'])
  })
})

describe('pickProfile', () => {
  const cs = [course('a', 'Physics', ['Force and motion', 'Heat transfer', 'Waves']), course('b', 'Maths', ['Vector addition', 'Cooking ratios'])]
  const ev = [...mastered('a.0'), ...mastered('a.1'), ...mastered('b.0'), ...mastered('b.1'), ...wrong('a.2')]
  const rows = classify(cs, ev)
  it('ranks same field first, then word overlap, and skips unrelated other-field titles', () => {
    const p = pickProfile(rows, [], { conceptId: 'x.0', title: 'Force vectors', field: 'Physics', subject: 'Physics' })
    expect(p.known.slice(0, 2)).toEqual(['Force and motion', 'Heat transfer']) // both Physics first
    expect(p.known).toContain('Vector addition') // other field but shares a word
    expect(p.known).not.toContain('Cooking ratios')
    expect(p.struggling).toEqual(['Waves'])
  })
  it('never includes the current concept, caps counts and clips titles', () => {
    const many = course('m', 'Physics', Array.from({ length: 40 }, (_, i) => 'Physics topic ' + i + ' ' + 'z'.repeat(100)))
    const r = classify([many], many.concepts.flatMap((k) => mastered(k.id)))
    const p = pickProfile(r, [], { conceptId: 'm.0', title: 'Physics topic', field: 'Physics' })
    expect(p.known).toHaveLength(CAPS.known)
    expect(p.known.every((t) => t.length <= 80)).toBe(true)
    expect(p.known.some((t) => t.startsWith('Physics topic 0 '))).toBe(false)
  })
  it('takes the latest diagnosis patterns', () => {
    const st = Array.from({ length: 8 }, (_, i) => ({ conceptId: 'c' + i, updatedAt: i, state: { diag: { pattern: 'P' + i, reteach: '', focus: [] } } }))
    const p = pickProfile([], [...st, { conceptId: 'z', updatedAt: 99, state: { diag: null } }], { conceptId: 'x', title: 't' })
    expect(p.patterns).toEqual(['P7', 'P6', 'P5', 'P4', 'P3'])
  })
})
