import { describe, expect, it } from 'vitest'
import { clipWords, countWords, keepsIdeas, missingParts, parseExplainBack } from './explainback.ts'

const mine = 'Heat moves from hot things to cold things until they match, like a spoon in tea.'
describe('explain-back rubric', () => {
  it('parses a good reply and lists missing parts', () => {
    const r = parseExplainBack({ parts: { idea: { present: true, note: 'ok' }, example: { present: true } }, polished: 'Heat moves from hot things to cold things until they match, like a spoon in hot tea.', comment: 'Nice.' }, mine)
    expect(r.parts.idea.present).toBe(true)
    expect(missingParts(r)).toEqual(['mechanism', 'limit'])
    expect(r.polished).toContain('spoon')
  })
  it('survives junk', () => {
    const r = parseExplainBack('nope', mine)
    expect(missingParts(r).length).toBe(4)
    expect(r.polished).toBeNull()
    expect(parseExplainBack({ parts: { idea: { present: 'yes' } } }, mine).parts.idea.present).toBe(false)
  })
  it('drops a polished version that adds new ideas or grows too much', () => {
    expect(keepsIdeas(mine, 'Heat moves from hot things to cold things until equilibrium, because molecules collide and transfer kinetic energy.')).toBe(false)
    expect(parseExplainBack({ polished: 'Entropy increases whenever thermodynamic systems exchange radiation between reservoirs.' }, mine).polished).toBeNull()
    expect(keepsIdeas(mine, '')).toBe(false)
  })
  it('counts and clips words', () => {
    expect(countWords(' a  b c ')).toBe(3)
    expect(countWords(clipWords(Array(200).fill('w').join(' ')))).toBe(120)
  })
})
