import { describe, expect, it } from 'vitest'
import { gradeSealed, KeyGone, sealConcept, sealItem } from './seal.ts'

const noCheck = async () => ({ verdict: 'correct', feedback: '' })
const mcq = { kind: 'core', type: 'mcq', prompt: 'Which is a light source?', options: ['Sun', 'Moon', 'Mirror'], correctIndex: 0, hints: ['Think of what makes its own light.'], afterwards: 'The Sun makes its own light.' }

describe('sealed items', () => {
  it('leave the server without any answer', () => {
    const s: any = sealItem(mcq)
    expect(s.keyId).toBeTruthy()
    for (const k of ['correctIndex', 'afterwards', 'referenceAnswer', 'answerNumber']) expect(s).not.toHaveProperty(k)
    expect(JSON.stringify(s)).not.toContain('The Sun makes its own light')
  })
  it('drop malformed items', () => {
    expect(sealItem({ type: 'mcq', prompt: 'x', options: ['a'], correctIndex: 0 })).toBeNull()
    expect(sealItem({ type: 'number', prompt: 'x', answerNumber: 'abc' })).toBeNull()
    expect(sealItem({ type: 'text', prompt: 'x' })).toBeNull()
  })
  it('grade multiple choice and number on the server', async () => {
    const m: any = sealItem(mcq)
    expect((await gradeSealed(m.keyId, 0, '', noCheck)).ok).toBe(true)
    expect((await gradeSealed(m.keyId, 1, '', noCheck)).ok).toBe(false)
    const n: any = sealItem({ type: 'number', prompt: 'How many?', answerNumber: 12, afterwards: 'Twelve.' })
    expect((await gradeSealed(n.keyId, null, '12', noCheck)).ok).toBe(true)
    expect((await gradeSealed(n.keyId, null, 'twelve', noCheck)).ok).toBe(false)
  })
  it('release the explanation only after a right answer or two misses', async () => {
    const m: any = sealItem(mcq)
    expect((await gradeSealed(m.keyId, 1, '', noCheck)).afterwards).toBe('')
    expect((await gradeSealed(m.keyId, 2, '', noCheck)).afterwards).toBe('The Sun makes its own light.')
    const m2: any = sealItem(mcq)
    expect((await gradeSealed(m2.keyId, 0, '', noCheck)).afterwards).toBe('The Sun makes its own light.')
  })
  it('drop lesson text and worked examples that hold a question answer', () => {
    const r: any = sealConcept({ rungs: [{ predict: 'p', explanation: 'So the total is 4242.', example: 'Like a jar of beans.', practical: { example: { problem: 'x', steps: ['a'], answer: 4242, unit: '' }, numerical: { problem: 'y', steps: [], answer: 7 } }, items: [{ type: 'number', prompt: 'How many?', answerNumber: 4242, afterwards: 'x' }] }] })
    expect(r.rungs[0].explanation).toBe('')
    expect(r.rungs[0].example).toBe('Like a jar of beans.')
    expect(r.rungs[0].practical.example).toBeUndefined()
    expect(r.rungs[0].practical.numerical).toBeDefined()
  })
  it('send free text to the checker and fail on an unknown key', async () => {
    const t: any = sealItem({ type: 'text', kind: 'why', prompt: 'Why?', referenceAnswer: 'Because light travels straight', afterwards: 'x' })
    expect((await gradeSealed(t.keyId, null, 'it goes straight', noCheck)).ok).toBe(true)
    await expect(gradeSealed('nope', 0, '', noCheck)).rejects.toBeInstanceOf(KeyGone)
  })
})

describe('sealConcept new fields', () => {
  it('drops hook, why, mix-ups and meet-again lines that name the answer', () => {
    const r: any = sealConcept({
      rungs: [{ rung: 0, predict: 'Notice the Sun?', why: 'Fine text.', items: [mcq] }],
      meetAgain: ['In physics: the Sun is the answer', 'In art: light and shade'],
      misconceptions: [{ wrong: 'x', fix: 'Sun again' }, { wrong: 'ok', fix: 'fine' }],
    })
    expect(r.rungs[0].predict).toBeUndefined()
    expect(r.rungs[0].why).toBe('Fine text.')
    expect(r.meetAgain).toEqual(['In art: light and shade'])
    expect(r.misconceptions).toEqual([{ wrong: 'ok', fix: 'fine' }])
  })
})

