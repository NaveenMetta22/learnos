import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
process.env.LEARNOS_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'learnos-tf-')), 'keys.json')
const { sealConcept } = await import('./seal.ts')
const { usesTerm } = await import('../src/engine/vocab.ts')

const mcq = (prompt: string, opts: string[], extra: object = {}) => ({ kind: 'core', type: 'mcq', prompt, options: opts, correctIndex: 0, referenceAnswer: opts[0], basedOn: 'x', hints: ['a', 'b', 'c'], afterwards: 'ok', ...extra })
const EXPL = 'A garden tap lets water flow through a hose. The tap opens and closes the flow of water. A tap that is half open lets less water through. The hose carries the water to the plants.'
const safe = [mcq('What does the tap open and close?', ['The flow of water', 'The plants', 'The hose colour', 'The weather']), mcq('What carries the water to the plants?', ['The hose', 'The tap', 'The plants', 'The sky'])]
const rung = (n: number, items: object[], extra: object = {}) => ({ rung: n, label: 'L', predict: 'Have you watched a tap?', explanation: EXPL, items, ...extra })
const seal = (rungs: any[], ctx: object = {}, extra: object = {}) => sealConcept({ title: 'Taps', rungs, ...extra }, undefined, '', ctx)
const prompts = (r: any) => r.items.map((i: any) => i.prompt)

describe('teach before asking (vocabulary)', () => {
  it('matches whole words, plurals and phrases, never inside other words or maths', () => {
    expect(usesTerm('Many valves open', 'valve')).toBe(true)
    expect(usesTerm('the flip flop stores a bit', 'flip-flop')).toBe(true)
    expect(usesTerm('a diode lets current pass', 'ode')).toBe(false)
    expect(usesTerm('use $V_{valve}$ in maths', 'valve')).toBe(false)
  })
  it('a naming question is dropped in rungs 0 and 1', () => {
    const naming = mcq('We use taps named valves here. What is this tap called?', ['A valve', 'A hose', 'A plant', 'A cloud'])
    const out = seal([rung(0, [naming, ...safe]), rung(1, [naming, ...safe])])
    for (const r of out.rungs) expect(prompts(r)).not.toContain(naming.prompt)
  })
  it('later: a naming question needs a definition and the name in 2+ sentences', () => {
    const naming = mcq('What is the part that opens and closes the water flow named?', ['Valve', 'Hose', 'Plant', 'Cloud'])
    const terms = [{ term: 'valve', plain: 'A part that opens and closes the flow of water' }]
    const twice = EXPL + ' A valve is the part that opens and closes the flow. Each valve works the same way.'
    const kept = seal([rung(2, [naming, ...safe], { terms, explanation: twice })])
    expect(prompts(kept.rungs[0])).toContain(naming.prompt)
    const once = seal([rung(2, [naming, ...safe], { terms, explanation: EXPL + ' A valve is the part that opens and closes the flow.' })])
    expect(prompts(once.rungs[0])).not.toContain(naming.prompt)
  })
  it('a term with a short definition is not taught: items using it are dropped', () => {
    const q = mcq('Which of these is a valve in the hose?', ['The tap that opens and closes the flow', 'The plant', 'The sky', 'The soil'])
    const short = seal([rung(0, [q, ...safe], { terms: [{ term: 'valve', plain: 'A tap' }], explanation: EXPL + ' The valve sits in the hose.' })])
    expect(prompts(short.rungs[0])).not.toContain(q.prompt)
    const long = seal([rung(0, [q, ...safe], { terms: [{ term: 'valve', plain: 'A part that opens and closes the flow' }], explanation: EXPL + ' A valve is a tap in the hose.' })])
    expect(prompts(long.rungs[0])).toContain(q.prompt)
  })
  it('a term taught only in a LATER rung cannot be asked earlier', () => {
    const q = mcq('What happens to the flow when the valve is half closed?', ['It gets smaller', 'It stops', 'It doubles', 'It reverses'])
    const out = seal([rung(0, [q, ...safe]), rung(1, [], { terms: [{ term: 'valve', plain: 'A part that opens and closes the flow' }], explanation: EXPL + ' The valve is the part that opens and closes the flow.' })])
    expect(prompts(out.rungs[0])).not.toContain(q.prompt)
  })
  it('a lowercase later-concept term as a wrong option is dropped; taught earlier it is kept (two subjects)', () => {
    const q = mcq('What lets water flow to the plants?', ['The tap', 'a capacitor', 'The cloud', 'The sky'])
    const out = seal([rung(0, [q, ...safe])], { later: ['Capacitors', 'RC time constant'] })
    expect(prompts(out.rungs[0])).not.toContain(q.prompt)
    const known = seal([rung(0, [q, ...safe])], { later: ['Capacitors'], earlierTerms: ['capacitor'] })
    expect(prompts(known.rungs[0])).toContain(q.prompt)
    const bio = mcq('What does the leaf need to get from the soil?', ['Water', 'photosynthesis', 'Wind', 'Noise'])
    const b = seal([rung(0, [bio, ...safe])], { later: ['Photosynthesis'] })
    expect(prompts(b.rungs[0])).not.toContain(bio.prompt)
  })
  it('an ordinary word that is not in the vocabulary is not flagged', () => {
    const q = mcq('What happens to the energy of the flowing water?', ['The water flows through the hose', 'It vanishes', 'It doubles', 'It freezes'])
    const out = seal([rung(0, [q, ...safe])], { later: ['Capacitors'] })
    expect(prompts(out.rungs[0])).toContain(q.prompt)
  })
  it('dropped terms feed the retry flag', () => {
    const q = mcq('What lets water flow to the plants?', ['The tap', 'a capacitor', 'The cloud', 'The sky'])
    const out = seal([rung(0, [q, safe[0]])], { later: ['Capacitors'] })
    expect(out.rungs[0].items).toHaveLength(1)
    expect(out.rungs[0].needsRetry).toBe(true)
  })
})

