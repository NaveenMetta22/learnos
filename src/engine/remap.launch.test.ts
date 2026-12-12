import { afterEach, describe, expect, it } from 'vitest'
import type { Evidence } from '../types.ts'
import { forgetCleared, rememberCleared } from './complete.ts'
import { unmetPrereqs } from './depth.ts'
import { remapOutline, type RemapConcept } from './remap.ts'

const c = (id: string, title: string, extra: Partial<RemapConcept> = {}): RemapConcept => ({ id, title, oneLine: '', prereqs: [], ...extra })
afterEach(() => ['C.a', 'C.b', 'C.c'].forEach(forgetCleared))

describe('re-plan keeps fundamentals locked and cleared work cleared', () => {
  it('a re-plan that renames a cleared concept keeps its id, so its cleared flag still applies', () => {
    rememberCleared('C.b')
    const old = [c('C.a', 'Limits'), c('C.b', 'Derivatives', { prereqs: ['C.a'] })]
    const fresh = [c('N.1', 'Limits'), c('N.2', 'Rates of change', { was: 'C.b', prereqs: ['N.1'] }), c('N.3', 'Integrals')]
    const r = remapOutline(old, fresh, { courseId: 'C', isPassed: (id) => id === 'C.b' })
    expect(r.concepts.map((k) => k.id)).toContain('C.b')
    expect(unmetPrereqs([], { concepts: r.concepts }, 'C.b')).toEqual([]) // still open
  })
  it('a brand new concept after the re-plan is locked behind the previous one (not skippable)', () => {
    const old = [c('C.a', 'Limits')]
    const r = remapOutline(old, [c('N.1', 'Limits'), c('N.2', 'Integrals')], { courseId: 'C', isPassed: () => false })
    const k = r.concepts[r.concepts.length - 1]
    const ev: Evidence[] = []
    expect(unmetPrereqs(ev, { concepts: r.concepts }, k.id)).toEqual([r.concepts[r.concepts.length - 2].id])
  })
  it('never produces duplicate ids', () => {
    const old = [c('C.a', 'Limits'), c('C.b', 'Limits')]
    const r = remapOutline(old, [c('N.1', 'Limits'), c('N.2', 'Limits'), c('N.3', 'Limits')], { courseId: 'C', isPassed: () => false })
    const ids = r.concepts.map((k) => k.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