describe('key file safety', () => {
  it('falls back to the backup when the key file is damaged', async () => {
    const fsm = await import('node:fs'), osm = await import('node:os'), pathm = await import('node:path')
    const f = pathm.join(fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'seal-')), 'keys.json')
    const prev = process.env.LEARNOS_KEYS_FILE
    process.env.LEARNOS_KEYS_FILE = f
    const { vi } = await import('vitest')
    vi.resetModules()
    try {
      const a = await import('./seal.ts')
      const s: any = a.sealItem({ type: 'number', prompt: 'How many?', answerNumber: 7 })
      a.saveKeys(); a.saveKeys() // the second save makes the backup
      expect(fsm.existsSync(f + '.bak')).toBe(true)
      fsm.writeFileSync(f, '{ broken')
      vi.resetModules()
      const b = await import('./seal.ts')
      expect(b.peekKey(s.keyId)?.type).toBe('number')
    } finally { process.env.LEARNOS_KEYS_FILE = prev }
  })
})

describe('a failed save', () => {
  it('says so on stderr, retries once, and keeps the old file', async () => {
    const fsm = (await import('node:fs')).default, osm = await import('node:os'), pathm = await import('node:path')
    const f = pathm.join(fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'seal-')), 'keys.json')
    const prev = process.env.LEARNOS_KEYS_FILE
    process.env.LEARNOS_KEYS_FILE = f
    const { vi } = await import('vitest')
    vi.resetModules(); vi.useFakeTimers()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const ren = vi.spyOn(fsm, 'renameSync').mockImplementationOnce(() => { throw Object.assign(new Error('locked'), { code: 'EPERM' }) })
    try {
      const a = await import('./seal.ts')
      a.sealItem({ type: 'number', prompt: 'How many?', answerNumber: 7 })
      a.saveKeys()
      expect(err).toHaveBeenCalledTimes(1)
      expect(fsm.existsSync(f)).toBe(false) // nothing replaced
      vi.advanceTimersByTime(1000)
      expect(fsm.existsSync(f)).toBe(true) // the retry worked
      expect(err).toHaveBeenCalledTimes(1)
    } finally { process.env.LEARNOS_KEYS_FILE = prev; ren.mockRestore(); err.mockRestore(); vi.useRealTimers() }
  })
})

describe('sealConcept explanation leaks', () => {
  const friction = { type: 'mcq', prompt: 'Which force slows a sliding box?', options: ['friction', 'gravity', 'light'], correctIndex: 0, afterwards: 'x' }
  it('keeps an explanation that names a topic word which is also an MCQ answer', () => {
    const r: any = sealConcept({ title: 'Friction', rungs: [{ rung: 0, label: 'Notice', predict: 'p', explanation: 'Friction slows things. It acts on rough floors.', items: [friction] }] })
    expect(r.rungs[0].explanation).toBe('Friction slows things. It acts on rough floors.')
  })
  it('removes only the sentence holding an answer, and only this rung\'s answers count', () => {
    const r: any = sealConcept({ title: 'Motion', rungs: [
      { rung: 0, label: 'Notice', predict: 'p', explanation: 'Things move. The force is friction here. Floors differ.', items: [friction] },
      { rung: 1, label: 'Name', predict: 'p', explanation: 'Friction appears again.', items: [{ ...friction, options: ['gravity', 'heat', 'light'] }] },
    ] })
    expect(r.rungs[0].explanation).toBe('Things move. Floors differ.')
    expect(r.rungs[1].explanation).toBe('Friction appears again.')
  })
  it('catches a short number stated as a result', () => {
    const r: any = sealConcept({ rungs: [{ rung: 0, predict: 'p', explanation: 'Count them. 3 x 4 = 12. Done.', items: [{ type: 'number', prompt: 'How many?', answerNumber: 12, afterwards: 'x' }] }] })
    expect(r.rungs[0].explanation).toBe('Count them. Done.')
  })
})

describe('sealConcept terms', () => {
  it('keeps only terms used in the explanation', () => {
    const r: any = sealConcept({ rungs: [{ rung: 0, predict: 'p', explanation: 'A balise is a small box between the rails.', terms: [{ term: 'balise', plain: 'a small box on the track' }, { term: 'curve', plain: 'not used' }], items: [] }] })
    expect(r.rungs[0].terms).toEqual([{ term: 'balise', plain: 'a small box on the track' }])
  })
})