describe('the guess is a prediction about a situation', () => {
  const sit = 'If you close the tap halfway, what happens to the speed of the stream?'
  it('keeps a plain situation', () => {
    expect(seal([rung(0, safe, { situation: sit })]).rungs[0].situation).toBe(sit)
  })
  it('drops a situation or hook that uses an untaught vocabulary term, keeps it when an earlier concept taught it', () => {
    const s2 = 'If you fit a regulator at the end, what happens to the stream?'
    const r = seal([rung(0, safe, { situation: s2, predict: 'Have you seen a regulator at the end of a pipe?' })], { later: ['Regulator'] })
    expect(r.rungs[0].situation).toBeUndefined()
    expect(r.rungs[0].predict).toBeUndefined()
    const ok = seal([rung(0, safe, { situation: s2 })], { later: ['Regulator'], earlierTerms: ['regulator'] })
    expect(ok.rungs[0].situation).toBe(s2)
  })
  it('a situation without a question mark is dropped', () => {
    expect(seal([rung(0, safe, { situation: 'The tap is closed halfway.' })]).rungs[0].situation).toBeUndefined()
  })
})

describe('why it was needed (motive)', () => {
  const motive = { from: 'Taps', limit: 'a tap cannot keep the pressure steady when the supply changes' }
  it('prepends a part when rungs 0 and 1 never mention the limit; leaves it when they do', () => {
    const r = seal([rung(0, safe)], { motive })
    expect(r.rungs[0].explanation.startsWith('**Why it was needed**')).toBe(true)
    expect(r.rungs[0].explanation).toContain('pressure steady')
    const told = seal([rung(0, safe, { explanation: EXPL + ' A tap cannot keep the pressure steady when the supply changes.' })], { motive })
    expect(told.rungs[0].explanation.startsWith('**Why it was needed**')).toBe(false)
  })
  it('shifts placed figures by the added part', () => {
    const f = { kind: 'function', x: { label: 'x', min: 0, max: 1 }, y: { label: 'y' }, curves: [{ expr: 'x', label: 'f' }], at: 1 }
    const r = seal([rung(0, safe, { figures: [f], explanation: EXPL + '\n\n**More**\nAnother part.\n\n**Third**\nText.' })], { motive })
    expect(r.rungs[0].figures[0].at).toBe(2)
  })
})
