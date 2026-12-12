import { describe, it, expect } from 'vitest'
import { regionAsk, mergeAsks, type WireAsk } from './triggers.ts'

const mk = (id: string): WireAsk => ({ id, ask: id, why: 'w', freeText: true, step: 'outline', source: 'model', blocking: false })

describe('regionAsk', () => {
  it('fires for school stages with no or general region', () => {
    for (const stage of ['primary', 'middle', 'high']) {
      expect(regionAsk({ stage, region: '' }, {})?.id).toBe('region')
      expect(regionAsk({ stage }, {})?.id).toBe('region')
      expect(regionAsk({ stage, region: 'General' }, {})?.id).toBe('region')
    }
  })
  it('does not fire for university or unknown stage, or bad intent', () => {
    expect(regionAsk({ stage: 'undergrad', region: '' }, {})).toBeNull()
    expect(regionAsk({ stage: 'postgrad' }, {})).toBeNull()
    expect(regionAsk(undefined, {})).toBeNull()
  })
  it('does not fire when region is known', () => {
    expect(regionAsk({ stage: 'high', region: 'India' }, {})).toBeNull()
  })
  it('is suppressed by its answered id and in round 1', () => {
    expect(regionAsk({ stage: 'high' }, { region: 'UK' })).toBeNull()
    expect(regionAsk({ stage: 'high' }, { other: 'x' })).toBeNull()
  })
  it('is free text, non-blocking, with no options', () => {
    const a = regionAsk({ stage: 'middle' }, {})!
    expect(a.options).toBeUndefined()
    expect(a.freeText).toBe(true)
    expect(a.blocking).toBe(false)
    expect(a.step).toBe('outline')
  })
  it('keeps the total capped at 3 when merged', () => {
    const out = mergeAsks([regionAsk({ stage: 'high' }, {})!], [mk('a'), mk('b'), mk('c')])
    expect(out).toHaveLength(3)
    expect(out[0].id).toBe('region')
  })
})
