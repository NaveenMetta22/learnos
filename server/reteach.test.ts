import { describe, expect, it } from 'vitest'
import { cleanAttempts, cleanReteach, diagnoseWith, methodChecked } from './diagnose.ts'
import { fence } from './api.ts'
import { sealItem, peekKey } from './seal.ts'
import { METHODS, validMethod } from '../src/engine/methods.ts'

const mk = (extra: object = {}): any => sealItem({ kind: 'core', type: 'mcq', prompt: 'Pick one thing', options: ['alpha', 'beta', 'gamma'], correctIndex: 1, hints: [], afterwards: 'because', optionWhy: ['You think alpha always wins', '', 'You think gamma is the same as beta'], ...extra })
const good = { pattern: 'You skip a step.', reteach: 'Try a smaller case first.', focus: ['step'], method: 'simpler-case-first', beliefs: ['You think a is b', 'x', 'y', 'z'], breaks: 'The step from a to b is skipped.' }

describe('optionWhy', () => {
  it('stays in the key store and never in the public projection', () => {
    const s = mk()
    expect(JSON.stringify(s)).not.toContain('optionWhy')
    expect(JSON.stringify(s)).not.toContain('always wins')
    expect(peekKey(s.keyId)?.optionWhy).toEqual(['You think alpha always wins', '', 'You think gamma is the same as beta'])
  })
  it('is clipped to 140 chars and dropped silently when the length is wrong; old items work', () => {
    expect(peekKey(mk({ optionWhy: ['x'.repeat(300), '', ''] }).keyId)?.optionWhy?.[0]).toHaveLength(140)
    expect(peekKey(mk({ optionWhy: ['only one'] }).keyId)?.optionWhy).toBeUndefined()
    const old = mk({ optionWhy: undefined })
    expect(old).toBeTruthy()
    expect(cleanAttempts([{ itemId: old.keyId, learnerAnswer: 'alpha' }])[0].belief).toBeUndefined()
  })
})

describe('belief on attempts', () => {
  it('is attached to a wrong answer only, with sure forwarded', () => {
    const s = mk()
    const [w] = cleanAttempts([{ itemId: s.keyId, learnerAnswer: 'alpha', sure: true }])
    expect(w.belief).toBe('You think alpha always wins')
    expect(w.sure).toBe(true)
    expect(cleanAttempts([{ itemId: s.keyId, learnerAnswer: 'beta' }])[0].belief).toBeUndefined()
  })
})

describe('method check', () => {
  it('retries once when a used method repeats, then accepts it with the flag', async () => {
    let n = 0
    const a = mk()
    const r = await diagnoseWith({ usedMethods: ['simpler-case-first', 'bogus'], attempts: [{ itemId: a.keyId, learnerAnswer: 'alpha' }] }, async () => { n++; return good }, fence)
    expect(n).toBe(2)
    expect(r.methodRepeated).toBe(true)
  })
  it('does not retry on a new method; drops an invalid key; caps beliefs', async () => {
    let n = 0
    const r = await diagnoseWith({ usedMethods: ['story'] }, async () => { n++; return { ...good, method: 'nonsense' } }, fence)
    expect(n).toBe(1)
    expect(r.method).toBeUndefined()
    expect(r.beliefs).toHaveLength(3)
    expect(r.methodRepeated).toBeUndefined()
  })
  it('methodChecked passes the note on the retry and clears the flag when the second differs', async () => {
    const notes: (string | undefined)[] = []
    const out = await methodChecked(['story'], async (note) => { notes.push(note); return { method: note ? 'analogy' : 'story' } }, (r) => validMethod(r.method))
    expect(notes[1]).toContain('already used: story')
    expect(out.repeated).toBe(false)
  })
})

describe('reteach input', () => {
  it('is clipped', () => {
    const r = cleanReteach({ avoidMethods: [...Object.keys(METHODS), 'nope'], beliefs: Array(6).fill('b'.repeat(300)), wrong: Array(9).fill('w'.repeat(300)) })!
    expect(r.avoidMethods).toHaveLength(5)
    expect(r.beliefs).toHaveLength(3)
    expect(r.beliefs[0]).toHaveLength(140)
    expect(r.wrong).toHaveLength(5)
    expect(cleanReteach({})).toBeUndefined()
  })
})
