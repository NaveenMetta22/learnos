import { describe, expect, it } from 'vitest'
import { finishOutline } from './outline.ts'
import { splitTopics } from '../src/engine/topics.ts'

const c = (i: number, extra: Record<string, unknown> = {}) => ({ id: `c${i}`, title: `Idea ${i}`, oneLine: '', prereqs: i > 1 ? [`c${i - 1}`] : [], ...extra })

describe('finishOutline stage names', () => {
  it('keeps a trimmed planner stage name and drops non-strings', () => {
    const out = finishOutline([c(1, { stage: '  Basics  of it ' }), c(2, { stage: 7 }), c(3)])
    expect(out[0].stage).toBe('Basics of it')
    expect(out[1].stage).toBeUndefined()
  })
  it('without planner names, the learner\'s modules name the stages', () => {
    const items = splitTopics('1 Alpha module\n1.1 First part\n1.2 Second part\n2 Beta module\n2.1 Third part\n2.2 Fourth part').items
    const out = finishOutline([c(1, { title: 'First part' }), c(2, { title: 'Second part' }), c(3, { title: 'Third part' }), c(4, { title: 'Fourth part' })], { items })
    const names = out.map((k) => k.stage)
    expect(names.every(Boolean)).toBe(true)
    expect(new Set(names).size).toBe(2)
  })
})
