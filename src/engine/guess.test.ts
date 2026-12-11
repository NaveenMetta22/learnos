import { describe, expect, it } from 'vitest'
import { bridgeFromPack, cleanGuess, matchMisconception, MAX_GUESS } from './guess.ts'

const list = [
  { wrong: 'Heavier objects fall faster than lighter ones.', fix: 'Air resistance differs, but gravity gives all objects the same acceleration.' },
  { wrong: 'A battery stores electric charge that it gives out.', fix: 'It stores chemical energy and pushes charges that are already in the wire.' },
]
describe('guess matcher', () => {
  it('matches by shared words', () => {
    expect(matchMisconception('I think heavy objects fall faster', list)?.m).toBe(list[0])
    expect(matchMisconception('the battery stores charge', list)?.m).toBe(list[1])
  })
  it('does not match on one common word or on nothing', () => {
    expect(matchMisconception('objects are everywhere', list)).toBeNull()
    expect(matchMisconception('', list)).toBeNull()
    expect(matchMisconception('banana smoothie recipe', list)).toBeNull()
    expect(matchMisconception('anything', [{ wrong: '', fix: '' }])).toBeNull()
  })
  it('builds the block text from the stored fix', () => {
    const b = bridgeFromPack('heavier objects fall faster', list)!
    expect(b.text).toContain('same acceleration')
    expect(bridgeFromPack('purple', list)).toBeNull()
  })
  it('clips a guess to 300 characters', () => expect(cleanGuess('  a  b ' + 'x'.repeat(500)).length).toBe(MAX_GUESS))
})
